import { OrganizationRepository } from './repository';
import type { Organization, CreateOrganizationDto, UpdateOrganizationDto } from './types';
import { sanitizeOrganizationInput } from './types';
import { NotFoundError, ValidationError } from '../../shared/errors';
import { publishOrganizationEvent } from './events';
import { MemberOfOrgService } from '../../relations/member_of_org/service';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';

/** Defensively strip `created_by` from any patch — only `transferOwnership` mutates it. */
function stripCreatedBy<T extends object>(data: T): T {
  if ('created_by' in data) {
    const { created_by: _ignored, ...rest } = data as { created_by?: unknown } & T;
    return rest as T;
  }
  return data;
}

export class OrganizationService {
  constructor(
    private readonly repository: OrganizationRepository = new OrganizationRepository(),
    private readonly memberships: MemberOfOrgService = new MemberOfOrgService(),
  ) {}

  async findAll(): Promise<Organization[]> {
    const rows = await this.repository.findAll();
    return rows.map((r) => this.normalize(r));
  }

  async findById(id: string): Promise<Organization> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Organization');
    return this.normalize(item);
  }

  /**
   * Create an organization and make `ownerProfileId` its first `owner` member.
   * The creator's profile is also stored on `organizations.created_by` —
   * that's the SOLE profile entitled to manage the org's subscription
   * (see `rebac.organization.canManageBilling`). Co-owners promoted later
   * via `member_of_org` rows do NOT inherit billing access; they need a
   * `POST /orgs/:id/transfer-ownership` first.
   */
  async createWithOwner(data: CreateOrganizationDto, ownerProfileId: string): Promise<Organization> {
    const payload = sanitizeOrganizationInput({
      ...data,
      // Pass as a thing-form string; SurrealDB coerces to record<profiles>.
      created_by: `profiles:${ownerProfileId}`,
    } as CreateOrganizationDto & { created_by: string });
    const result = await this.repository.create(payload);
    const orgId = bareId((result as any).id);
    await this.memberships.relate({
      in: ownerProfileId,
      out: orgId,
      role: 'owner',
      joined_at: new Date().toISOString(),
    } as any);
    publishOrganizationEvent('organizations.created', { id: orgId });
    await auditService.record({
      action: 'organization.created',
      actor: ownerProfileId,
      target_kind: 'organization',
      target_id: orgId,
      scope: { organizationId: orgId },
    });
    return this.normalize(result);
  }

  async update(id: string, data: UpdateOrganizationDto, actorProfileId: string): Promise<Organization> {
    await this.findById(id);
    // `created_by` is immutable through the generic update path — only
    // `transferOwnership` may mutate it. Strip silently rather than 422
    // so a future field addition doesn't accidentally break clients that
    // send the whole row back.
    const stripped = stripCreatedBy(sanitizeOrganizationInput(data));
    const updated = await this.repository.update(id, stripped);
    if (!updated) throw new NotFoundError('Organization');
    publishOrganizationEvent('organizations.updated', { id });
    await auditService.record({
      action: 'organization.updated',
      actor: actorProfileId,
      target_kind: 'organization',
      target_id: id,
      details: JSON.stringify(Object.keys(stripped)),
      scope: { organizationId: id },
    });
    return this.normalize(updated);
  }

  /**
   * Transfer ownership of an organization. Only the current `created_by`
   * profile may call this; the caller MUST already be enforced via the
   * `rebac.organization.canTransferOwnership` permission at the route.
   *
   * Validates that `toProfileId` is a `member_of_org` row of this org with
   * `role='owner'` — you can't hand off to a non-member or to a non-owner
   * staff member (they'd need to be promoted first).
   */
  async transferOwnership(
    organizationId: string,
    toProfileId: string,
    actorProfileId: string,
  ): Promise<Organization> {
    const org = await this.findById(organizationId);

    // Target must be an owner-role member of this org.
    const members = await this.memberships.findByOrganization(organizationId);
    const targetMembership = members.find((m) => bareId((m as any).in) === toProfileId);
    if (!targetMembership || String((targetMembership as any).role) !== 'owner') {
      throw new ValidationError('Transfer target must be an existing owner-role member of this org');
    }

    const updated = await this.repository.update(organizationId, {
      created_by: `profiles:${toProfileId}`,
    } as Partial<UpdateOrganizationDto> & { created_by: string });
    if (!updated) throw new NotFoundError('Organization');

    await auditService.record({
      action: 'organization.owner_changed',
      actor: actorProfileId,
      target_kind: 'organization',
      target_id: organizationId,
      details: JSON.stringify({
        from_profile_id: org.created_by ?? null,
        to_profile_id: toProfileId,
      }),
      scope: { organizationId },
    });
    return this.normalize(updated);
  }

  /** Coerce SurrealDB record-link fields into bare strings for response shape. */
  private normalize(row: Organization): Organization {
    return {
      ...row,
      created_by: row.created_by ? bareId(row.created_by) : undefined,
    };
  }

  /** List organizations the given profile is a member of. */
  async findMineFor(profileId: string): Promise<Array<Organization & { role: string }>> {
    const memberships = await this.memberships.findByProfile(profileId);
    const out: Array<Organization & { role: string }> = [];
    for (const m of memberships) {
      const orgId = bareId((m as any).out);
      try {
        const org = await this.findById(orgId);
        out.push({ ...org, role: String((m as any).role) });
      } catch {
        /* skip orgs that no longer exist */
      }
    }
    return out;
  }

  /** List a given organization's members (with profile id + role). */
  async listMembers(organizationId: string): Promise<Array<{ id: string; profileId: string; role: string; joined_at: string }>> {
    const rows = await this.memberships.findByOrganization(organizationId);
    return rows.map((row) => ({
      id: bareId((row as any).id),
      profileId: bareId((row as any).in),
      role: String((row as any).role),
      joined_at: String((row as any).joined_at),
    }));
  }
}
