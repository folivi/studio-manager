import { RoomRepository } from './repository';
import type { Room, CreateRoomDto, UpdateRoomDto } from './types';
import { sanitizeRoomInput } from './types';
import { NotFoundError, ValidationError } from '../../shared/errors';
import { publishRoomEvent } from './events';
import { bareId } from '../../shared/identity';

export class RoomService {
  constructor(
    private readonly repository: RoomRepository = new RoomRepository(),
  ) {}

  async findAll(): Promise<Room[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<Room> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Room');
    return item;
  }

  async findByLocation(locationId: string): Promise<Room[]> {
    return this.repository.findByLocation(locationId);
  }

  async createForLocation(
    data: Omit<CreateRoomDto, 'location'>,
    locationId: string,
  ): Promise<Room> {
    if (typeof data.capacity !== 'number' || data.capacity < 1) {
      throw new ValidationError('capacity must be at least 1');
    }
    const payload = sanitizeRoomInput({
      ...data,
      active: data.active ?? true,
      location: `locations:${locationId}`,
    });
    const result = await this.repository.create(payload as CreateRoomDto);
    publishRoomEvent('rooms.created', { id: bareId((result as any).id) });
    return result;
  }

  async update(id: string, data: UpdateRoomDto): Promise<Room> {
    await this.findById(id);
    if (data.capacity !== undefined && (typeof data.capacity !== 'number' || data.capacity < 1)) {
      throw new ValidationError('capacity must be at least 1');
    }
    // Disallow relinking to a different location via update.
    const { location: _ignored, ...safe } = data;
    const updated = await this.repository.update(id, sanitizeRoomInput(safe));
    if (!updated) throw new NotFoundError('Room');
    publishRoomEvent('rooms.updated', { id });
    return updated;
  }

  /**
   * Throws `ValidationError('ROOM_INACTIVE')` if the room exists but is
   * inactive. Used by class_templates / class_sessions services (later
   * phases) before writing a row that references a room.
   */
  async assertActive(id: string): Promise<void> {
    const room = await this.findById(id);
    if (!room.active) {
      throw new ValidationError('Room is inactive and cannot be scheduled');
    }
  }
}
