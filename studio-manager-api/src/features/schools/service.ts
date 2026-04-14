import { SchoolRepository } from './repository';
import type { School, CreateSchoolDto, UpdateSchoolDto } from './types';
import { sanitizeSchoolInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishSchoolEvent } from './events';
import { MemberOfSchoolService } from '../../relations/member_of_school/service';
import { OrganizationService } from '../organizations/service';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';

export class SchoolService {
  constructor(
    private readonly repository: SchoolRepository = new SchoolRepository(),
    private readonly memberships: MemberOfSchoolService = new MemberOfSchoolService(),
    private readonly orgs: OrganizationService = new OrganizationService(),
  ) {}

  async findAll(): Promise<School[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<School> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('School');
    return item;
  }

  async findByOrganization(organizationId: string): Promise<School[]> {
    return this.repository.findByOrganization(organizationId);
  }

  /**
   * Create a school under an organization; creator becomes `owner`.
   * Inherits timezone/currency from the organization when not provided.
   */
  async createWithOwner(
    data: Omit<CreateSchoolDto, 'organization'> & { organization: string },
    ownerProfileId: string,
  ): Promise<School> {
    const org = await this.orgs.findById(data.organization);
    const payload = sanitizeSchoolInput({
      ...data,
      timezone: data.timezone ?? org.timezone,
      currency: data.currency ?? org.currency,
      enrollment_open: data.enrollment_open ?? true,
      waitlist_enabled: data.waitlist_enabled ?? false,
      organization: `organizations:${data.organization}`,
    });
    const result = await this.repository.create(payload as CreateSchoolDto);
    const schoolId = bareId((result as any).id);
    await this.memberships.relate({
      in: ownerProfileId,
      out: schoolId,
      role: 'owner',
      is_instructor: false,
    } as any);
    publishSchoolEvent('schools.created', { id: schoolId });
    await auditService.record({
      action: 'school.created',
      actor: ownerProfileId,
      target_kind: 'school',
      target_id: schoolId,
      scope: { schoolId, organizationId: data.organization },
    });
    return result;
  }

  async update(id: string, data: UpdateSchoolDto, actorProfileId: string): Promise<School> {
    await this.findById(id);
    // Never allow changing the organization link via update.
    const { organization: _ignored, ...safe } = data;
    const updated = await this.repository.update(id, sanitizeSchoolInput(safe));
    if (!updated) throw new NotFoundError('School');
    publishSchoolEvent('schools.updated', { id });
    await auditService.record({
      action: 'school.settings_updated',
      actor: actorProfileId,
      target_kind: 'school',
      target_id: id,
      details: JSON.stringify(Object.keys(safe)),
      scope: { schoolId: id },
    });
    return updated;
  }
}
