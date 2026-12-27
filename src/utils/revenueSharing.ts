/**
 * Revenue Sharing & Monetization Domain Types for VIO Streaming Platform
 * Implements strict revenue split: 30% to creator, 70% to platform owner based on total earnings.
 */

export const MIN_WITHDRAWAL_THRESHOLD_USD = 100;
export const CREATOR_SHARE_PERCENTAGE = 30;
export const PLATFORM_SHARE_PERCENTAGE = 70;

export type PayoutMethodType = 'upi' | 'bank' | 'paypal';
export type WithdrawalStatus = 'pending_admin_review' | 'approved' | 'rejected' | 'paid_manual';

export type LedgerSettlementStatus = 'available' | 'pending';

export interface PayoutProfile {
  creatorUid: string;
  method: PayoutMethodType;
  account: string;
  accountMasked?: string;
  holderName?: string;
  updatedAt: number;
}

export interface RevenueLedgerEntry {
  id: string;
  creatorUid: string;
  sourceType: 'ad_revenue' | 'reels_bonus' | 'membership' | 'manual_adjustment';
  settlementStatus?: LedgerSettlementStatus;
  mediaId?: string;
  mediaType?: 'video' | 'reel';
  mediaTitle?: string;
  grossUsd: number;
  creatorShareUsd: number;
  platformShareUsd: number;
  note?: string;
  creditedByUid?: string;
  createdAt: number;
}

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

export interface WithdrawalRequestRecord {
  id: string;
  creatorUid: string;
  creatorEmail?: string;
  amountUsd: number;
  payoutMethod: PayoutMethodType;
  payoutAccountMasked: string;
  status: WithdrawalStatus;
  adminNote?: string;
  paymentReference?: string;
  reviewedByUid?: string;
  approvedAt?: number;
  paidAt?: number;
  rejectedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreatorLedgerEntry {
  id: string;
  creatorUid: string;
  sourceType: 'ad_revenue' | 'reels_bonus' | 'membership' | 'manual_adjustment';
  settlementStatus?: LedgerSettlementStatus;
  mediaId?: string;
  mediaType?: 'video' | 'reel';
  mediaTitle?: string;
  creatorShareUsd: number;
  netEarningsUsd?: number;
  note?: string;
  createdAt: number;
}

export interface CreatorMediaEarningsBreakdownItem {
  mediaId: string;
  mediaType: 'video' | 'reel';
  title: string;
  creatorShareUsd: number;
  netEarningsUsd?: number;
  pendingUsd: number;
  availableUsd: number;
  entriesCount: number;
  lastUpdatedAt: number;
}

export interface MonetizationSummaryResponse {
  creatorUid: string;
  minimumWithdrawalUsd: number;
  verifiedLedger: {
    storageAvailable: boolean;
    storageNote?: string | null;
    creatorNetUsd: number;
    totalEarningsUsd?: number;
    pendingLedgerUsd?: number;
    pendingWithdrawalsUsd?: number;
    pendingEarningsUsd?: number;
    approvedAwaitingPayoutUsd?: number;
    withdrawnOrPendingUsd: number;
    availableBalanceUsd: number;
    lifetimePaidUsd?: number;
    videoEarningsUsd?: number;
    reelsEarningsUsd?: number;
    mediaBreakdown?: CreatorMediaEarningsBreakdownItem[];
    entries: CreatorLedgerEntry[];
  };
  payoutProfile: PayoutProfile | null;
  withdrawalRequests: WithdrawalRequestRecord[];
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
  paymentHistory: WithdrawalRequestRecord[];
}

export interface RevenueSplitResult {
  totalEarnings: number;
  creatorShare: number;
  platformShare: number;
  creatorPercentage: number; // 30%
  platformPercentage: number; // 70%
  formattedTotal: string;
  formattedCreatorShare: string;
  formattedPlatformShare: string;
}

export function formatUsdCurrency(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(val) ? val : 0);
}

/**
 * Calculates the revenue split based on total earnings using integer cents math.
 * 30% goes to the content creator, 70% goes to the platform owner.
 */
export function calculateRevenueSplit(totalEarnings: number): RevenueSplitResult {
  const numeric = Number(totalEarnings);
  const safeTotal = Number.isFinite(numeric) && numeric > 0 ? Number(numeric.toFixed(2)) : 0;

  const grossCents = Math.round(safeTotal * 100);
  const creatorCents = Math.round(grossCents * 0.30);
  const platformCents = grossCents - creatorCents;

  const creatorShare = Number((creatorCents / 100).toFixed(2));
  const platformShare = Number((platformCents / 100).toFixed(2));

  return {
    totalEarnings: safeTotal,
    creatorShare,
    platformShare,
    creatorPercentage: CREATOR_SHARE_PERCENTAGE,
    platformPercentage: PLATFORM_SHARE_PERCENTAGE,
    formattedTotal: formatUsdCurrency(safeTotal),
    formattedCreatorShare: formatUsdCurrency(creatorShare),
    formattedPlatformShare: formatUsdCurrency(platformShare),
  };
}

/**
 * Illustrative RPM estimator from view counts using the 30% creator / 70% platform split.
 * Projections are advisory only and are not payable until verified in the revenue ledger.
 */
export function estimateEarningsFromViews(views: number, rpm: number = 2.50): RevenueSplitResult {
  const safeViews = Math.max(0, Number(views) || 0);
  const safeRpm = Math.max(0, Number(rpm) || 0);
  const estimatedGross = Number(((safeViews / 1000) * safeRpm).toFixed(2));
  return calculateRevenueSplit(estimatedGross);
}
