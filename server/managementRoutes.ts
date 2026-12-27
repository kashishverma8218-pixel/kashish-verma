import crypto from 'crypto';
import express, { NextFunction, Response } from 'express';
import { serverConfig } from './config';
import {
  adminAuth,
  adminDb,
  AuthenticatedRequest,
  extractBearerToken,
  requireFirebaseAuth,
  resolveVerifiedAdminEligibility,
  verifyFirebaseAppCheck,
} from './firebaseAdmin';
import {
  calculateRevenueSplitCents,
  computeCreatorMonetizationSummary,
  computePlatformAdminMonetizationOverview,
  isValidWithdrawalStatusTransition,
  isVerifiedOwnerOrClaimAdmin,
  maskPayoutAccount,
  MIN_WITHDRAWAL_USD,
  PayoutMethodType,
  validatePayoutProfileInput,
  validateWithdrawalRequestInput,
  WithdrawalStatus,
} from './monetizationHelpers';
// Keep compile-time reference when admin check helpers are shared
void isVerifiedOwnerOrClaimAdmin;
import {
  createCreatorWithdrawalTransaction,
  creditCreatorEarningsLedger,
  FirestoreDbLike,
  updateWithdrawalStatusTransaction,
} from './monetizationService';
import { isPermissionDeniedErr, isValidResourceId, sanitizeLogError } from './securityHelpers';
import { deleteOwnedMediaStorageAssets, deleteUserAccountStorageAssets } from './storageService';
import { lookupMediaRecord } from './playbackService';

// Keep compile-time reference to helpers verified by unit/static checks
void calculateRevenueSplitCents;
void isValidWithdrawalStatusTransition;
void validateWithdrawalRequestInput;

function getMonetizationDb(): FirestoreDbLike {
  return {
    collection: (name: string) => adminDb.collection(name) as any,
    runTransaction: <T>(fn: (tx: any) => Promise<T>) => adminDb.runTransaction(fn as any),
  };
}

export interface AdminAuthenticatedRequest extends AuthenticatedRequest {
  adminReason?: 'custom_claim' | 'owner_email' | 'admins_doc';
}

function getFirestoreRestBase(): string {
  const dbId = serverConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    serverConfig.firebaseProjectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;
}

function getApiKeyQuery(): string {
  return serverConfig.firebaseApiKey ? `key=${encodeURIComponent(serverConfig.firebaseApiKey)}` : '';
}

function fromFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) {
    const ms = Date.parse(val.timestampValue);
    return Number.isFinite(ms) ? ms : val.timestampValue;
  }
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(fromFirestoreRestValue)
      : [];
  }
  if ('mapValue' in val) {
    const out: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function fromFirestoreRestDocument(docObj: any): Record<string, any> {
  const out: Record<string, any> = {};
  if (typeof docObj?.name === 'string') {
    const parts = docObj.name.split('/');
    out.id = parts[parts.length - 1];
  }
  const fields = docObj?.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreRestValue(v);
  }
  return out;
}

function toFirestoreRestValue(val: unknown): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreRestValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreRestValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreRestFields(obj: Record<string, unknown>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreRestValue(v);
    }
  }
  return fields;
}

async function listCollectionWithFallback(
  collectionName: string,
  bearerToken: string | null,
  pageSize: number = 100
): Promise<Array<Record<string, any>>> {
  try {
    const snap = await adminDb.collection(collectionName).limit(pageSize).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err: any) {
    if (!isPermissionDeniedErr(err) || !bearerToken || !serverConfig.firebaseProjectId) {
      throw err;
    }
    const keyQ = getApiKeyQuery();
    const url = `${getFirestoreRestBase()}/${encodeURIComponent(collectionName)}?pageSize=${pageSize}${
      keyQ ? `&${keyQ}` : ''
    }`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const e: any = new Error(txt || `Firestore REST list failed (${res.status}).`);
      e.statusCode = res.status;
      throw e;
    }
    const data = await res.json();
    return Array.isArray(data.documents) ? data.documents.map(fromFirestoreRestDocument) : [];
  }
}

async function getDocWithFallback(
  collectionName: string,
  docId: string,
  bearerToken: string | null
): Promise<Record<string, any> | null> {
  try {
    const snap = await adminDb.collection(collectionName).doc(docId).get();
    if (!snap.exists) return null;
    return { id: snap.id, ...snap.data() };
  } catch (err: any) {
    if (!isPermissionDeniedErr(err) || !bearerToken || !serverConfig.firebaseProjectId) {
      throw err;
    }
    const keyQ = getApiKeyQuery();
    const url = `${getFirestoreRestBase()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(
      docId
    )}${keyQ ? `?${keyQ}` : ''}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const e: any = new Error(txt || `Firestore REST get failed (${res.status}).`);
      e.statusCode = res.status;
      throw e;
    }
    const docJson = await res.json();
    return fromFirestoreRestDocument(docJson);
  }
}

async function patchDocWithFallback(
  collectionName: string,
  docId: string,
  updates: Record<string, unknown>,
  bearerToken: string | null
): Promise<void> {
  try {
    await adminDb.collection(collectionName).doc(docId).set(updates, { merge: true });
  } catch (err: any) {
    if (!isPermissionDeniedErr(err) || !bearerToken || !serverConfig.firebaseProjectId) {
      throw err;
    }
    const fieldKeys = Object.keys(updates).filter((k) => updates[k] !== undefined);
    if (fieldKeys.length === 0) return;
    const maskParams = fieldKeys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    const keyQ = getApiKeyQuery();
    const url = `${getFirestoreRestBase()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(
      docId
    )}?${maskParams}${keyQ ? `&${keyQ}` : ''}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({ fields: toFirestoreRestFields(updates) }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const e: any = new Error(txt || `Firestore REST patch failed (${res.status}).`);
      e.statusCode = res.status;
      throw e;
    }
  }
}

async function deleteDocWithFallback(
  collectionName: string,
  docId: string,
  bearerToken: string | null
): Promise<void> {
  try {
    await adminDb.collection(collectionName).doc(docId).delete();
  } catch (err: any) {
    if (!isPermissionDeniedErr(err) || !bearerToken || !serverConfig.firebaseProjectId) {
      throw err;
    }
    const keyQ = getApiKeyQuery();
    const url = `${getFirestoreRestBase()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(
      docId
    )}${keyQ ? `?${keyQ}` : ''}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (res.status === 404) return;
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const e: any = new Error(txt || `Firestore REST delete failed (${res.status}).`);
      e.statusCode = res.status;
      throw e;
    }
  }
}

export function createRequireAdminAuth(deps?: {
  isAdminsCollectionMemberFn?: (uid: string) => Promise<boolean>;
}) {
  return async function requireAdminAuthMiddleware(
    req: AdminAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const user = req.user;
    if (!user?.uid) {
      res.status(401).json({
        error: 'Authentication required for admin access.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    const eligibility = await resolveVerifiedAdminEligibility(
      user,
      extractBearerToken(req),
      deps
    );

    if (!eligibility.isAdmin || eligibility.reason === 'none') {
      res.status(403).json({
        error: 'Forbidden: Owner or administrator privileges are required.',
        code: 'ADMIN_FORBIDDEN',
      });
      return;
    }

    req.adminReason = eligibility.reason;
    next();
  };
}

export const requireAdminAuth = createRequireAdminAuth();

export const USER_OWNED_DELETION_COLLECTIONS: ReadonlyArray<[string, string]> = [
  ['playlists', 'userId'],
  ['watchHistory', 'userId'],
  ['watchLater', 'userId'],
  ['savedReels', 'userId'],
  ['bookmarks', 'userId'],
  ['notifications', 'userId'],
  ['subscriptions', 'userId'],
  ['followers', 'followerId'],
  ['followers', 'creatorId'],
  ['comments', 'userId'],
  ['likes', 'userId'],
  ['searchHistory', 'userId'],
  ['viewLogs', 'uid'],
  ['analytics', 'userId'],
  ['videos', 'ownerId'],
  ['reels', 'ownerId'],
];

export interface AccountDeletionDbLike {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean; data?: () => any }>;
      delete(): Promise<any>;
    };
    where(field: string, op: '==', value: string): {
      limit(n: number): {
        get(): Promise<{
          empty: boolean;
          size: number;
          docs: Array<{ id?: string; ref: any }>;
        }>;
      };
    };
  };
  batch(): {
    delete(ref: any): void;
    commit(): Promise<any>;
  };
}

export interface AccountDeletionTargetFailure {
  target: string;
  code: string;
  permissionDenied: boolean;
}

export interface AccountDeletionDependencies {
  db?: AccountDeletionDbLike;
  allowRestFallback?: boolean;
  deleteSingleDocFn?: (
    collectionName: string,
    docId: string,
    bearerToken: string | null
  ) => Promise<void>;
  verifyDocAbsentFn?: (
    collectionName: string,
    docId: string,
    bearerToken: string | null
  ) => Promise<boolean>;
  deleteStorageAssetsFn?: (
    uid: string
  ) => Promise<{ bucketAvailable: boolean; deletedObjects?: number; error?: string }>;
  deleteAuthUserFn?: (uid: string) => Promise<void>;
}

export interface AccountDeletionOutcome {
  statusCode: number;
  body: {
    success: boolean;
    code?: string;
    error?: string;
    deletedFirestore: boolean;
    partialFirestoreDeletion: boolean;
    deletedFirestoreTargets: string[];
    failedFirestoreTargets: AccountDeletionTargetFailure[];
    deletedDocsCount: number;
    deletedStorage: boolean;
    storageCleanupError?: boolean;
    deletedAuth: boolean;
    requiresClientAuthDelete: boolean;
  };
}

function classifyFirestoreDeleteErrorCode(err: unknown): string {
  if (isPermissionDeniedErr(err)) return 'PERMISSION_DENIED';
  const rawCode = String((err as any)?.code || '').trim();
  if (rawCode === 'DELETION_VERIFICATION_FAILED') return 'DELETION_VERIFICATION_FAILED';
  if (rawCode) return rawCode.toUpperCase().slice(0, 48);
  return 'DELETE_FAILED';
}

async function deleteCollectionViaFirestoreRest(
  collectionName: string,
  field: string,
  uid: string,
  bearerToken: string
): Promise<number> {
  if (!serverConfig.firebaseProjectId) {
    throw Object.assign(new Error('Firebase project ID unavailable for REST fallback.'), {
      code: 'PERMISSION_DENIED',
    });
  }
  const keyQ = getApiKeyQuery();
  const queryUrl = `${getFirestoreRestBase()}:runQuery${keyQ ? `?${keyQ}` : ''}`;
  let deletedCount = 0;

  for (let batchIdx = 0; batchIdx < 250; batchIdx += 1) {
    const queryRes = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath: field },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
          limit: 200,
        },
      }),
    });

    if (!queryRes.ok) {
      const e: any = new Error(`Firestore REST query failed (${queryRes.status}).`);
      e.statusCode = queryRes.status;
      if (queryRes.status === 401 || queryRes.status === 403) {
        e.code = 7;
      }
      throw e;
    }

    const rows = (await queryRes.json()) as Array<{ document?: { name?: string } }>;
    const docNames = rows
      .map((r) => r?.document?.name)
      .filter((name): name is string => typeof name === 'string' && name.length > 0);

    if (docNames.length === 0) break;

    for (const fullDocName of docNames) {
      const docUrl = `https://firestore.googleapis.com/v1/${fullDocName}${keyQ ? `?${keyQ}` : ''}`;
      const delRes = await fetch(docUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${bearerToken}` },
      });
      if (delRes.status !== 404 && !delRes.ok) {
        const e: any = new Error(`Firestore REST document delete failed (${delRes.status}).`);
        e.statusCode = delRes.status;
        if (delRes.status === 401 || delRes.status === 403) {
          e.code = 7;
        }
        throw e;
      }
      deletedCount += 1;
    }

    if (docNames.length < 200) break;
  }

  if (deletedCount > 0) {
    const verifyRes = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath: field },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
          limit: 1,
        },
      }),
    });
    if (!verifyRes.ok) {
      const e: any = new Error(`Firestore REST verification query failed (${verifyRes.status}).`);
      e.statusCode = verifyRes.status;
      if (verifyRes.status === 401 || verifyRes.status === 403) {
        e.code = 7;
      }
      throw e;
    }
    const remainingRows = (await verifyRes.json()) as Array<{ document?: { name?: string } }>;
    if (remainingRows.some((r) => Boolean(r?.document?.name))) {
      throw Object.assign(
        new Error(`Verification failed: remaining documents in ${collectionName}.`),
        { code: 'DELETION_VERIFICATION_FAILED' }
      );
    }
  }

  return deletedCount;
}

export async function deleteCollectionForUser(
  collectionName: string,
  field: string,
  uid: string,
  options?: {
    db?: AccountDeletionDbLike;
    bearerToken?: string | null;
    allowRestFallback?: boolean;
  }
): Promise<number> {
  const db = options?.db ?? (adminDb as unknown as AccountDeletionDbLike);
  const bearerToken = options?.bearerToken ?? null;
  const allowRestFallback = options?.allowRestFallback ?? options?.db === undefined;
  let deletedCount = 0;

  try {
    let batchIterations = 0;
    const maxBatchIterations = 250;

    while (batchIterations < maxBatchIterations) {
      const snap = await db
        .collection(collectionName)
        .where(field, '==', uid)
        .limit(200)
        .get();
      if (snap.empty) break;

      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deletedCount += snap.size;
      batchIterations += 1;

      if (snap.size < 200) break;
    }

    const verifySnap = await db
      .collection(collectionName)
      .where(field, '==', uid)
      .limit(1)
      .get();
    if (!verifySnap.empty) {
      throw Object.assign(
        new Error(`Deletion verification failed for ${collectionName} (${field}).`),
        { code: 'DELETION_VERIFICATION_FAILED' }
      );
    }

    return deletedCount;
  } catch (err: any) {
    if (isPermissionDeniedErr(err) && allowRestFallback && bearerToken) {
      return deleteCollectionViaFirestoreRest(collectionName, field, uid, bearerToken);
    }
    throw err;
  }
}

export async function executeUserAccountDeletion(
  params: { uid: string; bearerToken?: string | null },
  deps: AccountDeletionDependencies = {}
): Promise<AccountDeletionOutcome> {
  const { uid, bearerToken = null } = params;
  const db = deps.db ?? (adminDb as unknown as AccountDeletionDbLike);
  const allowRestFallback = deps.allowRestFallback ?? deps.db === undefined;

  const deleteSingleDocFn =
    deps.deleteSingleDocFn ??
    (async (col: string, docId: string, token: string | null) => {
      if (deps.db) {
        await deps.db.collection(col).doc(docId).delete();
        return;
      }
      if (col === 'payoutProfiles') {
        await deleteDocWithFallback('payoutProfiles', docId, token);
        return;
      }
      await deleteDocWithFallback(col, docId, token);
    });

  const verifyDocAbsentFn =
    deps.verifyDocAbsentFn ??
    (async (col: string, docId: string, token: string | null) => {
      if (deps.db) {
        const snap = await deps.db.collection(col).doc(docId).get();
        return !snap.exists;
      }
      const existing = await getDocWithFallback(col, docId, token);
      return existing === null;
    });

  const deletedFirestoreTargets: string[] = [];
  const failedFirestoreTargets: AccountDeletionTargetFailure[] = [];
  let deletedDocsCount = 0;

  const coreDocTargets: Array<{ key: string; col: string; docId: string }> = [
    { key: 'users', col: 'users', docId: uid },
    { key: 'channels', col: 'channels', docId: `channel-${uid}` },
    { key: 'payoutProfiles', col: 'payoutProfiles', docId: uid },
  ];

  for (const item of coreDocTargets) {
    try {
      await deleteSingleDocFn(item.col, item.docId, bearerToken);
      const absent = await verifyDocAbsentFn(item.col, item.docId, bearerToken);
      if (!absent) {
        throw Object.assign(new Error(`Verification failed for ${item.key}.`), {
          code: 'DELETION_VERIFICATION_FAILED',
        });
      }
      deletedFirestoreTargets.push(item.key);
      deletedDocsCount += 1;
    } catch (err: any) {
      console.warn(
        `[Account Delete Firestore Warning] target=${item.key}:`,
        sanitizeLogError(err)
      );
      failedFirestoreTargets.push({
        target: item.key,
        code: classifyFirestoreDeleteErrorCode(err),
        permissionDenied: isPermissionDeniedErr(err),
      });
    }
  }

  for (const [col, field] of USER_OWNED_DELETION_COLLECTIONS) {
    const targetKey = `${col}:${field}`;
    try {
      const removed = await deleteCollectionForUser(col, field, uid, {
        db,
        bearerToken,
        allowRestFallback,
      });
      deletedFirestoreTargets.push(targetKey);
      deletedDocsCount += removed;
    } catch (err: any) {
      console.warn(
        `[Account Delete Firestore Warning] target=${targetKey}:`,
        sanitizeLogError(err)
      );
      failedFirestoreTargets.push({
        target: targetKey,
        code: classifyFirestoreDeleteErrorCode(err),
        permissionDenied: isPermissionDeniedErr(err),
      });
    }
  }

  const totalTargets = coreDocTargets.length + USER_OWNED_DELETION_COLLECTIONS.length;
  const deletedFirestore =
    failedFirestoreTargets.length === 0 && deletedFirestoreTargets.length === totalTargets;
  const partialFirestoreDeletion =
    failedFirestoreTargets.length > 0 && deletedFirestoreTargets.length > 0;

  let deletedStorage = false;
  let storageCleanupError = false;
  try {
    const storageRes = deps.deleteStorageAssetsFn
      ? await deps.deleteStorageAssetsFn(uid)
      : await deleteUserAccountStorageAssets(uid);
    deletedStorage = Boolean(storageRes.bucketAvailable);
  } catch (err: any) {
    storageCleanupError = true;
    console.warn('[Account Delete Storage Warning]:', sanitizeLogError(err));
  }

  if (!deletedFirestore) {
    const allPermDenied =
      failedFirestoreTargets.length > 0 &&
      failedFirestoreTargets.every((item) => item.permissionDenied);
    const hasPermDenied = failedFirestoreTargets.some((item) => item.permissionDenied);

    const statusCode =
      allPermDenied || (hasPermDenied && deletedFirestoreTargets.length === 0) ? 503 : 500;
    const code = partialFirestoreDeletion
      ? 'ACCOUNT_DELETE_PARTIAL_FAILURE'
      : hasPermDenied
      ? 'ACCOUNT_DELETE_PERMISSION_DENIED'
      : 'ACCOUNT_DELETE_FAILED';
    const error = partialFirestoreDeletion
      ? 'Account data deletion was only partially completed. Your sign-in session remains active so you can safely retry removing the remaining data.'
      : hasPermDenied
      ? 'Account deletion could not complete because backend Firestore permissions are missing for one or more protected collections.'
      : 'Could not delete account data from Firestore. Please retry.';

    return {
      statusCode,
      body: {
        success: false,
        code,
        error,
        deletedFirestore: false,
        partialFirestoreDeletion,
        deletedFirestoreTargets,
        failedFirestoreTargets,
        deletedDocsCount,
        deletedStorage,
        ...(storageCleanupError ? { storageCleanupError: true } : {}),
        deletedAuth: false,
        requiresClientAuthDelete: false,
      },
    };
  }

  let deletedAuth = false;
  try {
    if (deps.deleteAuthUserFn) {
      await deps.deleteAuthUserFn(uid);
    } else {
      await adminAuth.deleteUser(uid);
    }
    deletedAuth = true;
  } catch (err: any) {
    const errCode = String(err?.code || '').toLowerCase();
    if (errCode === 'auth/user-not-found') {
      deletedAuth = true;
    } else {
      console.warn('[Account Delete Auth Warning]:', sanitizeLogError(err));
    }
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      deletedFirestore: true,
      partialFirestoreDeletion: false,
      deletedFirestoreTargets,
      failedFirestoreTargets: [],
      deletedDocsCount,
      deletedStorage,
      ...(storageCleanupError ? { storageCleanupError: true } : {}),
      deletedAuth,
      requiresClientAuthDelete: !deletedAuth,
    },
  };
}

export function createManagementRouter(): express.Router {
  const router = express.Router();

  // =========================================================================
  // 1. CREATOR MONETIZATION & PAYOUT API (/api/monetization/*)
  // =========================================================================

  router.get(
    '/monetization/summary',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      const bearer = extractBearerToken(req);
      if (!uid) {
        return res.status(401).json({ error: 'Authentication required.' });
      }

      try {
        const userDoc = await getDocWithFallback('users', uid, bearer).catch(() => null);
        let payoutProfile = userDoc?.payoutProfile || null;
        let ledgerEntries: any[] = [];
        let withdrawalRequests: any[] = [];
        const mediaTitlesById: Record<string, { title?: string; mediaType?: 'video' | 'reel' }> = {};
        let ledgerStorageAvailable = true;
        let ledgerStorageNote: string | null = null;

        try {
          const payoutDoc = await adminDb.collection('payoutProfiles').doc(uid).get();
          if (payoutDoc.exists) {
            payoutProfile = payoutDoc.data();
          }
        } catch (err: any) {
          if (isPermissionDeniedErr(err)) {
            ledgerStorageNote =
              'Dedicated payout/ledger collections require Firestore Admin SDK IAM or approved firestore.rules deployment.';
          }
        }

        if (payoutProfile && payoutProfile.account) {
          payoutProfile = {
            ...payoutProfile,
            accountMasked: maskPayoutAccount(payoutProfile.method, payoutProfile.account),
          };
        }

        try {
          const ledgerSnap = await adminDb
            .collection('revenueLedger')
            .where('creatorUid', '==', uid)
            .limit(1000)
            .get();
          ledgerEntries = ledgerSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
        } catch (err: any) {
          ledgerStorageAvailable = false;
          if (!ledgerStorageNote && isPermissionDeniedErr(err)) {
            ledgerStorageNote =
              'Verified revenue ledger storage requires Firestore Admin IAM (roles/datastore.user) or approved firestore.rules.';
          }
        }

        try {
          const wSnap = await adminDb
            .collection('withdrawalRequests')
            .where('creatorUid', '==', uid)
            .limit(500)
            .get();
          withdrawalRequests = wSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
        } catch {
          // Handled via ledgerStorageAvailable
        }

        try {
          const [vidSnap, reelSnap] = await Promise.all([
            adminDb.collection('videos').where('ownerId', '==', uid).limit(200).get(),
            adminDb.collection('reels').where('ownerId', '==', uid).limit(200).get(),
          ]);
          for (const d of vidSnap.docs) {
            mediaTitlesById[d.id] = { title: d.data()?.title || d.id, mediaType: 'video' };
          }
          for (const d of reelSnap.docs) {
            mediaTitlesById[d.id] = { title: d.data()?.title || d.id, mediaType: 'reel' };
          }
        } catch {
          // Media title lookup is best-effort
        }

        const computed = computeCreatorMonetizationSummary({
          ledgerEntries,
          withdrawalRequests,
          mediaTitlesById,
        });

        const sanitizedCreatorMediaBreakdown = (computed.mediaBreakdown || []).map((m) => ({
          mediaId: m.mediaId,
          mediaType: m.mediaType,
          title: m.title,
          creatorShareUsd: m.creatorShareUsd,
          netEarningsUsd: m.creatorShareUsd,
          pendingUsd: m.pendingUsd,
          availableUsd: m.availableUsd,
          entriesCount: m.entriesCount,
          lastUpdatedAt: m.lastUpdatedAt,
        }));

        const sanitizedCreatorEntries = ledgerEntries.map((entry: any) => ({
          id: entry.id,
          creatorUid: entry.creatorUid,
          sourceType: entry.sourceType,
          settlementStatus: entry.settlementStatus,
          mediaId: entry.mediaId,
          mediaType: entry.mediaType,
          mediaTitle: entry.mediaTitle,
          creatorShareUsd: Number(entry.creatorShareUsd ?? 0),
          netEarningsUsd: Number(entry.creatorShareUsd ?? 0),
          note: entry.note,
          createdAt: entry.createdAt,
        }));

        return res.json({
          creatorUid: uid,
          minimumWithdrawalUsd: MIN_WITHDRAWAL_USD,
          verifiedLedger: {
            storageAvailable: ledgerStorageAvailable,
            storageNote: ledgerStorageNote,
            creatorNetUsd: computed.creatorNetUsd,
            totalEarningsUsd: computed.totalEarningsUsd,
            pendingLedgerUsd: computed.pendingLedgerUsd,
            pendingWithdrawalsUsd: computed.pendingWithdrawalsUsd,
            pendingEarningsUsd: computed.pendingEarningsUsd,
            approvedAwaitingPayoutUsd: computed.approvedAwaitingPayoutUsd,
            withdrawnOrPendingUsd: computed.withdrawnOrPendingUsd,
            availableBalanceUsd: computed.availableBalanceUsd,
            lifetimePaidUsd: computed.lifetimePaidUsd,
            videoEarningsUsd: computed.videoEarningsUsd,
            reelsEarningsUsd: computed.reelsEarningsUsd,
            mediaBreakdown: sanitizedCreatorMediaBreakdown,
            entries: sanitizedCreatorEntries,
          },
          payoutProfile,
          withdrawalRequests: computed.sanitizedWithdrawals,
        });
      } catch (err: any) {
        console.error('[Monetization Summary Error]:', sanitizeLogError(err));
        return res.status(500).json({
          error: 'Could not load monetization summary.',
          code: 'MONETIZATION_LOAD_ERROR',
        });
      }
    }
  );

  router.post(
    '/monetization/payout-profile',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      const bearer = extractBearerToken(req);
      if (!uid) {
        return res.status(401).json({ error: 'Authentication required.' });
      }

      const { method, account, holderName } = req.body || {};
      const validation = validatePayoutProfileInput(method, account, holderName);
      if (!validation.valid || !validation.normalizedMethod || !validation.normalizedAccount) {
        return res.status(400).json({
          error: validation.error || 'Invalid payout profile input.',
          code: 'INVALID_PAYOUT_PROFILE',
        });
      }

      const profileRecord = {
        creatorUid: uid,
        method: validation.normalizedMethod as PayoutMethodType,
        account: validation.normalizedAccount,
        holderName: validation.normalizedHolderName || '',
        updatedAt: Date.now(),
      };

      try {
        await patchDocWithFallback('users', uid, { payoutProfile: profileRecord }, bearer);
        let dedicatedCollectionSaved = false;
        try {
          await adminDb.collection('payoutProfiles').doc(uid).set(profileRecord, { merge: true });
          dedicatedCollectionSaved = true;
        } catch {
          // Stored safely inside private users/{uid}.payoutProfile
        }

        return res.status(200).json({
          success: true,
          payoutProfile: {
            ...profileRecord,
            accountMasked: maskPayoutAccount(profileRecord.method, profileRecord.account),
          },
          dedicatedCollectionSaved,
        });
      } catch (err: any) {
        console.error('[Payout Profile Save Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to save payout profile.',
          code: 'PAYOUT_PROFILE_SAVE_FAILED',
        });
      }
    }
  );

  router.post(
    '/monetization/withdrawals',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      const bearer = extractBearerToken(req);
      if (!uid) {
        return res.status(401).json({ error: 'Authentication required.' });
      }

      try {
        const userDoc = await getDocWithFallback('users', uid, bearer).catch(() => null);
        const fallbackPayoutProfile = userDoc?.payoutProfile || null;
        const idempotencyKey = req.body?.idempotencyKey ?? req.headers['idempotency-key'];

        const txResult = await createCreatorWithdrawalTransaction(getMonetizationDb(), {
          uid,
          email: req.user?.email || '',
          amountUsd: req.body?.amountUsd,
          idempotencyKey,
          fallbackPayoutProfile,
        });

        return res.status(txResult.replayed ? 200 : 201).json({
          success: true,
          replayed: txResult.replayed,
          withdrawalRequest: txResult.record,
          availableBalanceUsd: txResult.remainingBalanceUsd,
        });
      } catch (err: any) {
        if (err?.statusCode === 400) {
          return res.status(400).json({
            error: err.message || 'Invalid withdrawal request.',
            code: err.code || 'INVALID_WITHDRAWAL',
          });
        }
        if (isPermissionDeniedErr(err)) {
          return res.status(503).json({
            error:
              'Withdrawal ledger requires Firestore Admin IAM permissions or approved firestore.rules deployment before payout requests can be recorded.',
            code: 'WITHDRAWAL_STORAGE_UNAVAILABLE',
          });
        }
        console.error('[Withdrawal Request Error]:', sanitizeLogError(err));
        return res.status(500).json({
          error: 'Could not submit withdrawal request.',
          code: 'WITHDRAWAL_ERROR',
        });
      }
    }
  );

  // =========================================================================
  // 2. SELF-SERVICE ACCOUNT DELETION (/api/account/me)
  // =========================================================================

  router.delete(
    '/account/me',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      const bearer = extractBearerToken(req);
      if (!uid) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
      }

      if (req.body?.confirmDelete !== true) {
        return res.status(400).json({
          error: 'Explicit confirmation is required to delete your account.',
          code: 'CONFIRMATION_REQUIRED',
        });
      }

      const outcome = await executeUserAccountDeletion({ uid, bearerToken: bearer });
      return res.status(outcome.statusCode).json(outcome.body);
    }
  );

  // =========================================================================
  // 2b. CREATOR-OWNED STORAGE ASSET CLEANUP (DELETE /api/media/:mediaId/assets)
  // =========================================================================

  router.delete(
    '/media/:mediaId/assets',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
      }
      const { mediaId } = req.params;
      if (!isValidResourceId(mediaId)) {
        return res.status(400).json({ error: 'Invalid media ID.', code: 'INVALID_ID' });
      }

      const bearer = extractBearerToken(req);
      try {
        const record = await lookupMediaRecord(mediaId, bearer);
        if (!record) {
          return res.status(404).json({ error: 'Media record not found.', code: 'NOT_FOUND' });
        }
        const isOwner = Boolean(record.ownerId && record.ownerId === uid);
        const isAdmin = isOwner
          ? false
          : (await resolveVerifiedAdminEligibility(req.user, bearer)).isAdmin;
        if (!isOwner && !isAdmin) {
          return res.status(403).json({
            error: 'Forbidden: Only the creator or administrator can delete media storage assets.',
            code: 'FORBIDDEN',
          });
        }

        const rawDoc = await getDocWithFallback(record.collectionName, mediaId, bearer).catch(() => null);
        const targetOwnerId = record.ownerId || uid;
        const cleanup = await deleteOwnedMediaStorageAssets({
          ownerId: targetOwnerId,
          objectPaths: [
            record.sourceObjectPath,
            rawDoc?.storagePath,
            rawDoc?.thumbnailStoragePath,
          ],
          hlsOutputPrefix: record.hlsOutputPrefix,
        });

        return res.status(200).json({
          success: true,
          mediaId,
          ...cleanup,
        });
      } catch (err: any) {
        console.warn('[Media Asset Cleanup Warning]:', sanitizeLogError(err));
        return res.status(500).json({
          error: 'Could not clean up media storage assets.',
          code: 'MEDIA_CLEANUP_ERROR',
        });
      }
    }
  );

  // =========================================================================
  // 3. OWNER & ADMIN MANAGEMENT PANEL API (/api/admin/*)
  // =========================================================================

  router.get(
    '/admin/session',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    (req: AdminAuthenticatedRequest, res: Response) => {
      return res.json({
        isAdmin: true,
        uid: req.user?.uid,
        email: req.user?.email || null,
        reason: req.adminReason,
      });
    }
  );

  router.get(
    '/admin/overview',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const bearer = extractBearerToken(req);
      try {
        const [videos, reels, channels, reports, comments] = await Promise.all([
          listCollectionWithFallback('videos', bearer, 100).catch(() => []),
          listCollectionWithFallback('reels', bearer, 100).catch(() => []),
          listCollectionWithFallback('channels', bearer, 100).catch(() => []),
          listCollectionWithFallback('reports', bearer, 100).catch(() => []),
          listCollectionWithFallback('comments', bearer, 100).catch(() => []),
        ]);

        let withdrawals: any[] = [];
        let ledger: any[] = [];
        let adminLedgerAccessible = true;
        try {
          const [wSnap, lSnap] = await Promise.all([
            adminDb.collection('withdrawalRequests').limit(500).get(),
            adminDb.collection('revenueLedger').limit(1000).get(),
          ]);
          withdrawals = wSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          ledger = lSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        } catch {
          adminLedgerAccessible = false;
        }

        const monetization = computePlatformAdminMonetizationOverview({
          ledgerEntries: ledger,
          withdrawalRequests: withdrawals,
          channels,
        });

        const totalViews =
          videos.reduce((acc, v) => acc + (Number(v.views) || 0), 0) +
          reels.reduce((acc, r) => acc + (Number(r.views) || 0), 0);

        const openReportsCount = reports.filter(
          (r) => !r.status || r.status === 'open' || r.status === 'pending'
        ).length;
        const pendingWithdrawalsCount = withdrawals.filter(
          (w) => w.status === 'pending_admin_review' || w.status === 'approved'
        ).length;

        return res.json({
          stats: {
            videosCount: videos.length,
            reelsCount: reels.length,
            channelsCount: channels.length,
            commentsCount: comments.length,
            reportsCount: reports.length,
            openReportsCount,
            pendingWithdrawalsCount,
            totalViews,
            adminLedgerAccessible,
          },
          monetization,
          reports: reports.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)),
          videos: videos.slice(0, 60),
          reels: reels.slice(0, 60),
          channels: channels.slice(0, 60),
          comments: comments.slice(0, 60),
          withdrawals: monetization.paymentHistory,
          ledger: ledger.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)),
        });
      } catch (err: any) {
        console.error('[Admin Overview Error]:', sanitizeLogError(err));
        return res.status(500).json({
          error: 'Failed to load admin overview.',
          code: 'ADMIN_OVERVIEW_ERROR',
        });
      }
    }
  );

  router.patch(
    '/admin/reports/:reportId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { reportId } = req.params;
      if (!isValidResourceId(reportId)) {
        return res.status(400).json({ error: 'Invalid report ID.', code: 'INVALID_ID' });
      }

      const { status, moderationNote } = req.body || {};
      const allowedStatuses = new Set(['pending', 'open', 'reviewed', 'resolved', 'dismissed']);
      if (typeof status !== 'string' || !allowedStatuses.has(status)) {
        return res.status(400).json({ error: 'Invalid report status.', code: 'INVALID_STATUS' });
      }

      const cleanNote =
        typeof moderationNote === 'string' ? moderationNote.trim().slice(0, 500) : '';

      const bearer = extractBearerToken(req);
      try {
        await patchDocWithFallback(
          'reports',
          reportId,
          {
            status,
            moderationNote: cleanNote,
            resolvedBy: req.user?.uid || '',
            updatedAt: Date.now(),
          },
          bearer
        );
        return res.json({ success: true, reportId, status, moderationNote: cleanNote });
      } catch (err: any) {
        console.error('[Admin Report Update Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to update report.',
          code: 'ADMIN_REPORT_UPDATE_ERROR',
        });
      }
    }
  );

  router.patch(
    '/admin/videos/:videoId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { videoId } = req.params;
      if (!isValidResourceId(videoId)) {
        return res.status(400).json({ error: 'Invalid video ID.', code: 'INVALID_ID' });
      }

      const updates: Record<string, unknown> = {};
      const { visibility, isTrending, monetizationEnabled } = req.body || {};
      if (visibility !== undefined) {
        if (!['public', 'unlisted', 'private'].includes(visibility)) {
          return res.status(400).json({ error: 'Invalid visibility.', code: 'INVALID_VISIBILITY' });
        }
        updates.visibility = visibility;
      }
      if (typeof isTrending === 'boolean') updates.isTrending = isTrending;
      if (typeof monetizationEnabled === 'boolean') updates.monetizationEnabled = monetizationEnabled;

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No valid moderation updates supplied.' });
      }

      updates.moderatedBy = req.user?.uid;
      updates.updatedAt = Date.now();

      try {
        await patchDocWithFallback('videos', videoId, updates, extractBearerToken(req));
        return res.json({ success: true, videoId, updates });
      } catch (err: any) {
        console.error('[Admin Video Moderate Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to moderate video.',
          code: 'ADMIN_VIDEO_MODERATE_ERROR',
        });
      }
    }
  );

  router.delete(
    '/admin/videos/:videoId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { videoId } = req.params;
      if (!isValidResourceId(videoId)) {
        return res.status(400).json({ error: 'Invalid video ID.', code: 'INVALID_ID' });
      }
      const bearer = extractBearerToken(req);
      try {
        const rawDoc = await getDocWithFallback('videos', videoId, bearer).catch(() => null);
        const targetOwnerId = rawDoc?.ownerId || rawDoc?.userId || '';
        const storageCleanup = targetOwnerId
          ? await deleteOwnedMediaStorageAssets({
              ownerId: targetOwnerId,
              objectPaths: [
                rawDoc?.sourceObjectPath,
                rawDoc?.storagePath,
                rawDoc?.thumbnailStoragePath,
              ],
              hlsOutputPrefix: rawDoc?.hlsOutputPrefix,
            }).catch(() => null)
          : null;
        await deleteDocWithFallback('videos', videoId, bearer);
        return res.json({ success: true, videoId, storageCleanup });
      } catch (err: any) {
        console.error('[Admin Video Delete Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to delete video.',
          code: 'ADMIN_VIDEO_DELETE_ERROR',
        });
      }
    }
  );

  router.patch(
    '/admin/reels/:reelId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { reelId } = req.params;
      if (!isValidResourceId(reelId)) {
        return res.status(400).json({ error: 'Invalid reel ID.', code: 'INVALID_ID' });
      }

      const updates: Record<string, unknown> = {};
      const { visibility, isTrending, monetizationEnabled } = req.body || {};
      if (visibility !== undefined) {
        if (!['public', 'unlisted', 'private'].includes(visibility)) {
          return res.status(400).json({ error: 'Invalid visibility.', code: 'INVALID_VISIBILITY' });
        }
        updates.visibility = visibility;
      }
      if (typeof isTrending === 'boolean') updates.isTrending = isTrending;
      if (typeof monetizationEnabled === 'boolean') updates.monetizationEnabled = monetizationEnabled;

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No valid moderation updates supplied.' });
      }

      updates.moderatedBy = req.user?.uid;
      updates.updatedAt = Date.now();

      try {
        await patchDocWithFallback('reels', reelId, updates, extractBearerToken(req));
        return res.json({ success: true, reelId, updates });
      } catch (err: any) {
        console.error('[Admin Reel Moderate Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to moderate reel.',
          code: 'ADMIN_REEL_MODERATE_ERROR',
        });
      }
    }
  );

  router.delete(
    '/admin/reels/:reelId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { reelId } = req.params;
      if (!isValidResourceId(reelId)) {
        return res.status(400).json({ error: 'Invalid reel ID.', code: 'INVALID_ID' });
      }
      const bearer = extractBearerToken(req);
      try {
        const rawDoc = await getDocWithFallback('reels', reelId, bearer).catch(() => null);
        const targetOwnerId = rawDoc?.ownerId || rawDoc?.userId || '';
        const storageCleanup = targetOwnerId
          ? await deleteOwnedMediaStorageAssets({
              ownerId: targetOwnerId,
              objectPaths: [
                rawDoc?.sourceObjectPath,
                rawDoc?.storagePath,
                rawDoc?.thumbnailStoragePath,
              ],
              hlsOutputPrefix: rawDoc?.hlsOutputPrefix,
            }).catch(() => null)
          : null;
        await deleteDocWithFallback('reels', reelId, bearer);
        return res.json({ success: true, reelId, storageCleanup });
      } catch (err: any) {
        console.error('[Admin Reel Delete Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to delete reel.',
          code: 'ADMIN_REEL_DELETE_ERROR',
        });
      }
    }
  );

  router.delete(
    '/admin/comments/:commentId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { commentId } = req.params;
      if (!isValidResourceId(commentId)) {
        return res.status(400).json({ error: 'Invalid comment ID.', code: 'INVALID_ID' });
      }
      try {
        await deleteDocWithFallback('comments', commentId, extractBearerToken(req));
        return res.json({ success: true, commentId });
      } catch (err: any) {
        console.error('[Admin Comment Delete Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to delete comment.',
          code: 'ADMIN_COMMENT_DELETE_ERROR',
        });
      }
    }
  );

  router.patch(
    '/admin/channels/:channelId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { channelId } = req.params;
      if (!isValidResourceId(channelId)) {
        return res.status(400).json({ error: 'Invalid channel ID.', code: 'INVALID_ID' });
      }

      const { verified, suspended } = req.body || {};
      const updates: Record<string, unknown> = {};
      if (typeof verified === 'boolean') updates.verified = verified;
      if (typeof suspended === 'boolean') updates.suspended = suspended;

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No valid channel status updates supplied.' });
      }

      updates.updatedAt = Date.now();
      try {
        await patchDocWithFallback('channels', channelId, updates, extractBearerToken(req));
        return res.json({ success: true, channelId, updates });
      } catch (err: any) {
        console.error('[Admin Channel Update Error]:', sanitizeLogError(err));
        const status = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(status).json({
          error: 'Failed to update channel moderation status.',
          code: 'ADMIN_CHANNEL_UPDATE_ERROR',
        });
      }
    }
  );

  router.post(
    '/admin/monetization/credit',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const {
        creatorUid,
        grossUsd,
        sourceType = 'ad_revenue',
        note = '',
        mediaId,
        mediaType,
        settlementStatus,
        idempotencyKey,
      } = req.body || {};

      try {
        const record = await creditCreatorEarningsLedger(getMonetizationDb(), {
          adminUid: req.user?.uid || '',
          creatorUid,
          grossUsd,
          sourceType,
          note,
          mediaId,
          mediaType,
          settlementStatus,
          idempotencyKey: idempotencyKey ?? req.headers['idempotency-key'],
        });
        return res.status(201).json({ success: true, entry: record });
      } catch (err: any) {
        if (typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500) {
          return res.status(err.statusCode).json({
            error: err.message,
            code: err.code || 'ADMIN_LEDGER_VALIDATION_ERROR',
          });
        }
        if (isPermissionDeniedErr(err)) {
          return res.status(503).json({
            error:
              'Firestore Admin SDK lacks permission to write revenueLedger. Grant roles/datastore.user on gen-lang-client-0261415020.',
            code: 'FIRESTORE_ADMIN_PERMISSION_DENIED',
          });
        }
        console.error('[Admin Monetization Credit Error]:', sanitizeLogError(err));
        return res.status(500).json({
          error: 'Failed to record creator earnings ledger entry.',
          code: 'ADMIN_LEDGER_ERROR',
        });
      }
    }
  );

  router.patch(
    '/admin/withdrawals/:requestId',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    requireAdminAuth,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      const { requestId } = req.params;
      if (!isValidResourceId(requestId)) {
        return res.status(400).json({ error: 'Invalid withdrawal request ID.', code: 'INVALID_ID' });
      }

      const { status, adminNote = '', paymentReference = '' } = req.body || {};
      const allowedStatuses = new Set<WithdrawalStatus>([
        'pending_admin_review',
        'approved',
        'rejected',
        'paid_manual',
      ]);
      if (typeof status !== 'string' || !allowedStatuses.has(status as WithdrawalStatus)) {
        return res.status(400).json({ error: 'Invalid withdrawal status.', code: 'INVALID_STATUS' });
      }

      try {
        const updated = await updateWithdrawalStatusTransaction(getMonetizationDb(), {
          requestId,
          nextStatus: status as WithdrawalStatus,
          adminUid: req.user?.uid || '',
          adminNote,
          paymentReference,
        });

        return res.json({ success: true, ...updated });
      } catch (err: any) {
        if (err?.statusCode === 400) {
          return res.status(400).json({
            error: err.message || 'Invalid withdrawal update.',
            code: err.code || 'INVALID_WITHDRAWAL_UPDATE',
          });
        }
        if (err?.statusCode === 404) {
          return res.status(404).json({ error: 'Withdrawal request not found.', code: 'NOT_FOUND' });
        }
        if (err?.statusCode === 409) {
          return res.status(409).json({
            error: err.message || 'Invalid withdrawal status transition.',
            code: err.code || 'INVALID_STATUS_TRANSITION',
          });
        }
        if (isPermissionDeniedErr(err)) {
          return res.status(503).json({
            error:
              'Firestore Admin SDK lacks permission to update withdrawalRequests. Grant roles/datastore.user on gen-lang-client-0261415020.',
            code: 'FIRESTORE_ADMIN_PERMISSION_DENIED',
          });
        }
        console.error('[Admin Withdrawal Update Error]:', sanitizeLogError(err));
        return res.status(500).json({
          error: 'Failed to update withdrawal request.',
          code: 'ADMIN_WITHDRAWAL_UPDATE_ERROR',
        });
      }
    }
  );

  return router;
}
