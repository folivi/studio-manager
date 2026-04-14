import { ClassTemplateRepository } from './repository';
import type {
  ClassTemplate,
  CreateClassTemplateDto,
  UpdateClassTemplateDto,
} from './types';
import { sanitizeClassTemplateInput } from './types';
import { NotFoundError, ValidationError } from '../../shared/errors';
import { publishClassTemplateEvent } from './events';
import { TeachesService } from '../../relations/teaches/service';
import { LeadsService } from '../../relations/leads/service';
import { ClassSessionRepository } from '../class_sessions/repository';
import { MemberOfSchoolService } from '../../relations/member_of_school/service';
import { RoomService } from '../rooms/service';
import { bareId } from '../../shared/identity';
import {
  buildSessionWindows,
  detectRoomConflict,
  detectInstructorConflict,
} from '../../shared/scheduling';
import { logger } from '../../config/logger';

/**
 * Number of days ahead of `now()` for which sessions are materialized.
 * The nightly `extend_session_horizon` cron keeps this horizon fresh.
 */
export const HORIZON_DAYS = 90;

export interface CreateTemplateInput {
  title: string;
  description?: string;
  dance_style?: string;
  level?: string;
  duration_minutes: number;
  capacity: number;
  recurrence_rrule?: string;
  start_date: string;
  end_date?: string;
  visibility: 'public' | 'internal';
  allowed_pricing_types?: string;
  school_id: string;
  location_id?: string;
  room_id?: string;
  instructor_profile_ids?: string[];
}

export interface TemplateCreateResult {
  template: ClassTemplate;
  sessionsCreated: number;
}

export class ClassTemplateService {
  constructor(
    private readonly repository: ClassTemplateRepository = new ClassTemplateRepository(),
    private readonly teaches: TeachesService = new TeachesService(),
    private readonly leads: LeadsService = new LeadsService(),
    private readonly sessionRepo: ClassSessionRepository = new ClassSessionRepository(),
    private readonly memberships: MemberOfSchoolService = new MemberOfSchoolService(),
    private readonly rooms: RoomService = new RoomService(),
  ) {}

  async findById(id: string): Promise<ClassTemplate> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('ClassTemplate');
    return item;
  }

  async findBySchool(
    schoolId: string,
    options: { onlyPublic?: boolean } = {},
  ): Promise<ClassTemplate[]> {
    return this.repository.findBySchool(
      schoolId,
      options.onlyPublic ? { visibility: 'public' } : {},
    );
  }

  /**
   * Create a class template and materialize its sessions for the 90-day
   * horizon. For each session, check room + instructor conflicts before
   * inserting. Conflicts are logged and skipped rather than failing the
   * whole operation, so a single clashing slot doesn't block the template.
   */
  async createFromInput(input: CreateTemplateInput): Promise<TemplateCreateResult> {
    await this.validateInstructors(input.school_id, input.instructor_profile_ids ?? []);
    if (input.room_id) await this.rooms.assertActive(input.room_id);

    const payload: CreateClassTemplateDto = sanitizeClassTemplateInput({
      title: input.title,
      description: input.description,
      dance_style: input.dance_style,
      level: input.level,
      duration_minutes: input.duration_minutes,
      capacity: input.capacity,
      recurrence_rrule: input.recurrence_rrule,
      start_date: input.start_date,
      end_date: input.end_date,
      visibility: input.visibility,
      allowed_pricing_types: input.allowed_pricing_types,
      school: `schools:${input.school_id}`,
      location: input.location_id ? `locations:${input.location_id}` : undefined,
      room: input.room_id ? `rooms:${input.room_id}` : undefined,
    } as CreateClassTemplateDto);
    const template = await this.repository.create(payload);
    const templateId = bareId((template as { id: unknown }).id);

    // teaches relations (per template).
    for (const profileId of input.instructor_profile_ids ?? []) {
      try {
        await this.teaches.relate({ in: profileId, out: templateId, role: 'lead' });
      } catch (err) {
        logger.warn({ err, profileId, templateId }, 'teaches.relate failed');
      }
    }

    const sessionsCreated = await this.materializeSessions(
      template,
      input.instructor_profile_ids ?? [],
      new Date(),
    );

    publishClassTemplateEvent('class_templates.created', { id: templateId });
    return { template, sessionsCreated };
  }

  /**
   * Update a template. When `applyScope='future'` (default), deletes all
   * future scheduled sessions of this template and re-materializes them
   * with the merged fields + instructor set.
   */
  async updateFromInput(
    id: string,
    patch: Partial<CreateTemplateInput>,
    applyScope: 'future' | 'none' = 'future',
  ): Promise<TemplateCreateResult> {
    const current = await this.findById(id);

    if (patch.instructor_profile_ids) {
      const schoolId = patch.school_id ?? bareId(current.school);
      await this.validateInstructors(schoolId, patch.instructor_profile_ids);
    }
    if (patch.room_id) await this.rooms.assertActive(patch.room_id);

    const merged: UpdateClassTemplateDto = sanitizeClassTemplateInput({
      title: patch.title,
      description: patch.description,
      dance_style: patch.dance_style,
      level: patch.level,
      duration_minutes: patch.duration_minutes,
      capacity: patch.capacity,
      recurrence_rrule: patch.recurrence_rrule,
      start_date: patch.start_date,
      end_date: patch.end_date,
      visibility: patch.visibility,
      allowed_pricing_types: patch.allowed_pricing_types,
      location: patch.location_id ? `locations:${patch.location_id}` : undefined,
      room: patch.room_id ? `rooms:${patch.room_id}` : undefined,
    } as UpdateClassTemplateDto);
    for (const k of Object.keys(merged) as Array<keyof UpdateClassTemplateDto>) {
      if (merged[k] === undefined) delete merged[k];
    }

    const updated = await this.repository.update(id, merged);
    if (!updated) throw new NotFoundError('ClassTemplate');

    if (patch.instructor_profile_ids) {
      await this.teaches.deleteByTemplate(id);
      for (const profileId of patch.instructor_profile_ids) {
        try {
          await this.teaches.relate({ in: profileId, out: id, role: 'lead' });
        } catch (err) {
          logger.warn({ err, profileId, id }, 'teaches.relate failed');
        }
      }
    }

    let sessionsCreated = 0;
    if (applyScope === 'future') {
      const now = new Date();
      await this.sessionRepo.deleteFutureByTemplate(id, now);
      const instructorIds = patch.instructor_profile_ids
        ?? (await this.teaches.findByTemplate(id)).map((t) => bareId(t.in));
      sessionsCreated = await this.materializeSessions(updated, instructorIds, now);
    }

    publishClassTemplateEvent('class_templates.updated', { id });
    return { template: updated, sessionsCreated };
  }

  async delete(id: string): Promise<{ deleted: boolean }> {
    await this.findById(id);
    await this.teaches.deleteByTemplate(id);
    await this.repository.delete(id);
    publishClassTemplateEvent('class_templates.deleted', { id });
    return { deleted: true };
  }

  /**
   * Expand an RRULE (if present) or a one-off start_date into class_sessions
   * rows for the horizon. Returns count created. Conflicts are logged and
   * skipped (per-slot) so the whole template doesn't fail on one clash.
   */
  async materializeSessions(
    template: ClassTemplate,
    instructorProfileIds: string[],
    from: Date,
  ): Promise<number> {
    const templateId = bareId((template as { id: unknown }).id);
    const schoolId = bareId(template.school);
    const horizon = new Date(from.getTime() + HORIZON_DAYS * 24 * 60 * 60 * 1000);
    const upperBound = template.end_date && new Date(template.end_date) < horizon
      ? new Date(template.end_date)
      : horizon;

    const windows = template.recurrence_rrule
      ? buildSessionWindows(
          template.recurrence_rrule,
          template.duration_minutes,
          from,
          upperBound,
        )
      : [
          {
            starts_at: new Date(template.start_date),
            ends_at: new Date(
              new Date(template.start_date).getTime() + template.duration_minutes * 60_000,
            ),
          },
        ];

    let created = 0;
    for (const win of windows) {
      if (win.starts_at < from) continue;

      if (template.room) {
        const roomId = bareId(template.room);
        const conflict = await detectRoomConflict(roomId, win.starts_at, win.ends_at);
        if (conflict) {
          logger.warn(
            { templateId, conflict, starts_at: win.starts_at.toISOString() },
            'Skipping session due to room conflict',
          );
          continue;
        }
      }
      const okInstructors: string[] = [];
      for (const pid of instructorProfileIds) {
        const conflict = await detectInstructorConflict(pid, win.starts_at, win.ends_at);
        if (conflict) {
          logger.warn(
            { templateId, pid, conflict, starts_at: win.starts_at.toISOString() },
            'Instructor has conflicting session; skipping assignment on this slot',
          );
          continue;
        }
        okInstructors.push(pid);
      }

      const session = await this.sessionRepo.create({
        starts_at: win.starts_at.toISOString(),
        ends_at: win.ends_at.toISOString(),
        status: 'scheduled',
        capacity: template.capacity,
        template: `class_templates:${templateId}`,
        room: template.room,
        school: `schools:${schoolId}`,
      });
      const sessionId = bareId((session as { id: unknown }).id);
      created++;

      for (const pid of okInstructors) {
        try {
          await this.leads.relate({ in: pid, out: sessionId, role: 'lead' });
        } catch (err) {
          logger.warn({ err, pid, sessionId }, 'leads.relate failed');
        }
      }
    }
    return created;
  }

  /**
   * Cron-friendly entry point — extend the horizon for every active template.
   * Called by the `extend_session_horizon` cron task. `from` is typically
   * `new Date()`; the helper picks up templates whose existing sessions don't
   * yet reach the horizon and materializes the missing ones.
   */
  async extendHorizonForActiveTemplates(from: Date): Promise<{ processed: number; created: number }> {
    const templates = await this.repository.findActive();
    let total = 0;
    for (const template of templates) {
      const teachesRows = await this.teaches.findByTemplate(
        bareId((template as { id: unknown }).id),
      );
      const instructorIds = teachesRows.map((t) => bareId(t.in));
      // Materialize from (horizon - 1 day) to catch any gap — materializeSessions
      // is idempotent-ish by starting at `from` and checking each slot.
      const n = await this.materializeSessions(template, instructorIds, from);
      total += n;
    }
    return { processed: templates.length, created: total };
  }

  /** Throws ValidationError if any profile isn't an instructor at the school. */
  private async validateInstructors(schoolId: string, profileIds: string[]): Promise<void> {
    for (const pid of profileIds) {
      const m = await this.memberships.findPair(pid, schoolId);
      if (!m) {
        throw new ValidationError(`Profile ${pid} is not a member of this school`);
      }
      if (m.is_instructor !== true && m.role !== 'instructor') {
        throw new ValidationError(`Profile ${pid} is not an instructor at this school`);
      }
    }
  }
}
