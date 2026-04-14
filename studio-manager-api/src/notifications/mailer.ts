import { render } from '@react-email/components';
import type { ReactElement } from 'react';
import { sendEmail } from '../config/email';

/**
 * Render a React Email element to HTML and send via the existing nodemailer
 * transport (`config/email.ts`). Thin wrapper so dispatcher code reads as
 * `await mailer.send(to, subject, <Template ... />)`.
 */
export const mailer = {
  async send(to: string, subject: string, element: ReactElement): Promise<void> {
    const html = await render(element);
    await sendEmail(to, subject, html);
  },
};
