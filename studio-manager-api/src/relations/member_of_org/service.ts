import { MemberOfOrgRepository } from './repository';
import type { MemberOfOrg, CreateMemberOfOrgDto, UpdateMemberOfOrgDto } from './types';
import { sanitizeMemberOfOrgInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishMemberOfOrgEvent } from './events';

export class MemberOfOrgService {
  constructor(
    private readonly repository: MemberOfOrgRepository = new MemberOfOrgRepository(),
  ) {}

  async findAll(): Promise<MemberOfOrg[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<MemberOfOrg> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('MemberOfOrg');
    return item;
  }

  async findByProfile(profileId: string): Promise<MemberOfOrg[]> {
    return this.repository.findByProfile(profileId);
  }

  async findByOrganization(organizationId: string): Promise<MemberOfOrg[]> {
    return this.repository.findByOrganization(organizationId);
  }

  async relate(data: CreateMemberOfOrgDto): Promise<MemberOfOrg> {
    const sanitized = sanitizeMemberOfOrgInput(data as any) as CreateMemberOfOrgDto;
    const { in: inId, out: outId, ...extra } = sanitized;
    const result = await this.repository.relate(inId, outId, extra as any);
    await publishMemberOfOrgEvent('member_of_org.created', { id: String((result as any).id) });
    return result;
  }

  async update(id: string, data: UpdateMemberOfOrgDto): Promise<MemberOfOrg> {
    await this.findById(id);
    const updated = await this.repository.update(id, sanitizeMemberOfOrgInput(data as any) as UpdateMemberOfOrgDto);
    if (!updated) throw new NotFoundError('MemberOfOrg');
    await publishMemberOfOrgEvent('member_of_org.updated', { id });
    return updated;
  }

  async delete(id: string): Promise<{ deleted: boolean }> {
    await this.findById(id);
    await this.repository.delete(id);
    await publishMemberOfOrgEvent('member_of_org.deleted', { id });
    return { deleted: true };
  }
}
