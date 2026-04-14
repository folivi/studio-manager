import type { EventEnvelope } from '../../config/messaging';
import { sendVerificationEmail } from '../../features/users/emails/send-verification';
import { UserRepository } from '../../features/users/repository';
import { logger } from '../../config/logger';

const userRepo = new UserRepository();

export async function handleUserEvents(envelope: EventEnvelope): Promise<void> {
  const log = logger.child({ handler: 'user-events', eventType: envelope.type });

  switch (envelope.type) {
    case 'users.created':
    case 'users.resendVerification': {
      const { id } = envelope.payload as { id: string };
      const user = await userRepo.findById(id);
      if (!user) {
        log.warn({ id }, 'User not found');
        return;
      }
      if (user.email_verified) {
        log.info({ id }, 'Already verified, skipping');
        return;
      }
      try {
        await sendVerificationEmail(id, user.email);
        log.info({ id, email: user.email }, 'Verification email sent');
      } catch (err) {
        log.error({ err, id }, 'Failed to send verification email');
      }
      break;
    }
    default:
      log.debug('Unhandled event type');
  }
}
