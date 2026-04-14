import { Elysia } from 'elysia';
import { bearer } from '@elysiajs/bearer';
import { verifyFirebaseToken } from '../config/auth';
import type { AuthUser } from '../shared/types';

/**
 * Auth resolver — verifies a Bearer token, attaches `user` to the request
 * context, rejects with 401 if absent/invalid. Composed by per-strategy
 * exports below.
 */
const authResolver = (verify: (token: string) => Promise<AuthUser>) =>
  new Elysia()
    .use(bearer())
    .resolve({ as: 'scoped' }, async ({ bearer }): Promise<{ user: AuthUser | null }> => {
      if (!bearer) return { user: null };
      try {
        const user = await verify(bearer);
        return { user };
      } catch {
        return { user: null };
      }
    })
    .onBeforeHandle({ as: 'scoped' }, ({ user, set }) => {
      if (!user) {
        set.status = 401;
        return { error: 'Unauthorized' };
      }
    });

/**
 * Require a valid Firebase ID token. The MVP uses Firebase Auth exclusively
 * for end-user authentication — any future machine-to-machine token story
 * will live alongside this guard, not replace it.
 */
export const requireFirebaseAuth = authResolver(verifyFirebaseToken);

/**
 * Require that the requesting user's Firebase token has `email_verified=true`.
 * Place AFTER `requireFirebaseAuth` in the controller's `.use(...)` chain.
 *
 * Allows POST /users (shadow-row creation) and POST /users/resend-verification
 * to be reached *before* the email is verified — those routes guard themselves
 * inside the handler. Every other onboarding/back-office route uses this guard
 * so unverified users can't proceed past `POST /users`.
 */
export const requireVerifiedEmail = new Elysia({ name: 'requireVerifiedEmail' })
  .onBeforeHandle({ as: 'scoped' }, ({ set, ...rest }) => {
    const user = (rest as { user?: AuthUser | null }).user ?? null;
    if (!user) {
      set.status = 401;
      return { error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }
    if (!user.emailVerified) {
      set.status = 403;
      return { error: 'Email not verified', code: 'EMAIL_NOT_VERIFIED' };
    }
  });
