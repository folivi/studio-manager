import { ProfileRepository } from './repository';
import type { Profile, CreateProfileDto, UpdateProfileDto } from './types';
import { sanitizeProfileInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishProfileEvent } from './events';

/** Fields a user is allowed to edit on their own profile via PUT /me/profile. */
export type ProfilePatch = Partial<Omit<UpdateProfileDto, 'user'>>;

export class ProfileService {
  constructor(
    private readonly repository: ProfileRepository = new ProfileRepository(),
  ) {}

  async findAll(): Promise<Profile[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<Profile> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Profile');
    return item;
  }

  async findByUser(userId: string): Promise<Profile | null> {
    return this.repository.findByUser(userId);
  }

  /**
   * Idempotent upsert for the requesting user's profile. Creates the row
   * (linked to `users:${userId}`) if absent, otherwise patches the existing
   * row. Strips any caller-supplied `user` field so a user can never re-link
   * their profile to another user.
   */
  async upsertForUser(userId: string, patch: ProfilePatch): Promise<Profile> {
    const sanitized = sanitizeProfileInput(patch) as ProfilePatch;
    const existing = await this.repository.findByUser(userId);
    if (existing) {
      const id = this.bareId(existing.id);
      const updated = await this.repository.update(id, sanitized as UpdateProfileDto);
      if (!updated) throw new NotFoundError('Profile');
      publishProfileEvent('profiles.updated', { id });
      return updated;
    }
    const created = await this.repository.create({
      ...(sanitized as CreateProfileDto),
      user: `users:${userId}`,
    });
    publishProfileEvent('profiles.created', { id: this.bareId(created.id) });
    return created;
  }

  async create(data: CreateProfileDto): Promise<Profile> {
    const result = await this.repository.create(sanitizeProfileInput(data));
    publishProfileEvent('profiles.created', { id: this.bareId(String((result as any).id)) });
    return result;
  }

  async update(id: string, data: UpdateProfileDto): Promise<Profile> {
    await this.findById(id); // throws NotFoundError if not found
    const updated = await this.repository.update(id, sanitizeProfileInput(data));
    if (!updated) throw new NotFoundError('Profile');
    publishProfileEvent('profiles.updated', { id });
    return updated;
  }

  async delete(id: string): Promise<{ deleted: boolean }> {
    await this.findById(id); // throws NotFoundError if not found
    await this.repository.delete(id);
    publishProfileEvent('profiles.deleted', { id });
    return { deleted: true };
  }

  /** Strip the `<table>:` prefix from a SurrealDB record id string. */
  private bareId(rawId: string): string {
    return rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;
  }
}
