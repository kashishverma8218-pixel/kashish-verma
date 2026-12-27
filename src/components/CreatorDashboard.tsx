import React, { useState, useEffect, useRef } from 'react';
import {
  LayoutDashboard,
  Film,
  BarChart3,
  Paintbrush,
  MessageSquare,
  Upload,
  Plus,
  Play,
  Edit3,
  Trash2,
  Copy,
  Check,
  Globe,
  EyeOff,
  Lock,
  ArrowUpRight,
  TrendingUp,
  Clock,
  Users,
  Eye,
  ThumbsUp,
  Search,
  CheckCircle2,
  Save,
  Sparkles,
  DollarSign,
  Wand2,
  Scissors,
  Subtitles,
  Palette,
  Smartphone,
  Volume2,
  Maximize2,
  SlidersHorizontal,
  RefreshCw,
  Download,
  Activity,
  Clapperboard,
  Award,
  Wallet,
  CreditCard,
  ShieldCheck,
  HeartHandshake,
  ShieldAlert,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { VideoItem, ReelItem, Channel, Comment } from '../types/video';
import { formatTime } from '../utils/formatTime';
import { sanitizePlayableVideoUrl } from '../services/streamingService';
import { formatViews, formatSubscribers } from '../utils/formatters';
import { EditVideoModal } from './EditVideoModal';
import {
  calculateRevenueSplit,
  estimateEarningsFromViews,
  formatUsdCurrency,
  MIN_WITHDRAWAL_THRESHOLD_USD,
  MonetizationSummaryResponse,
} from '../utils/revenueSharing';
import { HlsStreamingMetricsPanel } from './HlsStreamingMetricsPanel';
import { uploadImageAsset } from '../services/firebaseDatabaseService';
import { useLanguage } from '../context/LanguageContext';
import { auth } from '../firebase';
import {
  fetchMonetizationSummary,
  saveCreatorPayoutProfile,
  submitWithdrawalRequest,
  verifyAdminSessionOnServer,
} from '../services/managementService';
import { AdminPanel } from './AdminPanel';
import { DEFAULT_AVATAR_URL, DEFAULT_POSTER_URL } from '../utils/defaultAssets';

const FALLBACK_POSTER = DEFAULT_POSTER_URL;
const FALLBACK_AVATAR = DEFAULT_AVATAR_URL;

interface CreatorDashboardProps {
  channel: Channel;
  videos: VideoItem[];
  reels?: ReelItem[];
  comments: Record<string, Comment[]>;
  onPlayVideo: (video: VideoItem) => void;
  onPlayReel?: (reelId: string) => void;
  onOpenUpload: (target?: 'video' | 'reel') => void;
  onUpdateVideo: (video: VideoItem) => void;
  onDeleteVideo: (videoId: string) => void;
  onUpdateReel?: (reel: ReelItem) => void;
  onDeleteReel?: (reelId: string) => void;
  onUpdateChannel: (channel: Channel) => void;
  onDeleteComment: (videoId: string, commentId: string) => void;
}

export const CreatorDashboard: React.FC<CreatorDashboardProps> = ({
  channel,
  videos,
  reels = [],
  comments,
  onPlayVideo,
  onPlayReel,
  onOpenUpload,
  onUpdateVideo,
  onDeleteVideo,
  onUpdateReel,
  onDeleteReel,
  onUpdateChannel,
  onDeleteComment,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<
    'overview' | 'content' | 'analytics' | 'hls-metrics' | 'customization' | 'comments' | 'monetization' | 'ai-editor' | 'admin'
  >('overview');
  const [contentMediaType, setContentMediaType] = useState<'videos' | 'reels'>('videos');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'public' | 'unlisted' | 'private'>('all');
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isOwnerAdmin, setIsOwnerAdmin] = useState(false);

  // Server-backed Monetization & Payout State
  const [calcEarningsInput, setCalcEarningsInput] = useState<number>(3500);
  const [monetizationSummary, setMonetizationSummary] = useState<MonetizationSummaryResponse | null>(null);
  const [monetizationLoading, setMonetizationLoading] = useState(false);
  const [monetizationError, setMonetizationError] = useState<string | null>(null);
  const [payoutMethod, setPayoutMethod] = useState<'bank' | 'upi' | 'paypal'>('upi');
  const [payoutAccount, setPayoutAccount] = useState<string>('');
  const [payoutHolderName, setPayoutHolderName] = useState<string>('');
  const [payoutSaving, setPayoutSaving] = useState(false);
  const [payoutSavedMsg, setPayoutSavedMsg] = useState<string | null>(null);
  const [withdrawAmount, setWithdrawAmount] = useState<string>('100');
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false);
  const [withdrawMsg, setWithdrawMsg] = useState<string | null>(null);
  const [monetizeFilter, setMonetizeFilter] = useState<'all' | 'videos' | 'reels'>('all');
  const [ledgerHistoryFilter, setLedgerHistoryFilter] = useState<'all' | 'video' | 'reel' | 'pending' | 'available'>('all');
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<'all' | 'pending_admin_review' | 'approved' | 'paid_manual' | 'rejected'>('all');

  const refreshMonetization = async () => {
    if (!auth.currentUser?.uid) {
      setMonetizationSummary(null);
      return;
    }
    setMonetizationLoading(true);
    setMonetizationError(null);
    try {
      const summary = await fetchMonetizationSummary();
      setMonetizationSummary(summary);
      if (summary.payoutProfile) {
        setPayoutMethod(summary.payoutProfile.method);
        setPayoutAccount(summary.payoutProfile.account);
        setPayoutHolderName(summary.payoutProfile.holderName || '');
      }
    } catch (err: any) {
      setMonetizationError(err?.message || 'Unable to load verified earnings ledger.');
    } finally {
      setMonetizationLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    verifyAdminSessionOnServer()
      .then((res) => {
        if (active) setIsOwnerAdmin(Boolean(res.isAdmin));
      })
      .catch(() => {
        if (active) setIsOwnerAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [channel.id]);

  useEffect(() => {
    refreshMonetization();
  }, [channel.id]);

  const handleSavePayoutMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    setMonetizationError(null);
    setPayoutSavedMsg(null);
    setPayoutSaving(true);
    try {
      const res = await saveCreatorPayoutProfile({
        method: payoutMethod,
        account: payoutAccount.trim(),
        holderName: payoutHolderName.trim(),
      });
      setPayoutSavedMsg(
        res.dedicatedCollectionSaved
          ? `Payout method verified and saved (${res.payoutProfile.accountMasked || res.payoutProfile.method.toUpperCase()}).`
          : 'Payout method saved to your private account profile.'
      );
      await refreshMonetization();
    } catch (err: any) {
      setMonetizationError(err?.message || 'Could not save payout method.');
    } finally {
      setPayoutSaving(false);
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (withdrawSubmitting) return;
    setMonetizationError(null);
    setWithdrawMsg(null);

    if (!monetizationSummary?.payoutProfile?.accountMasked) {
      setMonetizationError('Save a verified payout method (UPI ID, Bank/IMPS, or PayPal) before requesting a withdrawal.');
      return;
    }

    const numeric = parseFloat(withdrawAmount);
    const minUsd = monetizationSummary?.minimumWithdrawalUsd ?? 100;
    const availUsd = monetizationSummary?.verifiedLedger?.availableBalanceUsd ?? 0;
    if (!Number.isFinite(numeric) || numeric < minUsd) {
      setMonetizationError(`Minimum withdrawal threshold is ${formatUsdCurrency(minUsd)} USD.`);
      return;
    }
    if (numeric > availUsd) {
      setMonetizationError(
        `Requested ${formatUsdCurrency(numeric)} USD exceeds your available balance of ${formatUsdCurrency(availUsd)} USD.`
      );
      return;
    }

    setWithdrawSubmitting(true);
    try {
      const idemKey = `wd_req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const res = await submitWithdrawalRequest(numeric, idemKey);
      setWithdrawMsg(
        `Withdrawal request ${res.withdrawalRequest.id} submitted for owner review (${formatUsdCurrency(
          res.withdrawalRequest.amountUsd
        )} USD -> ${res.withdrawalRequest.payoutAccountMasked}).`
      );
      await refreshMonetization();
    } catch (err: any) {
      setMonetizationError(err?.message || 'Could not submit withdrawal request.');
    } finally {
      setWithdrawSubmitting(false);
    }
  };

  // Studio Color & Framing Lab State
  const [selectedEditorVideoId, setSelectedEditorVideoId] = useState<string>(
    videos.find((v) => v.channelId === channel.id)?.id || videos[0]?.id || ''
  );
  const DEFAULT_STUDIO_TOOLS = {
    autoCut: false,
    autoCaptions: true,
    lutGrade: true,
    audioDucking: false,
    highlights: false,
    shortsFormat: false,
    autoZoom: false,
    sfxEnhance: true,
  };
  const [aiTools, setAiTools] = useState(DEFAULT_STUDIO_TOOLS);
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<string | null>(null);

  // Customization Form State
  const [channelName, setChannelName] = useState(channel.name);
  const [channelHandle, setChannelHandle] = useState(channel.handle);
  const [channelBio, setChannelBio] = useState(channel.bio);
  const [channelAvatar, setChannelAvatar] = useState(channel.avatar);
  const [channelBanner, setChannelBanner] = useState(channel.banner);
  const [customizationSaved, setCustomizationSaved] = useState(false);
  const [customUploadError, setCustomUploadError] = useState<string | null>(null);
  const [customUploading, setCustomUploading] = useState<'avatar' | 'banner' | null>(null);
  const avatarUploadRef = useRef<HTMLInputElement>(null);
  const bannerUploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setChannelName(channel.name);
    setChannelHandle(channel.handle);
    setChannelBio(channel.bio);
    setChannelAvatar(channel.avatar);
    setChannelBanner(channel.banner);
  }, [channel]);

  useEffect(() => {
    const channelMatch = videos.find((v) => v.channelId === channel.id);
    if (!videos.some((v) => v.id === selectedEditorVideoId && v.channelId === channel.id)) {
      setSelectedEditorVideoId(channelMatch?.id || videos[0]?.id || '');
    }
  }, [channel.id, videos, selectedEditorVideoId]);

  useEffect(() => {
    if (!selectedEditorVideoId) return;
    try {
      const savedMap = JSON.parse(localStorage.getItem('vio_studio_lab_presets') || '{}');
      if (savedMap[selectedEditorVideoId]) {
        setAiTools({ ...DEFAULT_STUDIO_TOOLS, ...savedMap[selectedEditorVideoId] });
      } else {
        setAiTools(DEFAULT_STUDIO_TOOLS);
      }
    } catch {
      // ignore
    }
  }, [selectedEditorVideoId]);

  const handleChannelImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'avatar' | 'banner'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCustomUploadError(null);
    setCustomUploading(field);
    try {
      const res = await uploadImageAsset(file, 'profileImages');
      if (field === 'avatar') setChannelAvatar(res.url);
      else setChannelBanner(res.url);
    } catch (err: any) {
      setCustomUploadError(err?.message || 'Could not process image file.');
    } finally {
      setCustomUploading(null);
    }
  };

  // Channel Specific Videos & Reels
  const channelVideos = videos.filter((v) => v.channelId === channel.id);
  const channelReels = reels.filter((r) => r.channelId === channel.id);
  const totalVideoViews = channelVideos.reduce((acc, v) => acc + (v.views || 0), 0);
  const totalReelViews = channelReels.reduce((acc, r) => acc + (r.views || 0), 0);
  const totalViews = totalVideoViews + totalReelViews;
  const totalLikes =
    channelVideos.reduce((acc, v) => acc + (v.likes || 0), 0) +
    channelReels.reduce((acc, r) => acc + (r.likes || 0), 0);
  const totalUploadsCount = channelVideos.length + channelReels.length;
  const avgViewsPerUpload = totalUploadsCount > 0 ? Math.round(totalViews / totalUploadsCount) : 0;
  const likeRatePct = totalViews > 0 ? ((totalLikes / totalViews) * 100).toFixed(1) : '0.0';
  const totalWatchHours = ((totalViews * 45) / 3600).toFixed(1);

  const hlsEnabledCount = channelVideos.filter((v) => Boolean(v.hlsManifestUrl)).length;
  const readyVideosCount = channelVideos.filter((v) => (v.transcodingStatus || 'ready') === 'ready').length;
  const processingVideosCount = channelVideos.filter((v) => v.transcodingStatus === 'processing').length;
  const failedVideosCount = channelVideos.filter((v) => v.transcodingStatus === 'failed').length;

  const latestVideo = channelVideos[0];

  // Filtered Content
  const filteredContent = channelVideos.filter((v) => {
    const matchesSearch =
      v.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (v.description && v.description.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesVis =
      visibilityFilter === 'all' || (v.visibility || 'public') === visibilityFilter;
    return matchesSearch && matchesVis;
  });

  const filteredReels = channelReels.filter((r) => {
    const matchesSearch =
      r.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.description && r.description.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesVis =
      visibilityFilter === 'all' || (r.visibility || 'public') === visibilityFilter;
    return matchesSearch && matchesVis;
  });

  // All comments on channel's videos
  const channelComments: { comment: Comment; videoTitle: string }[] = [];
  channelVideos.forEach((v) => {
    const vComments = comments[v.id] || [];
    vComments.forEach((c) => {
      channelComments.push({ comment: c, videoTitle: v.title });
    });
  });

  const handleCopyLink = (videoId: string) => {
    const link = `${window.location.origin}${window.location.pathname}?v=${videoId}`;
    navigator.clipboard?.writeText(link);
    setCopiedId(videoId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSaveCustomization = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateChannel({
      ...channel,
      name: channelName.trim() || channel.name,
      handle: channelHandle.trim() || channel.handle,
      bio: channelBio.trim() || channel.bio,
      avatar: channelAvatar.trim() || channel.avatar,
      banner: channelBanner.trim() || channel.banner,
    });
    setCustomizationSaved(true);
    setTimeout(() => setCustomizationSaved(false), 2500);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-6">
      {/* Studio Header Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 shadow-sm transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src={channel.avatar || FALLBACK_AVATAR}
              alt={channel.name}
              referrerPolicy="no-referrer"
              onError={(e) => {
                const target = e.currentTarget;
                if (target.src !== FALLBACK_AVATAR) target.src = FALLBACK_AVATAR;
              }}
              className="h-16 w-16 rounded-2xl object-cover ring-2 ring-[var(--ink-faint)] shadow-md shrink-0"
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-black text-[var(--ink)] tracking-tight">
                  {channel.name} Studio
                </h1>
                <span className="rounded-md bg-[#155EEF]/15 px-2 py-0.5 text-[10px] font-bold text-[#155EEF] dark:text-[#00CFE8] uppercase tracking-wider">
                  Creator Dashboard
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-[var(--ink-medium)] flex-wrap">
                <span>{channel.handle}</span>
                <span aria-hidden="true">·</span>
                <span>{formatSubscribers(channel.subscribersCount)}</span>
                <span aria-hidden="true">·</span>
                <span>{channelVideos.length} videos · {channelReels.length} reels</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenUpload('video')}
              className="min-h-[44px] flex items-center gap-2 rounded-full border border-[var(--ink-faint)] bg-[var(--bg)] px-4 py-2 text-xs font-bold text-[var(--ink)] hover:bg-[var(--card-hover)] active:scale-95 transition-all cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>Upload Long Video</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenUpload('reel')}
              className="min-h-[44px] flex items-center gap-2 rounded-full bg-[#155EEF] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0F4ACC] active:scale-95 transition-all cursor-pointer"
            >
              <Clapperboard className="h-4 w-4" />
              <span>Upload Reels</span>
            </button>
          </div>
        </div>

        {/* Studio Navigation Tabs */}
        <div className="mt-6 flex items-center gap-2 overflow-x-auto border-t border-[var(--ink-faint)] pt-4 scrollbar-none">
          {[
            { id: 'overview', name: t('studio.dashboard', 'Dashboard'), icon: LayoutDashboard },
            { id: 'content', name: t('studio.content', 'Content Manager'), icon: Film },
            { id: 'analytics', name: t('studio.analytics', 'Channel Analytics'), icon: BarChart3 },
            { id: 'hls-metrics', name: t('studio.hlsMetrics', 'HLS Telemetry'), icon: Activity },
            { id: 'monetization', name: t('studio.monetization', 'Monetization (Earn)'), icon: DollarSign },
            { id: 'ai-editor', name: t('studio.colorLab', 'Color & Framing Lab'), icon: SlidersHorizontal },
            { id: 'comments', name: t('studio.comments', 'Comments'), icon: MessageSquare },
            { id: 'customization', name: t('studio.branding', 'Branding'), icon: Paintbrush },
            ...(isOwnerAdmin ? [{ id: 'admin', name: 'Owner Admin', icon: ShieldAlert }] : []),
          ].map((tab) => {
            const Icon = tab.icon;
            const isSel = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`min-h-[38px] flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  isSel
                    ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm shadow-[#155EEF]/25'
                    : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: DASHBOARD OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* KPI Analytics Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                <span>Total Views</span>
                <Eye className="h-4 w-4 text-[var(--link)]" />
              </div>
              <div className="mt-2 text-2xl font-black tabular-nums text-[var(--ink)]">
                {totalViews.toLocaleString()}
              </div>
              <div className="mt-1 flex items-center gap-1 text-xs text-[var(--ink-medium)] font-semibold">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
                <span className="tabular-nums">{avgViewsPerUpload.toLocaleString()} avg / upload</span>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                <span>Est. Watch Time</span>
                <Clock className="h-4 w-4 text-amber-500" />
              </div>
              <div className="mt-2 text-2xl font-black tabular-nums text-[var(--ink)]">
                {totalWatchHours} hrs
              </div>
              <div className="mt-1 flex items-center gap-1 text-xs text-[var(--ink-medium)] font-semibold">
                <span>Across {totalUploadsCount} total uploads</span>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                <span>Followers</span>
                <Users className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
              </div>
              <div className="mt-2 text-2xl font-black tabular-nums text-[var(--ink)]">
                {channel.subscribersCount.toLocaleString()}
              </div>
              <div className="mt-1 flex items-center gap-1 text-xs text-[var(--ink-medium)] font-semibold truncate">
                <span>{channel.handle}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                <span>Total Likes</span>
                <ThumbsUp className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="mt-2 text-2xl font-black tabular-nums text-[var(--ink)]">
                {totalLikes.toLocaleString()}
              </div>
              <div className="mt-1 flex items-center gap-1 text-xs text-emerald-500 font-semibold">
                <span className="tabular-nums">{likeRatePct}% like-to-view rate</span>
              </div>
            </div>
          </div>

          {/* 2-Column Split: Latest Video Performance & Quick Studio Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Latest Video Card */}
            <div className="lg:col-span-2 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--ink-faint)]">
                <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--ink)]">
                  Latest Video Performance
                </h3>
                <span className="text-xs text-[var(--ink-medium)]">Uploaded {latestVideo?.publishedAt || 'recently'}</span>
              </div>

              {latestVideo ? (
                <div className="mt-4 flex flex-col sm:flex-row gap-5 items-start">
                  <div
                    onClick={() => onPlayVideo(latestVideo)}
                    className="relative aspect-video w-full sm:w-56 shrink-0 overflow-hidden rounded-2xl bg-black cursor-pointer group"
                  >
                    <img
                      src={latestVideo.poster || FALLBACK_POSTER}
                      alt={latestVideo.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (target.src !== FALLBACK_POSTER) target.src = FALLBACK_POSTER;
                      }}
                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-8 w-8 fill-white text-white" />
                    </div>
                    <div className="absolute bottom-2 right-2 rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-mono text-white">
                      {formatTime(latestVideo.duration)}
                    </div>
                  </div>

                  <div className="flex-1 space-y-3">
                    <h4
                      onClick={() => onPlayVideo(latestVideo)}
                      className="text-base font-bold text-[var(--ink)] hover:text-[#155EEF] transition-colors cursor-pointer line-clamp-2"
                    >
                      {latestVideo.title}
                    </h4>

                    <div className="grid grid-cols-3 gap-2 py-2 border-y border-[var(--ink-faint)] text-xs">
                      <div>
                        <span className="text-[var(--ink-medium)] block text-[11px]">Ranking</span>
                        <strong className="font-bold text-[var(--ink)]">1 of {channelVideos.length}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--ink-medium)] block text-[11px]">Views</span>
                        <strong className="font-mono font-bold text-[var(--ink)]">
                          {formatViews(latestVideo.views)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--ink-medium)] block text-[11px]">Likes</span>
                        <strong className="font-mono font-bold text-[var(--ink)]">
                          {latestVideo.likes.toLocaleString()}
                        </strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onPlayVideo(latestVideo)}
                        className="min-h-[38px] rounded-full bg-[var(--ink)] px-4 py-1.5 text-xs font-bold text-[var(--bg)] hover:opacity-90 cursor-pointer"
                      >
                        Watch Video
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingVideo(latestVideo)}
                        className="min-h-[38px] rounded-full border border-[var(--ink-faint)] bg-[var(--bg)] px-4 py-1.5 text-xs font-bold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                      >
                        Edit Details
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-12 px-4 text-center">
                  <div className="h-14 w-14 rounded-2xl bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8] flex items-center justify-center mx-auto mb-3 shadow-xs">
                    <Film className="h-7 w-7" />
                  </div>
                  <h4 className="text-sm font-bold text-[var(--ink)]">No Videos Uploaded Yet</h4>
                  <p className="mt-1 text-xs text-[var(--ink-medium)] max-w-sm mx-auto">
                    Publish your first high-definition animation, VFX clip, or nature film to start tracking audience analytics.
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenUpload('video')}
                    className="mt-4 px-5 py-2 min-h-[42px] rounded-full bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer"
                  >
                    Upload First Video
                  </button>
                </div>
              )}
            </div>

            {/* Quick Actions & Tips (Aligned and perfectly proportioned) */}
            <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 shadow-xs space-y-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--ink)]">
                Creator Fast Actions
              </h3>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => onOpenUpload('video')}
                  className="group flex w-full items-center justify-between rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)] p-3.5 hover:border-[#155EEF]/40 hover:bg-[var(--card-hover)] transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--ink)] text-[var(--bg)] shadow-xs group-hover:scale-105 transition-transform">
                      <Upload className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)] truncate">Upload Long Video</div>
                      <div className="text-[11px] text-[var(--ink-medium)] truncate">16:9 widescreen · MP4, MOV, WebM</div>
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--ink-medium)] group-hover:text-[#155EEF] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all ml-2" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenUpload('reel')}
                  className="group flex w-full items-center justify-between rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)] p-3.5 hover:border-[#155EEF]/40 hover:bg-[var(--card-hover)] transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#155EEF] text-white shadow-xs group-hover:scale-105 transition-transform">
                      <Clapperboard className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)] truncate">Upload Reels</div>
                      <div className="text-[11px] text-[var(--ink-medium)] truncate">9:16 vertical feed · Up to 3 min</div>
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--ink-medium)] group-hover:text-[#155EEF] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all ml-2" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('customization')}
                  className="group flex w-full items-center justify-between rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)] p-3.5 hover:border-[#00CFE8]/40 hover:bg-[var(--card-hover)] transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00CFE8] text-[#080D1C] shadow-xs group-hover:scale-105 transition-transform">
                      <Paintbrush className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)] truncate">Channel Branding</div>
                      <div className="text-[11px] text-[var(--ink-medium)] truncate">Update banner, avatar & bio</div>
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--ink-medium)] group-hover:text-[#00CFE8] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all ml-2" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('monetization')}
                  className="group flex w-full items-center justify-between rounded-2xl border border-[#155EEF]/30 bg-[var(--bg)] p-3.5 hover:border-[#713BFF]/50 hover:bg-[var(--card-hover)] transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white shadow-xs group-hover:scale-105 transition-transform">
                      <DollarSign className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)] truncate">Creator Monetization</div>
                      <div className="text-[11px] text-[var(--ink-medium)] truncate tabular-nums">
                        {formatUsdCurrency(monetizationSummary?.verifiedLedger?.availableBalanceUsd ?? 0)} available · 30/70 payouts
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--ink-medium)] group-hover:text-[#155EEF] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all ml-2" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('content')}
                  className="group flex w-full items-center justify-between rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)] p-3.5 hover:border-[var(--ink-medium)]/40 hover:bg-[var(--card-hover)] transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--ink)] text-[var(--bg)] shadow-xs group-hover:scale-105 transition-transform">
                      <Film className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)] truncate">Manage Content</div>
                      <div className="text-[11px] text-[var(--ink-medium)] truncate">{channelVideos.length} uploads organized</div>
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--ink-medium)] group-hover:text-[var(--ink)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all ml-2" />
                </button>
              </div>
            </div>
          </div>

          {/* HLS & Encoding Readiness Summary */}
          <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#155EEF] text-white shadow-sm">
                  <Activity className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[var(--ink)]">
                      HLS & Cloud Transcoding Readiness
                    </h3>
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                      {readyVideosCount} Ready
                    </span>
                  </div>
                  <p className="text-xs text-[var(--ink-medium)]">
                    Live encoding status derived from your {channelVideos.length} uploaded channel videos
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('hls-metrics')}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] hover:opacity-90 active:scale-95 text-xs font-bold shadow-xs transition-all whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >
                <span>Open HLS Telemetry</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <span className="text-[11px] font-medium text-[var(--ink-medium)] block mb-0.5">Ready for Playback</span>
                <div className="text-xl font-black font-mono tabular-nums text-emerald-500">{readyVideosCount}</div>
                <span className="text-[10px] text-[var(--ink-medium)]">Videos ready</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <span className="text-[11px] font-medium text-[var(--ink-medium)] block mb-0.5">HLS Adaptive Ladder</span>
                <div className="text-xl font-black font-mono tabular-nums text-[var(--link)]">{hlsEnabledCount}</div>
                <span className="text-[10px] text-[var(--ink-medium)]">ABR manifests linked</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <span className="text-[11px] font-medium text-[var(--ink-medium)] block mb-0.5">Processing Queue</span>
                <div className="text-xl font-black font-mono tabular-nums text-amber-500">{processingVideosCount}</div>
                <span className="text-[10px] text-[var(--ink-medium)]">Transcoding active</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <span className="text-[11px] font-medium text-[var(--ink-medium)] block mb-0.5">Failed Jobs</span>
                <div className={`text-xl font-black font-mono tabular-nums ${failedVideosCount > 0 ? 'text-[#155EEF] dark:text-[#00CFE8]' : 'text-[var(--ink)]'}`}>
                  {failedVideosCount}
                </div>
                <span className="text-[10px] text-[var(--ink-medium)]">Needs attention</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CONTENT / VIDEO & REELS MANAGER TABLE */}
      {activeTab === 'content' && (
        <div className="space-y-4 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 pb-4 border-b border-[var(--ink-faint)]">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div>
                <h2 className="text-lg font-bold text-[var(--ink)]">
                  Channel Content
                </h2>
                <p className="text-xs text-[var(--ink-medium)]">
                  {channelVideos.length} videos · {channelReels.length} reels uploaded to this channel
                </p>
              </div>
              <div className="inline-flex rounded-xl bg-[var(--bg)] p-1 border border-[var(--ink-faint)] self-start">
                <button
                  type="button"
                  onClick={() => {
                    setContentMediaType('videos');
                    setConfirmDeleteId(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    contentMediaType === 'videos'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
                  }`}
                >
                  Videos ({channelVideos.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContentMediaType('reels');
                    setConfirmDeleteId(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    contentMediaType === 'reels'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
                  }`}
                >
                  Reels ({channelReels.length})
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Search in channel */}
              <div className="relative flex-1 min-w-[140px] sm:flex-initial">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-medium)]" />
                <input
                  type="text"
                  placeholder={contentMediaType === 'videos' ? 'Filter videos...' : 'Filter reels...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] py-1.5 pl-8 pr-3 text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[var(--ink)] focus:outline-none"
                />
              </div>

              {/* Visibility Filter */}
              <select
                value={visibilityFilter}
                onChange={(e) => setVisibilityFilter(e.target.value as any)}
                className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-1.5 text-base sm:text-xs text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
              >
                <option value="all">All Visibility</option>
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>

              <button
                type="button"
                onClick={() => onOpenUpload(contentMediaType === 'reels' ? 'reel' : 'video')}
                className="min-h-[42px] flex items-center gap-1.5 rounded-full bg-[#155EEF] px-4 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#0F4ACC] shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{contentMediaType === 'reels' ? 'Upload Short / Reel' : 'Upload Long Video'}</span>
              </button>
            </div>
          </div>

          {contentMediaType === 'reels' ? (
            filteredReels.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <div className="h-14 w-14 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] text-[var(--ink-medium)] flex items-center justify-center mx-auto mb-3 shadow-xs">
                  <Clapperboard className="h-7 w-7 opacity-75" />
                </div>
                <h4 className="text-sm font-bold text-[var(--ink)]">No Matching Reels</h4>
                <p className="mt-1 text-xs text-[var(--ink-medium)] max-w-sm mx-auto">
                  {channelReels.length === 0
                    ? 'No Reels have been published from this channel yet.'
                    : 'No reels match your current search or visibility filter.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ink-faint)] text-[var(--ink-medium)] font-bold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-2">Reel</th>
                      <th className="py-3 px-2">Visibility</th>
                      <th className="py-3 px-2 text-right">Views</th>
                      <th className="py-3 px-2 text-right">Likes</th>
                      <th className="py-3 px-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ink-faint)]">
                    {filteredReels.map((reel) => {
                      const vis = reel.visibility || 'public';
                      const nextVis: 'public' | 'unlisted' | 'private' =
                        vis === 'public' ? 'unlisted' : vis === 'unlisted' ? 'private' : 'public';
                      return (
                        <tr key={reel.id} className="group hover:bg-[var(--card-hover)] transition-colors">
                          <td className="py-3 px-2 min-w-[260px]">
                            <div className="flex items-center gap-3">
                              <div
                                onClick={() => onPlayReel?.(reel.id)}
                                className="relative h-16 w-11 shrink-0 overflow-hidden rounded-lg bg-black cursor-pointer group/thumb"
                              >
                                <img
                                  src={reel.poster || FALLBACK_POSTER}
                                  alt={reel.title}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    const target = e.currentTarget;
                                    if (target.src !== FALLBACK_POSTER) target.src = FALLBACK_POSTER;
                                  }}
                                  className="h-full w-full object-cover"
                                />
                                <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity">
                                  <Play className="h-3.5 w-3.5 fill-white text-white" />
                                </div>
                              </div>
                              <div className="min-w-0 flex-1">
                                <h4
                                  onClick={() => onPlayReel?.(reel.id)}
                                  className="font-bold text-[var(--ink)] hover:text-[#155EEF] transition-colors cursor-pointer line-clamp-1"
                                >
                                  {reel.title}
                                </h4>
                                <p className="text-[11px] text-[var(--ink-medium)] line-clamp-1 mt-0.5">
                                  {reel.audioTrack || 'Original Audio'}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onUpdateReel?.({ ...reel, visibility: nextVis })}
                              title="Click to cycle visibility"
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                                vis === 'public'
                                  ? 'bg-emerald-500/10 text-emerald-500'
                                  : vis === 'unlisted'
                                  ? 'bg-amber-500/10 text-amber-500'
                                  : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)]'
                              }`}
                            >
                              {vis === 'public' && <Globe className="h-3 w-3" />}
                              {vis === 'unlisted' && <EyeOff className="h-3 w-3" />}
                              {vis === 'private' && <Lock className="h-3 w-3" />}
                              <span className="capitalize">{vis}</span>
                            </button>
                          </td>
                          <td className="py-3 px-2 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                            {(reel.views || 0).toLocaleString()}
                          </td>
                          <td className="py-3 px-2 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                            {(reel.likes || 0).toLocaleString()}
                          </td>
                          <td className="py-3 px-2 text-right whitespace-nowrap">
                            {confirmDeleteId === reel.id ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteReel?.(reel.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="min-h-[34px] rounded-lg bg-[#155EEF] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="min-h-[34px] rounded-lg border border-[var(--ink-faint)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => onPlayReel?.(reel.id)}
                                  title="Play Reel"
                                  aria-label={`Play ${reel.title}`}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ink-medium)] hover:text-[#00CFE8] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                                >
                                  <Play className="h-4 w-4" />
                                </button>
                                {onDeleteReel && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(reel.id)}
                                    title="Delete Reel"
                                    aria-label={`Delete ${reel.title}`}
                                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ink-medium)] hover:text-[#155EEF] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredContent.length === 0 ? (
            <div className="py-16 px-4 text-center">
              <div className="h-14 w-14 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] text-[var(--ink-medium)] flex items-center justify-center mx-auto mb-3 shadow-xs">
                <Film className="h-7 w-7 opacity-75" />
              </div>
              <h4 className="text-sm font-bold text-[var(--ink)]">No Matching Videos</h4>
              <p className="mt-1 text-xs text-[var(--ink-medium)] max-w-sm mx-auto">
                No videos match your filter or search query. Try another keyword or reset visibility filter.
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setVisibilityFilter('all');
                  }}
                  className="px-4 py-1.5 rounded-full border border-[var(--ink-faint)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                >
                  Reset Filter
                </button>
                <button
                  type="button"
                  onClick={() => onOpenUpload('video')}
                  className="px-4 py-1.5 min-h-[38px] rounded-full bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer"
                >
                  Upload Long Video
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--ink-faint)] text-[var(--ink-medium)] font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-2">Video</th>
                    <th className="py-3 px-2">Visibility</th>
                    <th className="py-3 px-2">Date</th>
                    <th className="py-3 px-2 text-right">Views</th>
                    <th className="py-3 px-2 text-right">Likes</th>
                    <th className="py-3 px-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ink-faint)]">
                  {filteredContent.map((vid) => {
                    const vis = vid.visibility || 'public';
                    const isCopied = copiedId === vid.id;
                    return (
                      <tr
                        key={vid.id}
                        className="group hover:bg-[var(--card-hover)] transition-colors"
                      >
                        {/* Video Info Column */}
                        <td className="py-3 px-2 min-w-[280px]">
                          <div className="flex items-center gap-3">
                            <div
                              onClick={() => onPlayVideo(vid)}
                              className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-black cursor-pointer group/thumb"
                            >
                              <img
                                src={vid.poster || FALLBACK_POSTER}
                                alt={vid.title}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  if (target.src !== FALLBACK_POSTER) target.src = FALLBACK_POSTER;
                                }}
                                className="h-full w-full object-cover"
                              />
                              <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity">
                                <Play className="h-4 w-4 fill-white text-white" />
                              </div>
                              <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[9px] font-mono text-white">
                                {formatTime(vid.duration)}
                              </span>
                            </div>

                            <div className="min-w-0 flex-1">
                              <h4
                                onClick={() => onPlayVideo(vid)}
                                className="font-bold text-[var(--ink)] hover:text-[#155EEF] transition-colors cursor-pointer line-clamp-1"
                              >
                                {vid.title}
                              </h4>
                              <p className="text-[11px] text-[var(--ink-medium)] line-clamp-1 mt-0.5">
                                {vid.description}
                              </p>
                              <span className="text-[10px] text-[var(--ink-medium)] font-medium">
                                #{vid.category || 'General'}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Visibility Column */}
                        <td className="py-3 px-2 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              vis === 'public'
                                ? 'bg-emerald-500/10 text-emerald-500'
                                : vis === 'unlisted'
                                ? 'bg-amber-500/10 text-amber-500'
                                : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)]'
                            }`}
                          >
                            {vis === 'public' && <Globe className="h-3 w-3" />}
                            {vis === 'unlisted' && <EyeOff className="h-3 w-3" />}
                            {vis === 'private' && <Lock className="h-3 w-3" />}
                            <span className="capitalize">{vis}</span>
                          </span>
                        </td>

                        {/* Published Date */}
                        <td className="py-3 px-2 whitespace-nowrap text-[var(--ink-medium)]">
                          {vid.publishedAt}
                        </td>

                        {/* Views */}
                        <td className="py-3 px-2 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                          {vid.views.toLocaleString()}
                        </td>

                        {/* Likes */}
                        <td className="py-3 px-2 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                          {vid.likes.toLocaleString()}
                        </td>

                        {/* Quick Actions */}
                        <td className="py-3 px-2 text-right whitespace-nowrap">
                          {confirmDeleteId === vid.id ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteVideo(vid.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="min-h-[34px] rounded-lg bg-[#155EEF] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[34px] rounded-lg border border-[var(--ink-faint)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => onPlayVideo(vid)}
                                title="Play Video"
                                aria-label={`Play ${vid.title}`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ink-medium)] hover:text-[#00CFE8] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                              >
                                <Play className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingVideo(vid)}
                                title="Edit Details"
                                aria-label={`Edit ${vid.title}`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ink-medium)] hover:text-amber-500 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyLink(vid.id)}
                                title="Copy Link"
                                aria-label={`Copy link for ${vid.title}`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ink-medium)] hover:text-emerald-500 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                              >
                                {isCopied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(vid.id)}
                                title="Delete Video"
                                aria-label={`Delete ${vid.title}`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ink-medium)] hover:text-[#155EEF] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CHANNEL ANALYTICS (Computed from real channel uploads) */}
      {activeTab === 'analytics' && (() => {
        const rankedUploads = [
          ...channelVideos.map((v) => ({ id: v.id, title: v.title, views: v.views || 0, likes: v.likes || 0, kind: 'Video' })),
          ...channelReels.map((r) => ({ id: r.id, title: r.title, views: r.views || 0, likes: r.likes || 0, kind: 'Reel' })),
        ]
          .sort((a, b) => b.views - a.views)
          .slice(0, 6);
        const maxViews = Math.max(1, ...rankedUploads.map((item) => item.views));

        const categoryCounts: Record<string, number> = {};
        channelVideos.forEach((v) => {
          const cat = v.category || 'Uncategorized';
          categoryCounts[cat] = (categoryCounts[cat] || 0) + (v.views || 0);
        });
        const topCategories = Object.entries(categoryCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3);

        return (
          <div className="space-y-6">
            <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 shadow-xs">
              <h3 className="text-base font-bold text-[var(--ink)] mb-1">
                Top Performing Uploads
              </h3>
              <p className="text-xs text-[var(--ink-medium)] mb-6">
                Channel total: <strong className="text-[var(--ink)] tabular-nums">{totalViews.toLocaleString()} views</strong> across {channelVideos.length} videos & {channelReels.length} reels.
              </p>

              {rankedUploads.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--ink-medium)]">
                  Upload videos or reels to view performance analytics.
                </div>
              ) : (
                <div className="flex items-end justify-between gap-3 h-48 pt-6 px-2 sm:px-4 border-b border-[var(--ink-faint)]">
                  {rankedUploads.map((item) => {
                    const heightPct = Math.max(12, Math.round((item.views / maxViews) * 100));
                    return (
                      <div key={item.id} className="flex-1 min-w-0 flex flex-col items-center gap-2 group">
                        <span className="text-[10px] font-mono font-bold tabular-nums text-[var(--ink)]">
                          {formatViews(item.views).replace(' views', '')}
                        </span>
                        <div
                          className="w-full max-w-[48px] rounded-t-xl bg-[#155EEF] group-hover:bg-[#0F4ACC] transition-all shadow-xs"
                          style={{ height: `${heightPct}%` }}
                          title={`${item.title}: ${item.views.toLocaleString()} views`}
                        />
                        <span className="text-[11px] font-semibold text-[var(--ink-medium)] truncate max-w-full text-center" title={item.title}>
                          {item.title.slice(0, 12)}{item.title.length > 12 ? '…' : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Computed Category & Engagement Breakdown */}
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] p-4">
                  <span className="text-[var(--ink-medium)] font-semibold block text-[11px]">Top Category by Views</span>
                  <strong className="text-lg font-bold text-[var(--ink)] truncate block">
                    {topCategories[0]?.[0] || 'No data yet'}
                  </strong>
                  <p className="text-[11px] text-[var(--ink-medium)] mt-0.5 tabular-nums">
                    {(topCategories[0]?.[1] || 0).toLocaleString()} views in category
                  </p>
                </div>
                <div className="rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] p-4">
                  <span className="text-[var(--ink-medium)] font-semibold block text-[11px]">Average Engagement</span>
                  <strong className="text-lg font-bold text-[var(--ink)] tabular-nums">{likeRatePct}%</strong>
                  <p className="text-[11px] text-[var(--ink-medium)] mt-0.5 tabular-nums">
                    {totalLikes.toLocaleString()} total likes across uploads
                  </p>
                </div>
                <div className="rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] p-4">
                  <span className="text-[var(--ink-medium)] font-semibold block text-[11px]">Format Split</span>
                  <strong className="text-lg font-bold text-[var(--ink)] tabular-nums">
                    {channelVideos.length} Videos / {channelReels.length} Reels
                  </strong>
                  <p className="text-[11px] text-[var(--ink-medium)] mt-0.5">
                    {channelVideos.filter((v) => (v.visibility || 'public') === 'public').length} public videos active
                  </p>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB: REAL-TIME HLS STREAMING & CLOUD TRANSCODING TELEMETRY */}
      {activeTab === 'hls-metrics' && (
        <HlsStreamingMetricsPanel videos={videos} />
      )}

      {/* TAB 4: COMMENTS MODERATION */}
      {activeTab === 'comments' && (
        <div className="space-y-4 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 shadow-xs">
          <div className="pb-3 border-b border-[var(--ink-faint)]">
            <h2 className="text-lg font-bold text-[var(--ink)]">
              Channel Comments ({channelComments.length})
            </h2>
            <p className="text-xs text-[var(--ink-medium)]">
              Manage and reply to viewers across all your videos
            </p>
          </div>

          {channelComments.length === 0 ? (
            <div className="py-16 text-center text-[var(--ink-medium)]">
              <MessageSquare className="h-10 w-10 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-semibold">No comments on your videos yet</p>
            </div>
          ) : (
            <div className="space-y-3">
              {channelComments.map(({ comment, videoTitle }) => (
                <div
                  key={comment.id}
                  className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <img
                      src={comment.authorAvatar || FALLBACK_AVATAR}
                      alt={comment.authorName}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (target.src !== FALLBACK_AVATAR) target.src = FALLBACK_AVATAR;
                      }}
                      className="h-9 w-9 rounded-full object-cover shrink-0 ring-1 ring-[var(--ink-faint)]"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[var(--ink)]">
                          {comment.authorName}
                        </span>
                        <span className="text-[11px] text-[var(--ink-medium)]">{comment.authorHandle}</span>
                        <span aria-hidden="true" className="text-[var(--ink-medium)] text-xs">·</span>
                        <span className="text-[11px] text-[var(--ink-medium)]">{comment.timestamp}</span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--ink)] leading-relaxed">
                        {comment.content}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--ink-medium)] font-semibold">
                        <span>On video: <strong className="text-[var(--ink)]">{videoTitle}</strong></span>
                        <span aria-hidden="true">·</span>
                        <span>{comment.likes} likes</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteComment(comment.videoId, comment.id)}
                    title="Delete Comment"
                    aria-label="Delete Comment"
                    className="p-2 rounded-lg text-[var(--ink-medium)] hover:text-[#155EEF] hover:bg-[var(--card-hover)] shrink-0 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: BRANDING & CUSTOMIZATION */}
      {activeTab === 'customization' && (
        <div className="max-w-2xl rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 shadow-xs">
          <div className="pb-4 border-b border-[var(--ink-faint)]">
            <h2 className="text-lg font-bold text-[var(--ink)]">
              Channel Branding & Profile
            </h2>
            <p className="text-xs text-[var(--ink-medium)]">
              Customize how your channel appears to followers and viewers
            </p>
          </div>

          <form onSubmit={handleSaveCustomization} className="mt-5 space-y-4">
            {customizationSaved && (
              <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-xs text-emerald-500 border border-emerald-500/20 font-bold">
                <CheckCircle2 className="h-4 w-4" />
                <span>Channel branding updated successfully!</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[var(--ink)] mb-1">
                Channel Name
              </label>
              <input
                type="text"
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--ink)] mb-1">
                Channel Handle
              </label>
              <input
                type="text"
                value={channelHandle}
                onChange={(e) => setChannelHandle(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--ink)] mb-1">
                Channel Bio / Description
              </label>
              <textarea
                rows={3}
                value={channelBio}
                onChange={(e) => setChannelBio(e.target.value)}
                className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none resize-none"
              />
            </div>

            {customUploadError && (
              <div className="rounded-xl bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400 border border-rose-500/20">
                {customUploadError}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-bold text-[var(--ink)]">
                  Profile Photo / Avatar
                </label>
                <button
                  type="button"
                  onClick={() => avatarUploadRef.current?.click()}
                  disabled={customUploading !== null}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[#155EEF] hover:text-[#155EEF] transition-colors cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{customUploading === 'avatar' ? 'Uploading...' : 'Upload Photo'}</span>
                </button>
                <input
                  ref={avatarUploadRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleChannelImageUpload(e, 'avatar')}
                  className="hidden"
                />
              </div>
              <div className="flex items-center gap-3">
                <img
                  src={channelAvatar || channel.avatar || FALLBACK_AVATAR}
                  alt="Avatar preview"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (target.src !== FALLBACK_AVATAR) target.src = FALLBACK_AVATAR;
                  }}
                  className="h-12 w-12 rounded-full object-cover ring-1 ring-[var(--ink-faint)] shrink-0"
                />
                <input
                  type="url"
                  value={channelAvatar.startsWith('data:') ? '' : channelAvatar}
                  placeholder="Or paste avatar image URL..."
                  onChange={(e) => setChannelAvatar(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-bold text-[var(--ink)]">
                  Panoramic Banner
                </label>
                <button
                  type="button"
                  onClick={() => bannerUploadRef.current?.click()}
                  disabled={customUploading !== null}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[#155EEF] hover:text-[#155EEF] transition-colors cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{customUploading === 'banner' ? 'Uploading...' : 'Upload Banner'}</span>
                </button>
                <input
                  ref={bannerUploadRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleChannelImageUpload(e, 'banner')}
                  className="hidden"
                />
              </div>
              {(channelBanner || channel.banner) && (
                <div className="mb-2 h-24 w-full overflow-hidden rounded-xl border border-[var(--ink-faint)] bg-gradient-to-br from-[#1f1f24] via-[#141416] to-[#261111]">
                  <img
                    src={channelBanner || channel.banner}
                    alt="Channel banner preview"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (target.src !== FALLBACK_POSTER) target.src = FALLBACK_POSTER;
                    }}
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
              <input
                type="url"
                value={channelBanner.startsWith('data:') ? '' : channelBanner}
                placeholder="Or paste banner image URL..."
                onChange={(e) => setChannelBanner(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
              />
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={customUploading !== null}
                className="min-h-[44px] w-full sm:w-auto flex items-center justify-center gap-2 rounded-full bg-[#155EEF] px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#0F4ACC] active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                <span>Save Channel Changes</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 6: SERVER-BACKED MONETIZATION LEDGER & PARTNER PROGRAM (30% Creator / 70% Platform Split) */}
      {activeTab === 'monetization' && (() => {
        const numericWatchHours = Number(totalWatchHours) || 0;
        const publicUploadsCount =
          channelVideos.filter((v) => (v.visibility || 'public') === 'public').length +
          channelReels.filter((r) => (r.visibility || 'public') === 'public').length;

        const tier1SubsPct = Math.min(100, Math.round((channel.subscribersCount / 500) * 100));
        const tier1UploadsPct = Math.min(100, Math.round((publicUploadsCount / 3) * 100));
        const tier1HoursPct = Math.min(100, Math.round((numericWatchHours / 3000) * 100));

        const tier2SubsPct = Math.min(100, Math.round((channel.subscribersCount / 1000) * 100));
        const tier2HoursPct = Math.min(100, Math.round((numericWatchHours / 4000) * 100));
        const tier2ReelsPct = Math.min(100, Math.round((totalReelViews / 10000000) * 100));

        const monetizedVideoViews = channelVideos
          .filter((v) => v.monetizationEnabled !== false)
          .reduce((acc, v) => acc + (v.views || 0), 0);
        const monetizedReelViews = channelReels
          .filter((r) => r.monetizationEnabled !== false)
          .reduce((acc, r) => acc + (r.views || 0), 0);

        const projectedWatchSplit = estimateEarningsFromViews(monetizedVideoViews, 2.5);
        const projectedReelsSplit = estimateEarningsFromViews(monetizedReelViews, 0.45);
        const ledger = monetizationSummary?.verifiedLedger;
        const availableBalanceUsd = ledger?.availableBalanceUsd ?? 0;
        const totalEarningsUsd = ledger?.totalEarningsUsd ?? ledger?.creatorNetUsd ?? 0;
        const pendingEarningsUsd = ledger?.pendingEarningsUsd ?? 0;
        const pendingLedgerUsd = ledger?.pendingLedgerUsd ?? 0;
        const pendingWithdrawalsUsd = ledger?.pendingWithdrawalsUsd ?? 0;
        const lifetimePaidUsd = ledger?.lifetimePaidUsd ?? 0;
        const verifiedGrossUsd = ledger?.grossEarnedUsd ?? 0;
        const verifiedPlatformUsd = ledger?.platformShareUsd ?? 0;
        const videoEarningsUsd = ledger?.videoEarningsUsd ?? 0;
        const reelsEarningsUsd = ledger?.reelsEarningsUsd ?? 0;
        const mediaBreakdownMap = new Map(
          (ledger?.mediaBreakdown || []).map((m) => [m.mediaId, m])
        );
        const payoutThresholdUsd = monetizationSummary?.minimumWithdrawalUsd ?? MIN_WITHDRAWAL_THRESHOLD_USD;
        const payoutThresholdPct = Math.min(100, Math.round((availableBalanceUsd / payoutThresholdUsd) * 100));
        const calcSplit = calculateRevenueSplit(calcEarningsInput);

        const unifiedItems = [
          ...channelVideos.map((v) => ({
            id: v.id,
            kind: 'video' as const,
            title: v.title,
            poster: v.poster,
            views: v.views || 0,
            monetized: v.monetizationEnabled !== false,
            rpm: 2.5,
            verifiedMedia: mediaBreakdownMap.get(v.id),
            rawVideo: v,
            rawReel: undefined,
          })),
          ...channelReels.map((r) => ({
            id: r.id,
            kind: 'reel' as const,
            title: r.title,
            poster: r.poster,
            views: r.views || 0,
            monetized: r.monetizationEnabled !== false,
            rpm: 0.45,
            verifiedMedia: mediaBreakdownMap.get(r.id),
            rawVideo: undefined,
            rawReel: r,
          })),
        ].filter((item) =>
          monetizeFilter === 'all' ? true : monetizeFilter === 'videos' ? item.kind === 'video' : item.kind === 'reel'
        );

        const filteredLedgerEntries = (ledger?.entries || []).filter((entry) => {
          if (ledgerHistoryFilter === 'all') return true;
          if (ledgerHistoryFilter === 'pending') return entry.settlementStatus === 'pending';
          if (ledgerHistoryFilter === 'available') return entry.settlementStatus !== 'pending';
          if (ledgerHistoryFilter === 'reel') return entry.mediaType === 'reel' || entry.sourceType === 'reels_bonus';
          return entry.mediaType === 'video' || (entry.mediaType !== 'reel' && entry.sourceType !== 'reels_bonus');
        });

        const filteredWithdrawals = (monetizationSummary?.withdrawalRequests || []).filter((w) =>
          withdrawalStatusFilter === 'all' ? true : w.status === withdrawalStatusFilter
        );

        const hasActiveWithdrawal = (monetizationSummary?.withdrawalRequests || []).some(
          (w) => w.status === 'pending_admin_review' || w.status === 'approved'
        );
        const paidCount = (monetizationSummary?.withdrawalRequests || []).filter(
          (w) => w.status === 'paid_manual'
        ).length;

        return (
          <div className="space-y-6">
            {/* Partner Program Header Banner */}
            <div className="rounded-3xl border border-[#155EEF]/35 bg-[var(--surface)] p-5 sm:p-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white shadow-lg shadow-[#155EEF]/25">
                    <Award className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg sm:text-xl font-black text-[var(--ink)]">
                        {t('monetization.title', 'Creator Monetization & Partner Program')}
                      </h2>
                      <span
                        className={`rounded-md px-2.5 py-0.5 text-[11px] font-bold ${
                          auth.currentUser
                            ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                            : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        {auth.currentUser
                          ? 'Server-Verified Ledger'
                          : 'Sign In Required for Payouts'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                      {t('monetization.subtitle', 'Track verified earnings, video & reels revenue split & payouts')} ·{' '}
                      <strong className="text-[#155EEF] dark:text-[#00CFE8]">30% Creator</strong> /{' '}
                      <strong className="text-[#713BFF] dark:text-[#A78BFA]">70% VIO Owner</strong>.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={refreshMonetization}
                  disabled={monetizationLoading}
                  className="min-h-[40px] inline-flex items-center gap-2 rounded-full border border-[var(--ink-faint)] bg-[var(--bg)] px-4 py-2 text-xs font-bold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer self-start lg:self-auto"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${monetizationLoading ? 'animate-spin' : ''}`} />
                  <span>Sync Ledger</span>
                </button>
              </div>
            </div>

            {monetizationError && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-500 font-semibold flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{monetizationError}</span>
              </div>
            )}

            {ledger?.storageNote && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-500 font-semibold flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{ledger.storageNote}</span>
              </div>
            )}

            {/* 4 Core Financial KPI Cards: Total, Pending, Available, Lifetime Paid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                  <span>Total Earnings (30%)</span>
                  <TrendingUp className="h-4 w-4 text-[#713BFF]" />
                </div>
                <div className="mt-2 text-2xl font-black font-mono tabular-nums text-[var(--ink)]">
                  {formatUsdCurrency(totalEarningsUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  Gross {formatUsdCurrency(verifiedGrossUsd)} · 70% VIO: {formatUsdCurrency(verifiedPlatformUsd)}
                </p>
              </div>

              <div className="rounded-2xl border border-amber-500/35 bg-[var(--surface)] p-5">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-500">
                  <span>Pending Earnings</span>
                  <Clock className="h-4 w-4 text-amber-500" />
                </div>
                <div className="mt-2 text-2xl font-black font-mono tabular-nums text-amber-500">
                  {formatUsdCurrency(pendingEarningsUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  Hold: {formatUsdCurrency(pendingLedgerUsd)} · In Review: {formatUsdCurrency(pendingWithdrawalsUsd)}
                </p>
              </div>

              <div className="rounded-2xl border border-[#155EEF]/50 bg-[#155EEF]/[0.07] p-5">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#155EEF] dark:text-[#00CFE8]">
                  <span>Available Balance</span>
                  <Wallet className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                </div>
                <div className="mt-2 text-2xl font-black font-mono tabular-nums text-[#155EEF] dark:text-[#00CFE8]">
                  {formatUsdCurrency(availableBalanceUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  {availableBalanceUsd >= payoutThresholdUsd
                    ? 'Eligible for withdrawal review (USD)'
                    : `${formatUsdCurrency(Math.max(0, payoutThresholdUsd - availableBalanceUsd))} USD more to $100.00 USD min`}
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-500/35 bg-[var(--surface)] p-5">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-500">
                  <span>Lifetime Paid</span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                </div>
                <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-500">
                  {formatUsdCurrency(lifetimePaidUsd)}
                </div>
                <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                  {paidCount} settled {paidCount === 1 ? 'payout' : 'payouts'} (UPI / Bank / PayPal)
                </p>
              </div>
            </div>

            {/* Video-wise & Reels-wise Earnings Summary Strip */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                    <Play className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                    <span>Verified Long Videos Earnings (30%)</span>
                  </div>
                  <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-[var(--ink)]">
                    {formatUsdCurrency(videoEarningsUsd)}
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                    {channelVideos.length} videos · Advisory est: {projectedWatchSplit.formattedCreatorShare} ({monetizedVideoViews.toLocaleString()} views)
                  </p>
                </div>
                <div className="rounded-xl bg-[#155EEF]/10 px-3 py-2 text-right">
                  <div className="text-[10px] font-bold uppercase text-[#155EEF] dark:text-[#00CFE8]">Videos</div>
                  <div className="text-sm font-black font-mono tabular-nums text-[var(--ink)]">
                    {(ledger?.mediaBreakdown || []).filter((m) => m.mediaType === 'video').length}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                    <Clapperboard className="h-4 w-4 text-[#713BFF] dark:text-[#A78BFA]" />
                    <span>Verified Reels Earnings (30%)</span>
                  </div>
                  <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-[var(--ink)]">
                    {formatUsdCurrency(reelsEarningsUsd)}
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--ink-medium)] tabular-nums">
                    {channelReels.length} reels · Advisory est: {projectedReelsSplit.formattedCreatorShare} ({monetizedReelViews.toLocaleString()} views)
                  </p>
                </div>
                <div className="rounded-xl bg-[#713BFF]/10 px-3 py-2 text-right">
                  <div className="text-[10px] font-bold uppercase text-[#713BFF] dark:text-[#A78BFA]">Reels</div>
                  <div className="text-sm font-black font-mono tabular-nums text-[var(--ink)]">
                    {(ledger?.mediaBreakdown || []).filter((m) => m.mediaType === 'reel').length}
                  </div>
                </div>
              </div>
            </div>

            {/* Dual-Tier Eligibility + Payout Setup & Withdrawal Request */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Eligibility Progress Trackers */}
              <div className="lg:col-span-7 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 space-y-5">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--ink-faint)]">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--ink)]">
                      Partner Program Eligibility Milestones
                    </h3>
                    <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                      Unlock Fan Funding at 500 followers and full Watch & Reels Ad Sharing at 1,000 followers.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-500 shrink-0">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Active Standing</span>
                  </span>
                </div>

                {/* Tier 1: Fan Funding */}
                <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--ink)]">
                      Tier 1: Fan Funding, Memberships & Super Thanks
                    </span>
                    <span className="text-[11px] font-bold text-[#155EEF] dark:text-[#00CFE8] tabular-nums">
                      500 followers · 3 uploads
                    </span>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--ink-medium)]">Followers</span>
                        <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                          {channel.subscribersCount.toLocaleString()} / 500
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                        <div className="h-full bg-[#155EEF] rounded-full transition-all" style={{ width: `${tier1SubsPct}%` }} />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--ink-medium)]">Public Uploads</span>
                          <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                            {publicUploadsCount} / 3
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${tier1UploadsPct}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--ink-medium)]">Est. Watch Hours</span>
                          <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                            {numericWatchHours.toLocaleString()} / 3,000
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                          <div className="h-full bg-amber-500 rounded-full transition-all" style={{ width: `${Math.max(2, tier1HoursPct)}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Tier 2: Full Watch & Reels Ads */}
                <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--ink)]">
                      Tier 2: Watch Page & Reels Feed Ad Revenue
                    </span>
                    <span className="text-[11px] font-bold text-[#713BFF] dark:text-[#A78BFA] tabular-nums">
                      1,000 followers · 4K hrs or 10M Reels
                    </span>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--ink-medium)]">Followers</span>
                        <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                          {channel.subscribersCount.toLocaleString()} / 1,000
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] rounded-full transition-all" style={{ width: `${tier2SubsPct}%` }} />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--ink-medium)]">Est. Watch Hours</span>
                          <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                            {numericWatchHours.toLocaleString()} / 4,000
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                          <div className="h-full bg-[#00CFE8] rounded-full transition-all" style={{ width: `${Math.max(2, tier2HoursPct)}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--ink-medium)]">Reels Views</span>
                          <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                            {totalReelViews.toLocaleString()} / 10M
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${Math.max(2, tier2ReelsPct)}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* $100 Payout Threshold, Payout Profile & Withdrawal Request Form */}
              <div className="lg:col-span-5 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 flex flex-col justify-between space-y-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                      <span>Payout Profile & Withdrawal</span>
                    </h3>
                    <span className="rounded-lg bg-[var(--bg)] border border-[var(--ink-faint)] px-2.5 py-1 text-[11px] font-bold tabular-nums text-[var(--ink)]">
                      Min {formatUsdCurrency(payoutThresholdUsd)} USD
                    </span>
                  </div>

                  {/* $100 Threshold Meter against Verified Payable Balance */}
                  <div className="rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--ink-medium)]">Available for Withdrawal (USD)</span>
                      <span className="font-mono font-black tabular-nums text-[var(--ink)]">
                        {formatUsdCurrency(availableBalanceUsd)} / {formatUsdCurrency(payoutThresholdUsd)} USD
                      </span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-[var(--surface)] overflow-hidden border border-[var(--ink-faint)]">
                      <div
                        className="h-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] transition-all duration-300"
                        style={{ width: `${payoutThresholdPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[var(--ink-medium)] tabular-nums">
                      {hasActiveWithdrawal
                        ? 'You currently have a withdrawal awaiting review or manual payout settlement.'
                        : availableBalanceUsd >= payoutThresholdUsd
                        ? 'Available balance meets the $100.00 USD minimum. Submit a withdrawal request below.'
                        : `${payoutThresholdPct}% towards the $100.00 USD minimum verified payout threshold.`}
                    </p>
                  </div>

                  {/* Payout Account Form */}
                  <form onSubmit={handleSavePayoutMethod} className="space-y-3">
                    {payoutSavedMsg && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] font-semibold text-emerald-500 flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{payoutSavedMsg}</span>
                      </div>
                    )}

                    <div>
                      <span className="block text-xs font-semibold text-[var(--ink)] mb-1.5">Payout Method</span>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: 'upi' as const, label: 'UPI (India)' },
                          { id: 'bank' as const, label: 'Bank / IMPS' },
                          { id: 'paypal' as const, label: 'PayPal' },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setPayoutMethod(m.id)}
                            className={`min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                              payoutMethod === m.id
                                ? 'border-[#155EEF] bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                : 'border-[var(--ink-faint)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="payout-account" className="block text-xs font-semibold text-[var(--ink)]">
                          {payoutMethod === 'upi'
                            ? 'UPI ID'
                            : payoutMethod === 'bank'
                            ? 'Bank Account / IFSC'
                            : 'PayPal Email'}
                        </label>
                        {monetizationSummary?.payoutProfile?.accountMasked && (
                          <span className="text-[10px] font-mono text-[var(--ink-medium)]">
                            Saved: {monetizationSummary.payoutProfile.accountMasked}
                          </span>
                        )}
                      </div>
                      <input
                        id="payout-account"
                        type="text"
                        required
                        value={payoutAccount}
                        onChange={(e) => setPayoutAccount(e.target.value)}
                        placeholder={
                          payoutMethod === 'upi'
                            ? 'creator@bankupi'
                            : payoutMethod === 'bank'
                            ? 'Account Number · IFSC'
                            : 'payout-email@domain.com'
                        }
                        className="w-full min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="payout-holder" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                        Account Holder Name (Optional)
                      </label>
                      <input
                        id="payout-holder"
                        type="text"
                        value={payoutHolderName}
                        onChange={(e) => setPayoutHolderName(e.target.value)}
                        placeholder="Legal beneficiary name"
                        className="w-full min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={payoutSaving || !auth.currentUser}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-[var(--bg)] text-xs font-bold hover:opacity-90 disabled:opacity-50 transition-all cursor-pointer"
                    >
                      {payoutSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Save Payout Profile</span>
                    </button>
                  </form>

                  {/* Request Withdrawal Form */}
                  <form onSubmit={handleRequestWithdrawal} className="pt-3 border-t border-[var(--ink-faint)] space-y-2.5">
                    {withdrawMsg && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] font-semibold text-emerald-500 flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{withdrawMsg}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={payoutThresholdUsd}
                        max={Math.max(payoutThresholdUsd, availableBalanceUsd)}
                        step="0.01"
                        value={withdrawAmount}
                        onChange={(e) => setWithdrawAmount(e.target.value)}
                        aria-label="Withdrawal amount in USD"
                        className="w-28 min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-xs font-mono font-bold tabular-nums text-[var(--ink)]"
                      />
                      <button
                        type="submit"
                        disabled={
                          withdrawSubmitting ||
                          !auth.currentUser ||
                          !monetizationSummary?.payoutProfile?.accountMasked ||
                          hasActiveWithdrawal ||
                          availableBalanceUsd < payoutThresholdUsd
                        }
                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white text-xs font-bold hover:opacity-95 disabled:opacity-45 transition-opacity cursor-pointer"
                      >
                        {withdrawSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>
                          {hasActiveWithdrawal
                            ? 'Payout In Review'
                            : !monetizationSummary?.payoutProfile?.accountMasked
                            ? 'Save Payout Profile First'
                            : 'Request Withdrawal'}
                        </span>
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--ink-medium)]">
                      Earnings and the $100.00 USD minimum threshold are tracked in USD. For Indian UPI / IMPS payouts, the owner settles the INR equivalent manually and records your UTR before marking the request paid.
                    </p>
                  </form>
                </div>
              </div>
            </div>

            {/* Earnings Transaction History & Withdrawal Status */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--ink-faint)] flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                    Earnings Transaction History ({filteredLedgerEntries.length})
                  </h3>
                  <div className="flex items-center gap-1">
                    {[
                      { id: 'all' as const, label: 'All' },
                      { id: 'video' as const, label: 'Videos' },
                      { id: 'reel' as const, label: 'Reels' },
                      { id: 'pending' as const, label: 'Pending' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setLedgerHistoryFilter(f.id)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                          ledgerHistoryFilter === f.id
                            ? 'bg-[#155EEF] text-white'
                            : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredLedgerEntries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--ink-medium)]">
                    No matching verified earnings transactions yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--ink-faint)] max-h-[380px] overflow-y-auto">
                    {filteredLedgerEntries.map((entry) => {
                      const isPendingEntry = entry.settlementStatus === 'pending';
                      const dateLabel = entry.createdAt
                        ? new Date(entry.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                        : 'Recent';
                      return (
                        <div key={entry.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[var(--ink)] capitalize">
                                {entry.sourceType.replace(/_/g, ' ')}
                              </span>
                              {entry.mediaType && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                    entry.mediaType === 'reel'
                                      ? 'bg-[#713BFF]/15 text-[#713BFF] dark:text-[#A78BFA]'
                                      : 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                  }`}
                                >
                                  {entry.mediaType}
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  isPendingEntry
                                    ? 'bg-amber-500/15 text-amber-500'
                                    : 'bg-emerald-500/15 text-emerald-500'
                                }`}
                              >
                                {isPendingEntry ? 'pending' : 'available'}
                              </span>
                            </div>
                            {entry.mediaTitle && (
                              <div className="text-[11px] font-semibold text-[var(--ink)] truncate mt-0.5">
                                {entry.mediaTitle}
                              </div>
                            )}
                            <div className="text-[11px] text-[var(--ink-medium)] truncate">
                              {dateLabel}{entry.note ? ` · ${entry.note}` : ''}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className={`font-black ${isPendingEntry ? 'text-amber-500' : 'text-emerald-500'}`}>
                              +{formatUsdCurrency(entry.creatorShareUsd)}
                            </div>
                            <div className="text-[11px] text-[var(--ink-medium)]">
                              Gross {formatUsdCurrency(entry.grossUsd)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--ink-faint)] flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                    Withdrawal Status & History ({filteredWithdrawals.length})
                  </h3>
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
                        onClick={() => setWithdrawalStatusFilter(f.id)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                          withdrawalStatusFilter === f.id
                            ? 'bg-[#713BFF] text-white'
                            : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredWithdrawals.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--ink-medium)]">
                    No withdrawal requests matching this filter.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--ink-faint)] max-h-[380px] overflow-y-auto">
                    {filteredWithdrawals.map((reqItem) => {
                      const statusStyle =
                        reqItem.status === 'paid_manual'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : reqItem.status === 'approved'
                          ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                          : reqItem.status === 'rejected'
                          ? 'bg-rose-500/15 text-rose-500'
                          : 'bg-amber-500/15 text-amber-500';
                      const dateLabel = reqItem.createdAt
                        ? new Date(reqItem.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                        : '';
                      return (
                        <div key={reqItem.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold text-[var(--ink)] font-mono tabular-nums">
                              {formatUsdCurrency(reqItem.amountUsd)} · {reqItem.payoutMethod.toUpperCase()}
                            </div>
                            <div className="text-[11px] text-[var(--ink-medium)] font-mono">
                              {reqItem.payoutAccountMasked}{dateLabel ? ` · ${dateLabel}` : ''}
                            </div>
                            {reqItem.paymentReference && (
                              <div className="text-[11px] text-emerald-500 font-mono mt-0.5">
                                Ref: {reqItem.paymentReference}
                              </div>
                            )}
                            {reqItem.adminNote && (
                              <div className="text-[11px] text-[var(--ink-medium)] mt-0.5">
                                Note: {reqItem.adminNote}
                              </div>
                            )}
                          </div>
                          <span className={`rounded-md px-2.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${statusStyle}`}>
                            {reqItem.status === 'paid_manual'
                              ? 'Paid'
                              : reqItem.status === 'pending_admin_review'
                              ? 'Pending Review'
                              : reqItem.status}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Interactive Revenue Split Simulator (Advisory Only) */}
            <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--ink-faint)]">
                <div>
                  <h3 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                    Interactive Revenue Split Simulator (30% Creator / 70% Platform)
                  </h3>
                  <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                    Projection tool only — calculate creator (30%) and platform (70%) shares for any gross amount.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {[500, 1500, 3500, 10000, 25000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setCalcEarningsInput(amt)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold tabular-nums transition-colors cursor-pointer ${
                        calcEarningsInput === amt
                          ? 'bg-[#155EEF] text-white'
                          : 'bg-[var(--bg)] hover:bg-[var(--card-hover)] border border-[var(--ink-faint)] text-[var(--ink)]'
                      }`}
                    >
                      ${amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                <div>
                  <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                    Simulated Gross Revenue (USD)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-[var(--ink-medium)] font-bold">$</span>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={calcEarningsInput}
                      onChange={(e) => setCalcEarningsInput(Math.max(0, parseFloat(e.target.value) || 0))}
                      className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] pl-8 pr-4 py-2 text-base sm:text-sm font-mono font-bold tabular-nums text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                    />
                  </div>

                  <div className="mt-4 space-y-1.5">
                    <div className="flex justify-between text-xs font-bold tabular-nums">
                      <span className="text-[#155EEF] dark:text-[#00CFE8]">
                        Creator Share: 30% ({calcSplit.formattedCreatorShare})
                      </span>
                      <span className="text-[var(--ink-medium)]">
                        VIO Owner: 70% ({calcSplit.formattedPlatformShare})
                      </span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-[var(--bg)] border border-[var(--ink-faint)] overflow-hidden flex">
                      <div style={{ width: '30%' }} className="h-full bg-[#155EEF] transition-all duration-300" />
                      <div style={{ width: '70%' }} className="h-full bg-[#713BFF]/60 transition-all duration-300" />
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-[var(--bg)] p-4 border border-[var(--ink-faint)] space-y-2.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-[var(--ink-faint)]">
                    <span className="text-[var(--ink-medium)]">Simulated Gross:</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--ink)]">{calcSplit.formattedTotal}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[var(--ink-faint)] text-[#155EEF] dark:text-[#00CFE8]">
                    <span className="font-semibold">Creator Share (30%):</span>
                    <span className="font-mono font-black tabular-nums">{calcSplit.formattedCreatorShare}</span>
                  </div>
                  <div className="flex justify-between py-1 text-[var(--ink-medium)]">
                    <span>VIO Owner Share (70%):</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--ink)]">{calcSplit.formattedPlatformShare}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Video-wise & Reels-wise Earnings + Monetization Controls Table */}
            <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden">
              <div className="p-5 border-b border-[var(--ink-faint)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[var(--ink)]">
                    Video-wise & Reels-wise Verified Earnings & Controls
                  </h3>
                  <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                    Server-verified 30% creator earnings per upload alongside advisory RPM estimates and monetization toggles.
                  </p>
                </div>

                <div className="inline-flex rounded-xl bg-[var(--bg)] p-1 border border-[var(--ink-faint)] self-start">
                  {[
                    { id: 'all' as const, label: `All (${channelVideos.length + channelReels.length})` },
                    { id: 'videos' as const, label: `Videos (${channelVideos.length})` },
                    { id: 'reels' as const, label: `Reels (${channelReels.length})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setMonetizeFilter(f.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        monetizeFilter === f.id
                          ? 'bg-[#155EEF] text-white'
                          : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg)] text-[var(--ink-medium)] uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5 pl-5">Content</th>
                      <th className="p-3.5">Format</th>
                      <th className="p-3.5 text-right">Views</th>
                      <th className="p-3.5 text-right">Verified Gross</th>
                      <th className="p-3.5 text-right text-[#155EEF] dark:text-[#00CFE8]">Verified 30%</th>
                      <th className="p-3.5 text-right">Est. RPM Split</th>
                      <th className="p-3.5 pr-5 text-right">Monetization</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ink-faint)]">
                    {unifiedItems.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-xs text-[var(--ink-medium)]">
                          No videos or reels uploaded yet. Publish content to track per-upload monetization.
                        </td>
                      </tr>
                    ) : (
                      unifiedItems.map((item) => {
                        const vSplit = estimateEarningsFromViews(item.monetized ? item.views : 0, item.rpm);
                        const verifiedGross = item.verifiedMedia?.grossUsd ?? 0;
                        const verifiedCreator = item.verifiedMedia?.creatorShareUsd ?? 0;
                        return (
                          <tr key={`${item.kind}-${item.id}`} className="hover:bg-[var(--card-hover)] transition-colors">
                            <td className="p-3.5 pl-5">
                              <div className="flex items-center gap-3">
                                <img
                                  src={item.poster || FALLBACK_POSTER}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    const target = e.currentTarget;
                                    if (target.src !== FALLBACK_POSTER) target.src = FALLBACK_POSTER;
                                  }}
                                  className={`rounded-lg object-cover ring-1 ring-[var(--ink-faint)] shrink-0 ${
                                    item.kind === 'reel' ? 'h-12 w-8' : 'h-10 w-16'
                                  }`}
                                />
                                <span className="font-bold text-[var(--ink)] line-clamp-1 max-w-[200px]">
                                  {item.title}
                                </span>
                              </div>
                            </td>
                            <td className="p-3.5">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  item.kind === 'reel'
                                    ? 'bg-[#713BFF]/15 text-[#713BFF] dark:text-[#A78BFA]'
                                    : 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                }`}
                              >
                                {item.kind === 'reel' ? 'Reel' : 'Video'}
                              </span>
                            </td>
                            <td className="p-3.5 text-right font-mono tabular-nums text-[var(--ink-medium)]">
                              {item.views.toLocaleString()}
                            </td>
                            <td className="p-3.5 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                              {formatUsdCurrency(verifiedGross)}
                            </td>
                            <td className="p-3.5 text-right font-mono font-black tabular-nums text-emerald-500">
                              {formatUsdCurrency(verifiedCreator)}
                            </td>
                            <td className="p-3.5 text-right font-mono font-medium tabular-nums text-[var(--ink-medium)]">
                              {vSplit.formattedCreatorShare}
                            </td>
                            <td className="p-3.5 pr-5 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.kind === 'video' && item.rawVideo) {
                                    onUpdateVideo({ ...item.rawVideo, monetizationEnabled: !item.monetized });
                                  } else if (item.kind === 'reel' && item.rawReel && onUpdateReel) {
                                    onUpdateReel({ ...item.rawReel, monetizationEnabled: !item.monetized });
                                  }
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                                  item.monetized
                                    ? 'bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25'
                                    : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)] hover:text-[var(--ink)]'
                                }`}
                              >
                                <DollarSign className="h-3 w-3" />
                                <span>{item.monetized ? 'Enabled' : 'Off'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB 8: OWNER ADMINISTRATION PANEL (Rendered only when backend confirms owner/admin) */}
      {activeTab === 'admin' && isOwnerAdmin && <AdminPanel />}

      {/* TAB 7: STUDIO COLOR & FRAMING LAB (40x40px controls with live preview) */}
      {activeTab === 'ai-editor' && (
        <div className="space-y-6">
          {/* Header */}
          <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#155EEF] text-white shadow-md">
                  <SlidersHorizontal className="h-6 w-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-black text-[var(--ink)]">
                      Color & Framing Lab
                    </h2>
                    <span className="rounded-md bg-[#155EEF]/10 px-2.5 py-0.5 text-xs font-bold text-[#155EEF] dark:text-[#00CFE8]">
                      Studio Preview
                    </span>
                  </div>
                  <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                    Preview color LUTs, subtitle styling, and 9:16 vertical crop framing before exporting.
                  </p>
                </div>
              </div>

              {/* Video Selector Dropdown */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--ink-medium)] whitespace-nowrap">Select Video:</span>
                <select
                  value={selectedEditorVideoId}
                  onChange={(e) => setSelectedEditorVideoId(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-2 text-base sm:text-xs font-bold text-[var(--ink)] focus:outline-none max-w-[200px] truncate"
                >
                  {(channelVideos.length > 0 ? channelVideos : videos).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Editor Workspace & 40x40px Toolbar */}
          {(() => {
            const currentEditVideo =
              channelVideos.find((v) => v.id === selectedEditorVideoId) || channelVideos[0] || videos[0];

            const toggleTool = (toolKey: keyof typeof aiTools) => {
              setAiTools((prev) => {
                const next = { ...prev, [toolKey]: !prev[toolKey] };
                setAiStatusMsg(`Preset updated: ${next[toolKey] ? 'Enabled' : 'Disabled'}`);
                setTimeout(() => setAiStatusMsg(null), 2000);
                return next;
              });
            };

            const persistPreset = (nextTools: typeof aiTools) => {
              if (!currentEditVideo) return;
              try {
                const existing = JSON.parse(localStorage.getItem('vio_studio_lab_presets') || '{}');
                existing[currentEditVideo.id] = nextTools;
                localStorage.setItem('vio_studio_lab_presets', JSON.stringify(existing));
              } catch {
                // ignore
              }
            };

            const handleRunRender = () => {
              if (!currentEditVideo) return;
              persistPreset(aiTools);
              onUpdateVideo({
                ...currentEditVideo,
                filterPreset: aiTools.lutGrade ? 'Cinema Teal' : 'Original',
                filterStyle: aiTools.lutGrade
                  ? 'saturate(1.25) contrast(1.1) brightness(1.05)'
                  : 'none',
                cropAspect: aiTools.shortsFormat ? '9:16' : currentEditVideo.cropAspect || 'original',
                cropFit: aiTools.autoZoom ? 'cover' : currentEditVideo.cropFit || 'contain',
              });
              setAiStatusMsg('Studio look & framing preset saved & applied.');
              setTimeout(() => setAiStatusMsg(null), 3000);
            };

            return (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Video Preview Canvas */}
                <div className="lg:col-span-8 rounded-3xl border border-[var(--ink-faint)] bg-black p-4 shadow-xl flex flex-col items-center justify-center relative overflow-hidden">
                  <div
                    className={`relative overflow-hidden rounded-2xl bg-[#0F172D] transition-all duration-300 ${
                      aiTools.shortsFormat
                        ? 'w-[min(280px,100%)] aspect-[9/16] max-h-[65vh]'
                        : 'w-full aspect-video max-h-[460px]'
                    }`}
                  >
                    <video
                      key={currentEditVideo?.id || 'studio-preview'}
                      src={sanitizePlayableVideoUrl(currentEditVideo?.url, currentEditVideo?.id, 'video', false)}
                      poster={currentEditVideo?.poster || FALLBACK_POSTER}
                      controls
                      muted
                      playsInline
                      className={`w-full h-full object-cover transition-all ${
                        aiTools.lutGrade ? 'saturate-125 contrast-110 brightness-105' : ''
                      } ${aiTools.autoZoom ? 'scale-105' : ''}`}
                    />
                  </div>

                  {/* Status Banner */}
                  {aiStatusMsg && (
                    <div className="mt-3 px-3 py-1 rounded-full bg-[#155EEF] text-white text-xs font-semibold shadow-md animate-in fade-in">
                      {aiStatusMsg}
                    </div>
                  )}
                </div>

                {/* Right: Dedicated 40x40px Studio Toolbar */}
                <div className="lg:col-span-4 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] p-5 shadow-xs space-y-5">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                      <SlidersHorizontal className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                      Color & Framing Presets
                    </h3>
                    <p className="text-[11px] text-[var(--ink-medium)] mt-0.5">
                      Toggle color grade, crop zoom & vertical framing and save directly to the video.
                    </p>
                  </div>

                  {/* Real Video Look & Framing Controls */}
                  <div className="space-y-2.5">
                    {[
                      {
                        key: 'lutGrade' as const,
                        name: 'Cinematic Color Grade',
                        desc: 'Apply contrast & saturation LUT',
                        icon: Palette,
                      },
                      {
                        key: 'shortsFormat' as const,
                        name: '9:16 Vertical Framing',
                        desc: 'Set playback container to 9:16',
                        icon: Smartphone,
                      },
                      {
                        key: 'autoZoom' as const,
                        name: '1.05x Cover Crop',
                        desc: 'Edge-to-edge cover framing',
                        icon: Maximize2,
                      },
                    ].map((tool) => {
                      const Icon = tool.icon;
                      const isActive = aiTools[tool.key];

                      return (
                        <div
                          key={tool.key}
                          className="flex items-center justify-between p-2.5 rounded-2xl border border-[var(--ink-faint)] hover:bg-[var(--card-hover)] transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0 pr-2">
                            <button
                              type="button"
                              onClick={() => toggleTool(tool.key)}
                              title={`${tool.name} (${isActive ? 'Active' : 'Inactive'})`}
                              style={{ width: '40px', height: '40px' }}
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                                isActive
                                  ? 'bg-[#155EEF] text-white shadow-sm'
                                  : 'bg-[var(--bg)] hover:bg-[var(--card-hover)] border border-[var(--ink-faint)] text-[var(--ink)]'
                              }`}
                            >
                              <Icon className="h-5 w-5" />
                            </button>

                            <div className="min-w-0">
                              <p className="font-bold text-xs text-[var(--ink)] truncate">
                                {tool.name}
                              </p>
                              <p className="text-[10px] text-[var(--ink-medium)] truncate">{tool.desc}</p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleTool(tool.key)}
                            className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition-all cursor-pointer ${
                              isActive
                                ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)]'
                            }`}
                          >
                            {isActive ? 'ACTIVE' : 'OFF'}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Save & Apply Action */}
                  <div className="pt-2 border-t border-[var(--ink-faint)] flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRunRender}
                      disabled={!currentEditVideo}
                      className="flex-1 min-h-[42px] flex items-center justify-center gap-2 rounded-xl bg-[#155EEF] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#0F4ACC] disabled:opacity-50 transition-all cursor-pointer"
                    >
                      <Save className="h-4 w-4" />
                      <span>Apply & Save Preset</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        persistPreset(aiTools);
                        setAiStatusMsg('Preset saved for this video.');
                        setTimeout(() => setAiStatusMsg(null), 2500);
                      }}
                      title="Save Local Preset"
                      aria-label="Save Local Preset"
                      className="min-h-[42px] min-w-[42px] flex items-center justify-center p-2.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Edit Video Modal */}
      {editingVideo && (
        <EditVideoModal
          isOpen={!!editingVideo}
          onClose={() => setEditingVideo(null)}
          video={editingVideo}
          onSave={onUpdateVideo}
        />
      )}
    </div>
  );
};
