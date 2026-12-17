import { auth, getOptionalAppCheckToken } from '../firebase';
import { parseSafeJsonResponse, resolveApiUrl } from '../config/apiConfig';
import {
  AdminMonetizationOverview,
  LedgerSettlementStatus,
  MonetizationSummaryResponse,
  PayoutMethodType,
  PayoutProfile,
  RevenueLedgerEntry,
  WithdrawalRequestRecord,
  WithdrawalStatus,
} from '../utils/revenueSharing';

async function buildAuthHeaders(includeJson = false): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your Firebase account to continue.');
  }
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const appCheckToken = await getOptionalAppCheckToken();
  if (appCheckToken) {
    headers['X-Firebase-AppCheck'] = appCheckToken;
  }
  return headers;
}

async function parseApiJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  return parseSafeJsonResponse<T>(res, fallbackMsg);
}

export async function fetchMonetizationSummary(): Promise<MonetizationSummaryResponse> {
  const headers = await buildAuthHeaders(false);
  const res = await fetch(resolveApiUrl('/api/monetization/summary'), { headers });
  return parseApiJson<MonetizationSummaryResponse>(res, 'Could not load monetization ledger');
}

export async function saveCreatorPayoutProfile(params: {
  method: PayoutMethodType;
  account: string;
  holderName?: string;
}): Promise<{ success: boolean; payoutProfile: PayoutProfile; dedicatedCollectionSaved: boolean }> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(resolveApiUrl('/api/monetization/payout-profile'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseApiJson(res, 'Could not save payout method');
}

export async function submitWithdrawalRequest(
  amountUsd: number,
  idempotencyKey?: string
): Promise<{
  success: boolean;
  replayed?: boolean;
  withdrawalRequest: WithdrawalRequestRecord;
  availableBalanceUsd: number;
}> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(resolveApiUrl('/api/monetization/withdrawals'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ amountUsd, ...(idempotencyKey ? { idempotencyKey } : {}) }),
  });
  return parseApiJson(res, 'Could not submit withdrawal request');
}

export async function deleteOwnAccountFromServer(): Promise<{
  success: boolean;
  deletedFirestore: boolean;
  partialFirestoreDeletion?: boolean;
  deletedFirestoreTargets?: string[];
  failedFirestoreTargets?: Array<{ target: string; code: string; permissionDenied: boolean }>;
  deletedDocsCount?: number;
  deletedStorage?: boolean;
  deletedAuth: boolean;
  requiresClientAuthDelete: boolean;
}> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(resolveApiUrl('/api/account/me'), {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ confirmDelete: true }),
  });
  return parseApiJson(res, 'Could not delete account');
}

export async function cleanupMediaAssetsFromServer(mediaId: string): Promise<void> {
  if (!auth.currentUser || !mediaId) return;
  try {
    const headers = await buildAuthHeaders(false);
    await fetch(resolveApiUrl(`/api/media/${encodeURIComponent(mediaId)}/assets`), {
      method: 'DELETE',
      headers,
    });
  } catch {
    // Non-fatal: Firestore deletion must still succeed even if storage bucket is unavailable
  }
}

export async function verifyAdminSessionOnServer(): Promise<{
  isAdmin: boolean;
  uid?: string;
  email?: string | null;
  reason?: string;
}> {
  if (!auth.currentUser) return { isAdmin: false };
  try {
    const headers = await buildAuthHeaders(false);
    const res = await fetch(resolveApiUrl('/api/admin/session'), { headers });
    if (!res.ok) return { isAdmin: false };
    return await parseSafeJsonResponse(res, 'Admin session check');
  } catch {
    return { isAdmin: false };
  }
}

export interface AdminOverviewData {
  stats: {
    videosCount: number;
    reelsCount: number;
    channelsCount: number;
    commentsCount: number;
    reportsCount: number;
    openReportsCount: number;
    pendingWithdrawalsCount: number;
    totalViews: number;
    adminLedgerAccessible: boolean;
  };
  monetization?: AdminMonetizationOverview;
  reports: any[];
  videos: any[];
  reels: any[];
  channels: any[];
  comments: any[];
  withdrawals: WithdrawalRequestRecord[];
  ledger: RevenueLedgerEntry[];
}

export async function fetchAdminOverview(): Promise<AdminOverviewData> {
  const headers = await buildAuthHeaders(false);
  const res = await fetch(resolveApiUrl('/api/admin/overview'), { headers });
  return parseApiJson<AdminOverviewData>(res, 'Failed to load admin overview');
}

export async function adminUpdateReportStatus(
  reportId: string,
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed',
  moderationNote?: string
): Promise<void> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(resolveApiUrl(`/api/admin/reports/${encodeURIComponent(reportId)}`), {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status, moderationNote }),
  });
  await parseApiJson(res, 'Failed to update report');
}

export async function adminModerateMedia(
  kind: 'video' | 'reel',
  mediaId: string,
  updates: {
    visibility?: 'public' | 'unlisted' | 'private';
    isTrending?: boolean;
    monetizationEnabled?: boolean;
  }
): Promise<void> {
  const headers = await buildAuthHeaders(true);
  const path = kind === 'video' ? `/api/admin/videos/${encodeURIComponent(mediaId)}` : `/api/admin/reels/${encodeURIComponent(mediaId)}`;
  const res = await fetch(resolveApiUrl(path), {
    method: 'PATCH',
    headers,
    body: JSON.stringify(updates),
  });
  await parseApiJson(res, `Failed to moderate ${kind}`);
}

export async function adminDeleteMedia(kind: 'video' | 'reel', mediaId: string): Promise<void> {
  const headers = await buildAuthHeaders(false);
  const path = kind === 'video' ? `/api/admin/videos/${encodeURIComponent(mediaId)}` : `/api/admin/reels/${encodeURIComponent(mediaId)}`;
  const res = await fetch(resolveApiUrl(path), {
    method: 'DELETE',
    headers,
  });
  await parseApiJson(res, `Failed to delete ${kind}`);
}

export async function adminDeleteComment(commentId: string): Promise<void> {
  const headers = await buildAuthHeaders(false);
  const res = await fetch(resolveApiUrl(`/api/admin/comments/${encodeURIComponent(commentId)}`), {
    method: 'DELETE',
    headers,
  });
  await parseApiJson(res, 'Failed to delete comment');
}

export async function adminUpdateChannelStatus(
  channelId: string,
  updates: { verified?: boolean; suspended?: boolean }
): Promise<void> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(resolveApiUrl(`/api/admin/channels/${encodeURIComponent(channelId)}`), {
    method: 'PATCH',
    headers,
    body: JSON.stringify(updates),
  });
  await parseApiJson(res, 'Failed to update channel');
}

export async function adminCreditCreatorEarnings(params: {
  creatorUid: string;
  grossUsd: number;
  sourceType: 'ad_revenue' | 'reels_bonus' | 'membership' | 'manual_adjustment';
  note?: string;
  mediaId?: string;
  mediaType?: 'video' | 'reel';
  settlementStatus?: LedgerSettlementStatus;
  idempotencyKey?: string;
}): Promise<{ success: boolean; entry: RevenueLedgerEntry }> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(resolveApiUrl('/api/admin/monetization/credit'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseApiJson(res, 'Failed to credit creator earnings');
}

export async function adminUpdateWithdrawalStatus(
  requestId: string,
  status: WithdrawalStatus,
  adminNote?: string,
  paymentReference?: string
): Promise<void> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(resolveApiUrl(`/api/admin/withdrawals/${encodeURIComponent(requestId)}`), {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      status,
      ...(adminNote !== undefined ? { adminNote } : {}),
      ...(paymentReference !== undefined ? { paymentReference } : {}),
    }),
  });
  await parseApiJson(res, 'Failed to update withdrawal request');
}
