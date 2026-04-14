import { Elysia, t } from 'elysia';
import { ProfileService } from './service';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { UserService } from '../users/service';
import { DanceRoleSchema } from './types';

/**
 * Profiles controller — exposes ONLY the `/me/profile` self-service routes.
 *
 * There is deliberately no generic admin `/profiles` endpoint. The original
 * auto-generated list/get/update/delete endpoints had no ReBAC gating and
 * leaked profile data across organizations. Staff / managers look at profile
 * data through scoped endpoints instead:
 *   - `GET /schools/:schoolId/members`       (member_of_school listing)
 *   - `GET /class-sessions/:id/enrollments`  (roster)
 *   - `GET /schools/:schoolId/students`      (same edge, filtered)
 * Those endpoints carry a permission check anchored on the school/org.
 */
const profileService = new ProfileService();
const userService = new UserService();

/** Body schema for PUT /me/profile — never accepts `user` (server-derived). */
const MyProfileSchema = t.Object({
  first_name: t.Optional(t.String({ minLength: 1 })),
  last_name: t.Optional(t.String({ minLength: 1 })),
  display_name: t.Optional(t.String()),
  phone: t.Optional(t.String()),
  language: t.Optional(t.String()),
  photo_url: t.Optional(t.String()),
  dance_role: t.Optional(DanceRoleSchema),
  notifications_opt_out: t.Optional(t.Boolean()),
});

export const profilesController = new Elysia({ tags: ['profiles'] })
  .use(requireFirebaseAuth)

  // ── /me/profile (own profile, authenticated + email-verified) ──────────
  .group('/me/profile', (app) =>
    app
      .use(requireVerifiedEmail)

      // GET /me/profile — read own profile (or 404 if not yet created)
      .get(
        '/',
        async ({ user: authUser, set }) => {
          const u = await userService.findByUid(authUser!.sub);
          const id = bareId(String((u as any).id));
          const profile = await profileService.findByUser(id);
          if (!profile) {
            set.status = 404;
            return { error: 'Profile not yet created', code: 'PROFILE_NOT_FOUND' };
          }
          return profile;
        },
        {
          detail: { summary: 'Read the requesting user’s profile', security: [{ bearerAuth: [] }] },
        },
      )

      // PUT /me/profile — upsert own profile
      .put(
        '/',
        async ({ user: authUser, body }) => {
          const u = await userService.findByUid(authUser!.sub);
          const id = bareId(String((u as any).id));
          return profileService.upsertForUser(id, body);
        },
        {
          body: MyProfileSchema,
          detail: { summary: 'Upsert the requesting user’s profile', security: [{ bearerAuth: [] }] },
        },
      ),
  );

function bareId(rawId: string): string {
  return rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;
}
