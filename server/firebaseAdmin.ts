import { Request, Response, NextFunction } from 'express';
import { initializeApp, getApps, getApp, applicationDefault, App } from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import { getAppCheck } from 'firebase-admin/app-check';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { serverConfig } from './config';
import { isActiveAdminDocData, isVerifiedOwnerOrClaimAdmin } from './monetizationHelpers';
import { isPermissionDeniedErr, sanitizeLogError } from './securityHelpers';

let adminApp: App;

if (getApps().length === 0) {
  adminApp = initializeApp({
    credential: applicationDefault(),
    projectId: serverConfig.firebaseProjectId || serverConfig.gcpProjectId,
    storageBucket: serverConfig.gcsBucketName,
  });
} else {
  adminApp = getApp();
}

export const adminAuth = getAuth(adminApp);
export const adminAppCheck = getAppCheck(adminApp);
export const adminDb: Firestore =
  serverConfig.firestoreDatabaseId && serverConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(adminApp, serverConfig.firestoreDatabaseId)
    : getFirestore(adminApp);

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
  appCheckVerified?: boolean;
}

export interface FirebaseTokenVerificationOptions {
  checkRevoked?: boolean;
  verifyIdTokenFn?: (token: string, checkRevoked?: boolean) => Promise<DecodedIdToken>;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req?.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    return token || null;
  }
  return null;
}

/**
 * Verifies a Firebase ID token.
 * Note on checkRevoked: calling adminAuth.verifyIdToken(token, true) queries the Firebase Auth
 * backend and requires `roles/firebaseauth.viewer` IAM on the runtime service account. When
 * `FIREBASE_CHECK_REVOKED_TOKENS` is not explicitly enabled (default false), signature + expiry
 * verification runs locally without Auth backend IAM calls (leaving up to the ~1h JWT expiry window
 * after revocation until roles/firebaseauth.viewer is provisioned).
 */
export async function verifyFirebaseToken(
  token: string,
  options: FirebaseTokenVerificationOptions = {}
): Promise<DecodedIdToken> {
  const checkRevoked = options.checkRevoked ?? serverConfig.checkRevokedTokens;
  const verifier =
    options.verifyIdTokenFn ??
    ((idToken: string, revokeCheck?: boolean) => adminAuth.verifyIdToken(idToken, revokeCheck));
  return verifier(token, checkRevoked);
}

export function classifyFirebaseAuthError(err: unknown): {
  statusCode: number;
  code: string;
  error: string;
} {
  const code = String((err as any)?.code || '').trim().toLowerCase();
  const message = String((err as any)?.message || '').trim().toLowerCase();

  if (code === 'auth/id-token-revoked' || message.includes('id token has been revoked')) {
    return {
      statusCode: 401,
      code: 'AUTH_TOKEN_REVOKED',
      error: 'Unauthorized: Firebase session has been revoked. Please sign in again.',
    };
  }
  if (
    code === 'auth/user-disabled' ||
    message.includes('user record is disabled') ||
    message.includes('user-disabled')
  ) {
    return {
      statusCode: 403,
      code: 'AUTH_USER_DISABLED',
      error: 'Forbidden: This user account has been disabled.',
    };
  }
  if (code === 'auth/id-token-expired' || message.includes('id token has expired')) {
    return {
      statusCode: 401,
      code: 'AUTH_TOKEN_EXPIRED',
      error: 'Unauthorized: Firebase authentication token has expired. Please refresh your session.',
    };
  }
  if (
    isPermissionDeniedErr(err) ||
    code === 'auth/insufficient-permission' ||
    message.includes('insufficient permission') ||
    message.includes('firebaseauth.users.get')
  ) {
    return {
      statusCode: 503,
      code: 'AUTH_VERIFICATION_UNAVAILABLE',
      error:
        'Authentication revocation check failed due to missing backend Firebase Auth IAM permissions.',
    };
  }

  return {
    statusCode: 401,
    code: 'AUTH_INVALID_TOKEN',
    error: 'Unauthorized: Invalid or expired Firebase authentication token.',
  };
}

/**
 * Firebase App Check verification middleware.
 * - 'off': skips App Check verification
 * - 'audit' (default): verifies X-Firebase-AppCheck whenever provided (rejects invalid/forged tokens), allows requests without a token when client App Check is not configured
 * - 'strict': requires a valid X-Firebase-AppCheck token on every protected call
 */
export async function verifyFirebaseAppCheck(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (serverConfig.appCheckEnforcement === 'off') {
    req.appCheckVerified = false;
    next();
    return;
  }

  const rawHeader = req.headers['x-firebase-appcheck'];
  const appCheckToken = typeof rawHeader === 'string' ? rawHeader.trim() : '';

  if (!appCheckToken) {
    if (serverConfig.appCheckEnforcement === 'strict') {
      res.status(401).json({
        error: 'Firebase App Check token required.',
        code: 'APP_CHECK_MISSING',
      });
      return;
    }
    req.appCheckVerified = false;
    next();
    return;
  }

  try {
    await adminAppCheck.verifyToken(appCheckToken);
    req.appCheckVerified = true;
    next();
  } catch (err: unknown) {
    console.warn('[App Check Verification Warning]:', sanitizeLogError(err));
    res.status(401).json({
      error: 'Unauthorized: Invalid or expired Firebase App Check token.',
      code: 'APP_CHECK_INVALID',
    });
  }
}

export interface FirestoreAdminHealth {
  firebaseProjectId: string;
  databaseId: string;
  accessible: boolean;
  mode: 'admin-sdk' | 'rest-fallback';
  error?: string;
  errorCode?: string | number;
  remediation?: string;
}

export async function checkFirestoreAdminHealth(): Promise<FirestoreAdminHealth> {
  try {
    await adminDb.collection('videos').limit(1).get();
    return {
      firebaseProjectId: serverConfig.firebaseProjectId,
      databaseId: serverConfig.firestoreDatabaseId,
      accessible: true,
      mode: 'admin-sdk',
    };
  } catch (err: any) {
    const message = err?.message || 'Firestore Admin SDK query failed.';
    const isPermDenied =
      err?.code === 7 ||
      String(message).includes('PERMISSION_DENIED') ||
      String(err?.details || '').includes('Missing or insufficient permissions');

    return {
      firebaseProjectId: serverConfig.firebaseProjectId,
      databaseId: serverConfig.firestoreDatabaseId,
      accessible: false,
      mode: 'rest-fallback',
      error: message,
      errorCode: err?.code,
      remediation: isPermDenied
        ? `Grant Cloud Datastore User (roles/datastore.user) on project "${serverConfig.firebaseProjectId}" to the Cloud Run runtime service account, or deploy Cloud Run inside "${serverConfig.firebaseProjectId}". Public/authenticated playback falls back to Firestore REST under firestore.rules.`
        : undefined,
    };
  }
}

export function createRequireFirebaseAuthMiddleware(
  options: FirebaseTokenVerificationOptions = {}
) {
  return async function requireFirebaseAuthMiddleware(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Authentication required. Missing Firebase ID Bearer token.',
        code: 'AUTH_MISSING_TOKEN',
      });
      return;
    }

    try {
      const decoded = await verifyFirebaseToken(token, options);
      req.user = decoded;
      next();
    } catch (err: unknown) {
      const classified = classifyFirebaseAuthError(err);
      if (classified.statusCode >= 500) {
        console.error('[Firebase Auth Verification Error]:', sanitizeLogError(err));
      }
      res.status(classified.statusCode).json({
        error: classified.error,
        code: classified.code,
      });
    }
  };
}

/**
 * Strict Firebase Authentication middleware for protected API endpoints
 * (upload authorization, transcode job submission, private media access).
 */
export const requireFirebaseAuth = createRequireFirebaseAuthMiddleware();

/**
 * Optional Firebase Authentication middleware for endpoints that support
 * both public/unlisted content and authenticated private access.
 */
export async function optionalFirebaseAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    req.user = await verifyFirebaseToken(token);
  } catch {
    // Ignore invalid/revoked/disabled optional token; route handler decides whether auth is required
  }
  next();
}

function parseFirestoreRestDocFields(fields: Record<string, any> | undefined): Record<string, any> {
  const out: Record<string, any> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [key, val] of Object.entries(fields)) {
    if (!val || typeof val !== 'object') continue;
    if ('booleanValue' in val) out[key] = Boolean(val.booleanValue);
    else if ('stringValue' in val) out[key] = val.stringValue;
    else if ('integerValue' in val) out[key] = Number(val.integerValue);
    else if ('doubleValue' in val) out[key] = Number(val.doubleValue);
    else if ('nullValue' in val) out[key] = null;
  }
  return out;
}

export async function checkActiveAdminsDoc(
  uid: string,
  bearerToken?: string | null,
  deps?: {
    getAdminDocFn?: (
      uid: string
    ) => Promise<{ exists: boolean; data?: () => Record<string, any> | undefined }>;
    fetchAdminRestDocFn?: (
      uid: string,
      token: string
    ) => Promise<Record<string, any> | null>;
  }
): Promise<boolean> {
  if (!uid) return false;
  try {
    const snap = deps?.getAdminDocFn
      ? await deps.getAdminDocFn(uid)
      : await adminDb.collection('admins').doc(uid).get();
    if (!snap.exists) return false;
    return isActiveAdminDocData(snap.data?.());
  } catch (err: any) {
    if (!isPermissionDeniedErr(err) || !bearerToken || !serverConfig.firebaseProjectId) {
      return false;
    }
    try {
      if (deps?.fetchAdminRestDocFn) {
        const docData = await deps.fetchAdminRestDocFn(uid, bearerToken);
        return docData !== null && isActiveAdminDocData(docData);
      }
      const dbId = serverConfig.firestoreDatabaseId || '(default)';
      const keyQ = serverConfig.firebaseApiKey
        ? `?key=${encodeURIComponent(serverConfig.firebaseApiKey)}`
        : '';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        serverConfig.firebaseProjectId
      )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(uid)}${keyQ}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${bearerToken}` },
      });
      if (!res.ok) return false;
      const json = await res.json();
      return isActiveAdminDocData(parseFirestoreRestDocFields(json?.fields));
    } catch {
      return false;
    }
  }
}

export async function resolveVerifiedAdminEligibility(
  user: Partial<DecodedIdToken> | undefined,
  bearerToken?: string | null,
  deps?: {
    isAdminsCollectionMemberFn?: (uid: string) => Promise<boolean>;
  }
): Promise<{ isAdmin: boolean; reason: 'custom_claim' | 'owner_email' | 'admins_doc' | 'none' }> {
  if (!user?.uid) {
    return { isAdmin: false, reason: 'none' };
  }

  let isAdminsCollectionMember = false;
  if (user.admin !== true) {
    isAdminsCollectionMember = deps?.isAdminsCollectionMemberFn
      ? await deps.isAdminsCollectionMemberFn(user.uid).catch(() => false)
      : await checkActiveAdminsDoc(user.uid, bearerToken);
  }

  return isVerifiedOwnerOrClaimAdmin({
    uid: user.uid,
    email: user.email,
    emailVerified: user.email_verified,
    signInProvider: user.firebase?.sign_in_provider ?? null,
    customClaimAdmin: user.admin,
    isAdminsCollectionMember,
  });
}
