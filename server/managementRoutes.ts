import crypto from 'crypto';
import express, { NextFunction, Response } from 'express';
import { serverConfig } from './config';
import {
  adminAuth,
  adminDb,
  AuthenticatedRequest,
  extractBearerToken,
  requireFirebaseAuth,
  verifyFirebaseAppCheck,
} from './firebaseAdmin';
import {
  calculateRevenueSplitCents,
  isValidWithdrawalStatusTransition,
  isVerifiedOwnerOrClaimAdmin,
  MIN_WITHDRAWAL_USD,
  PayoutMethodType,
  validatePayoutProfileInput,
  validateWithdrawalRequestInput,
  WithdrawalStatus,
} from './monetizationHelpers';
import { isPermissionDeniedErr, isValidResourceId, sanitizeLogError } from './securityHelpers';
import { deleteOwnedMediaStorageAssets, deleteUserAccountStorageAssets } from './storageService';
import { lookupMediaRecord } from './playbackService';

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

export async function requireAdminAuth(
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

  let isAdminsCollectionMember = false;
  if (user.admin !== true) {
    try {
      const adminDoc = await adminDb.collection('admins').doc(user.uid).get();
      isAdminsCollectionMember = adminDoc.exists;
    } catch {
      isAdminsCollectionMember = false;
    }
  }

  const eligibility = isVerifiedOwnerOrClaimAdmin({
    uid: user.uid,
    email: user.email,
    emailVerified: user.email_verified,
    customClaimAdmin: user.admin,
    isAdminsCollectionMember,
  });

  if (!eligibility.isAdmin || eligibility.reason === 'none') {
    res.status(403).json({
      error: 'Forbidden: Owner or administrator privileges are required.',
      code: 'ADMIN_FORBIDDEN',
    });
    return;
  }

  req.adminReason = eligibility.reason;
  next();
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

        try {
          const ledgerSnap = await adminDb
            .collection('revenueLedger')
            .where('creatorUid', '==', uid)
            .limit(100)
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
            .limit(50)
            .get();
          withdrawalRequests = wSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
        } catch {
          // Handled via ledgerStorageAvailable
        }

        let grossEarnedCents = 0;
        let creatorNetCents = 0;
        let platformShareCents = 0;

        for (const entry of ledgerEntries) {
          const split = calculateRevenueSplitCents(Number(entry.grossUsd || 0));
          grossEarnedCents += Math.round(split.grossUsd * 100);
          creatorNetCents += Math.round(split.creatorShareUsd * 100);
          platformShareCents += Math.round(split.platformShareUsd * 100);
        }

        let reservedOrPaidCents = 0;
        for (const reqItem of withdrawalRequests) {
          if (
            reqItem.status === 'pending_admin_review' ||
            reqItem.status === 'approved' ||
            reqItem.status === 'paid_manual'
          ) {
            reservedOrPaidCents += Math.round(Number(reqItem.amountUsd || 0) * 100);
          }
        }

        const availableCents = Math.max(0, creatorNetCents - reservedOrPaidCents);

        return res.json({
          creatorUid: uid,
          minimumWithdrawalUsd: MIN_WITHDRAWAL_USD,
          splitRatio: { creatorPercent: 30, platformPercent: 70 },
          verifiedLedger: {
            storageAvailable: ledgerStorageAvailable,
            storageNote: ledgerStorageNote,
            grossEarnedUsd: Number((grossEarnedCents / 100).toFixed(2)),
            creatorNetUsd: Number((creatorNetCents / 100).toFixed(2)),
            platformShareUsd: Number((platformShareCents / 100).toFixed(2)),
            withdrawnOrPendingUsd: Number((reservedOrPaidCents / 100).toFixed(2)),
            availableBalanceUsd: Number((availableCents / 100).toFixed(2)),
            entries: ledgerEntries,
          },
          payoutProfile,
          withdrawalRequests,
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
          payoutProfile: profileRecord,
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

        const requestId = `wd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const txResult = await adminDb.runTransaction(async (tx) => {
          const payoutRef = adminDb.collection('payoutProfiles').doc(uid);
          const lockRef = adminDb.collection('withdrawalLocks').doc(uid);
          const ledgerQuery = adminDb.collection('revenueLedger').where('creatorUid', '==', uid).limit(200);
          const existingQuery = adminDb.collection('withdrawalRequests').where('creatorUid', '==', uid).limit(50);

          const [payoutSnap, _lockSnap, ledgerSnap, existingWithdrawalsSnap] = await Promise.all([
            tx.get(payoutRef),
            tx.get(lockRef),
            tx.get(ledgerQuery),
            tx.get(existingQuery),
          ]);

          const payoutProfile = payoutSnap.exists ? payoutSnap.data() : fallbackPayoutProfile;

          let creatorNetCents = 0;
          for (const docItem of ledgerSnap.docs) {
            const split = calculateRevenueSplitCents(Number(docItem.data()?.grossUsd || 0));
            creatorNetCents += Math.round(split.creatorShareUsd * 100);
          }

          let reservedCents = 0;
          let hasPendingWithdrawal = false;
          for (const wDoc of existingWithdrawalsSnap.docs) {
            const wData = wDoc.data();
            if (wData?.status === 'pending_admin_review') {
              hasPendingWithdrawal = true;
            }
            if (
              wData?.status === 'pending_admin_review' ||
              wData?.status === 'approved' ||
              wData?.status === 'paid_manual'
            ) {
              reservedCents += Math.round(Number(wData?.amountUsd || 0) * 100);
            }
          }

          const availableBalanceUsd = Math.max(0, Number(((creatorNetCents - reservedCents) / 100).toFixed(2)));
          const validation = validateWithdrawalRequestInput({
            amountUsd: req.body?.amountUsd,
            availableBalanceUsd,
            hasPayoutProfile: Boolean(payoutProfile?.method && payoutProfile?.account),
            hasPendingWithdrawal,
          });

          if (!validation.valid || !validation.normalizedAmountUsd) {
            const valErr: any = new Error(validation.error || 'Invalid withdrawal request.');
            valErr.statusCode = 400;
            valErr.code = validation.code || 'INVALID_WITHDRAWAL';
            throw valErr;
          }

          const now = Date.now();
          const record = {
            id: requestId,
            creatorUid: uid,
            creatorEmail: req.user?.email || '',
            amountUsd: validation.normalizedAmountUsd,
            payoutMethod: payoutProfile.method,
            payoutAccountMasked: String(payoutProfile.account).slice(0, 64),
            status: 'pending_admin_review' as WithdrawalStatus,
            createdAt: now,
            updatedAt: now,
          };

          tx.set(adminDb.collection('withdrawalRequests').doc(requestId), record);
          tx.set(
            lockRef,
            {
              creatorUid: uid,
              lastRequestId: requestId,
              updatedAt: now,
            },
            { merge: true }
          );

          return {
            record,
            remainingBalanceUsd: Number((availableBalanceUsd - validation.normalizedAmountUsd).toFixed(2)),
          };
        });

        return res.status(201).json({
          success: true,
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
        return res.status(401).json({ error: 'Authentication required.' });
      }

      if (req.body?.confirmDelete !== true) {
        return res.status(400).json({
          error: 'Explicit confirmation is required to delete your account.',
          code: 'CONFIRMATION_REQUIRED',
        });
      }

      let deletedFirestore = false;
      let deletedStorage = false;
      let deletedAuth = false;

      const deleteCollectionForUser = async (collectionName: string, field: string) => {
        while (true) {
          const snap = await adminDb
            .collection(collectionName)
            .where(field, '==', uid)
            .limit(200)
            .get();
          if (snap.empty) break;
          const batch = adminDb.batch();
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          if (snap.size < 200) break;
        }
      };

      try {
        await deleteDocWithFallback('users', uid, bearer);
        await deleteDocWithFallback('channels', `channel-${uid}`, bearer);
        await deleteDocWithFallback('payoutProfiles', uid, bearer).catch(() => {});

        const userOwnedCollections: Array<[string, string]> = [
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
        for (const [col, field] of userOwnedCollections) {
          await deleteCollectionForUser(col, field).catch(() => {});
        }
        deletedFirestore = true;
      } catch (err: any) {
        console.warn('[Account Delete Firestore Warning]:', sanitizeLogError(err));
      }

      try {
        const storageRes = await deleteUserAccountStorageAssets(uid);
        deletedStorage = storageRes.bucketAvailable;
      } catch (err: any) {
        console.warn('[Account Delete Storage Warning]:', sanitizeLogError(err));
      }

      try {
        await adminAuth.deleteUser(uid);
        deletedAuth = true;
      } catch (err: any) {
        console.warn('[Account Delete Auth Warning]:', sanitizeLogError(err));
      }

      return res.status(200).json({
        success: deletedFirestore || deletedAuth,
        deletedFirestore,
        deletedStorage,
        deletedAuth,
        requiresClientAuthDelete: !deletedAuth,
      });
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
        let isAdminsCollectionMember = false;
        if (!isOwner && req.user?.admin !== true) {
          try {
            const adminDoc = await adminDb.collection('admins').doc(uid).get();
            isAdminsCollectionMember = adminDoc.exists;
          } catch {
            isAdminsCollectionMember = false;
          }
        }
        const isAdmin = isVerifiedOwnerOrClaimAdmin({
          uid,
          email: req.user?.email,
          emailVerified: req.user?.email_verified,
          customClaimAdmin: req.user?.admin,
          isAdminsCollectionMember,
        }).isAdmin;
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
            adminDb.collection('withdrawalRequests').limit(100).get(),
            adminDb.collection('revenueLedger').limit(100).get(),
          ]);
          withdrawals = wSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          ledger = lSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        } catch {
          adminLedgerAccessible = false;
        }

        const totalViews =
          videos.reduce((acc, v) => acc + (Number(v.views) || 0), 0) +
          reels.reduce((acc, r) => acc + (Number(r.views) || 0), 0);

        const openReportsCount = reports.filter(
          (r) => !r.status || r.status === 'open' || r.status === 'pending'
        ).length;
        const pendingWithdrawalsCount = withdrawals.filter(
          (w) => w.status === 'pending_admin_review'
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
          reports: reports.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)),
          videos: videos.slice(0, 60),
          reels: reels.slice(0, 60),
          channels: channels.slice(0, 60),
          comments: comments.slice(0, 60),
          withdrawals: withdrawals.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)),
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
      const { creatorUid, grossUsd, sourceType = 'ad_revenue', note = '' } = req.body || {};
      if (typeof creatorUid !== 'string' || !isValidResourceId(creatorUid.trim())) {
        return res.status(400).json({ error: 'Valid creatorUid is required.', code: 'INVALID_CREATOR' });
      }

      const parsedGross = typeof grossUsd === 'number' ? grossUsd : Number(grossUsd);
      if (!Number.isFinite(parsedGross) || parsedGross <= 0 || parsedGross > 1_000_000) {
        return res.status(400).json({ error: 'grossUsd must be between 0.01 and 1,000,000.', code: 'INVALID_AMOUNT' });
      }

      const allowedSources = new Set(['ad_revenue', 'reels_bonus', 'membership', 'manual_adjustment']);
      if (typeof sourceType !== 'string' || !allowedSources.has(sourceType)) {
        return res.status(400).json({ error: 'Invalid sourceType.', code: 'INVALID_SOURCE' });
      }

      const split = calculateRevenueSplitCents(parsedGross);
      const entryId = `led-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const record = {
        id: entryId,
        creatorUid: creatorUid.trim(),
        sourceType,
        grossUsd: split.grossUsd,
        creatorShareUsd: split.creatorShareUsd,
        platformShareUsd: split.platformShareUsd,
        note: typeof note === 'string' ? note.trim().slice(0, 300) : '',
        creditedByUid: req.user?.uid || '',
        createdAt: Date.now(),
      };

      try {
        await adminDb.collection('revenueLedger').doc(entryId).set(record);
        return res.status(201).json({ success: true, entry: record });
      } catch (err: any) {
        if (isPermissionDeniedErr(err)) {
          return res.status(503).json({
            error:
              'Firestore Admin SDK lacks permission to write revenueLedger. Grant roles/datastore.user on gen-lang-client-0261415020.',
            code: 'FIRESTORE_ADMIN_PERMISSION_DENIED',
          });
        }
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

      const { status, adminNote = '' } = req.body || {};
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
        const ref = adminDb.collection('withdrawalRequests').doc(requestId);
        const updates = {
          status: status as WithdrawalStatus,
          adminNote: typeof adminNote === 'string' ? adminNote.trim().slice(0, 400) : '',
          reviewedByUid: req.user?.uid || '',
          updatedAt: Date.now(),
        };

        await adminDb.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) {
            const notFoundErr: any = new Error('Withdrawal request not found.');
            notFoundErr.statusCode = 404;
            notFoundErr.code = 'NOT_FOUND';
            throw notFoundErr;
          }

          const currentStatus = snap.data()?.status;
          const transition = isValidWithdrawalStatusTransition(currentStatus, status as WithdrawalStatus);
          if (!transition.valid) {
            const conflictErr: any = new Error(transition.reason || 'Invalid withdrawal status transition.');
            conflictErr.statusCode = 409;
            conflictErr.code = 'INVALID_STATUS_TRANSITION';
            throw conflictErr;
          }

          tx.set(ref, updates, { merge: true });
        });

        return res.json({ success: true, requestId, ...updates });
      } catch (err: any) {
        if (err?.statusCode === 404) {
          return res.status(404).json({ error: 'Withdrawal request not found.', code: 'NOT_FOUND' });
        }
        if (err?.statusCode === 409) {
          return res.status(409).json({
            error: err.message || 'Invalid withdrawal status transition.',
            code: 'INVALID_STATUS_TRANSITION',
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
