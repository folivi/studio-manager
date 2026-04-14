import { TeachesRepository } from './repository';
import type { Teaches, CreateTeachesDto, UpdateTeachesDto } from './types';
import { sanitizeTeachesInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishTeachesEvent } from './events';
import { bareId } from '../../shared/identity';

/**
 * `teaches` relation (profiles → class_templates).
 *
 * Consumers: the class_templates service creates rows here when instructors
 * are assigned to a template, and queries them when materializing sessions.
 */
export class TeachesService {
  constructor(
    private readonly repository: TeachesRepository = new TeachesRepository(),
  ) {}

  async findAll(): Promise<Teaches[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<Teaches> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Teaches');
    return item;
  }

  async findByProfile(profileId: string): Promise<Teaches[]> {
    return this.repository.findByProfile(profileId);
  }

  async findByTemplate(templateId: string): Promise<Teaches[]> {
    return this.repository.findByTemplate(templateId);
  }

  async deleteByTemplate(templateId: string): Promise<void> {
    await this.repository.deleteByTemplate(templateId);
  }

  async relate(data: CreateTeachesDto): Promise<Teaches> {
    const sanitized = sanitizeTeachesInput(data as object) as CreateTeachesDto;
    const { in: inId, out: outId, ...extra } = sanitized;
    const result = await this.repository.relate(inId, outId, extra as Omit<CreateTeachesDto, 'in' | 'out'>);
    publishTeachesEvent('teaches.created', { id: bareId((result as unknown as { id: string }).id) });
    return result;
  }

  async update(id: string, data: UpdateTeachesDto): Promise<Teaches> {
    await this.findById(id);
    const updated = await this.repository.update(id, sanitizeTeachesInput(data as object) as UpdateTeachesDto);
    if (!updated) throw new NotFoundError('Teaches');
    publishTeachesEvent('teaches.updated', { id });
    return updated;
  }

  async delete(id: string): Promise<{ deleted: boolean }> {
    await this.findById(id);
    await this.repository.delete(id);
    publishTeachesEvent('teaches.deleted', { id });
    return { deleted: true };
  }
}
