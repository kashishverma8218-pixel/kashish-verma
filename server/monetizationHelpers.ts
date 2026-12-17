/**
 * Server-side & shared Monetization, Revenue Split (30% Creator / 70% Platform),
 * Payout validation, and Admin eligibility helpers for VIO Streaming.
 */

export const OWNER_ADMIN_EMAIL = 'kashishverma8218@gmail.com';
export const MIN_WITHDRAWAL_USD = 100;
export const CREATOR_SHARE_PERCENT = 30;
export const PLATFORM_SHARE_PERCENT = 70;

export type PayoutMethodType = 'upi' | 'bank' | 'paypal';
export type WithdrawalStatus = 'pending_admin_review' | 'approved' | 'rejected' | 'paid_manual';

export interface ServerRevenueSplit {
  grossUsd: number;
  creatorShareUsd: number;
  platformShareUsd: number;
  creatorPercentage: 30;
  platformPercentage: 70;
}

/**
 * Computes exact USD cents distribution: 30% Creator, 70% Platform Owner.
 * Subtracts creator cents from gross cents so both shares always equal gross exactly.
 */
export function calculateRevenueSplitCents(grossUsd: number): ServerRevenueSplit {
  if (!Number.isFinite(grossUsd) || grossUsd <= 0) {
    return {
      grossUsd: 0,
      creatorShareUsd: 0,
      platformShareUsd: 0,
      creatorPercentage: 30,
      platformPercentage: 70,
    };
  }

  const grossCents = Math.round(grossUsd * 100);
  const creatorCents = Math.round(grossCents * 0.3);
  const platformCents = grossCents - creatorCents;

  return {
    grossUsd: Number((grossCents / 100).toFixed(2)),
    creatorShareUsd: Number((creatorCents / 100).toFixed(2)),
    platformShareUsd: Number((platformCents / 100).toFixed(2)),
    creatorPercentage: 30,
    platformPercentage: 70,
  };
}

export interface PayoutProfileValidation {
  valid: boolean;
  error?: string;
  normalizedMethod?: PayoutMethodType;
  normalizedAccount?: string;
  normalizedHolderName?: string;
}

export function validatePayoutProfileInput(
  method: unknown,
  account: unknown,
  holderName?: unknown
): PayoutProfileValidation {
  if (method !== 'upi' && method !== 'bank' && method !== 'paypal') {
    return { valid: false, error: 'Payout method must be upi, bank, or paypal.' };
  }

  if (typeof account !== 'string') {
    return { valid: false, error: 'Payout account details are required.' };
  }

  const cleanAccount = account.trim();
  if (!cleanAccount || cleanAccount.length < 4 || cleanAccount.length > 160 || /[\r\n\0<>]/.test(cleanAccount)) {
    return { valid: false, error: 'Payout account must be 4–160 valid characters.' };
  }

  if (method === 'upi' && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/.test(cleanAccount)) {
    return { valid: false, error: 'Enter a valid UPI ID (for example, name@bank).' };
  }

  if (method === 'paypal' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanAccount)) {
    return { valid: false, error: 'Enter a valid PayPal email address.' };
  }

  if (method === 'bank' && cleanAccount.replace(/[^a-zA-Z0-9]/g, '').length < 8) {
    return { valid: false, error: 'Enter a valid bank account and IFSC / routing identifier.' };
  }

  let cleanHolder = '';
  if (typeof holderName === 'string' && holderName.trim()) {
    cleanHolder = holderName.trim().slice(0, 120);
    if (/[\r\n\0<>]/.test(cleanHolder)) {
      return { valid: false, error: 'Account holder name contains invalid characters.' };
    }
  }

  return {
    valid: true,
    normalizedMethod: method,
    normalizedAccount: cleanAccount,
    normalizedHolderName: cleanHolder,
  };
}

export interface WithdrawalValidationResult {
  valid: boolean;
  error?: string;
  code?: string;
  normalizedAmountUsd?: number;
}

export function validateWithdrawalRequestInput(params: {
  amountUsd: unknown;
  availableBalanceUsd: number;
  hasPayoutProfile: boolean;
  hasPendingWithdrawal?: boolean;
}): WithdrawalValidationResult {
  if (!params.hasPayoutProfile) {
    return {
      valid: false,
      code: 'PAYOUT_PROFILE_REQUIRED',
      error: 'Save a verified payout method (UPI, Bank/IMPS, or PayPal) before requesting a withdrawal.',
    };
  }

  if (params.hasPendingWithdrawal) {
    return {
      valid: false,
      code: 'PENDING_WITHDRAWAL_EXISTS',
      error: 'You already have a withdrawal request awaiting owner review.',
    };
  }

  const parsed = typeof params.amountUsd === 'number' ? params.amountUsd : Number(params.amountUsd);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      valid: false,
      code: 'INVALID_AMOUNT',
      error: 'Withdrawal amount must be a valid positive USD amount.',
    };
  }

  const roundedAmount = Number(parsed.toFixed(2));
  if (roundedAmount < MIN_WITHDRAWAL_USD) {
    return {
      valid: false,
      code: 'BELOW_MINIMUM_THRESHOLD',
      error: `Minimum withdrawal threshold is $${MIN_WITHDRAWAL_USD.toFixed(2)} USD.`,
    };
  }

  const availableCents = Math.round(Math.max(0, params.availableBalanceUsd) * 100);
  const requestedCents = Math.round(roundedAmount * 100);
  if (requestedCents > availableCents) {
    return {
      valid: false,
      code: 'INSUFFICIENT_VERIFIED_BALANCE',
      error: `Requested $${roundedAmount.toFixed(2)} exceeds your verified payable balance of $${(availableCents / 100).toFixed(2)}.`,
    };
  }

  return {
    valid: true,
    normalizedAmountUsd: roundedAmount,
  };
}

export const WITHDRAWAL_ALLOWED_TRANSITIONS: Record<WithdrawalStatus, readonly WithdrawalStatus[]> = {
  pending_admin_review: ['approved', 'rejected', 'paid_manual'],
  approved: ['rejected', 'paid_manual'],
  rejected: [],
  paid_manual: [],
};

export function isValidWithdrawalStatusTransition(
  currentStatus: unknown,
  nextStatus: WithdrawalStatus
): { valid: boolean; reason?: string; code?: string } {
  const current =
    currentStatus === 'pending_admin_review' ||
    currentStatus === 'approved' ||
    currentStatus === 'rejected' ||
    currentStatus === 'paid_manual'
      ? (currentStatus as WithdrawalStatus)
      : 'pending_admin_review';

  if (current === 'paid_manual') {
    return {
      valid: false,
      code: 'DUPLICATE_PAYOUT_BLOCKED',
      reason: 'Duplicate payout blocked: this withdrawal request has already been marked as paid.',
    };
  }

  if (current === 'rejected') {
    return {
      valid: false,
      code: 'WITHDRAWAL_ALREADY_REJECTED',
      reason: 'Rejected withdrawal requests cannot be reopened or paid.',
    };
  }

  if (WITHDRAWAL_ALLOWED_TRANSITIONS[current].includes(nextStatus)) {
    return { valid: true };
  }

  return {
    valid: false,
    code: 'INVALID_STATUS_TRANSITION',
    reason: `Cannot transition withdrawal request from "${current}" to "${nextStatus}".`,
  };
}

/**
 * Masks sensitive UPI IDs, bank account numbers/IFSCs, and PayPal emails before persisting
 * to withdrawalRequests or returning in history lists.
 */
export function maskPayoutAccount(method: unknown, account: unknown): string {
  const raw = typeof account === 'string' ? account.trim() : '';
  if (!raw) return '****';

  if (method === 'upi' || (method !== 'bank' && raw.includes('@'))) {
    const atIdx = raw.indexOf('@');
    if (atIdx > 0) {
      const local = raw.slice(0, atIdx);
      const domain = raw.slice(atIdx);
      const visiblePrefix = local.length <= 2 ? local[0] : local.slice(0, 2);
      return `${visiblePrefix}***${domain}`;
    }
  }

  if (method === 'paypal' && raw.includes('@')) {
    const atIdx = raw.indexOf('@');
    const local = raw.slice(0, atIdx);
    const domain = raw.slice(atIdx);
    const visiblePrefix = local.length <= 2 ? local[0] : local.slice(0, 2);
    return `${visiblePrefix}***${domain}`;
  }

  const compact = raw.replace(/\s+/g, '');
  if (compact.length <= 4) {
    return `****${compact.slice(-2)}`;
  }
  const tail = compact.slice(-4);
  return `****${tail}`;
}

export function normalizeIdempotencyKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > 128) return null;
  if (!/^[a-zA-Z0-9._:-]+$/.test(trimmed)) return null;
  return trimmed;
}

export function validatePaymentReference(
  raw: unknown,
  requireNonEmpty: boolean = false
): { valid: boolean; value: string; code?: string; error?: string } {
  if (raw === undefined || raw === null) {
    if (requireNonEmpty) {
      return {
        valid: false,
        value: '',
        code: 'PAYMENT_REFERENCE_REQUIRED',
        error: 'Enter the actual UPI UTR, IMPS/bank, or PayPal transaction reference before marking this payout as paid.',
      };
    }
    return { valid: true, value: '' };
  }
  if (typeof raw !== 'string') {
    return { valid: false, value: '', code: 'INVALID_PAYMENT_REFERENCE', error: 'Payment reference must be a string.' };
  }
  const clean = raw.trim().slice(0, 120);
  if (/[\r\n\0<>]/.test(clean)) {
    return { valid: false, value: '', code: 'INVALID_PAYMENT_REFERENCE', error: 'Payment reference contains invalid characters.' };
  }
  if (requireNonEmpty && clean.length < 4) {
    return {
      valid: false,
      value: '',
      code: 'PAYMENT_REFERENCE_REQUIRED',
      error: 'Enter a valid UPI UTR or bank/PayPal transaction reference (at least 4 characters) after completing the transfer.',
    };
  }
  return { valid: true, value: clean };
}

export type LedgerSettlementStatus = 'available' | 'pending';
export type LedgerSourceType = 'ad_revenue' | 'reels_bonus' | 'membership' | 'manual_adjustment';

export interface MediaEarningsBreakdownItem {
  mediaId: string;
  mediaType: 'video' | 'reel';
  title: string;
  grossUsd: number;
  creatorShareUsd: number;
  platformShareUsd: number;
  pendingUsd: number;
  availableUsd: number;
  entriesCount: number;
  lastUpdatedAt: number;
}

export interface CreatorMonetizationSummaryComputation {
  grossEarnedUsd: number;
  creatorNetUsd: number;
  totalEarningsUsd: number;
  platformShareUsd: number;
  pendingLedgerUsd: number;
  pendingWithdrawalsUsd: number;
  pendingEarningsUsd: number;
  approvedAwaitingPayoutUsd: number;
  withdrawnOrPendingUsd: number;
  availableBalanceUsd: number;
  lifetimePaidUsd: number;
  videoEarningsUsd: number;
  reelsEarningsUsd: number;
  mediaBreakdown: MediaEarningsBreakdownItem[];
  sanitizedWithdrawals: any[];
  hasActiveWithdrawal: boolean;
}

function toCents(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function sanitizeWithdrawalRecord(w: Record<string, any>): Record<string, any> {
  const method = w?.payoutMethod === 'bank' || w?.payoutMethod === 'paypal' ? w.payoutMethod : 'upi';
  const rawMasked = typeof w?.payoutAccountMasked === 'string' ? w.payoutAccountMasked : '';
  const alreadyMasked = rawMasked.includes('***') || rawMasked.startsWith('****');
  const masked = alreadyMasked ? rawMasked : maskPayoutAccount(method, rawMasked);
  return {
    ...w,
    payoutMethod: method,
    payoutAccountMasked: masked,
  };
}

/**
 * Pure server-side aggregation of a creator's ledger entries and withdrawal requests.
 * Guarantees integer-cents precision and invariant:
 * totalEarningsUsd === pendingEarningsUsd + availableBalanceUsd + lifetimePaidUsd (when no rounding drift).
 */
export function computeCreatorMonetizationSummary(params: {
  ledgerEntries: Array<Record<string, any>>;
  withdrawalRequests: Array<Record<string, any>>;
  mediaTitlesById?: Record<string, { title?: string; mediaType?: 'video' | 'reel' }>;
}): CreatorMonetizationSummaryComputation {
  let grossEarnedCents = 0;
  let creatorNetCents = 0;
  let platformShareCents = 0;
  let pendingLedgerCents = 0;
  let settledCreatorCents = 0;
  let videoCreatorCents = 0;
  let reelsCreatorCents = 0;

  const mediaMap = new Map<
    string,
    {
      mediaId: string;
      mediaType: 'video' | 'reel';
      title: string;
      grossCents: number;
      creatorCents: number;
      platformCents: number;
      pendingCents: number;
      availableCents: number;
      entriesCount: number;
      lastUpdatedAt: number;
    }
  >();

  for (const entry of params.ledgerEntries) {
    const split = calculateRevenueSplitCents(Number(entry.grossUsd || 0));
    const gCents = toCents(split.grossUsd);
    const cCents = toCents(split.creatorShareUsd);
    const pCents = toCents(split.platformShareUsd);
    const isPending = entry.settlementStatus === 'pending';

    grossEarnedCents += gCents;
    creatorNetCents += cCents;
    platformShareCents += pCents;

    if (isPending) {
      pendingLedgerCents += cCents;
    } else {
      settledCreatorCents += cCents;
    }

    const inferredType: 'video' | 'reel' | null =
      entry.mediaType === 'reel' || entry.mediaType === 'video'
        ? entry.mediaType
        : entry.sourceType === 'reels_bonus'
        ? 'reel'
        : entry.sourceType === 'ad_revenue' || entry.mediaId
        ? 'video'
        : null;

    if (inferredType === 'reel') {
      reelsCreatorCents += cCents;
    } else if (inferredType === 'video') {
      videoCreatorCents += cCents;
    }

    if (typeof entry.mediaId === 'string' && entry.mediaId.trim()) {
      const mid = entry.mediaId.trim();
      const lookup = params.mediaTitlesById?.[mid];
      const mType: 'video' | 'reel' =
        entry.mediaType === 'reel' || lookup?.mediaType === 'reel' ? 'reel' : 'video';
      const title =
        (typeof entry.mediaTitle === 'string' && entry.mediaTitle.trim()) ||
        lookup?.title ||
        mid;

      const existing = mediaMap.get(mid) || {
        mediaId: mid,
        mediaType: mType,
        title,
        grossCents: 0,
        creatorCents: 0,
        platformCents: 0,
        pendingCents: 0,
        availableCents: 0,
        entriesCount: 0,
        lastUpdatedAt: 0,
      };
      existing.grossCents += gCents;
      existing.creatorCents += cCents;
      existing.platformCents += pCents;
      if (isPending) existing.pendingCents += cCents;
      else existing.availableCents += cCents;
      existing.entriesCount += 1;
      existing.lastUpdatedAt = Math.max(existing.lastUpdatedAt, Number(entry.createdAt || 0));
      mediaMap.set(mid, existing);
    }
  }

  let pendingReviewCents = 0;
  let approvedCents = 0;
  let paidCents = 0;
  let hasActiveWithdrawal = false;

  const sanitizedWithdrawals = params.withdrawalRequests.map((w) => {
    const clean = sanitizeWithdrawalRecord(w);
    const amtCents = toCents(w.amountUsd);
    if (w.status === 'pending_admin_review') {
      pendingReviewCents += amtCents;
      hasActiveWithdrawal = true;
    } else if (w.status === 'approved') {
      approvedCents += amtCents;
      hasActiveWithdrawal = true;
    } else if (w.status === 'paid_manual') {
      paidCents += amtCents;
    }
    return clean;
  });

  const pendingWithdrawalsCents = pendingReviewCents + approvedCents;
  const reservedOrPaidCents = pendingWithdrawalsCents + paidCents;
  const availableCents = Math.max(0, settledCreatorCents - reservedOrPaidCents);
  const totalPendingCents = pendingLedgerCents + pendingWithdrawalsCents;

  const mediaBreakdown: MediaEarningsBreakdownItem[] = Array.from(mediaMap.values())
    .map((m) => ({
      mediaId: m.mediaId,
      mediaType: m.mediaType,
      title: m.title,
      grossUsd: fromCents(m.grossCents),
      creatorShareUsd: fromCents(m.creatorCents),
      platformShareUsd: fromCents(m.platformCents),
      pendingUsd: fromCents(m.pendingCents),
      availableUsd: fromCents(m.availableCents),
      entriesCount: m.entriesCount,
      lastUpdatedAt: m.lastUpdatedAt,
    }))
    .sort((a, b) => b.creatorShareUsd - a.creatorShareUsd);

  return {
    grossEarnedUsd: fromCents(grossEarnedCents),
    creatorNetUsd: fromCents(creatorNetCents),
    totalEarningsUsd: fromCents(creatorNetCents),
    platformShareUsd: fromCents(platformShareCents),
    pendingLedgerUsd: fromCents(pendingLedgerCents),
    pendingWithdrawalsUsd: fromCents(pendingWithdrawalsCents),
    pendingEarningsUsd: fromCents(totalPendingCents),
    approvedAwaitingPayoutUsd: fromCents(approvedCents),
    withdrawnOrPendingUsd: fromCents(reservedOrPaidCents),
    availableBalanceUsd: fromCents(availableCents),
    lifetimePaidUsd: fromCents(paidCents),
    videoEarningsUsd: fromCents(videoCreatorCents),
    reelsEarningsUsd: fromCents(reelsCreatorCents),
    mediaBreakdown,
    sanitizedWithdrawals,
    hasActiveWithdrawal,
  };
}

export interface AdminCreatorMonetizationRow {
  creatorUid: string;
  creatorName: string;
  creatorHandle: string;
  creatorEmail: string;
  grossUsd: number;
  creatorShareUsd: number;
  ownerShareUsd: number;
  pendingEarningsUsd: number;
  availableBalanceUsd: number;
  pendingWithdrawalsUsd: number;
  lifetimePaidUsd: number;
  entriesCount: number;
  withdrawalsCount: number;
}

export interface AdminMonetizationOverview {
  totalPlatformRevenueUsd: number;
  totalCreatorShareUsd: number;
  totalOwnerShareUsd: number;
  totalPendingEarningsUsd: number;
  totalAvailableCreatorBalancesUsd: number;
  totalPendingWithdrawalsUsd: number;
  totalPaidOutUsd: number;
  creatorSummaries: AdminCreatorMonetizationRow[];
  paymentHistory: Array<Record<string, any>>;
}

export function computePlatformAdminMonetizationOverview(params: {
  ledgerEntries: Array<Record<string, any>>;
  withdrawalRequests: Array<Record<string, any>>;
  channels?: Array<Record<string, any>>;
}): AdminMonetizationOverview {
  const channelByOwner = new Map<string, Record<string, any>>();
  for (const ch of params.channels || []) {
    if (typeof ch.ownerId === 'string' && ch.ownerId) {
      channelByOwner.set(ch.ownerId, ch);
    }
  }

  const creatorLedgerMap = new Map<string, Array<Record<string, any>>>();
  const creatorWithdrawalsMap = new Map<string, Array<Record<string, any>>>();
  const creatorEmails = new Map<string, string>();

  let totalGrossCents = 0;
  let totalCreatorCents = 0;
  let totalOwnerCents = 0;

  for (const entry of params.ledgerEntries) {
    const uid = typeof entry.creatorUid === 'string' ? entry.creatorUid.trim() : '';
    const split = calculateRevenueSplitCents(Number(entry.grossUsd || 0));
    totalGrossCents += toCents(split.grossUsd);
    totalCreatorCents += toCents(split.creatorShareUsd);
    totalOwnerCents += toCents(split.platformShareUsd);
    if (uid) {
      const list = creatorLedgerMap.get(uid) || [];
      list.push(entry);
      creatorLedgerMap.set(uid, list);
    }
  }

  for (const w of params.withdrawalRequests) {
    const uid = typeof w.creatorUid === 'string' ? w.creatorUid.trim() : '';
    if (uid) {
      const list = creatorWithdrawalsMap.get(uid) || [];
      list.push(w);
      creatorWithdrawalsMap.set(uid, list);
      if (typeof w.creatorEmail === 'string' && w.creatorEmail) {
        creatorEmails.set(uid, w.creatorEmail);
      }
    }
  }

  const allUids = new Set<string>([...creatorLedgerMap.keys(), ...creatorWithdrawalsMap.keys()]);
  let totalPendingEarningsCents = 0;
  let totalAvailableCents = 0;
  let totalPendingWithdrawalsCents = 0;
  let totalPaidCents = 0;

  const creatorSummaries: AdminCreatorMonetizationRow[] = [];
  for (const uid of allUids) {
    const entries = creatorLedgerMap.get(uid) || [];
    const withdrawals = creatorWithdrawalsMap.get(uid) || [];
    const comp = computeCreatorMonetizationSummary({
      ledgerEntries: entries,
      withdrawalRequests: withdrawals,
    });
    const ch = channelByOwner.get(uid);

    totalPendingEarningsCents += toCents(comp.pendingEarningsUsd);
    totalAvailableCents += toCents(comp.availableBalanceUsd);
    totalPendingWithdrawalsCents += toCents(comp.pendingWithdrawalsUsd);
    totalPaidCents += toCents(comp.lifetimePaidUsd);

    creatorSummaries.push({
      creatorUid: uid,
      creatorName: (typeof ch?.name === 'string' && ch.name) || uid,
      creatorHandle: (typeof ch?.handle === 'string' && ch.handle) || '',
      creatorEmail: creatorEmails.get(uid) || '',
      grossUsd: comp.grossEarnedUsd,
      creatorShareUsd: comp.creatorNetUsd,
      ownerShareUsd: comp.platformShareUsd,
      pendingEarningsUsd: comp.pendingEarningsUsd,
      availableBalanceUsd: comp.availableBalanceUsd,
      pendingWithdrawalsUsd: comp.pendingWithdrawalsUsd,
      lifetimePaidUsd: comp.lifetimePaidUsd,
      entriesCount: entries.length,
      withdrawalsCount: withdrawals.length,
    });
  }

  creatorSummaries.sort((a, b) => b.grossUsd - a.grossUsd);

  const paymentHistory = params.withdrawalRequests
    .map((w) => sanitizeWithdrawalRecord(w))
    .sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));

  return {
    totalPlatformRevenueUsd: fromCents(totalGrossCents),
    totalCreatorShareUsd: fromCents(totalCreatorCents),
    totalOwnerShareUsd: fromCents(totalOwnerCents),
    totalPendingEarningsUsd: fromCents(totalPendingEarningsCents),
    totalAvailableCreatorBalancesUsd: fromCents(totalAvailableCents),
    totalPendingWithdrawalsUsd: fromCents(totalPendingWithdrawalsCents),
    totalPaidOutUsd: fromCents(totalPaidCents),
    creatorSummaries,
    paymentHistory,
  };
}

export function isActiveAdminDocData(data: Record<string, any> | null | undefined): boolean {
  if (!data || typeof data !== 'object') {
    return true;
  }
  if (data.active === false || data.enabled === false || data.revoked === true) {
    return false;
  }
  if (typeof data.status === 'string') {
    const normalizedStatus = data.status.trim().toLowerCase();
    if (normalizedStatus === 'revoked' || normalizedStatus === 'disabled' || normalizedStatus === 'inactive') {
      return false;
    }
  }
  if (typeof data.role === 'string' && data.role.trim().toLowerCase() === 'revoked') {
    return false;
  }
  return true;
}

export function isVerifiedOwnerOrClaimAdmin(params: {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  signInProvider?: string | null;
  customClaimAdmin?: unknown;
  isAdminsCollectionMember?: boolean;
}): { isAdmin: boolean; reason: 'custom_claim' | 'owner_email' | 'admins_doc' | 'none' } {
  if (typeof params.uid !== 'string' || params.uid.trim().length === 0) {
    return { isAdmin: false, reason: 'none' };
  }
  if (params.customClaimAdmin === true) {
    return { isAdmin: true, reason: 'custom_claim' };
  }
  if (params.isAdminsCollectionMember === true) {
    return { isAdmin: true, reason: 'admins_doc' };
  }
  // Legacy bootstrap owner fallback: strictly requires verified email & non-anonymous provider.
  // Prefer migrating to Firebase Custom Claims (admin: true) or /admins/{uid} documents.
  if (
    typeof params.email === 'string' &&
    params.email.trim().toLowerCase() === OWNER_ADMIN_EMAIL &&
    params.emailVerified === true &&
    params.signInProvider !== 'anonymous'
  ) {
    return { isAdmin: true, reason: 'owner_email' };
  }
  return { isAdmin: false, reason: 'none' };
}
