import { UserRepository } from './repository';
import type { User, CreateUserDto, UpdateUserDto } from './types';
import { sanitizeUserInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishUserEvent } from './events';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { sendVerificationEmail } from './emails/send-verification';

export class UserService {
  constructor(
    private readonly repository: UserRepository = new UserRepository(),
  ) {}

  async findAll(): Promise<User[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<User> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('User');
    return item;
  }

  async findByUid(uid: string): Promise<User> {
    const item = await this.repository.findByUid(uid);
    if (!item) throw new NotFoundError('User');
    return item;
  }

  async create(data: CreateUserDto): Promise<User> {
    const result = await this.repository.create(sanitizeUserInput(data));
    const rawId = String((result as any).id);
    const id = rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;
    publishUserEvent('users.created', { id });
    // Inline fallback: when Iggy is disabled (e.g. local dev without the
    // messaging stack), the consumer process won't be running, so the
    // verification email would never be sent. Fire-and-forget the send here
    // so the flow works in both modes. Errors are logged but never thrown
    // so the user-creation response stays fast.
    if (!env.IGGY_ENABLED && !result.email_verified) {
      sendVerificationEmail(id, result.email).catch((err) => {
        logger.error({ err, id, email: result.email }, 'Failed to send verification email (inline fallback)');
      });
    }
    return result;
  }

  /**
   * Re-trigger the verification email for a user. Publishes the event for the
   * consumer process; falls back to inline send when Iggy is disabled.
   */
  async resendVerification(id: string): Promise<{ sent: boolean; alreadyVerified: boolean }> {
    const user = await this.findById(id);
    if (user.email_verified) return { sent: false, alreadyVerified: true };
    publishUserEvent('users.resendVerification', { id });
    if (!env.IGGY_ENABLED) {
      sendVerificationEmail(id, user.email).catch((err) => {
        logger.error({ err, id, email: user.email }, 'Failed to resend verification email (inline fallback)');
      });
    }
    return { sent: true, alreadyVerified: false };
  }

  async markEmailVerified(id: string): Promise<User> {
    const updated = await this.repository.update(id, { email_verified: true } as UpdateUserDto);
    if (!updated) throw new NotFoundError('User');
    return updated;
  }

  async update(id: string, data: UpdateUserDto): Promise<User> {
    await this.findById(id);
    const updated = await this.repository.update(id, sanitizeUserInput(data));
    if (!updated) throw new NotFoundError('User');
    publishUserEvent('users.updated', { id });
    return updated;
  }

  async delete(id: string): Promise<{ deleted: boolean }> {
    await this.findById(id);
    await this.repository.delete(id);
    publishUserEvent('users.deleted', { id });
    return { deleted: true };
  }
}

export const usersService = new UserService();
export default usersService;
