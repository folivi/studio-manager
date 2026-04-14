import { createHash, randomBytes } from 'node:crypto';
import { StaffInvitationRepository } from './repository';
import type { StaffInvitation, CreateStaffInvitationDto } from './types';
import { sanitizeStaffInvitationInput } from './types';
import { NotFoundError, ValidationError, ConflictError, AppError } from '../../shared/errors';
import { publishStaffInvitationEvent } from './events';
import { MemberOfOrgService } from '../../relations/member_of_org/service';
import { MemberOfSchoolService } from '../../relations/member_of_school/service';
import { auditService } from '../../shared/audit';
import { bareId } from '../../shared/identity';

/** Allowed invitation roles (MVP). Phase 3 added 'student'. */
const ALLOWED_ROLES = new Set(['manager', 'instructor', 'receptionist', 'student']);

/** Invitation TTL (7 days). */
const TTL_DAYS = 7;

export interface InviteInput {
  email: string;
  role: string;
  organizationId?: string;
  schoolId?: string;
}

export interface InviteResult {
  /** Raw invitation token — returned only here, never stored; included in the email. */
  token: string;
  invitation: Omit<StaffInvitation, 'token_hash'>;
}

export class StaffInvitationService {
  constructor(
    private readonly repository: StaffInvitationRepository = new StaffInvitationRepository(),
    private readonly orgMemberships: MemberOfOrgService = new MemberOfOrgService(),
    private readonly schoolMemberships: MemberOfSchoolService = new MemberOfSchoolService(),
  ) {}

  /** sha-256 hex digest of a raw token. */
  private hashToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  /** Hide the token_hash field from any response shape. */
  private strip(inv: StaffInvitation): Omit<StaffInvitation, 'token_hash'> {
    const { token_hash: _ignored, ...rest } = inv;
    return rest;
  }

  /**
   * Create an invitation. Generates a random 32-byte token, stores only its
   * sha-256 hash, and returns the raw token once so the caller can email it.
   * The raw token is never persisted nor logged.
   */
  async invite(input: InviteInput, invitedByProfileId: string): Promise<InviteResult> {
    if (!ALLOWED_ROLES.has(input.role)) {
      throw new ValidationError(`Role must be one of: ${Array.from(ALLOWED_ROLES).join(', ')}`);
    }
    if (!input.organizationId && !input.schoolId) {
      throw new ValidationError('Either organizationId or schoolId must be provided');
    }
    const raw = randomBytes(32).toString('hex');
    const token_hash = this.hashToken(raw);
    const expires = new Date(Date.now() + TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const payload: CreateStaffInvitationDto = {
      email: input.email.trim().toLowerCase(),
      role: input.role,
      token_hash,
      expires_at: expires,
      invited_by: `profiles:${invitedByProfileId}` as any,
      ...(input.organizationId ? { organization: `organizations:${input.organizationId}` as any } : {}),
      ...(input.schoolId ? { school: `schools:${input.schoolId}` as any } : {}),
    };
    const created = await this.repository.create(sanitizeStaffInvitationInput(payload));
    const id = bareId((created as any).id);
    publishStaffInvitationEvent('staff_invitations.created', { id });
    await auditService.record({
      action: 'staff.invited',
      actor: invitedByProfileId,
      target_kind: 'staff_invitation',
      target_id: id,
      details: JSON.stringify({ email: payload.email, role: payload.role }),
      scope: { organizationId: input.organizationId, schoolId: input.schoolId },
    });
    return { token: raw, invitation: this.strip(created) };
  }

  /**
   * Accept an invitation. Looks up the invitation by the raw token's hash,
   * verifies TTL and unused status, then creates the appropriate membership
   * row (member_of_org or member_of_school) for the accepting profile.
   *
   * The accepting profile is the one authenticated on the request; we do NOT
   * trust the invitation's stored email to identify the accepter (the user
   * might sign up with a different address than the one invited — that's OK;
   * the invitation acts as a capability token).
   */
  async accept(rawToken: string, accepterProfileId: string): Promise<{ accepted: true }> {
    if (!rawToken || typeof rawToken !== 'string') {
      throw new ValidationError('Token is required');
    }
    const hash = this.hashToken(rawToken);
    const invitation = await this.repository.findByTokenHash(hash);
    if (!invitation) throw new AppError('Invalid invitation', 400, 'INVALID_INVITATION');
    if (invitation.accepted_at) throw new AppError('Invitation already used', 400, 'INVALID_INVITATION');
    if (new Date(invitation.expires_at).getTime() <= Date.now()) {
      throw new AppError('Invitation expired', 400, 'INVALID_INVITATION');
    }

    // Create the membership.
    if (invitation.organization) {
      const orgId = bareId(invitation.organization);
      // Idempotency: don't create a duplicate membership if one already exists.
      const existing = await this.orgMemberships.findByProfile(accepterProfileId);
      const alreadyMember = existing.some((m) => bareId((m as any).out) === orgId);
      if (alreadyMember) throw new ConflictError('Profile already a member of this organization');
      await this.orgMemberships.relate({
        in: accepterProfileId,
        out: orgId,
        role: invitation.role,
        joined_at: new Date().toISOString(),
      } as any);
    }
    if (invitation.school) {
      const schoolId = bareId(invitation.school);
      const existing = await this.schoolMemberships.findByProfile(accepterProfileId);
      const alreadyMember = existing.some((m) => bareId((m as any).out) === schoolId);
      if (alreadyMember) throw new ConflictError('Profile already a member of this school');
      await this.schoolMemberships.relate({
        in: accepterProfileId,
        out: schoolId,
        role: invitation.role,
        is_instructor: invitation.role === 'instructor',
      } as any);
    }

    // Mark accepted.
    const id = bareId((invitation as any).id);
    await this.repository.update(id, { accepted_at: new Date().toISOString() } as any);
    publishStaffInvitationEvent('staff_invitations.accepted', { id });
    await auditService.record({
      action: 'staff.accepted',
      actor: accepterProfileId,
      target_kind: 'staff_invitation',
      target_id: id,
      scope: {
        organizationId: invitation.organization ? bareId(invitation.organization) : undefined,
        schoolId: invitation.school ? bareId(invitation.school) : undefined,
      },
    });

    return { accepted: true };
  }

  async listForOrganization(organizationId: string): Promise<Array<Omit<StaffInvitation, 'token_hash'>>> {
    const rows = await this.repository.findByOrganization(organizationId);
    return rows.map((r) => this.strip(r));
  }

  async findById(id: string): Promise<Omit<StaffInvitation, 'token_hash'>> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('StaffInvitation');
    return this.strip(item);
  }
}
