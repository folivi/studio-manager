import { LocationRepository } from './repository';
import type { Location, CreateLocationDto, UpdateLocationDto } from './types';
import { sanitizeLocationInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishLocationEvent } from './events';
import { bareId } from '../../shared/identity';

export class LocationService {
  constructor(
    private readonly repository: LocationRepository = new LocationRepository(),
  ) {}

  async findAll(): Promise<Location[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<Location> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Location');
    return item;
  }

  async findBySchool(schoolId: string): Promise<Location[]> {
    return this.repository.findBySchool(schoolId);
  }

  async createForSchool(data: Omit<CreateLocationDto, 'school'>, schoolId: string): Promise<Location> {
    const payload = sanitizeLocationInput({
      ...data,
      school: `schools:${schoolId}`,
    });
    const result = await this.repository.create(payload as CreateLocationDto);
    publishLocationEvent('locations.created', { id: bareId((result as any).id) });
    return result;
  }

  async update(id: string, data: UpdateLocationDto): Promise<Location> {
    await this.findById(id);
    // Don't allow relinking to a different school via update.
    const { school: _ignored, ...safe } = data;
    const updated = await this.repository.update(id, sanitizeLocationInput(safe));
    if (!updated) throw new NotFoundError('Location');
    publishLocationEvent('locations.updated', { id });
    return updated;
  }
}
