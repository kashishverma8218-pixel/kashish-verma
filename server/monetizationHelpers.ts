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
  pending_admin_review: ['pending_admin_review', 'approved', 'rejected', 'paid_manual'],
  approved: ['approved', 'rejected', 'paid_manual'],
  rejected: ['rejected'],
  paid_manual: ['paid_manual'],
};

export function isValidWithdrawalStatusTransition(
  currentStatus: unknown,
  nextStatus: WithdrawalStatus
): { valid: boolean; reason?: string } {
  const current =
    currentStatus === 'pending_admin_review' ||
    currentStatus === 'approved' ||
    currentStatus === 'rejected' ||
    currentStatus === 'paid_manual'
      ? (currentStatus as WithdrawalStatus)
      : 'pending_admin_review';

  if (WITHDRAWAL_ALLOWED_TRANSITIONS[current].includes(nextStatus)) {
    return { valid: true };
  }

  return {
    valid: false,
    reason: `Cannot transition withdrawal request from "${current}" to "${nextStatus}".`,
  };
}

export function isVerifiedOwnerOrClaimAdmin(params: {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  customClaimAdmin?: unknown;
  isAdminsCollectionMember?: boolean;
}): { isAdmin: boolean; reason: 'custom_claim' | 'owner_email' | 'admins_doc' | 'none' } {
  if (!params.uid) {
    return { isAdmin: false, reason: 'none' };
  }
  if (params.customClaimAdmin === true) {
    return { isAdmin: true, reason: 'custom_claim' };
  }
  if (
    typeof params.email === 'string' &&
    params.email.trim().toLowerCase() === OWNER_ADMIN_EMAIL &&
    params.emailVerified === true
  ) {
    return { isAdmin: true, reason: 'owner_email' };
  }
  if (params.isAdminsCollectionMember === true) {
    return { isAdmin: true, reason: 'admins_doc' };
  }
  return { isAdmin: false, reason: 'none' };
}
