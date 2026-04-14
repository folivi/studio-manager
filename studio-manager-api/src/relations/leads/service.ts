import { LeadsRepository } from './repository';
import type { Leads, CreateLeadsDto, UpdateLeadsDto } from './types';
import { sanitizeLeadsInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishLeadsEvent } from './events';
import { bareId } from '../../shared/identity';

/**
 * `leads` relation (profiles → class_sessions).
 *
 * Created when sessions are materialized from a template (per-session
 * instructor assignments), and for manual one-off sessions. Queried by the
 * calendar view and for instructor conflict detection in shared/scheduling.ts.
 */
export class LeadsService {
  constructor(
    private readonly repository: LeadsRepository = new LeadsRepository(),
  ) {}

  async findAll(): Promise<Leads[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<Leads> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Leads');
    return item;
  }

  async findByProfile(profileId: string): Promise<Leads[]> {
    return this.repository.findByProfile(profileId);
  }

  async findBySession(sessionId: string): Promise<Leads[]> {
    return this.repository.findBySession(sessionId);
  }

  async deleteBySession(sessionId: string): Promise<void> {
    await this.repository.deleteBySession(sessionId);
  }

  async relate(data: CreateLeadsDto): Promise<Leads> {
    const sanitized = sanitizeLeadsInput(data as object) as CreateLeadsDto;
    const { in: inId, out: outId, ...extra } = sanitized;
    const result = await this.repository.relate(inId, outId, extra as Omit<CreateLeadsDto, 'in' | 'out'>);
    publishLeadsEvent('leads.created', { id: bareId((result as unknown as { id: string }).id) });
    return result;
  }

  async update(id: string, data: UpdateLeadsDto): Promise<Leads> {
    await this.findById(id);
    const updated = await this.repository.update(id, sanitizeLeadsInput(data as object) as UpdateLeadsDto);
    if (!updated) throw new NotFoundError('Leads');
    publishLeadsEvent('leads.updated', { id });
    return updated;
  }

  async delete(id: string): Promise<{ deleted: boolean }> {
    await this.findById(id);
    await this.repository.delete(id);
    publishLeadsEvent('leads.deleted', { id });
    return { deleted: true };
  }
}
