import { NotificationRepository } from './repository';
import type { Notification, CreateNotificationDto, UpdateNotificationDto } from './types';
import { sanitizeNotificationInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { bareId } from '../../shared/identity';

/**
 * Notifications service — persistence + read APIs.
 *
 * Sending happens in the dispatcher (`src/notifications/dispatcher.ts`) which
 * is invoked by the consumer process. This service is the persistence layer:
 * the dispatcher creates a `pending` row before each send and updates it to
 * `sent` / `failed` / `skipped` afterwards.
 */
export class NotificationService {
  constructor(
    private readonly repository: NotificationRepository = new NotificationRepository(),
  ) {}

  async findById(id: string): Promise<Notification> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Notification');
    return item;
  }

  /** Per-profile inbox — student self-view of their own notifications. */
  async findByProfile(
    profileId: string,
    options: { limit?: number; status?: string } = {},
  ): Promise<Notification[]> {
    return this.repository.findByProfile(profileId, options);
  }

  /** Per-school audit list — staff/manager view. */
  async findBySchool(
    schoolId: string,
    options: { limit?: number; status?: string } = {},
  ): Promise<Notification[]> {
    return this.repository.findBySchool(schoolId, options);
  }

  /** Create a `pending` row before attempting send. */
  async createPending(data: CreateNotificationDto): Promise<Notification> {
    const payload = sanitizeNotificationInput({
      ...data,
      status: data.status ?? 'pending',
      attempts: data.attempts ?? 0,
    });
    return this.repository.create(payload);
  }

  /** Mark a notification as successfully sent. */
  async markSent(id: string): Promise<Notification> {
    const updated = await this.repository.update(id, {
      status: 'sent',
      sent_at: new Date().toISOString(),
    });
    if (!updated) throw new NotFoundError('Notification');
    return updated;
  }

  /** Mark a notification as failed. Increments attempts. */
  async markFailed(id: string, error: string): Promise<Notification> {
    const current = await this.findById(id);
    const updated = await this.repository.update(id, {
      status: 'failed',
      error,
      attempts: (current.attempts ?? 0) + 1,
    });
    if (!updated) throw new NotFoundError('Notification');
    return updated;
  }

  /** Mark a notification as skipped (e.g. opt-out). */
  async markSkipped(id: string, reason: string): Promise<Notification> {
    const updated = await this.repository.update(id, {
      status: 'skipped',
      error: reason,
    });
    if (!updated) throw new NotFoundError('Notification');
    return updated;
  }

  /** Failed notifications eligible for retry. */
  async findFailedForRetry(maxAttempts: number, withinMs: number): Promise<Notification[]> {
    return this.repository.findFailedForRetry(maxAttempts, withinMs);
  }

  /** Helper for the dashboard: failed-in-last-24h count. */
  async countFailedSince(sinceMs: number): Promise<number> {
    return this.repository.countFailedSince(sinceMs);
  }

  /** Strip the table prefix from an id-like value. */
  bareId(rawId: unknown): string {
    return bareId(rawId);
  }
}
