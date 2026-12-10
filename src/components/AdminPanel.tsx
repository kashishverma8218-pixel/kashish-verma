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

  // Credit earnings form
  const [creditUid, setCreditUid] = useState('');
  const [creditGross, setCreditGross] = useState('100');
  const [creditSource, setCreditSource] = useState<'ad_revenue' | 'reels_bonus' | 'membership' | 'manual_adjustment'>('ad_revenue');
  const [creditNote, setCreditNote] = useState('');
  const [reportNoteDrafts, setReportNoteDrafts] = useState<Record<string, string>>({});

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
    setBusyId('credit-form');
    setErrorMsg(null);
    try {
      const amount = parseFloat(creditGross);
      await adminCreditCreatorEarnings({
        creatorUid: creditUid.trim(),
        grossUsd: amount,
        sourceType: creditSource,
        note: creditNote.trim(),
      });
      setCreditNote('');
      notifyStatus('Verified revenue ledger entry recorded (30% Creator / 70% Platform).');
      await loadOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not record revenue credit.');
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdrawalUpdate = async (requestId: string, status: WithdrawalStatus) => {
    setBusyId(requestId);
    setErrorMsg(null);
    try {
      await adminUpdateWithdrawalStatus(requestId, status);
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
          { id: 'payouts' as const, label: `Earnings & Withdrawals (${overview?.withdrawals.length || 0})`, icon: DollarSign },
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
      ) : overview && section === 'payouts' ? (
        <div className="space-y-6">
          {!overview.stats.adminLedgerAccessible && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-500 font-semibold flex items-start gap-2.5">
              <EyeOff className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Verified ledger and withdrawal writes require Firestore Admin SDK permissions (`roles/datastore.user` on `gen-lang-client-0261415020`) or approved `firestore.rules` rules.
              </span>
            </div>
          )}

          {/* Credit Verified Earnings Form */}
          <form
            onSubmit={handleCreditSubmit}
            className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-[var(--ink)]">
                Credit Verified Creator Earnings (30% Creator / 70% Platform)
              </h3>
              <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                Record verified ad or membership revenue for a creator UID. Server enforces exact 30/70 split.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                placeholder="Creator Firebase UID"
                value={creditUid}
                onChange={(e) => setCreditUid(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              />
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="Gross USD"
                value={creditGross}
                onChange={(e) => setCreditGross(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              />
              <select
                value={creditSource}
                onChange={(e) => setCreditSource(e.target.value as any)}
                className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                <option value="ad_revenue">Watch Page Ad Revenue</option>
                <option value="reels_bonus">Reels Feed Ad Revenue</option>
                <option value="membership">Memberships / Fan Funding</option>
                <option value="manual_adjustment">Manual Verified Adjustment</option>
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
              <div className="text-xs text-[var(--ink-medium)]">
                Split preview: <strong className="text-emerald-500">{previewSplit.formattedCreatorShare} Creator (30%)</strong> ·{' '}
                <strong className="text-[var(--ink)]">{previewSplit.formattedPlatformShare} Platform (70%)</strong>
              </div>
              <button
                type="submit"
                disabled={busyId === 'credit-form'}
                className="min-h-[40px] rounded-full bg-[#155EEF] px-5 py-2 text-xs font-bold text-white hover:bg-[#0F4ACC] disabled:opacity-50 cursor-pointer"
              >
                {busyId === 'credit-form' ? 'Recording...' : 'Record Verified Credit'}
              </button>
            </div>
          </form>

          {/* Withdrawal Requests Queue */}
          <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--ink-faint)] font-bold text-xs uppercase tracking-wider text-[var(--ink-medium)]">
              Creator Withdrawal Requests ({overview.withdrawals.length})
            </div>
            {overview.withdrawals.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--ink-medium)]">
                No withdrawal requests submitted yet.
              </div>
            ) : (
              <div className="divide-y divide-[var(--ink-faint)]">
                {overview.withdrawals.map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-[var(--ink)] tabular-nums">
                          {formatUsdCurrency(reqItem.amountUsd)}
                        </span>
                        <span className="rounded-md bg-[#155EEF]/15 px-2 py-0.5 text-[10px] font-bold uppercase text-[#155EEF] dark:text-[#00CFE8]">
                          {reqItem.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--ink-medium)] mt-0.5">
                        UID: <span className="font-mono">{reqItem.creatorUid}</span> · {reqItem.payoutMethod.toUpperCase()} ({reqItem.payoutAccountMasked})
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === reqItem.id}
                        onClick={() => handleWithdrawalUpdate(reqItem.id, 'approved')}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 text-emerald-500 px-3 py-1 text-xs font-bold hover:bg-emerald-500/10 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === reqItem.id}
                        onClick={() => handleWithdrawalUpdate(reqItem.id, 'paid_manual')}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1 text-xs font-bold hover:bg-emerald-500 cursor-pointer"
                      >
                        <DollarSign className="h-3.5 w-3.5" />
                        <span>Mark Paid</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === reqItem.id}
                        onClick={() => handleWithdrawalUpdate(reqItem.id, 'rejected')}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-rose-500/30 text-rose-500 px-3 py-1 text-xs font-bold hover:bg-rose-500/10 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
