import { render } from '@react-email/components';
import { sendEmail } from '../../../config/email';
import { getFirebaseAuth } from '../../../config/auth';
import { env } from '../../../config/env';
import { VerificationEmail } from './verification-email';

export async function sendVerificationEmail(_userId: string, email: string): Promise<void> {
  const actionCodeSettings = {
    url: `${env.FRONTEND_URL}/verify-email`,
    handleCodeInApp: false,
  };

  const firebaseLink = await getFirebaseAuth().generateEmailVerificationLink(email, actionCodeSettings);

  // Extract oobCode from Firebase's generated link and route through our frontend.
  // IMPORTANT: Do NOT use the Firebase link directly — it would consume the oobCode
  // before our API can apply it and sync the DB.
  const url = new URL(firebaseLink);
  const oobCode = url.searchParams.get('oobCode');
  if (!oobCode) throw new Error('Firebase did not return oobCode in verification link');

  const verificationUrl = `${env.FRONTEND_URL}/verify-email?oobCode=${encodeURIComponent(oobCode)}`;

  const html = await render(VerificationEmail({ verificationUrl }));

  await sendEmail(email, 'Verify your email — studio-manager-api', html);
}
