import { Elysia, t } from 'elysia';
import { UserService } from './service';
import { requireFirebaseAuth } from '../../middleware/auth';
import { env } from '../../config/env';

/**
 * The `users` feature is the internal auth shadow. User records are NEVER
 * returned to the frontend — all user-visible data lives on the `profiles`
 * feature and every other business entity links to a profile.
 *
 * This controller exposes only the three routes the Firebase flow needs:
 *   - POST /users                    (idempotent shadow-row creation)
 *   - POST /users/verify-email       (public, applies a Firebase oobCode)
 *   - POST /users/resend-verification(re-triggers the verification email)
 *
 * All other routes (GET/PATCH/DELETE /users/...) are intentionally removed
 * because there is no legitimate reason for any client to read or mutate
 * user records directly.
 */

const userService = new UserService();

/**
 * Apply a Firebase oobCode via the Identity Toolkit REST API.
 * No user authentication needed — the oobCode is self-authenticating.
 */
async function applyFirebaseOobCode(oobCode: string): Promise<{ email: string; localId: string }> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${env.FIREBASE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oobCode }),
    },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const code = body?.error?.message ?? 'UNKNOWN';
    throw new Error(`Email verification failed: ${code}`);
  }
  const data = await res.json();
  return { email: data.email, localId: data.localId };
}

export const usersController = new Elysia({ prefix: '/users', tags: ['auth'] })

  // ── Public: email verification (Firebase oobCode) ─────────────────────────
  // Returns only { verified: true } — never the user record.
  .post(
    '/verify-email',
    async ({ body }) => {
      const { oobCode } = body;
      const { localId } = await applyFirebaseOobCode(oobCode);
      const user = await userService.findByUid(localId);
      if (!user.email_verified) {
        const rawId = String((user as any).id);
        const id = rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;
        await userService.markEmailVerified(id);
      }
      return { verified: true };
    },
    {
      body: t.Object({ oobCode: t.String({ minLength: 1 }) }),
      detail: { summary: 'Apply a Firebase oobCode to mark the email verified' },
    },
  )

  // ── Protected: shadow row creation + verification resend ──────────────────
  .use(requireFirebaseAuth)

  // POST /users — idempotent shadow-row creation from Firebase token.
  // Frontend calls this once after Firebase sign-up. Returns only
  // { ok: true, emailVerified: boolean } — no user fields leak to the client.
  .post(
    '/',
    async ({ user: authUser, set }) => {
      if (!authUser?.email) {
        set.status = 400;
        return { error: 'Firebase token missing email', code: 'TOKEN_MISSING_EMAIL' };
      }
      // Idempotent: reuse existing shadow row if one already exists for this UID.
      try {
        const existing = await userService.findByUid(authUser.sub);
        return { ok: true, emailVerified: existing.email_verified };
      } catch {
        // findByUid throws NotFoundError when no row exists — fall through.
      }
      const created = await userService.create({ email: authUser.email, uid: authUser.sub });
      return { ok: true, emailVerified: created.email_verified };
    },
    {
      detail: { summary: 'Create (or fetch) the auth shadow row for the current Firebase user', security: [{ bearerAuth: [] }] },
    },
  )

  // POST /users/resend-verification — re-send Firebase verification email.
  // Deliberately NOT gated by requireVerifiedEmail (user is by definition
  // unverified when they'd call this).
  .post(
    '/resend-verification',
    async ({ user: authUser }) => {
      const user = await userService.findByUid(authUser!.sub);
      const rawId = String((user as any).id);
      const id = rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;
      return userService.resendVerification(id);
    },
    {
      detail: { summary: 'Resend the Firebase verification email to the current user', security: [{ bearerAuth: [] }] },
    },
  );
