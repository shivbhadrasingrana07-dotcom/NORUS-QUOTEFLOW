import { getApps, initializeApp } from 'firebase-admin/app';
import { type DecodedIdToken, getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { normalizeOptionalEnvValue } from './security.ts';

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

export const adminAuth = getAuth();

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  name?: string;
  email_verified?: boolean;
  aud?: string;
  iss?: string;
}

export type FirebaseTokenVerifier = (idToken: string) => Promise<VerifiedFirebaseUser>;

export function resolveFirebaseCheckRevoked(
  env: Record<string, string | undefined> = process.env
): boolean {
  const nodeEnv = normalizeOptionalEnvValue(env.NODE_ENV).toLowerCase() || 'development';
  const raw = normalizeOptionalEnvValue(env.FIREBASE_CHECK_REVOKED).toLowerCase();

  if (nodeEnv === 'production') {
    if (raw === '' || raw === 'true' || raw === '1' || raw === 'yes') {
      return true;
    }
    if (raw === 'false' || raw === '0' || raw === 'no') {
      throw new Error(
        'Configuration error: FIREBASE_CHECK_REVOKED cannot be disabled in production. Unset it or set FIREBASE_CHECK_REVOKED="true" with an authorized Firebase service account.'
      );
    }
    throw new Error(
      'Configuration error: Invalid FIREBASE_CHECK_REVOKED value in production. Leave unset or set "true".'
    );
  }

  if (raw === '' || raw === 'false' || raw === '0' || raw === 'no') {
    return false;
  }
  if (raw === 'true' || raw === '1' || raw === 'yes') {
    return true;
  }
  throw new Error(
    'Configuration error: Invalid FIREBASE_CHECK_REVOKED value. Set "true", "false", or leave unset.'
  );
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  // In production, revocation checking is enabled by default (requires an authorized service
  // account for Identity Toolkit token-revocation lookups) and never falls back to unchecked.
  // In non-production dev/test containers, unset defaults to false to match ADC constraints.
  const checkRevoked = resolveFirebaseCheckRevoked();
  const decoded = await adminAuth.verifyIdToken(idToken, checkRevoked);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (decoded.aud !== firebaseConfig.projectId) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (decoded.iss !== expectedIssuer) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  return decoded;
}
