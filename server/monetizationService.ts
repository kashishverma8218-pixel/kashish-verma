import crypto from 'crypto';
import {
  calculateRevenueSplitCents,
  computeCreatorMonetizationSummary,
  isValidWithdrawalStatusTransition,
  LedgerSettlementStatus,
  LedgerSourceType,
  maskPayoutAccount,
  normalizeIdempotencyKey,
  sanitizeWithdrawalRecord,
  validatePaymentReference,
  validateWithdrawalRequestInput,
  WithdrawalStatus,
} from './monetizationHelpers';
import { isValidResourceId } from './securityHelpers';

export interface TxDocSnap {
  exists: boolean;
  id: string;
  data(): Record<string, any> | undefined;
}

export interface TxQuerySnap {
  docs: Array<{ id: string; data(): Record<string, any> }>;
  empty: boolean;
  size: number;
}

export interface FirestoreTxLike {
  get(refOrQuery: any): Promise<any>;
  set(ref: any, data: Record<string, any>, options?: { merge?: boolean }): void;
}

export interface FirestoreDbLike {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<TxDocSnap>;
      set(data: Record<string, any>, options?: { merge?: boolean }): Promise<any>;
    };
    where(field: string, op: string, value: any): {
      limit(n: number): {
        get(): Promise<TxQuerySnap>;
      };
      get(): Promise<TxQuerySnap>;
    };
    limit(n: number): {
      get(): Promise<TxQuerySnap>;
    };
  };
  runTransaction<T>(fn: (tx: FirestoreTxLike) => Promise<T>): Promise<T>;
}

function createHttpError(statusCode: number, code: string, message: string): Error {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export async function createCreatorWithdrawalTransaction(
  db: FirestoreDbLike,
  params: {
    uid: string;
    email?: string;
    amountUsd: unknown;
    idempotencyKey?: unknown;
    fallbackPayoutProfile?: Record<string, any> | null;
  }
): Promise<{
  record: Record<string, any>;
  remainingBalanceUsd: number;
  replayed: boolean;
}> {
  const { uid, email = '', amountUsd, idempotencyKey, fallbackPayoutProfile = null } = params;
  const normalizedIdem = normalizeIdempotencyKey(idempotencyKey);
  const requestId = `wd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  return db.runTransaction(async (tx) => {
    const payoutRef = db.collection('payoutProfiles').doc(uid);
    const lockRef = db.collection('withdrawalLocks').doc(uid);
    const ledgerQuery = db.collection('revenueLedger').where('creatorUid', '==', uid).limit(1000);
    const existingQuery = db.collection('withdrawalRequests').where('creatorUid', '==', uid).limit(500);

    const [payoutSnap, _lockSnap, ledgerSnap, existingWithdrawalsSnap] = await Promise.all([
      tx.get(payoutRef) as Promise<TxDocSnap>,
      tx.get(lockRef) as Promise<TxDocSnap>,
      tx.get(ledgerQuery) as Promise<TxQuerySnap>,
      tx.get(existingQuery) as Promise<TxQuerySnap>,
    ]);

    const payoutProfile = payoutSnap.exists ? payoutSnap.data() : fallbackPayoutProfile;
    const ledgerEntries = ledgerSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const withdrawalRows = existingWithdrawalsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    if (normalizedIdem) {
      const replay = withdrawalRows.find((w: any) => w.idempotencyKey === normalizedIdem);
      if (replay) {
        const comp = computeCreatorMonetizationSummary({
          ledgerEntries,
          withdrawalRequests: withdrawalRows,
        });
        return {
          record: sanitizeWithdrawalRecord(replay),
          remainingBalanceUsd: comp.availableBalanceUsd,
          replayed: true,
        };
      }
    }

    const summary = computeCreatorMonetizationSummary({
      ledgerEntries,
      withdrawalRequests: withdrawalRows,
    });

    const validation = validateWithdrawalRequestInput({
      amountUsd,
      availableBalanceUsd: summary.availableBalanceUsd,
      hasPayoutProfile: Boolean(payoutProfile?.method && payoutProfile?.account),
      hasPendingWithdrawal: summary.hasActiveWithdrawal,
    });

    if (!validation.valid || !validation.normalizedAmountUsd) {
      throw createHttpError(
        400,
        validation.code || 'INVALID_WITHDRAWAL',
        validation.error || 'Invalid withdrawal request.'
      );
    }

    const now = Date.now();
    const maskedAccount = maskPayoutAccount(payoutProfile?.method, payoutProfile?.account);
    const record: Record<string, any> = {
      id: requestId,
      creatorUid: uid,
      creatorEmail: email,
      amountUsd: validation.normalizedAmountUsd,
      payoutMethod: payoutProfile?.method || 'upi',
      payoutAccountMasked: maskedAccount,
      status: 'pending_admin_review' as WithdrawalStatus,
      ...(normalizedIdem ? { idempotencyKey: normalizedIdem } : {}),
      createdAt: now,
      updatedAt: now,
    };

    tx.set(db.collection('withdrawalRequests').doc(requestId), record);
    tx.set(
      lockRef,
      {
        creatorUid: uid,
        lastRequestId: requestId,
        updatedAt: now,
      },
      { merge: true }
    );

    const remainingCents = Math.max(
      0,
      Math.round(summary.availableBalanceUsd * 100) - Math.round(validation.normalizedAmountUsd * 100)
    );

    return {
      record,
      remainingBalanceUsd: Number((remainingCents / 100).toFixed(2)),
      replayed: false,
    };
  });
}

export async function creditCreatorEarningsLedger(
  db: FirestoreDbLike,
  params: {
    adminUid: string;
    creatorUid: unknown;
    grossUsd: unknown;
    sourceType?: unknown;
    note?: unknown;
    mediaId?: unknown;
    mediaType?: unknown;
    settlementStatus?: unknown;
    idempotencyKey?: unknown;
  }
): Promise<Record<string, any>> {
  const rawCreatorUid = typeof params.creatorUid === 'string' ? params.creatorUid.trim() : '';
  if (!rawCreatorUid || !isValidResourceId(rawCreatorUid)) {
    throw createHttpError(400, 'INVALID_CREATOR', 'Valid creatorUid is required.');
  }

  const parsedGross = typeof params.grossUsd === 'number' ? params.grossUsd : Number(params.grossUsd);
  if (!Number.isFinite(parsedGross) || parsedGross <= 0 || parsedGross > 1_000_000) {
    throw createHttpError(400, 'INVALID_AMOUNT', 'grossUsd must be between 0.01 and 1,000,000.');
  }

  const allowedSources = new Set<LedgerSourceType>([
    'ad_revenue',
    'reels_bonus',
    'membership',
    'manual_adjustment',
  ]);
  const sourceType =
    typeof params.sourceType === 'string' ? params.sourceType : 'ad_revenue';
  if (!allowedSources.has(sourceType as LedgerSourceType)) {
    throw createHttpError(400, 'INVALID_SOURCE', 'Invalid sourceType.');
  }

  const rawSettlement =
    params.settlementStatus === undefined ? 'available' : params.settlementStatus;
  if (rawSettlement !== 'available' && rawSettlement !== 'pending') {
    throw createHttpError(400, 'INVALID_SETTLEMENT_STATUS', 'settlementStatus must be available or pending.');
  }
  const settlementStatus: LedgerSettlementStatus = rawSettlement;

  const rawMediaId = typeof params.mediaId === 'string' ? params.mediaId.trim() : '';
  if (rawMediaId && !isValidResourceId(rawMediaId)) {
    throw createHttpError(400, 'INVALID_MEDIA_ID', 'Invalid mediaId.');
  }

  let verifiedMediaType: 'video' | 'reel' | undefined =
    params.mediaType === 'reel' || params.mediaType === 'video' ? params.mediaType : undefined;
  let verifiedMediaTitle: string | undefined;

  if (rawMediaId) {
    const [vSnap, rSnap] = await Promise.all([
      db.collection('videos').doc(rawMediaId).get(),
      db.collection('reels').doc(rawMediaId).get(),
    ]);
    if (!vSnap.exists && !rSnap.exists) {
      throw createHttpError(404, 'MEDIA_NOT_FOUND', 'Referenced video or reel not found.');
    }
    const snap = vSnap.exists ? vSnap : rSnap;
    const data = snap.data() || {};
    const owner = data.ownerId || data.userId || '';
    if (owner && owner !== rawCreatorUid) {
      throw createHttpError(
        400,
        'MEDIA_CREATOR_MISMATCH',
        'Referenced media does not belong to the specified creatorUid.'
      );
    }
    verifiedMediaType = vSnap.exists ? 'video' : 'reel';
    verifiedMediaTitle = typeof data.title === 'string' ? data.title.trim().slice(0, 140) : rawMediaId;
  } else if (!verifiedMediaType) {
    if (sourceType === 'reels_bonus') verifiedMediaType = 'reel';
    else if (sourceType === 'ad_revenue') verifiedMediaType = 'video';
  }

  const normalizedIdem = normalizeIdempotencyKey(params.idempotencyKey);
  const split = calculateRevenueSplitCents(parsedGross);
  const entryId = normalizedIdem
    ? `led-idem-${crypto.createHash('sha256').update(`${rawCreatorUid}:${normalizedIdem}`).digest('hex').slice(0, 24)}`
    : `led-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  const now = Date.now();
  const record: Record<string, any> = {
    id: entryId,
    creatorUid: rawCreatorUid,
    sourceType,
    settlementStatus,
    grossUsd: split.grossUsd,
    creatorShareUsd: split.creatorShareUsd,
    platformShareUsd: split.platformShareUsd,
    note: typeof params.note === 'string' ? params.note.trim().slice(0, 300) : '',
    creditedByUid: params.adminUid,
    createdAt: now,
    ...(rawMediaId ? { mediaId: rawMediaId } : {}),
    ...(verifiedMediaType ? { mediaType: verifiedMediaType } : {}),
    ...(verifiedMediaTitle ? { mediaTitle: verifiedMediaTitle } : {}),
    ...(normalizedIdem ? { idempotencyKey: normalizedIdem } : {}),
  };

  await db.runTransaction(async (tx) => {
    const ref = db.collection('revenueLedger').doc(entryId);
    const existing = (await tx.get(ref)) as TxDocSnap;
    if (existing.exists) {
      throw createHttpError(
        409,
        'DUPLICATE_TRANSACTION',
        'Duplicate earnings transaction blocked: this idempotency key has already been processed.'
      );
    }
    tx.set(ref, record);
  });

  return record;
}

export async function updateWithdrawalStatusTransaction(
  db: FirestoreDbLike,
  params: {
    requestId: string;
    nextStatus: WithdrawalStatus;
    adminUid: string;
    adminNote?: unknown;
    paymentReference?: unknown;
  }
): Promise<Record<string, any>> {
  const { requestId, nextStatus, adminUid, adminNote = '', paymentReference = '' } = params;
  const refCheck = validatePaymentReference(paymentReference, nextStatus === 'paid_manual');
  if (!refCheck.valid) {
    throw createHttpError(
      400,
      refCheck.code || 'INVALID_PAYMENT_REFERENCE',
      refCheck.error || 'Invalid payment reference.'
    );
  }

  const cleanNote = typeof adminNote === 'string' ? adminNote.trim().slice(0, 400) : '';
  const now = Date.now();
  const ref = db.collection('withdrawalRequests').doc(requestId);

  return db.runTransaction(async (tx) => {
    const snap = (await tx.get(ref)) as TxDocSnap;
    if (!snap.exists) {
      throw createHttpError(404, 'NOT_FOUND', 'Withdrawal request not found.');
    }

    const existingData = snap.data() || {};
    const currentStatus = existingData.status;
    const transition = isValidWithdrawalStatusTransition(currentStatus, nextStatus);
    if (!transition.valid) {
      throw createHttpError(
        409,
        transition.code || 'INVALID_STATUS_TRANSITION',
        transition.reason || 'Invalid withdrawal status transition.'
      );
    }

    const updates: Record<string, any> = {
      status: nextStatus,
      adminNote: cleanNote || existingData.adminNote || '',
      reviewedByUid: adminUid,
      updatedAt: now,
      ...(nextStatus === 'approved' ? { approvedAt: now } : {}),
      ...(nextStatus === 'rejected' ? { rejectedAt: now } : {}),
      ...(nextStatus === 'paid_manual'
        ? {
            paidAt: now,
            paymentReference: refCheck.value,
          }
        : {}),
    };

    tx.set(ref, updates, { merge: true });
    return {
      requestId,
      ...existingData,
      ...updates,
    };
  });
}
