import { createTransport, type Transporter } from 'nodemailer';
import { env } from './env';
import { logger } from './logger';

let _transporter: Transporter | null = null;

export function getEmailTransport(): Transporter {
  if (!_transporter) throw new Error('Email not configured — call initEmail() first');
  return _transporter;
}

export async function initEmail(): Promise<void> {
  if (!env.SMTP_HOST) {
    logger.warn('SMTP not configured (SMTP_HOST not set) — email sending disabled');
    return;
  }
  _transporter = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASSWORD,
    },
  });

  try {
    await _transporter.verify();
    logger.info('SMTP transport verified');
  } catch (err) {
    logger.warn({ err }, 'SMTP verification failed — emails may not send');
  }
}

export async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  if (!_transporter) {
    logger.warn('Email transport not available, skipping send');
    return;
  }
  await _transporter.sendMail({
    from: env.EMAIL_FROM,
    to,
    subject,
    html,
  });
}
