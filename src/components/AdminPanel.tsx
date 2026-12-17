import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  Flag,
  Film,
  Users,
  MessageSquare,
  DollarSign,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Trash2,
  Eye,
  EyeOff,
  Lock,
  Flame,
  Loader2,
  AlertTriangle,
  BadgeCheck,
  Ban,
} from 'lucide-react';
import {
  AdminOverviewData,
  adminCreditCreatorEarnings,
  adminDeleteComment,
  adminDeleteMedia,
  adminModerateMedia,
  adminUpdateChannelStatus,
  adminUpdateReportStatus,
  adminUpdateWithdrawalStatus,
  fetchAdminOverview,
} from '../services/managementService';
import { calculateRevenueSplit, formatUsdCurrency, WithdrawalStatus } from '../utils/revenueSharing';

export const AdminPanel: React.FC = () => {
  const [section, setSection] = useState<'reports' | 'media' | 'channels' | 'comments' | 'payouts'>('reports');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Credit earnings form & Monetization management state
  const [creditUid, setCreditUid] = useState('');
  const [creditGross, setCreditGross] = useState('100');
  const [creditSource, setCreditSource] = useState<'ad_revenue' | 'reels_bonus' | 'membership' | 'manual_adjustment'>('ad_revenue');
  const [creditMediaId, setCreditMediaId] = useState('');
  const [creditSettlementStatus, setCreditSettlementStatus] = useState<'available' | 'pending'>('available');
  const [creditNote, setCreditNote] = useState('');
  const [reportNoteDrafts, setReportNoteDrafts] = useState<Record<string, string>>({});
  const [payoutRefDrafts, setPayoutRefDrafts] = useState<Record<string, string>>({});
  const [payoutNoteDrafts, setPayoutNoteDrafts] = useState<Record<string, string>>({});
  const [confirmPaidId, setConfirmPaidId] = useState<string | null>(null);
  const [withdrawalFilter, setWithdrawalFilter] = useState<'all' | 'pending_admin_review' | 'approved' | 'paid_manual' | 'rejected'>('all');
  const [historySearch, setHistorySearch] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load owner administration data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const notifyStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 3500);
  };

  const handleReportStatus = async (
    reportId: string,
    status: 'reviewed' | 'resolved' | 'dismissed'
  ) => {
    setBusyId(reportId);
    setErrorMsg(null);
    try {
      await adminUpdateReportStatus(reportId, status, reportNoteDrafts[reportId]);
      notifyStatus(`Report marked as ${status}.`);
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMediaModeration = async (
    kind: 'video' | 'reel',
    id: string,
    updates: { visibility?: 'public' | 'unlisted' | 'private'; isTrending?: boolean }
  ) => {
    setBusyId(id);
    setErrorMsg(null);
    try {
      await adminModerateMedia(kind, id, updates);
      notifyStatus(`Updated ${kind} moderation status.`);
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || `Could not update ${kind}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteMedia = async (kind: 'video' | 'reel', id: string) => {
    setBusyId(id);
    setErrorMsg(null);
    try {
      await adminDeleteMedia(kind, id);
      setConfirmDeleteKey(null);
      notifyStatus(`Deleted ${kind} from Firestore.`);
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || `Could not delete ${kind}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleChannelUpdate = async (
    channelId: string,
    updates: { verified?: boolean; suspended?: boolean }
  ) => {
    setBusyId(channelId);
    setErrorMsg(null);
    try {
      await adminUpdateChannelStatus(channelId, updates);
      notifyStatus('Updated channel status.');
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update channel.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    setBusyId(commentId);
    setErrorMsg(null);
    try {
      await adminDeleteComment(commentId);
      setConfirmDeleteKey(null);
      notifyStatus('Deleted comment.');
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not delete comment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyId === 'credit-form') return;
    const cleanUid = creditUid.trim();
    const amount = parseFloat(creditGross);
    if (!cleanUid) {
      setErrorMsg('Enter a valid Creator Firebase UID before crediting earnings.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      setErrorMsg('Gross USD amount must be between $0.01 and $1,000,000.00 USD.');
      return;
    }
    setBusyId('credit-form');
    setErrorMsg(null);
    try {
      const idemKey = `cred_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      await adminCreditCreatorEarnings({
        creatorUid: cleanUid,
        grossUsd: amount,
        sourceType: creditSource,
        settlementStatus: creditSettlementStatus,
        ...(creditMediaId.trim() ? { mediaId: creditMediaId.trim() } : {}),
        note: creditNote.trim(),
        idempotencyKey: idemKey,
      });
      setCreditNote('');
      setCreditMediaId('');
      notifyStatus('Verified revenue ledger entry recorded (30% Creator / 70% VIO Owner).');
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not record revenue credit.');
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdrawalUpdate = async (requestId: string, status: WithdrawalStatus) => {
    if (busyId === requestId) return;
    const trimmedRef = (payoutRefDrafts[requestId] || '').trim();
    if (status === 'paid_manual' && trimmedRef.length < 4) {
      setConfirmPaidId(null);
      setErrorMsg(
        'Enter the actual UPI UTR, IMPS/bank, or PayPal transaction reference (at least 4 characters) after completing the manual transfer.'
      );
      return;
    }
    setBusyId(requestId);
    setErrorMsg(null);
    try {
      const adminNote = payoutNoteDrafts[requestId];
      const paymentReference = status === 'paid_manual' ? trimmedRef : undefined;
      await adminUpdateWithdrawalStatus(requestId, status, adminNote, paymentReference);
      setConfirmPaidId(null);
      if (status === 'paid_manual') {
        setPayoutRefDrafts((prev) => {
          const next = { ...prev };
          delete next[requestId];
          return next;
        });
      }
      notifyStatus(`Withdrawal request updated to ${status.replace(/_/g, ' ')}.`);
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update withdrawal request.');
    } finally {
      setBusyId(null);
    }
  };

  const previewSplit = calculateRevenueSplit(parseFloat(creditGross) || 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-[#713BFF]/35 bg-[var(--surface)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white shadow-lg">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-[var(--ink)]">
              Owner Administration & Moderation Console
            </h2>
            <p className="text-xs text-[var(--ink-medium)] mt-0.5">
              Authorized platform owner controls for moderation reports, videos, reels, creators, comments, and verified 30/70 payouts.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-full border border-[var(--ink-faint)] bg-[var(--bg)] px-4 py-2 text-xs font-bold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live Data</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-500 font-semibold flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-500 font-semibold flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Platform KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Videos', value: overview.stats.videosCount },
            { label: 'Reels', value: overview.stats.reelsCount },
            { label: 'Channels', value: overview.stats.channelsCount },
            { label: 'Total Views', value: overview.stats.totalViews.toLocaleString() },
            { label: 'Open Reports', value: overview.stats.openReportsCount },
            { label: 'Pending Payouts', value: overview.stats.pendingWithdrawalsCount },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-4"
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                {stat.label}
              </div>
              <div className="mt-1 text-xl font-black tabular-nums text-[var(--ink)]">
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {[
          { id: 'reports' as const, label: `Reports (${overview?.reports.length || 0})`, icon: Flag },
          { id: 'media' as const, label: `Videos & Reels (${(overview?.videos.length || 0) + (overview?.reels.length || 0)})`, icon: Film },
          { id: 'channels' as const, label: `Creators (${overview?.channels.length || 0})`, icon: Users },
          { id: 'comments' as const, label: `Comments (${overview?.comments.length || 0})`, icon: MessageSquare },
          { id: 'payouts' as const, label: `Monetization & Payouts (${overview?.withdrawals.length || 0})`, icon: DollarSign },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[38px] inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'bg-[#155EEF] text-white shadow-sm'
                  : 'border border-[var(--ink-faint)] bg-[var(--surface)] text-[var(--ink-medium)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading && !overview ? (
        <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-12 text-center text-xs text-[var(--ink-medium)]">
          <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2 text-[#155EEF]" />
          Loading live Firestore moderation data...
        </div>
      ) : overview && section === 'reports' ? (
        <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] divide-y divide-[var(--ink-faint)] overflow-hidden">
          {overview.reports.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--ink-medium)]">
              No moderation reports or feedback submissions in Firestore yet.
            </div>
          ) : (
            overview.reports.map((rep) => (
              <div key={rep.id} className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8] px-2 py-0.5 text-[10px] font-bold uppercase">
                      {rep.targetType || 'content'}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                        rep.status === 'resolved'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : rep.status === 'dismissed'
                          ? 'bg-[var(--ink-faint)] text-[var(--ink-medium)]'
                          : 'bg-amber-500/15 text-amber-500'
                      }`}
                    >
                      {rep.status || 'open'}
                    </span>
                    <span className="text-xs font-bold text-[var(--ink)] truncate">
                      {rep.reason || 'Reported content'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--ink-medium)]">
                    Target ID: <span className="font-mono text-[var(--ink)]">{rep.targetId}</span>
                    {rep.reporterId ? ` · Reporter: ${rep.reporterId}` : ''}
                  </p>
                  {rep.details && (
                    <p className="text-xs text-[var(--ink)] bg-[var(--bg)] rounded-xl p-2.5 border border-[var(--ink-faint)]">
                      {rep.details}
                    </p>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
                  <input
                    type="text"
                    placeholder="Moderation note..."
                    value={reportNoteDrafts[rep.id] ?? rep.moderationNote ?? ''}
                    onChange={(e) =>
                      setReportNoteDrafts((prev) => ({ ...prev, [rep.id]: e.target.value }))
                    }
                    className="min-h-[36px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleReportStatus(rep.id, 'reviewed')}
                      className="min-h-[36px] rounded-xl border border-[var(--ink-faint)] px-3 py-1.5 text-xs font-bold hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      Review
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleReportStatus(rep.id, 'resolved')}
                      className="min-h-[36px] rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-emerald-500 cursor-pointer"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleReportStatus(rep.id, 'dismissed')}
                      className="min-h-[36px] rounded-xl border border-rose-500/30 text-rose-500 px-3 py-1.5 text-xs font-bold hover:bg-rose-500/10 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : overview && section === 'media' ? (
        <div className="space-y-4">
          {[
            { kind: 'video' as const, heading: 'Long Videos', items: overview.videos },
            { kind: 'reel' as const, heading: 'Reels', items: overview.reels },
          ].map((group) => (
            <div
              key={group.kind}
              className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-[var(--ink-faint)] font-bold text-xs uppercase tracking-wider text-[var(--ink-medium)]">
                {group.heading} ({group.items.length})
              </div>
              {group.items.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--ink-medium)]">
                  No {group.heading.toLowerCase()} stored in Firestore.
                </div>
              ) : (
                <div className="divide-y divide-[var(--ink-faint)]">
                  {group.items.map((item) => {
                    const vis = item.visibility || 'public';
                    const delKey = `${group.kind}:${item.id}`;
                    return (
                      <div
                        key={item.id}
                        className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[var(--ink)] truncate">
                            {item.title || item.id}
                          </div>
                          <div className="text-xs text-[var(--ink-medium)] flex flex-wrap items-center gap-2 mt-0.5">
                            <span className="font-mono">{item.id}</span>
                            <span>·</span>
                            <span>{(item.views || 0).toLocaleString()} views</span>
                            <span>·</span>
                            <span className="uppercase font-bold text-[#155EEF] dark:text-[#00CFE8]">
                              {vis}
                            </span>
                            {item.isTrending && (
                              <span className="inline-flex items-center gap-1 text-amber-500 font-bold">
                                <Flame className="h-3 w-3" /> Trending
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              handleMediaModeration(group.kind, item.id, {
                                visibility: vis === 'public' ? 'private' : 'public',
                              })
                            }
                            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] px-3 py-1 text-xs font-semibold hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            {vis === 'public' ? <Lock className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            <span>{vis === 'public' ? 'Make Private' : 'Make Public'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              handleMediaModeration(group.kind, item.id, {
                                isTrending: !item.isTrending,
                              })
                            }
                            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] px-3 py-1 text-xs font-semibold hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            <Flame className="h-3.5 w-3.5 text-amber-500" />
                            <span>{item.isTrending ? 'Unfeature' : 'Feature'}</span>
                          </button>

                          {confirmDeleteKey === delKey ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => handleDeleteMedia(group.kind, item.id)}
                                className="min-h-[34px] rounded-xl bg-rose-600 px-3 py-1 text-xs font-bold text-white cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="min-h-[34px] rounded-xl border border-[var(--ink-faint)] px-2.5 py-1 text-xs cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(delKey)}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-rose-500/30 text-rose-500 px-3 py-1 text-xs font-semibold hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : overview && section === 'channels' ? (
        <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] divide-y divide-[var(--ink-faint)] overflow-hidden">
          {overview.channels.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--ink-medium)]">
              No channels found in Firestore.
            </div>
          ) : (
            overview.channels.map((ch) => (
              <div key={ch.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[var(--ink)] truncate">{ch.name || ch.id}</span>
                    {ch.verified && <BadgeCheck className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />}
                    {ch.suspended && (
                      <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-500">
                        SUSPENDED
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--ink-medium)]">
                    {ch.handle} · Owner UID: <span className="font-mono">{ch.ownerId || '—'}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === ch.id}
                    onClick={() => handleChannelUpdate(ch.id, { verified: !ch.verified })}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] px-3 py-1.5 text-xs font-bold hover:bg-[var(--card-hover)] cursor-pointer"
                  >
                    <BadgeCheck className="h-3.5 w-3.5 text-[#155EEF]" />
                    <span>{ch.verified ? 'Remove Verification' : 'Verify Creator'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === ch.id}
                    onClick={() => handleChannelUpdate(ch.id, { suspended: !ch.suspended })}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      ch.suspended
                        ? 'bg-emerald-600 text-white'
                        : 'border border-rose-500/30 text-rose-500 hover:bg-rose-500/10'
                    }`}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>{ch.suspended ? 'Unsuspend' : 'Suspend'}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : overview && section === 'comments' ? (
        <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] divide-y divide-[var(--ink-faint)] overflow-hidden">
          {overview.comments.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--ink-medium)]">
              No comments found in Firestore.
            </div>
          ) : (
            overview.comments.map((cm) => {
              const delKey = `comment:${cm.id}`;
              return (
                <div key={cm.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--ink)]">
                      {cm.authorName || 'User'} <span className="font-mono text-[11px] text-[var(--ink-medium)]">({cm.targetId})</span>
                    </div>
                    <p className="text-xs text-[var(--ink-medium)] mt-0.5 break-words">{cm.content}</p>
                  </div>
                  {confirmDeleteKey === delKey ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === cm.id}
                        onClick={() => handleDeleteComment(cm.id)}
                        className="min-h-[34px] rounded-xl bg-rose-600 px-3 py-1 text-xs font-bold text-white cursor-pointer"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(null)}
                        className="min-h-[34px] rounded-xl border border-[var(--ink-faint)] px-2.5 py-1 text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(delKey)}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-rose-500/30 text-rose-500 px-3 py-1 text-xs font-semibold hover:bg-rose-500/10 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : overview && section === 'payouts' ? (() => {
        const mon = overview.monetization;
        const totalRevenueUsd = mon?.totalPlatformRevenueUsd ?? 0;
        const totalCreatorShareUsd = mon?.totalCreatorShareUsd ?? 0;
        const totalOwnerShareUsd = mon?.totalOwnerShareUsd ?? 0;
        const totalPendingWithdrawalsUsd = mon?.totalPendingWithdrawalsUsd ?? 0;
        const totalPaidOutUsd = mon?.totalPaidOutUsd ?? 0;
        const creatorSummaries = mon?.creatorSummaries || [];
        const creatorMediaOptions = [
          ...overview.videos
            .filter((v) => !creditUid.trim() || v.ownerId === creditUid.trim() || v.userId === creditUid.trim())
            .map((v) => ({ id: v.id, title: v.title || v.id, type: 'Video' })),
          ...overview.reels
            .filter((r) => !creditUid.trim() || r.ownerId === creditUid.trim() || r.userId === creditUid.trim())
            .map((r) => ({ id: r.id, title: r.title || r.id, type: 'Reel' })),
        ];

        const filteredWithdrawals = overview.withdrawals.filter((w) => {
          const matchesStatus = withdrawalFilter === 'all' || w.status === withdrawalFilter;
          const q = historySearch.trim().toLowerCase();
          const matchesQuery =
            !q ||
            w.creatorUid?.toLowerCase().includes(q) ||
            w.creatorEmail?.toLowerCase().includes(q) ||
            w.payoutAccountMasked?.toLowerCase().includes(q) ||
            w.paymentReference?.toLowerCase().includes(q) ||
            w.id.toLowerCase().includes(q);
          return matchesStatus && matchesQuery;
        });

        const filteredLedger = overview.ledger.filter((entry) => {
          const q = historySearch.trim().toLowerCase();
          if (!q) return true;
          return (
            entry.creatorUid?.toLowerCase().includes(q) ||
            entry.mediaTitle?.toLowerCase().includes(q) ||
            entry.mediaId?.toLowerCase().includes(q) ||
            entry.note?.toLowerCase().includes(q) ||
            entry.sourceType?.toLowerCase().includes(q)
          );
        });

        return (
          <div className="space-y-6">
            {!overview.stats.adminLedgerAccessible && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-500 font-semibold flex items-start gap-2.5">
                <EyeOff className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Verified ledger and withdrawal writes require Firestore Admin SDK permissions (`roles/datastore.user` on `gen-lang-client-0261415020`) or approved `firestore.rules` rules.
                </span>
              </div>
            )}

            {/* Platform Revenue & 30/70 Share KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                  Total Platform Revenue (100%)
                </div>
                <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-[var(--ink)]">
                  {formatUsdCurrency(totalRevenueUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  Across {overview.ledger.length} verified ledger entries
                </p>
              </div>

              <div className="rounded-2xl border border-[#155EEF]/40 bg-[#155EEF]/[0.06] p-5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#155EEF] dark:text-[#00CFE8]">
                  Creator Share (30%)
                </div>
                <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-[#155EEF] dark:text-[#00CFE8]">
                  {formatUsdCurrency(totalCreatorShareUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  {creatorSummaries.length} monetized creators tracked
                </p>
              </div>

              <div className="rounded-2xl border border-[#713BFF]/40 bg-[#713BFF]/[0.06] p-5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#713BFF] dark:text-[#A78BFA]">
                  VIO Owner Share (70%)
                </div>
                <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-[#713BFF] dark:text-[#A78BFA]">
                  {formatUsdCurrency(totalOwnerShareUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  Net retained platform margin
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-500/35 bg-[var(--surface)] p-5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-500">
                  Payouts Settled / Pending
                </div>
                <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-emerald-500">
                  {formatUsdCurrency(totalPaidOutUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  Awaiting payout: {formatUsdCurrency(totalPendingWithdrawalsUsd)}
                </p>
              </div>
            </div>

            {/* Credit Verified Earnings Form */}
            <form
              onSubmit={handleCreditSubmit}
              className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 space-y-4"
            >
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  Credit Verified Creator Earnings (30% Creator / 70% VIO Owner)
                </h3>
                <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                  Server computes the exact 30/70 split, validates media ownership, and blocks duplicate submissions via idempotency keys.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Creator Firebase UID"
                  value={creditUid}
                  onChange={(e) => setCreditUid(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
                />
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  placeholder="Gross USD"
                  value={creditGross}
                  onChange={(e) => setCreditGross(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs font-mono font-bold tabular-nums text-[var(--ink)]"
                />
                <select
                  value={creditSource}
                  onChange={(e) => setCreditSource(e.target.value as any)}
                  className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="ad_revenue">Watch Page Ad Revenue</option>
                  <option value="reels_bonus">Reels Feed Revenue</option>
                  <option value="membership">Memberships / Fan Funding</option>
                  <option value="manual_adjustment">Manual Verified Adjustment</option>
                </select>
                <select
                  value={creditMediaId}
                  onChange={(e) => setCreditMediaId(e.target.value)}
                  aria-label="Attribute to Video or Reel (Optional)"
                  className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="">Channel-wide (no specific video/reel)</option>
                  {creatorMediaOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      [{m.type}] {m.title}
                    </option>
                  ))}
                </select>
                <select
                  value={creditSettlementStatus}
                  onChange={(e) => setCreditSettlementStatus(e.target.value as 'available' | 'pending')}
                  aria-label="Settlement status"
                  className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="available">Available (Withdrawable)</option>
                  <option value="pending">Pending Settlement Hold</option>
                </select>
                <input
                  type="text"
                  placeholder="Ledger note (optional)"
                  value={creditNote}
                  onChange={(e) => setCreditNote(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div className="text-xs text-[var(--ink-medium)] font-mono tabular-nums">
                  Split preview: <strong className="text-[#155EEF] dark:text-[#00CFE8]">{previewSplit.formattedCreatorShare} Creator (30%)</strong> ·{' '}
                  <strong className="text-[#713BFF] dark:text-[#A78BFA]">{previewSplit.formattedPlatformShare} Owner (70%)</strong>
                </div>
                <button
                  type="submit"
                  disabled={busyId === 'credit-form'}
                  className="min-h-[40px] rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-5 py-2 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {busyId === 'credit-form' ? 'Recording...' : 'Record Verified Credit'}
                </button>
              </div>
            </form>

            {/* All Creators Earnings Breakdown Table */}
            <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--ink-faint)] flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                  All Creator Earnings & Balances ({creatorSummaries.length})
                </h3>
                <span className="text-[11px] text-[var(--ink-medium)]">
                  Click any creator row to pre-fill UID above
                </span>
              </div>
              {creatorSummaries.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--ink-medium)]">
                  No verified creator earnings recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--bg)] text-[var(--ink-medium)] uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="p-3.5 pl-5">Creator</th>
                        <th className="p-3.5 text-right">Gross (100%)</th>
                        <th className="p-3.5 text-right text-[#155EEF] dark:text-[#00CFE8]">Creator (30%)</th>
                        <th className="p-3.5 text-right text-[#713BFF] dark:text-[#A78BFA]">Owner (70%)</th>
                        <th className="p-3.5 text-right">Pending</th>
                        <th className="p-3.5 text-right">Available</th>
                        <th className="p-3.5 pr-5 text-right">Paid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ink-faint)]">
                      {creatorSummaries.map((c) => (
                        <tr
                          key={c.creatorUid}
                          onClick={() => setCreditUid(c.creatorUid)}
                          className="hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                        >
                          <td className="p-3.5 pl-5">
                            <div className="font-bold text-[var(--ink)]">{c.creatorName}</div>
                            <div className="font-mono text-[10px] text-[var(--ink-medium)]">
                              {c.creatorUid}{c.creatorHandle ? ` · ${c.creatorHandle}` : ''}
                            </div>
                          </td>
                          <td className="p-3.5 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                            {formatUsdCurrency(c.grossUsd)}
                          </td>
                          <td className="p-3.5 text-right font-mono font-bold tabular-nums text-[#155EEF] dark:text-[#00CFE8]">
                            {formatUsdCurrency(c.creatorShareUsd)}
                          </td>
                          <td className="p-3.5 text-right font-mono font-bold tabular-nums text-[#713BFF] dark:text-[#A78BFA]">
                            {formatUsdCurrency(c.ownerShareUsd)}
                          </td>
                          <td className="p-3.5 text-right font-mono tabular-nums text-amber-500">
                            {formatUsdCurrency(c.pendingEarningsUsd)}
                          </td>
                          <td className="p-3.5 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                            {formatUsdCurrency(c.availableBalanceUsd)}
                          </td>
                          <td className="p-3.5 pr-5 text-right font-mono font-bold tabular-nums text-emerald-500">
                            {formatUsdCurrency(c.lifetimePaidUsd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Withdrawal Review Queue & Complete Payment History Controls */}
            <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--ink-faint)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                    Withdrawal Requests & Payment History ({filteredWithdrawals.length})
                  </h3>
                  <p className="text-[11px] text-[var(--ink-medium)] mt-0.5">
                    Amounts are accounted in USD (min $100.00 USD). Complete manual UPI/INR or bank transfer first, then enter the real UTR / transaction reference to record settlement.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Search UID, ref, or email..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="min-h-[34px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-1 text-xs text-[var(--ink)]"
                  />
                  <div className="flex items-center gap-1">
                    {[
                      { id: 'all' as const, label: 'All' },
                      { id: 'pending_admin_review' as const, label: 'Pending' },
                      { id: 'approved' as const, label: 'Approved' },
                      { id: 'paid_manual' as const, label: 'Paid' },
                      { id: 'rejected' as const, label: 'Rejected' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setWithdrawalFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          withdrawalFilter === f.id
                            ? 'bg-[#155EEF] text-white'
                            : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {filteredWithdrawals.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--ink-medium)]">
                  No withdrawal requests match the selected filter.
                </div>
              ) : (
                <div className="divide-y divide-[var(--ink-faint)]">
                  {filteredWithdrawals.map((reqItem) => {
                    const isSettled = reqItem.status === 'paid_manual' || reqItem.status === 'rejected';
                    const isPaid = reqItem.status === 'paid_manual';
                    const isApproved = reqItem.status === 'approved';
                    const statusStyle = isPaid
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : isApproved
                      ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                      : reqItem.status === 'rejected'
                      ? 'bg-rose-500/15 text-rose-500'
                      : 'bg-amber-500/15 text-amber-500';
                    const createdLabel = reqItem.createdAt
                      ? new Date(reqItem.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                      : '';
                    return (
                      <div
                        key={reqItem.id}
                        className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-black font-mono text-[var(--ink)] tabular-nums">
                              {formatUsdCurrency(reqItem.amountUsd)}
                            </span>
                            <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${statusStyle}`}>
                              {reqItem.status === 'paid_manual'
                                ? 'Paid (Settled)'
                                : reqItem.status === 'pending_admin_review'
                                ? 'Pending Review'
                                : reqItem.status}
                            </span>
                            {createdLabel && (
                              <span className="text-[11px] text-[var(--ink-medium)]">{createdLabel}</span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--ink-medium)] mt-0.5">
                            UID: <span className="font-mono text-[var(--ink)]">{reqItem.creatorUid}</span> ·{' '}
                            {reqItem.payoutMethod.toUpperCase()} (<span className="font-mono">{reqItem.payoutAccountMasked}</span>)
                          </div>
                          {reqItem.paymentReference && (
                            <div className="text-[11px] font-mono text-emerald-500 mt-0.5">
                              Payment Ref: {reqItem.paymentReference}
                              {reqItem.paidAt ? ` · Paid ${new Date(reqItem.paidAt).toLocaleDateString()}` : ''}
                            </div>
                          )}
                          {reqItem.adminNote && (
                            <div className="text-[11px] text-[var(--ink-medium)] mt-0.5">
                              Note: {reqItem.adminNote}
                            </div>
                          )}
                        </div>

                        {isSettled ? (
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)] shrink-0">
                            {isPaid ? 'Locked · Payout Settled' : 'Locked · Rejected'}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <input
                              type="text"
                              placeholder="Required UTR / Bank Ref..."
                              value={payoutRefDrafts[reqItem.id] ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setPayoutRefDrafts((prev) => ({ ...prev, [reqItem.id]: val }));
                                if (confirmPaidId === reqItem.id && val.trim().length < 4) {
                                  setConfirmPaidId(null);
                                }
                              }}
                              className="min-h-[34px] w-40 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-2.5 py-1 text-xs font-mono text-[var(--ink)]"
                            />
                            <input
                              type="text"
                              placeholder="Admin note..."
                              value={payoutNoteDrafts[reqItem.id] ?? reqItem.adminNote ?? ''}
                              onChange={(e) =>
                                setPayoutNoteDrafts((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                              }
                              className="min-h-[34px] w-36 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--ink)]"
                            />
                            {!isApproved && confirmPaidId !== reqItem.id && (
                              <button
                                type="button"
                                disabled={busyId === reqItem.id}
                                onClick={() => handleWithdrawalUpdate(reqItem.id, 'approved')}
                                className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-[#155EEF]/40 text-[#155EEF] dark:text-[#00CFE8] px-3 py-1 text-xs font-bold hover:bg-[#155EEF]/10 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Approve</span>
                              </button>
                            )}
                            {confirmPaidId === reqItem.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busyId === reqItem.id}
                                  onClick={() => handleWithdrawalUpdate(reqItem.id, 'paid_manual')}
                                  className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1 text-xs font-bold hover:bg-emerald-500 cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Confirm Transfer Paid</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === reqItem.id}
                                  onClick={() => setConfirmPaidId(null)}
                                  className="min-h-[34px] rounded-xl border border-[var(--ink-faint)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === reqItem.id}
                                onClick={() => {
                                  const refVal = (payoutRefDrafts[reqItem.id] || '').trim();
                                  if (refVal.length < 4) {
                                    setErrorMsg(
                                      'Enter the actual UPI UTR, IMPS/bank, or PayPal transaction reference (at least 4 characters) after transferring funds.'
                                    );
                                    return;
                                  }
                                  setErrorMsg(null);
                                  setConfirmPaidId(reqItem.id);
                                }}
                                className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1 text-xs font-bold hover:bg-emerald-500 cursor-pointer"
                              >
                                <DollarSign className="h-3.5 w-3.5" />
                                <span>Mark Paid</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyId === reqItem.id}
                              onClick={() => {
                                setConfirmPaidId(null);
                                handleWithdrawalUpdate(reqItem.id, 'rejected');
                              }}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-rose-500/30 text-rose-500 px-3 py-1 text-xs font-bold hover:bg-rose-500/10 cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Complete Revenue Ledger History */}
            <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--ink-faint)] flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                  Platform Revenue Ledger History ({filteredLedger.length})
                </h3>
              </div>
              {filteredLedger.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--ink-medium)]">
                  No revenue ledger entries match your search.
                </div>
              ) : (
                <div className="divide-y divide-[var(--ink-faint)] max-h-[360px] overflow-y-auto">
                  {filteredLedger.map((entry) => (
                    <div key={entry.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-[var(--ink)] capitalize">
                            {entry.sourceType.replace(/_/g, ' ')}
                          </span>
                          {entry.mediaType && (
                            <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]">
                              {entry.mediaType}
                            </span>
                          )}
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              entry.settlementStatus === 'pending'
                                ? 'bg-amber-500/15 text-amber-500'
                                : 'bg-emerald-500/15 text-emerald-500'
                            }`}
                          >
                            {entry.settlementStatus === 'pending' ? 'pending' : 'available'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--ink-medium)] truncate mt-0.5">
                          Creator: <span className="font-mono">{entry.creatorUid}</span>
                          {entry.mediaTitle ? ` · ${entry.mediaTitle}` : ''}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="font-bold text-[var(--ink)]">
                          Gross {formatUsdCurrency(entry.grossUsd)}
                        </div>
                        <div className="text-[11px] text-[var(--ink-medium)]">
                          Creator {formatUsdCurrency(entry.creatorShareUsd)} · Owner {formatUsdCurrency(entry.platformShareUsd)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })() : null}
    </div>
  );
};
