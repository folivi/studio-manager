import { MemberOfSchoolRepository } from './repository';
import type {
  MemberOfSchool,
  CreateMemberOfSchoolDto,
  UpdateMemberOfSchoolDto,
  SchoolMemberRole,
} from './types';
import { sanitizeMemberOfSchoolInput } from './types';
import { NotFoundError, ValidationError, ConflictError } from '../../shared/errors';
import { publishMemberOfSchoolEvent } from './events';
import { SchoolService } from '../../features/schools/service';
import { ProfileRepository } from '../../features/profiles/repository';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';

/**
 * Per-school member lookup result with profile fields joined in. Returned
 * from the listing endpoints so the frontend can render a name/photo/etc
 * without a second request per member.
 */
export interface MemberWithProfile extends MemberOfSchool {
  profileId: string;
  profile?: {
    first_name?: string;
    last_name?: string;
    display_name?: string;
    photo_url?: string;
    phone?: string;
    language?: string;
    dance_role?: string;
  };
}

export class MemberOfSchoolService {
  private readonly profiles = new ProfileRepository();

  constructor(
    private readonly repository: MemberOfSchoolRepository = new MemberOfSchoolRepository(),
  ) {}

  async findAll(): Promise<MemberOfSchool[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<MemberOfSchool> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('MemberOfSchool');
    return item;
  }

  async findByProfile(profileId: string): Promise<MemberOfSchool[]> {
    return this.repository.findByProfile(profileId);
  }

  async findBySchool(schoolId: string): Promise<MemberOfSchool[]> {
    return this.repository.findBySchool(schoolId);
  }

  async findPair(profileId: string, schoolId: string): Promise<MemberOfSchool | null> {
    return this.repository.findPair(profileId, schoolId);
  }

  async relate(data: CreateMemberOfSchoolDto): Promise<MemberOfSchool> {
    const sanitized = this.validateAndNormalize(sanitizeMemberOfSchoolInput(data as any)) as CreateMemberOfSchoolDto;
    const { in: inId, out: outId, ...extra } = sanitized;
    const result = await this.repository.relate(inId, outId, extra as any);
    publishMemberOfSchoolEvent('member_of_school.created', { id: bareId((result as any).id) });
    return result;
  }

  /**
   * Admin-level update. Validates role/instructor coherence and enforces
   * the "last owner" rule when demoting.
   */
  async update(
    id: string,
    data: UpdateMemberOfSchoolDto,
    actorProfileId: string,
  ): Promise<MemberOfSchool> {
    const current = await this.findById(id);
    const merged = { ...current, ...data } as MemberOfSchool;
    this.validateAndNormalize(merged);

    // Last-owner guard: if we're transitioning role away from 'owner', make
    // sure at least one owner remains.
    if (current.role === 'owner' && data.role !== undefined && data.role !== 'owner') {
      const schoolId = bareId(current.out);
      const ownerCount = await this.repository.countSchoolRole(schoolId, 'owner');
      if (ownerCount <= 1) {
        throw new ConflictError('Cannot demote the last owner of this school');
      }
    }

    const updated = await this.repository.update(
      id,
      sanitizeMemberOfSchoolInput(data as any) as UpdateMemberOfSchoolDto,
    );
    if (!updated) throw new NotFoundError('MemberOfSchool');
    publishMemberOfSchoolEvent('member_of_school.updated', { id });
    await auditService.record({
      action: 'school.member_updated',
      actor: actorProfileId,
      target_kind: 'school-member',
      target_id: id,
      details: JSON.stringify(Object.keys(data)),
      scope: { schoolId: bareId(current.out) },
    });
    return updated;
  }

  async delete(id: string, actorProfileId: string): Promise<{ deleted: boolean }> {
    const current = await this.findById(id);
    if (current.role === 'owner') {
      const schoolId = bareId(current.out);
      const ownerCount = await this.repository.countSchoolRole(schoolId, 'owner');
      if (ownerCount <= 1) {
        throw new ConflictError('Cannot remove the last owner of this school');
      }
    }
    await this.repository.delete(id);
    publishMemberOfSchoolEvent('member_of_school.deleted', { id });
    await auditService.record({
      action: 'school.member_removed',
      actor: actorProfileId,
      target_kind: 'school-member',
      target_id: id,
      scope: { schoolId: bareId(current.out) },
    });
    return { deleted: true };
  }

  // ─── Phase 3 business operations ────────────────────────────────────────────

  /**
   * Student self-registration. Creates (or reuses) a `member_of_school` row
   * with `role='student'` for the requesting profile. Only allowed when the
   * school has `enrollment_open=true`.
   */
  async selfRegisterStudent(profileId: string, schoolId: string): Promise<MemberOfSchool> {
    const schools = new SchoolService();
    const school = await schools.findById(schoolId);
    if (!school.enrollment_open) {
      throw new ValidationError('Enrollment is closed at this school');
    }
    const existing = await this.repository.findPair(profileId, schoolId);
    if (existing) {
      if (existing.role === 'student') return existing;
      // If the user already has another role here, don't silently promote/demote.
      throw new ConflictError('Profile is already a member of this school with a different role');
    }
    return this.relate({
      in: profileId,
      out: schoolId,
      role: 'student',
      active: true,
    } as CreateMemberOfSchoolDto);
  }

  /**
   * Set instructor details on the requester's own membership (biography,
   * dance_styles, levels, social_links). Only allowed when the membership's
   * `is_instructor=true` or `role='instructor'`.
   */
  async setOwnInstructorDetails(
    profileId: string,
    schoolId: string,
    details: Pick<UpdateMemberOfSchoolDto, 'biography' | 'dance_styles' | 'levels' | 'social_links'>,
  ): Promise<MemberOfSchool> {
    const m = await this.repository.findPair(profileId, schoolId);
    if (!m) throw new NotFoundError('School membership');
    if (!(m.is_instructor === true || m.role === 'instructor')) {
      throw new ValidationError('Instructor details can only be set on an instructor membership');
    }
    const id = bareId(m.id);
    const updated = await this.repository.update(id, sanitizeMemberOfSchoolInput(details as any));
    if (!updated) throw new NotFoundError('MemberOfSchool');
    publishMemberOfSchoolEvent('member_of_school.updated', { id });
    return updated;
  }

  /**
   * Admin-level list of all school members with profile fields joined.
   * Optional filter by role set or by `is_instructor`.
   */
  async listMembers(
    schoolId: string,
    filter: { roles?: SchoolMemberRole[]; onlyInstructors?: boolean } = {},
  ): Promise<MemberWithProfile[]> {
    const rows = filter.onlyInstructors
      ? await this.repository.findInstructorsOfSchool(schoolId)
      : filter.roles && filter.roles.length > 0
        ? await this.repository.findBySchoolAndRole(schoolId, filter.roles)
        : await this.repository.findBySchool(schoolId);
    return Promise.all(rows.map((row) => this.hydrateProfile(row)));
  }

  /**
   * Search students of a school (role='student') by profile name/email
   * substring (case-insensitive) with optional active filter.
   * `q` is matched against first_name, last_name, display_name.
   */
  async searchStudents(
    schoolId: string,
    q?: string,
    active?: boolean,
  ): Promise<MemberWithProfile[]> {
    const rows = await this.repository.findBySchoolAndRole(schoolId, ['student']);
    const hydrated = await Promise.all(rows.map((r) => this.hydrateProfile(r)));
    const query = q?.trim().toLowerCase();
    return hydrated.filter((m) => {
      if (active !== undefined && (m.active ?? true) !== active) return false;
      if (!query) return true;
      const p = m.profile ?? {};
      const haystack = [p.first_name, p.last_name, p.display_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  // ─── Internals ──────────────────────────────────────────────────────────────

  /**
   * Validate cross-field semantics:
   * - students cannot be instructors,
   * - non-student roles cannot carry student-only fields (stripped by caller).
   * Mutates the object in place when normalizing. Returns the same object.
   */
  private validateAndNormalize<T extends Partial<MemberOfSchool> & { role?: SchoolMemberRole }>(row: T): T {
    if (row.role === 'student' && row.is_instructor === true) {
      throw new ValidationError('Students cannot be instructors (is_instructor=true with role=student)');
    }
    // Auto-set is_instructor when role='instructor' and the caller didn't
    // explicitly set it to false.
    if (row.role === 'instructor' && row.is_instructor === undefined) {
      row.is_instructor = true;
    }
    return row;
  }

  private async hydrateProfile(row: MemberOfSchool): Promise<MemberWithProfile> {
    const profileId = bareId(row.in);
    try {
      const p = await this.profiles.findById(profileId);
      if (p) {
        return {
          ...row,
          profileId,
          profile: {
            first_name: p.first_name,
            last_name: p.last_name,
            display_name: p.display_name,
            photo_url: p.photo_url,
            phone: p.phone,
            language: p.language,
            dance_role: p.dance_role,
          },
        };
      }
    } catch {
      /* profile missing — return the bare row */
    }
    return { ...row, profileId };
  }
}
