import { ClassSessionRepository } from './repository';
import type {
  CalendarFilter,
} from './repository';
import type { ClassSession, UpdateClassSessionDto } from './types';
import { NotFoundError, ValidationError, ConflictError } from '../../shared/errors';
import { publishClassSessionEvent } from './events';
import { LeadsService } from '../../relations/leads/service';
import { MemberOfSchoolService } from '../../relations/member_of_school/service';
import { RoomService } from '../rooms/service';
import { bareId } from '../../shared/identity';
import {
  detectRoomConflict,
  detectInstructorConflict,
} from '../../shared/scheduling';
import { logger } from '../../config/logger';

export interface CalendarSession extends ClassSession {
  instructor_profile_ids: string[];
}

export interface UpdateSessionInput {
  starts_at?: string;
  ends_at?: string;
  capacity?: number;
  room_id?: string;
  instructor_profile_ids?: string[];
  status?: 'scheduled' | 'cancelled' | 'completed';
}

export interface CreateOneOffInput {
  starts_at: string;
  ends_at: string;
  capacity: number;
  room_id?: string;
  instructor_profile_ids?: string[];
}

export class ClassSessionService {
  constructor(
    private readonly repository: ClassSessionRepository = new ClassSessionRepository(),
    private readonly leads: LeadsService = new LeadsService(),
    private readonly memberships: MemberOfSchoolService = new MemberOfSchoolService(),
    private readonly rooms: RoomService = new RoomService(),
  ) {}

  async findById(id: string): Promise<ClassSession> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('ClassSession');
    return item;
  }

  /**
   * Calendar view. Caller supplies `from`/`to` Date objects (≤ 31-day range).
   * Each returned session carries its instructor profile ids for cheap
   * rendering.
   */
  async calendar(filter: CalendarFilter): Promise<CalendarSession[]> {
    const rangeMs = filter.to.getTime() - filter.from.getTime();
    if (rangeMs > 31 * 24 * 60 * 60 * 1000) {
      throw new ValidationError('Calendar range must be 31 days or less');
    }
    const sessions = await this.repository.calendar(filter);
    return Promise.all(
      sessions.map(async (s) => {
        const sid = bareId((s as { id: unknown }).id);
        const leads = await this.leads.findBySession(sid);
        return {
          ...s,
          instructor_profile_ids: leads.map((l) => bareId(l.in)),
        };
      }),
    );
  }

  /**
   * Edit a single session (not the series). Validates room + instructor
   * conflicts when those fields change. Emits `session.rescheduled` when
   * starts_at/ends_at/room change.
   */
  async updateSingle(id: string, patch: UpdateSessionInput): Promise<ClassSession> {
    const current = await this.findById(id);
    if (current.status === 'cancelled') {
      throw new ConflictError('Cannot edit a cancelled session');
    }

    const nextStarts = new Date(patch.starts_at ?? current.starts_at);
    const nextEnds = new Date(patch.ends_at ?? current.ends_at);
    if (nextEnds <= nextStarts) {
      throw new ValidationError('ends_at must be after starts_at');
    }
    if (patch.room_id) await this.rooms.assertActive(patch.room_id);

    // Room conflict check (excluding self).
    const roomChanging = patch.room_id !== undefined && patch.room_id !== bareId(current.room ?? '');
    const timesChanging = patch.starts_at !== undefined || patch.ends_at !== undefined;
    if (roomChanging || timesChanging) {
      const roomId = patch.room_id ?? (current.room ? bareId(current.room) : undefined);
      if (roomId) {
        const conflict = await detectRoomConflict(roomId, nextStarts, nextEnds, id);
        if (conflict) {
          throw new ConflictError(`Room conflict with session ${conflict}`);
        }
      }
    }

    // Build the Surreal-level patch.
    const dbPatch: UpdateClassSessionDto = {};
    if (patch.starts_at) dbPatch.starts_at = patch.starts_at;
    if (patch.ends_at) dbPatch.ends_at = patch.ends_at;
    if (patch.capacity !== undefined) dbPatch.capacity = patch.capacity;
    if (patch.room_id !== undefined) {
      dbPatch.room = patch.room_id ? `rooms:${patch.room_id}` : undefined;
    }
    if (patch.status) dbPatch.status = patch.status;

    const updated = await this.repository.update(id, dbPatch);
    if (!updated) throw new NotFoundError('ClassSession');

    // Rewrite leads relations if instructors changed.
    if (patch.instructor_profile_ids) {
      await this.validateInstructors(bareId(current.school), patch.instructor_profile_ids);
      for (const pid of patch.instructor_profile_ids) {
        const conflict = await detectInstructorConflict(pid, nextStarts, nextEnds, id);
        if (conflict) {
          throw new ConflictError(`Instructor ${pid} has a conflicting session ${conflict}`);
        }
      }
      await this.leads.deleteBySession(id);
      for (const pid of patch.instructor_profile_ids) {
        try {
          await this.leads.relate({ in: pid, out: id, role: 'lead' });
        } catch (err) {
          logger.warn({ err, pid, id }, 'leads.relate failed');
        }
      }
    }

    if (timesChanging || roomChanging) {
      publishClassSessionEvent('class_sessions.rescheduled', { id });
    } else {
      publishClassSessionEvent('class_sessions.updated', { id });
    }
    return updated;
  }

  /**
   * Cancel a session. Status must be `scheduled`. Emits `session.cancelled`
   * so the Phase 9 notifications consumer can email enrolled students.
   */
  async cancel(id: string): Promise<ClassSession> {
    const current = await this.findById(id);
    if (current.status === 'cancelled') return current;
    if (current.status === 'completed') {
      throw new ConflictError('Cannot cancel a completed session');
    }
    const updated = await this.repository.update(id, { status: 'cancelled' });
    if (!updated) throw new NotFoundError('ClassSession');
    publishClassSessionEvent('class_sessions.cancelled', { id });
    return updated;
  }

  /**
   * Duplicate a session to a new `starts_at` (keeps duration, room, capacity,
   * template pointer, and leads). Runs room + instructor conflict checks on
   * the new slot.
   */
  async duplicate(id: string, newStartsAt: string): Promise<ClassSession> {
    const current = await this.findById(id);
    const duration = new Date(current.ends_at).getTime() - new Date(current.starts_at).getTime();
    const newStart = new Date(newStartsAt);
    const newEnd = new Date(newStart.getTime() + duration);

    if (current.room) {
      const roomId = bareId(current.room);
      const conflict = await detectRoomConflict(roomId, newStart, newEnd);
      if (conflict) throw new ConflictError(`Room conflict with session ${conflict}`);
    }
    const existingLeads = await this.leads.findBySession(id);
    const instructorIds = existingLeads.map((l) => bareId(l.in));
    for (const pid of instructorIds) {
      const conflict = await detectInstructorConflict(pid, newStart, newEnd);
      if (conflict) {
        throw new ConflictError(`Instructor ${pid} has a conflicting session ${conflict}`);
      }
    }

    const created = await this.repository.create({
      starts_at: newStart.toISOString(),
      ends_at: newEnd.toISOString(),
      status: 'scheduled',
      capacity: current.capacity,
      template: current.template,
      room: current.room,
      school: current.school,
    });
    const newId = bareId((created as { id: unknown }).id);
    for (const pid of instructorIds) {
      try {
        await this.leads.relate({ in: pid, out: newId, role: 'lead' });
      } catch (err) {
        logger.warn({ err, pid, newId }, 'leads.relate failed');
      }
    }
    publishClassSessionEvent('class_sessions.created', { id: newId });
    return created;
  }

  /** Create a manual one-off session (not attached to any template). */
  async createOneOff(schoolId: string, input: CreateOneOffInput): Promise<ClassSession> {
    const starts = new Date(input.starts_at);
    const ends = new Date(input.ends_at);
    if (ends <= starts) throw new ValidationError('ends_at must be after starts_at');
    if (input.room_id) await this.rooms.assertActive(input.room_id);

    if (input.room_id) {
      const conflict = await detectRoomConflict(input.room_id, starts, ends);
      if (conflict) throw new ConflictError(`Room conflict with session ${conflict}`);
    }
    if (input.instructor_profile_ids) {
      await this.validateInstructors(schoolId, input.instructor_profile_ids);
      for (const pid of input.instructor_profile_ids) {
        const conflict = await detectInstructorConflict(pid, starts, ends);
        if (conflict) {
          throw new ConflictError(`Instructor ${pid} has a conflicting session ${conflict}`);
        }
      }
    }

    const created = await this.repository.create({
      starts_at: input.starts_at,
      ends_at: input.ends_at,
      status: 'scheduled',
      capacity: input.capacity,
      room: input.room_id ? `rooms:${input.room_id}` : undefined,
      school: `schools:${schoolId}`,
    });
    const newId = bareId((created as { id: unknown }).id);
    for (const pid of input.instructor_profile_ids ?? []) {
      try {
        await this.leads.relate({ in: pid, out: newId, role: 'lead' });
      } catch (err) {
        logger.warn({ err, pid, newId }, 'leads.relate failed');
      }
    }
    publishClassSessionEvent('class_sessions.created', { id: newId });
    return created;
  }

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
