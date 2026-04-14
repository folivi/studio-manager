import admin from 'firebase-admin';
import { env } from './env';
import type { AuthUser } from '../shared/types';

// ─── Firebase ─────────────────────────────────────────────────────────────────

let _firebaseApp: admin.app.App | null = null;

/**
 * Initialize Firebase Admin SDK.
 * Safe to call multiple times — skips if already initialized.
 * Call once at startup (no-op if FIREBASE_PROJECT_ID is not set).
 */
export async function initFirebase(): Promise<void> {
  if (_firebaseApp) return;
  if (!env.FIREBASE_PROJECT_ID) {
    console.log('ℹ️  Firebase not configured (FIREBASE_PROJECT_ID not set) — requireFirebaseAuth will be unavailable');
    return;
  }
  const privateKey = Buffer.from(env.FIREBASE_PRIVATE_KEY, 'base64').toString('utf-8');
  _firebaseApp = admin.initializeApp({
    credential: admin.credential.cert({
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey,
    }),
  });
  console.log('✅ Firebase Admin SDK initialized');
}

/**
 * Verify a Firebase ID token.
 * Returns an AuthUser with sub=uid, username=email, authProvider='firebase'.
 */
export async function verifyFirebaseToken(idToken: string): Promise<AuthUser> {
  if (!_firebaseApp) {
    throw new Error('Firebase not initialized — call initFirebase() first');
  }
  const decoded = await admin.auth(_firebaseApp).verifyIdToken(idToken);
  return {
    sub: decoded.uid,
    username: decoded.email ?? decoded.uid,
    email: decoded.email,
    emailVerified: decoded.email_verified,
    authProvider: 'firebase',
  };
}

/** Returns the Firebase Admin Auth instance. Throws if Firebase isn't initialized. */
export function getFirebaseAuth(): admin.auth.Auth {
  if (!_firebaseApp) {
    throw new Error('Firebase not initialized — call initFirebase() first');
  }
  return admin.auth(_firebaseApp);
}
