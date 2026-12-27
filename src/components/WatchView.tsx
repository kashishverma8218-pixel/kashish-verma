import React, { useState, useRef, useEffect } from 'react';
import {
  ThumbsUp,
  ThumbsDown,
  Share2,
  Clock,
  Sliders,
  CheckCircle2,
  Bell,
  BellRing,
  BellOff,
  Sparkles,
  Download,
  Check,
  Maximize2,
  Info,
  ListPlus,
  Flag,
  RotateCcw,
  Plus,
  ListVideo,
  Shuffle,
  Repeat,
  Play,
  X,
  Pencil,
  ChevronUp,
  ChevronDown,
  GripVertical,
  Search,
  Trash2,
  Save,
  RefreshCw
} from 'lucide-react';
import { VideoItem, Channel, Comment, VideoFilters, AspectRatioMode, Bookmark, PlaylistItem } from '../types/video';
import { VideoPlayer } from './VideoPlayer';
import { CommentSection } from './CommentSection';
import { BookmarksPanel } from './BookmarksPanel';
import { ShareModal } from './ShareModal';
import { ReportModal } from './ReportModal';
import { formatTime } from '../utils/formatTime';
import { formatViews, formatSubscribers } from '../utils/formatters';
import { exportPlaylistToCsv } from '../utils/exportPlaylistCsv';

interface WatchViewProps {
  video: VideoItem;
  channel?: Channel;
  recommendedVideos: VideoItem[];
  channels: Record<string, Channel>;
  comments: Comment[];
  onPlayVideo: (video: VideoItem) => void;
  onSelectChannel: (channelId: string) => void;
  onToggleSubscribe: (channelId: string) => void;
  onUpdateNotificationBell: (channelId: string, bell: 'all' | 'personalized' | 'none') => void;
  onToggleLike: (videoId: string) => void;
  onToggleDislike: (videoId: string) => void;
  onToggleWatchLater: (videoId: string) => void;
  isWatchLater: boolean;
  onAddComment: (videoId: string, content: string) => void;
  onLikeComment: (commentId: string) => void;
  onDislikeComment?: (commentId: string) => void;
  onDeleteComment?: (commentId: string) => void;
  onAddReply: (commentId: string, content: string) => void;
  userAvatar?: string;
  currentUserId?: string;
  currentUserHandle?: string;
  bookmarks: Bookmark[];
  onAddBookmark: (time: number, thumbnailUrl?: string) => void;
  onDeleteBookmark?: (id: string) => void;
  onUpdateBookmarkLabel?: (id: string, label: string) => void;
  onClearAllBookmarks?: () => void;
  onOpenFilters: () => void;
  onOpenInfo: () => void;
  filters: VideoFilters;
  aspectRatio: AspectRatioMode;
  setAspectRatio: (mode: AspectRatioMode) => void;
  initialSeekTime?: number | null;
  savedProgressSeconds?: number;
  onWatchProgress?: (video: VideoItem, seconds: number) => void;
  playlists?: PlaylistItem[];
  allVideos?: VideoItem[];
  onToggleVideoInPlaylist?: (playlistId: string, videoId: string) => void;
  onCreatePlaylist?: (
    title: string,
    initialVideoId?: string,
    options?: { autoPlay?: boolean }
  ) => string | undefined;
  onSaveQueueAsPlaylist?: (title: string, videoIds?: string[]) => string | undefined;
  onRenamePlaylist?: (playlistId: string, newTitle: string) => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onAddVideoToPlaylist?: (playlistId: string, videoId: string) => void;
  onRemoveVideoFromPlaylist?: (playlistId: string, videoId: string) => void;
  onReorderPlaylistVideos?: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onEnsureQueueAndAddVideo?: (videoId: string, initialVideoId?: string) => void;
  onSyncPlaylists?: () => Promise<void> | void;
  onPlayQueue?: (
    title: string,
    videoIds: string[],
    playlistId?: string,
    startVideoId?: string
  ) => void;
  ambientMode?: boolean;
  isTheaterMode?: boolean;
  onToggleTheaterMode?: () => void;
  onEnterMiniplayer?: (currentTime: number) => void;
  onOpenShortcuts?: () => void;
  onEditComment?: (commentId: string, content: string) => void;
  onPinComment?: (commentId: string) => void;
  canPinComments?: boolean;
  activePlaylist?: {
    id?: string;
    title: string;
    videos: VideoItem[];
    shuffle: boolean;
    loop: boolean;
  } | null;
  onToggleQueueShuffle?: () => void;
  onToggleQueueLoop?: () => void;
  onCloseQueue?: () => void;
  onShareVideoToDm?: (video: VideoItem) => void;
}

export const WatchView: React.FC<WatchViewProps> = ({
  video,
  channel,
  recommendedVideos,
  channels,
  comments,
  onPlayVideo,
  onSelectChannel,
  onToggleSubscribe,
  onUpdateNotificationBell,
  onToggleLike,
  onToggleDislike,
  onToggleWatchLater,
  isWatchLater,
  onAddComment,
  onLikeComment,
  onDislikeComment,
  onDeleteComment,
  onAddReply,
  userAvatar,
  currentUserId,
  currentUserHandle,
  bookmarks,
  onAddBookmark,
  onDeleteBookmark,
  onUpdateBookmarkLabel,
  onClearAllBookmarks,
  onOpenFilters,
  onOpenInfo,
  filters,
  aspectRatio,
  setAspectRatio,
  initialSeekTime = null,
  savedProgressSeconds = 0,
  onWatchProgress,
  playlists = [],
  allVideos,
  onToggleVideoInPlaylist,
  onCreatePlaylist,
  onSaveQueueAsPlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onAddVideoToPlaylist,
  onRemoveVideoFromPlaylist,
  onReorderPlaylistVideos,
  onEnsureQueueAndAddVideo,
  onSyncPlaylists,
  onPlayQueue,
  ambientMode = false,
  isTheaterMode = false,
  onToggleTheaterMode,
  onEnterMiniplayer,
  onOpenShortcuts,
  onEditComment,
  onPinComment,
  canPinComments = false,
  activePlaylist = null,
  onToggleQueueShuffle,
  onToggleQueueLoop,
  onCloseQueue,
  onShareVideoToDm,
}) => {
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [bellDropdownOpen, setBellDropdownOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isPlaylistPopoverOpen, setIsPlaylistPopoverOpen] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [sidebarPlaylistTitle, setSidebarPlaylistTitle] = useState('');
  const [includeCurrentOnCreate, setIncludeCurrentOnCreate] = useState(true);
  const [playlistPanelMode, setPlaylistPanelMode] = useState<'queue' | 'library'>(() =>
    activePlaylist ? 'queue' : 'library'
  );
  const [managedPlaylistId, setManagedPlaylistId] = useState<string | null>(null);
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editingPlaylistName, setEditingPlaylistName] = useState('');
  const [showAddVideosDrawer, setShowAddVideosDrawer] = useState(false);
  const [addVideoSearch, setAddVideoSearch] = useState('');
  const [showSidebarSaveForm, setShowSidebarSaveForm] = useState(false);
  const [sidebarSaveTitle, setSidebarSaveTitle] = useState('');
  const [isSyncingPlaylists, setIsSyncingPlaylists] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [autoplayNext, setAutoplayNext] = useState<boolean>(() => {
    const saved = localStorage.getItem('vio_pref_autoplay');
    return saved === null ? true : saved === 'true';
  });
  const [liveTime, setLiveTime] = useState<number>(0);

  // Resume from saved watch history (>10s and <92% duration) if no explicit deep-link seek
  const shouldAutoResume =
    initialSeekTime === null &&
    savedProgressSeconds > 10 &&
    savedProgressSeconds < Math.max(20, (video.duration || 120) * 0.92);

  const [resumedFromSec, setResumedFromSec] = useState<number | null>(() =>
    shouldAutoResume ? Math.floor(savedProgressSeconds) : null
  );
  const [seekTime, setSeekTime] = useState<number | null>(() =>
    initialSeekTime !== null
      ? initialSeekTime
      : shouldAutoResume
      ? Math.floor(savedProgressSeconds)
      : null
  );
  const [avatarFailed, setAvatarFailed] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const playlistPanelRef = useRef<HTMLDivElement>(null);
  const lastSavedTimeRef = useRef<number>(0);

  useEffect(() => {
    if (activePlaylist) {
      setPlaylistPanelMode('queue');
    } else {
      setPlaylistPanelMode('library');
    }
  }, [activePlaylist?.id, activePlaylist?.title]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [channel?.avatar]);

  useEffect(() => {
    const autoResume =
      initialSeekTime === null &&
      savedProgressSeconds > 10 &&
      savedProgressSeconds < Math.max(20, (video.duration || 120) * 0.92);

    setResumedFromSec(autoResume ? Math.floor(savedProgressSeconds) : null);
    setSeekTime(
      initialSeekTime !== null
        ? initialSeekTime
        : autoResume
        ? Math.floor(savedProgressSeconds)
        : null
    );
    setLiveTime(0);
    lastSavedTimeRef.current = 0;
  }, [video.id, initialSeekTime]);

  const handlePlayerTimeUpdate = (seconds: number) => {
    setLiveTime(seconds);
    if (onWatchProgress && Math.abs(seconds - lastSavedTimeRef.current) >= 5) {
      lastSavedTimeRef.current = seconds;
      onWatchProgress(video, Math.floor(seconds));
    }
  };

  useEffect(() => {
    if (!bellDropdownOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [bellDropdownOpen]);

  const isSubscribed = channel?.isSubscribed ?? false;
  const bellSetting = channel?.notificationBell ?? 'none';

  const handleShare = () => {
    setIsShareModalOpen(true);
  };

  const queueVideos = activePlaylist?.videos || [];
  const queueIndex = queueVideos.findIndex((v) => v.id === video.id);
  const isPlaylistActive = Boolean(activePlaylist && queueVideos.length > 0);

  let prevVideo: VideoItem | undefined = undefined;
  let nextQueueVideo: VideoItem | undefined = undefined;
  if (queueVideos.length > 1) {
    if (queueIndex > 0) {
      prevVideo = queueVideos[queueIndex - 1];
    } else if (activePlaylist?.loop) {
      prevVideo = queueVideos[queueVideos.length - 1];
    }

    if (activePlaylist?.shuffle) {
      const candidates = queueVideos.filter((v) => v.id !== video.id);
      if (candidates.length > 0) {
        nextQueueVideo = candidates[(Math.max(0, queueIndex) + 1) % candidates.length];
      }
    } else if (queueIndex >= 0 && queueIndex < queueVideos.length - 1) {
      nextQueueVideo = queueVideos[queueIndex + 1];
    } else if (activePlaylist?.loop) {
      nextQueueVideo = queueVideos[0];
    } else if (queueIndex === -1) {
      nextQueueVideo = queueVideos[0];
    }
  }

  const nextVideo = isPlaylistActive ? nextQueueVideo : recommendedVideos[0];
  const hasNextVideo = isPlaylistActive
    ? Boolean(nextQueueVideo)
    : Boolean(recommendedVideos[0] && autoplayNext);
  const forceLoop = Boolean(activePlaylist?.loop && queueVideos.length === 1);
  const nextChannelName = nextVideo ? (channels[nextVideo.channelId]?.name || nextVideo.author) : undefined;

  const catalogVideos = allVideos && allVideos.length > 0 ? allVideos : [video, ...recommendedVideos];
  const managedPlaylist = managedPlaylistId
    ? playlists.find((p) => p.id === managedPlaylistId) || null
    : null;
  const managedPlaylistVideos = managedPlaylist
    ? (managedPlaylist.videoIds
        .map((id) => catalogVideos.find((v) => v.id === id))
        .filter(Boolean) as VideoItem[])
    : [];

  const handleOpenPlaylistPanel = () => {
    if (activePlaylist) {
      setPlaylistPanelMode('queue');
    } else {
      setPlaylistPanelMode('library');
    }
    playlistPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const startEditingPlaylistName = (id: string, currentTitle: string) => {
    setEditingPlaylistId(id);
    setEditingPlaylistName(currentTitle);
  };

  const commitEditingPlaylistName = (id: string) => {
    const trimmed = editingPlaylistName.trim();
    if (trimmed && onRenamePlaylist) {
      onRenamePlaylist(id, trimmed);
    }
    setEditingPlaylistId(null);
    setEditingPlaylistName('');
  };

  const playerNode = (
    <div className="relative overflow-visible rounded-xl sm:rounded-2xl bg-black shadow-2xl">
      <VideoPlayer
        video={video}
        bookmarks={bookmarks}
        onAddBookmark={onAddBookmark}
        onOpenFilters={onOpenFilters}
        onOpenInfo={onOpenInfo}
        filters={filters}
        aspectRatio={aspectRatio}
        setAspectRatio={setAspectRatio}
        onNextVideo={() => nextVideo && onPlayVideo(nextVideo)}
        onPrevVideo={() => prevVideo && onPlayVideo(prevVideo)}
        hasNextVideo={hasNextVideo}
        hasPrevVideo={Boolean(prevVideo)}
        forceLoop={forceLoop}
        externalSeekTime={seekTime}
        onExternalSeekConsumed={() => setSeekTime(null)}
        onTimeUpdate={handlePlayerTimeUpdate}
        ambientMode={ambientMode}
        isTheaterMode={isTheaterMode}
        onToggleTheaterMode={onToggleTheaterMode}
        onEnterMiniplayer={onEnterMiniplayer}
        onOpenShortcuts={onOpenShortcuts}
        nextVideo={nextVideo}
        nextChannelName={nextChannelName}
        playlistTitle={activePlaylist?.title}
        playlistPositionText={
          activePlaylist && queueVideos.length > 0
            ? `${queueIndex >= 0 ? queueIndex + 1 : 1}/${queueVideos.length}`
            : undefined
        }
        onOpenPlaylistDrawer={handleOpenPlaylistPanel}
        playlists={playlists}
        activePlaylist={activePlaylist}
        catalogVideos={catalogVideos}
        channels={channels}
        onPlayVideo={onPlayVideo}
        onPlayQueue={onPlayQueue}
        onCreatePlaylist={onCreatePlaylist}
        onSaveQueueAsPlaylist={onSaveQueueAsPlaylist}
        onRenamePlaylist={onRenamePlaylist}
        onDeletePlaylist={onDeletePlaylist}
        onAddVideoToPlaylist={onAddVideoToPlaylist}
        onRemoveVideoFromPlaylist={onRemoveVideoFromPlaylist}
        onReorderPlaylistVideos={onReorderPlaylistVideos}
        onEnsureQueueAndAddVideo={onEnsureQueueAndAddVideo}
        onToggleQueueLoop={onToggleQueueLoop}
        onToggleQueueShuffle={onToggleQueueShuffle}
        onCloseQueue={onCloseQueue}
        onSyncPlaylists={onSyncPlaylists}
      />
    </div>
  );

  return (
    <div className={`mx-auto px-3 sm:px-6 py-4 ${isTheaterMode ? 'max-w-[1840px]' : 'max-w-[1720px]'}`}>
      {isTheaterMode && <div className="mb-6">{playerNode}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Column: Player (default mode), Info, Channel, Actions, Comments */}
        <div className="lg:col-span-8 space-y-4">
          {!isTheaterMode && playerNode}

          {resumedFromSec !== null && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3.5 py-2 text-xs">
              <span className="text-[var(--ink-medium)] tabular-nums">
                Resumed where you left off at <strong className="text-[var(--ink)]">{formatTime(resumedFromSec)}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setSeekTime(0);
                  setResumedFromSec(null);
                }}
                className="inline-flex items-center gap-1 font-semibold text-[var(--link)] hover:underline cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Start over</span>
              </button>
            </div>
          )}

          {/* Video Title */}
          <h1 className="font-display text-lg sm:text-xl font-bold text-[var(--ink)] leading-snug">
            {video.title}
          </h1>

          {/* Channel Row & Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-2">
            {/* Channel Lockup */}
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <button
                onClick={() => channel && onSelectChannel(channel.id)}
                className="h-10 w-10 sm:h-11 sm:w-11 rounded-full overflow-hidden shrink-0 ring-1 ring-[var(--ink-faint)] hover:opacity-90 transition-opacity bg-[var(--surface)]"
              >
                {channel?.avatar && !avatarFailed ? (
                  <img
                    src={channel.avatar}
                    alt={channel.name}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[#155EEF] text-sm font-bold text-white uppercase">
                    {(channel?.name || video.title).charAt(0)}
                  </div>
                )}
              </button>

              <div className="min-w-0">
                <button
                  onClick={() => channel && onSelectChannel(channel.id)}
                  className="flex items-center gap-1 text-sm font-bold text-[var(--ink)] hover:text-[var(--accent-ink)] transition-colors"
                >
                  <span className="truncate">{channel?.name || 'Creator'}</span>
                  {channel?.verified && (
                    <CheckCircle2 className="h-4 w-4 text-[var(--accent-ink)] shrink-0" />
                  )}
                </button>
                <div className="text-xs text-[var(--ink-medium)]">
                  {channel ? formatSubscribers(channel.subscribersCount) : '0 followers'}
                </div>
              </div>

              {/* Follow Button & Bell Dropdown */}
              <div ref={bellRef} className="relative ml-1 sm:ml-3 flex items-center">
                {isSubscribed ? (
                  <div className="flex items-center rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] p-0.5">
                    <button
                      onClick={() => channel && onToggleSubscribe(channel.id)}
                      className="min-h-[38px] rounded-full px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors"
                    >
                      Following
                    </button>
                    <button
                      onClick={() => setBellDropdownOpen(!bellDropdownOpen)}
                      aria-label="Notification preferences"
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-colors"
                    >
                      {bellSetting === 'all' ? (
                        <BellRing className="h-4 w-4 text-[var(--accent-ink)]" />
                      ) : bellSetting === 'personalized' ? (
                        <Bell className="h-4 w-4" />
                      ) : (
                        <BellOff className="h-4 w-4 text-[var(--ink-medium)]" />
                      )}
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => channel && onToggleSubscribe(channel.id)}
                    className="min-h-[40px] rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-5 py-2 text-xs font-bold text-white shadow-md shadow-[#155EEF]/25 active:scale-95 transition-all cursor-pointer"
                  >
                    Follow
                  </button>
                )}

                {/* Bell Menu */}
                {bellDropdownOpen && isSubscribed && (
                  <div className="absolute left-0 top-12 z-40 w-44 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl transition-all text-xs text-[var(--ink)]">
                    <button
                      onClick={() => {
                        channel && onUpdateNotificationBell(channel.id, 'all');
                        setBellDropdownOpen(false);
                      }}
                      className="flex w-full items-center justify-between min-h-[36px] px-3 py-2 rounded-xl hover:bg-[var(--card-hover)]"
                    >
                      <div className="flex items-center gap-2">
                        <BellRing className="h-4 w-4 text-[var(--accent-ink)]" />
                        <span>All</span>
                      </div>
                      {bellSetting === 'all' && <Check className="h-3.5 w-3.5 text-[var(--accent-ink)]" />}
                    </button>
                    <button
                      onClick={() => {
                        channel && onUpdateNotificationBell(channel.id, 'personalized');
                        setBellDropdownOpen(false);
                      }}
                      className="flex w-full items-center justify-between min-h-[36px] px-3 py-2 rounded-xl hover:bg-[var(--card-hover)]"
                    >
                      <div className="flex items-center gap-2">
                        <Bell className="h-4 w-4" />
                        <span>Personalized</span>
                      </div>
                      {bellSetting === 'personalized' && <Check className="h-3.5 w-3.5 text-[var(--accent-ink)]" />}
                    </button>
                    <button
                      onClick={() => {
                        channel && onUpdateNotificationBell(channel.id, 'none');
                        setBellDropdownOpen(false);
                      }}
                      className="flex w-full items-center justify-between min-h-[36px] px-3 py-2 rounded-xl hover:bg-[var(--card-hover)]"
                    >
                      <div className="flex items-center gap-2">
                        <BellOff className="h-4 w-4 text-[var(--ink-medium)]" />
                        <span>None</span>
                      </div>
                      {bellSetting === 'none' && <Check className="h-3.5 w-3.5 text-[var(--accent-ink)]" />}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Video Action Bar */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 w-full lg:w-auto">
              {/* Like / Dislike Split Pill */}
              <div className="flex items-center shrink-0 rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] p-0.5">
                <button
                  onClick={() => onToggleLike(video.id)}
                  className={`flex items-center gap-1.5 min-h-[38px] rounded-l-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap hover:bg-[var(--card-hover)] hover:text-[#EF4444] transition-colors ${
                    video.userLiked ? 'text-[#EF4444] font-bold' : 'text-[var(--ink)]'
                  }`}
                >
                  <ThumbsUp className={`h-4 w-4 ${video.userLiked ? 'fill-current' : ''}`} />
                  <span className="tabular-nums">
                    {video.hideLikes
                      ? (video.userLiked ? 'Liked' : 'Like')
                      : video.likes.toLocaleString()}
                  </span>
                </button>
                <div className="h-4 w-px bg-[var(--ink-faint)]" />
                <button
                  onClick={() => onToggleDislike(video.id)}
                  aria-label="Dislike"
                  className={`min-h-[38px] min-w-[40px] flex items-center justify-center rounded-r-full px-3 py-1.5 text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors ${
                    video.userDisliked ? 'text-[var(--ink)] font-bold' : ''
                  }`}
                >
                  <ThumbsDown className={`h-4 w-4 ${video.userDisliked ? 'fill-current' : ''}`} />
                </button>
              </div>

              {/* Share */}
              <button
                onClick={handleShare}
                className="flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors"
              >
                <Share2 className="h-4 w-4" />
                <span>Share</span>
              </button>

              {/* Save to Watch Later */}
              <button
                onClick={() => onToggleWatchLater(video.id)}
                title="Save to Watch Later"
                className={`flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all border cursor-pointer ${
                  isWatchLater
                    ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white border-transparent font-bold shadow-sm'
                    : 'bg-[var(--surface)] border-[var(--ink-faint)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>{isWatchLater ? 'Saved' : 'Save'}</span>
              </button>

              {/* Save to Playlist */}
              {onToggleVideoInPlaylist && (
                <button
                  type="button"
                  onClick={() => setIsPlaylistPopoverOpen(true)}
                  title="Add to playlist"
                  className="flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                >
                  <ListPlus className="h-4 w-4" />
                  <span>Playlist</span>
                </button>
              )}

              {/* Color Adjustments */}
              <button
                type="button"
                onClick={onOpenFilters}
                title="Color Grading"
                aria-label="Color Grading"
                className="flex items-center justify-center shrink-0 min-h-[40px] min-w-[40px] rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] p-2 text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <Sliders className="h-4 w-4" />
              </button>

              {/* Technical Video Info */}
              <button
                type="button"
                onClick={onOpenInfo}
                title="Video Technical Specs & Codecs"
                aria-label="Video Technical Specs"
                className="flex items-center justify-center shrink-0 min-h-[40px] min-w-[40px] rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] p-2 text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <Info className="h-4 w-4" />
              </button>

              {/* Report Video */}
              <button
                type="button"
                onClick={() => setIsReportModalOpen(true)}
                title="Report video"
                aria-label="Report video"
                className="flex items-center justify-center shrink-0 min-h-[40px] min-w-[40px] rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] p-2 text-[var(--ink)] hover:bg-[var(--card-hover)] hover:text-rose-500 transition-colors cursor-pointer"
              >
                <Flag className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Description Card (Expandable without nested interactive button inside div[onClick]) */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--ink-faint)] p-4 transition-colors">
            {/* Clean Unboxed Metadata */}
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--ink)] tabular-nums">
              <span>{formatViews(video.views)}</span>
              <span aria-hidden="true">·</span>
              <span>Published {video.publishedAt}</span>
              {video.category && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--accent-ink)]">#{video.category}</span>
                </>
              )}
            </div>

            <p className={`mt-2 text-sm text-[var(--ink)]/85 leading-relaxed ${
              descriptionExpanded ? 'whitespace-pre-line' : 'line-clamp-2'
            }`}>
              {video.description}
            </p>

            {((video.hashtags && video.hashtags.length > 0) || (video.tags && video.tags.length > 0)) && descriptionExpanded && (
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--accent-ink)]">
                {Array.from(
                  new Set([
                    ...(video.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)),
                    ...(video.tags || []).map((tag) => `#${tag.replace(/\s+/g, '')}`),
                  ])
                ).map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setDescriptionExpanded(!descriptionExpanded)}
              className="mt-2 min-h-[32px] text-xs font-bold text-[var(--ink)] hover:underline cursor-pointer"
            >
              {descriptionExpanded ? 'Show less' : '...more'}
            </button>
          </div>

          {/* Interactive Working Comments Section */}
          <CommentSection
            videoId={video.id}
            comments={comments}
            onAddComment={onAddComment}
            onLikeComment={onLikeComment}
            onDislikeComment={onDislikeComment}
            onDeleteComment={onDeleteComment}
            onEditComment={onEditComment}
            onPinComment={onPinComment}
            canPinComments={canPinComments}
            onAddReply={onAddReply}
            userAvatar={userAvatar}
            currentUserId={currentUserId}
            currentUserHandle={currentUserHandle}
            disabled={video.commentsControl === 'disabled'}
          />
        </div>

        {/* Right Column: Playlist Queue & Manager, Bookmarks & Up Next / Recommended Videos */}
        <div className="lg:col-span-4 space-y-4">
          <div
            ref={playlistPanelRef}
            className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] overflow-hidden"
          >
            {/* ACTIVE PLAYLIST QUEUE MODE */}
            {activePlaylist && playlistPanelMode === 'queue' ? (
              (() => {
                const activeTargetId = activePlaylist.id || '__queue__';
                const activeVideoIds = new Set(queueVideos.map((v) => v.id));
                const isCurrentInPlaylist = activeVideoIds.has(video.id);
                const addCandidates = catalogVideos.filter((v) => {
                  if (activeVideoIds.has(v.id)) return false;
                  const q = addVideoSearch.trim().toLowerCase();
                  if (!q) return true;
                  const chName = (channels[v.channelId]?.name || v.author || '').toLowerCase();
                  return v.title.toLowerCase().includes(q) || chName.includes(q);
                });

                return (
                  <>
                    <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--ink-faint)] bg-[var(--surface-elevated)]">
                      <div className="min-w-0 flex-1">
                        {editingPlaylistId === activeTargetId ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              commitEditingPlaylistName(activeTargetId);
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              value={editingPlaylistName}
                              onChange={(e) => setEditingPlaylistName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setEditingPlaylistId(null);
                                  setEditingPlaylistName('');
                                }
                              }}
                              maxLength={150}
                              autoFocus
                              aria-label="Playlist name"
                              className="w-full min-w-0 rounded-lg border border-[#155EEF] bg-[var(--bg)] px-2.5 py-1 text-xs font-bold text-[var(--ink)] focus:outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Save playlist name"
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#155EEF] text-white hover:bg-[#0F4ACC] cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPlaylistId(null);
                                setEditingPlaylistName('');
                              }}
                              aria-label="Cancel rename"
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ListVideo className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8] shrink-0" />
                            <h3 className="text-sm font-bold text-[var(--ink)] truncate">
                              {activePlaylist.title}
                            </h3>
                            {onRenamePlaylist && (
                              <button
                                type="button"
                                onClick={() => startEditingPlaylistName(activeTargetId, activePlaylist.title)}
                                title="Rename playlist"
                                aria-label="Rename playlist"
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}
                        <p className="text-[11px] text-[var(--ink-medium)] tabular-nums mt-0.5">
                          {queueVideos.length > 0 ? `${queueIndex >= 0 ? queueIndex + 1 : 1} / ${queueVideos.length}` : '0'} videos · {activePlaylist.id ? 'Saved playlist' : 'Queue'}
                        </p>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {onToggleQueueLoop && (
                          <button
                            type="button"
                            onClick={onToggleQueueLoop}
                            title="Loop playlist"
                            aria-label="Loop playlist queue"
                            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                              activePlaylist.loop
                                ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <Repeat className="h-4 w-4" />
                          </button>
                        )}
                        {onToggleQueueShuffle && (
                          <button
                            type="button"
                            onClick={onToggleQueueShuffle}
                            title="Shuffle playlist"
                            aria-label="Shuffle playlist queue"
                            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                              activePlaylist.shuffle
                                ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <Shuffle className="h-4 w-4" />
                          </button>
                        )}
                        {onAddVideoToPlaylist && (
                          <button
                            type="button"
                            onClick={() => setShowAddVideosDrawer((prev) => !prev)}
                            title="Add videos to playlist"
                            aria-label="Add videos to playlist"
                            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                              showAddVideosDrawer
                                ? 'bg-[#155EEF] text-white'
                                : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        )}
                        {onSaveQueueAsPlaylist && (
                          <button
                            type="button"
                            onClick={() => {
                              setSidebarSaveTitle(
                                activePlaylist.id
                                  ? `${activePlaylist.title} (Copy)`
                                  : activePlaylist.title
                              );
                              setShowSidebarSaveForm((prev) => !prev);
                            }}
                            title={activePlaylist.id ? 'Save a copy' : 'Save queue as playlist'}
                            aria-label="Save playlist"
                            className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                              showSidebarSaveForm
                                ? 'bg-emerald-600 text-white'
                                : !activePlaylist.id
                                ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600/25'
                                : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>{activePlaylist.id ? 'Copy' : 'Save'}</span>
                          </button>
                        )}
                        {queueVideos.length > 0 && (
                          <button
                            type="button"
                            onClick={() => exportPlaylistToCsv(activePlaylist.title, queueVideos)}
                            title="Export playlist titles and durations as CSV"
                            aria-label="Export playlist as CSV"
                            className="flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Export</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddVideosDrawer(false);
                            setShowSidebarSaveForm(false);
                            setPlaylistPanelMode('library');
                          }}
                          title="Load or create playlists"
                          className="h-8 px-2 rounded-lg text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                        >
                          Load
                        </button>
                        {onCloseQueue && (
                          <button
                            type="button"
                            onClick={onCloseQueue}
                            title="Close queue"
                            aria-label="Close playlist queue"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Save Queue as Named Playlist Inline Form */}
                    {showSidebarSaveForm && onSaveQueueAsPlaylist && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const clean = sidebarSaveTitle.trim();
                          if (!clean) return;
                          const ids = queueVideos.length > 0 ? queueVideos.map((v) => v.id) : [video.id];
                          onSaveQueueAsPlaylist(clean, ids);
                          setSidebarSaveTitle('');
                          setShowSidebarSaveForm(false);
                        }}
                        className="flex items-center gap-2 border-b border-[var(--ink-faint)] bg-[var(--bg)]/60 px-3 py-2.5"
                      >
                        <input
                          type="text"
                          value={sidebarSaveTitle}
                          onChange={(e) => setSidebarSaveTitle(e.target.value)}
                          maxLength={150}
                          placeholder="Save playlist as..."
                          autoFocus
                          className="flex-1 min-w-0 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!sidebarSaveTitle.trim()}
                          className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      </form>
                    )}

                    {/* Quick Add Videos Drawer inside Active Playlist */}
                    {showAddVideosDrawer && onAddVideoToPlaylist && (
                      <div className="border-b border-[var(--ink-faint)] bg-[var(--bg)]/60 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                            Add videos to playlist
                          </span>
                          {!isCurrentInPlaylist && (
                            <button
                              type="button"
                              onClick={() => onAddVideoToPlaylist(activeTargetId, video.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Add current video</span>
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-medium)]" />
                          <input
                            type="text"
                            value={addVideoSearch}
                            onChange={(e) => setAddVideoSearch(e.target.value)}
                            placeholder="Search videos to add..."
                            className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] pl-8 pr-3 py-1.5 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                          />
                        </div>
                        <div className="max-h-40 overflow-y-auto space-y-1">
                          {addCandidates.length === 0 ? (
                            <p className="text-[11px] text-[var(--ink-medium)] py-2 text-center">
                              All matching videos are already in this playlist.
                            </p>
                          ) : (
                            addCandidates.slice(0, 12).map((cand) => (
                              <div
                                key={`add-cand-${cand.id}`}
                                className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--card-hover)]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <img
                                    src={cand.poster}
                                    alt={cand.title}
                                    referrerPolicy="no-referrer"
                                    className="h-8 w-14 shrink-0 rounded-md object-cover bg-black"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[var(--ink)] truncate">
                                      {cand.title}
                                    </p>
                                    <p className="text-[10px] text-[var(--ink-medium)] truncate">
                                      {channels[cand.channelId]?.name || cand.author || 'Creator'}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onAddVideoToPlaylist(activeTargetId, cand.id)}
                                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[var(--ink-faint)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink)] hover:border-[#155EEF] hover:text-[#155EEF] cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Add</span>
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    {/* Reorderable Queue Items */}
                    {queueVideos.length === 0 ? (
                      <div className="px-4 py-6 text-center space-y-2">
                        <p className="text-xs text-[var(--ink-medium)]">
                          This playlist has no videos yet.
                        </p>
                        {onAddVideoToPlaylist && (
                          <button
                            type="button"
                            onClick={() => onAddVideoToPlaylist(activeTargetId, video.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Add current video</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="max-h-80 overflow-y-auto divide-y divide-[var(--ink-faint)]/60">
                        {queueVideos.map((qVid, idx) => {
                          const isCurrent = qVid.id === video.id;
                          const qCh = channels[qVid.channelId];
                          const isDropTarget = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;
                          return (
                            <div
                              key={`queue-${qVid.id}-${idx}`}
                              draggable={Boolean(onReorderPlaylistVideos)}
                              onDragStart={() => setDragIndex(idx)}
                              onDragOver={(e) => {
                                if (!onReorderPlaylistVideos) return;
                                e.preventDefault();
                                setDragOverIndex(idx);
                              }}
                              onDragLeave={() => {
                                if (dragOverIndex === idx) setDragOverIndex(null);
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                if (
                                  onReorderPlaylistVideos &&
                                  dragIndex !== null &&
                                  dragIndex !== idx
                                ) {
                                  onReorderPlaylistVideos(activeTargetId, dragIndex, idx);
                                }
                                setDragIndex(null);
                                setDragOverIndex(null);
                              }}
                              onDragEnd={() => {
                                setDragIndex(null);
                                setDragOverIndex(null);
                              }}
                              className={`flex items-center gap-1.5 px-2.5 py-2 transition-colors ${
                                isDropTarget
                                  ? 'border-t-2 border-t-[#155EEF] bg-[#155EEF]/5'
                                  : isCurrent
                                  ? 'bg-[#155EEF]/10'
                                  : 'hover:bg-[var(--card-hover)]'
                              }`}
                            >
                              {onReorderPlaylistVideos && (
                                <span
                                  title="Drag to reorder"
                                  className="cursor-grab active:cursor-grabbing text-[var(--ink-medium)]/60 hover:text-[var(--ink)] p-0.5 shrink-0"
                                >
                                  <GripVertical className="h-3.5 w-3.5" />
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => onPlayVideo(qVid)}
                                className="flex flex-1 items-center gap-2 min-w-0 text-left cursor-pointer"
                              >
                                <span className="w-5 shrink-0 text-center text-[11px] font-mono font-bold text-[var(--ink-medium)] tabular-nums">
                                  {isCurrent ? (
                                    <Play className="h-3.5 w-3.5 text-[#155EEF] dark:text-[#00CFE8] fill-[#155EEF] mx-auto" />
                                  ) : (
                                    idx + 1
                                  )}
                                </span>
                                <div className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-lg bg-black">
                                  <img
                                    src={qVid.poster}
                                    alt={qVid.title}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className={`line-clamp-2 text-xs font-semibold leading-snug ${
                                    isCurrent ? 'text-[var(--accent-ink)]' : 'text-[var(--ink)]'
                                  }`}>
                                    {qVid.title}
                                  </p>
                                  <p className="text-[10px] text-[var(--ink-medium)] truncate mt-0.5 tabular-nums">
                                    {qCh?.name || qVid.author || 'Creator'} · {formatTime(qVid.duration)}
                                  </p>
                                </div>
                              </button>

                              {/* Reorder & Remove Controls */}
                              <div className="flex items-center gap-0.5 shrink-0">
                                {onReorderPlaylistVideos && queueVideos.length > 1 && (
                                  <div className="flex flex-col">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => onReorderPlaylistVideos(activeTargetId, idx, idx - 1)}
                                      title="Move up"
                                      aria-label={`Move ${qVid.title} up`}
                                      className="flex h-5 w-6 items-center justify-center rounded text-[var(--ink-medium)] hover:bg-[var(--bg)] hover:text-[var(--ink)] disabled:opacity-25 cursor-pointer"
                                    >
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === queueVideos.length - 1}
                                      onClick={() => onReorderPlaylistVideos(activeTargetId, idx, idx + 1)}
                                      title="Move down"
                                      aria-label={`Move ${qVid.title} down`}
                                      className="flex h-5 w-6 items-center justify-center rounded text-[var(--ink-medium)] hover:bg-[var(--bg)] hover:text-[var(--ink)] disabled:opacity-25 cursor-pointer"
                                    >
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                                {onRemoveVideoFromPlaylist && (
                                  <button
                                    type="button"
                                    onClick={() => onRemoveVideoFromPlaylist(activeTargetId, qVid.id)}
                                    title="Remove from playlist"
                                    aria-label={`Remove ${qVid.title} from playlist`}
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()
            ) : (
              /* PLAYLIST LIBRARY & CREATOR PANEL (When no playlist active OR browsing all playlists) */
              <div className="divide-y divide-[var(--ink-faint)]">
                <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[var(--surface-elevated)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <ListVideo className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8] shrink-0" />
                    <h3 className="text-sm font-bold text-[var(--ink)] truncate">
                      Playlists
                    </h3>
                    <span className="text-[11px] font-medium text-[var(--ink-medium)] tabular-nums">
                      ({playlists.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {onSyncPlaylists && (
                      <button
                        type="button"
                        disabled={isSyncingPlaylists}
                        onClick={async () => {
                          setIsSyncingPlaylists(true);
                          try {
                            await onSyncPlaylists();
                          } finally {
                            setIsSyncingPlaylists(false);
                          }
                        }}
                        title="Reload saved playlists"
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`h-3 w-3 ${isSyncingPlaylists ? 'animate-spin' : ''}`} />
                        <span>Reload</span>
                      </button>
                    )}
                    {activePlaylist && (
                      <button
                        type="button"
                        onClick={() => setPlaylistPanelMode('queue')}
                        className="text-[11px] font-bold text-[#155EEF] dark:text-[#00CFE8] hover:underline shrink-0 cursor-pointer"
                      >
                        Back to playing
                      </button>
                    )}
                  </div>
                </div>

                {/* Create & Name New Playlist */}
                {onCreatePlaylist && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = sidebarPlaylistTitle.trim();
                      if (!clean) return;
                      const createdId = onCreatePlaylist(
                        clean,
                        includeCurrentOnCreate ? video.id : undefined
                      );
                      setSidebarPlaylistTitle('');
                      if (createdId) {
                        setManagedPlaylistId(createdId);
                      }
                    }}
                    className="p-3 space-y-2 bg-[var(--bg)]/40"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={sidebarPlaylistTitle}
                        onChange={(e) => setSidebarPlaylistTitle(e.target.value)}
                        maxLength={150}
                        placeholder="Create & name a playlist..."
                        className="flex-1 min-w-0 min-h-[36px] rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!sidebarPlaylistTitle.trim()}
                        className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] disabled:opacity-40 shrink-0 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Create</span>
                      </button>
                    </div>
                    <label className="inline-flex items-center gap-2 text-[11px] text-[var(--ink-medium)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeCurrentOnCreate}
                        onChange={(e) => setIncludeCurrentOnCreate(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[#155EEF]"
                      />
                      <span>Include current video</span>
                    </label>
                  </form>
                )}

                {/* Saved Playlists List */}
                {playlists.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-[var(--ink-medium)]">
                    No playlists yet. Name and create one above to queue videos for the player.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-[var(--ink-faint)]/60">
                    {playlists.map((pl) => {
                      const isExpanded = managedPlaylist?.id === pl.id;
                      const containsCurrent = pl.videoIds.includes(video.id);
                      const validIds = pl.videoIds.filter((id) =>
                        catalogVideos.some((v) => v.id === id)
                      );
                      return (
                        <div key={pl.id} className="px-3 py-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            {editingPlaylistId === pl.id ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  commitEditingPlaylistName(pl.id);
                                }}
                                className="flex flex-1 items-center gap-1.5 min-w-0"
                              >
                                <input
                                  type="text"
                                  value={editingPlaylistName}
                                  onChange={(e) => setEditingPlaylistName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setEditingPlaylistId(null);
                                      setEditingPlaylistName('');
                                    }
                                  }}
                                  maxLength={150}
                                  autoFocus
                                  className="w-full min-w-0 rounded-lg border border-[#155EEF] bg-[var(--bg)] px-2 py-1 text-xs font-semibold text-[var(--ink)] focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  aria-label="Save playlist name"
                                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#155EEF] text-white cursor-pointer"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setManagedPlaylistId((prev) => (prev === pl.id ? null : pl.id))
                                }
                                className="flex-1 min-w-0 text-left cursor-pointer"
                              >
                                <div className="text-xs font-bold text-[var(--ink)] truncate hover:text-[var(--accent-ink)]">
                                  {pl.title}
                                </div>
                                <div className="text-[11px] text-[var(--ink-medium)] tabular-nums">
                                  {pl.videoIds.length} {pl.videoIds.length === 1 ? 'video' : 'videos'}
                                  {containsCurrent && ' · Includes current'}
                                </div>
                              </button>
                            )}

                            <div className="flex items-center gap-1 shrink-0">
                              {onPlayQueue && validIds.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onPlayQueue(pl.title, pl.videoIds, pl.id)}
                                  title="Play playlist"
                                  aria-label={`Play ${pl.title}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                                >
                                  <Play className="h-3 w-3 fill-white" />
                                  <span>Play</span>
                                </button>
                              )}
                              {onToggleVideoInPlaylist && (
                                <button
                                  type="button"
                                  onClick={() => onToggleVideoInPlaylist(pl.id, video.id)}
                                  title={containsCurrent ? 'Remove current video' : 'Add current video'}
                                  aria-label={containsCurrent ? `Remove current video from ${pl.title}` : `Add current video to ${pl.title}`}
                                  className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs transition-colors cursor-pointer ${
                                    containsCurrent
                                      ? 'border-[#155EEF] bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]'
                                      : 'border-[var(--ink-faint)] text-[var(--ink-medium)] hover:text-[var(--ink)]'
                                  }`}
                                >
                                  {containsCurrent ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                                </button>
                              )}
                              {onRenamePlaylist && (
                                <button
                                  type="button"
                                  onClick={() => startEditingPlaylistName(pl.id, pl.title)}
                                  title="Rename playlist"
                                  aria-label={`Rename ${pl.title}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {onDeletePlaylist && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (managedPlaylistId === pl.id) setManagedPlaylistId(null);
                                    onDeletePlaylist(pl.id);
                                  }}
                                  title="Delete playlist"
                                  aria-label={`Delete ${pl.title}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Expanded Inline Editor for Reordering / Removing / Adding to Selected Playlist */}
                          {isExpanded && (
                            <div className="rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)]/60 p-2 space-y-2">
                              {managedPlaylistVideos.length === 0 ? (
                                <div className="py-2 text-center text-[11px] text-[var(--ink-medium)]">
                                  No videos in this playlist yet. Click + above to add current video.
                                </div>
                              ) : (
                                <div className="space-y-1 max-h-44 overflow-y-auto">
                                  {managedPlaylistVideos.map((mVid, mIdx) => (
                                    <div
                                      key={`manage-${pl.id}-${mVid.id}-${mIdx}`}
                                      className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-[var(--surface)]"
                                    >
                                      <span className="w-4 text-center text-[10px] font-mono text-[var(--ink-medium)] tabular-nums">
                                        {mIdx + 1}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onPlayQueue
                                            ? onPlayQueue(pl.title, pl.videoIds, pl.id, mVid.id)
                                            : onPlayVideo(mVid)
                                        }
                                        className="flex-1 min-w-0 text-left text-[11px] font-semibold text-[var(--ink)] truncate hover:text-[var(--accent-ink)] cursor-pointer"
                                      >
                                        {mVid.title}
                                      </button>
                                      {onReorderPlaylistVideos && managedPlaylistVideos.length > 1 && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={mIdx === 0}
                                            onClick={() => onReorderPlaylistVideos(pl.id, mIdx, mIdx - 1)}
                                            aria-label={`Move ${mVid.title} up`}
                                            className="p-0.5 text-[var(--ink-medium)] hover:text-[var(--ink)] disabled:opacity-25 cursor-pointer"
                                          >
                                            <ChevronUp className="h-3.5 w-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={mIdx === managedPlaylistVideos.length - 1}
                                            onClick={() => onReorderPlaylistVideos(pl.id, mIdx, mIdx + 1)}
                                            aria-label={`Move ${mVid.title} down`}
                                            className="p-0.5 text-[var(--ink-medium)] hover:text-[var(--ink)] disabled:opacity-25 cursor-pointer"
                                          >
                                            <ChevronDown className="h-3.5 w-3.5" />
                                          </button>
                                        </>
                                      )}
                                      {onRemoveVideoFromPlaylist && (
                                        <button
                                          type="button"
                                          onClick={() => onRemoveVideoFromPlaylist(pl.id, mVid.id)}
                                          aria-label={`Remove ${mVid.title} from ${pl.title}`}
                                          className="p-0.5 text-[var(--ink-medium)] hover:text-rose-500 cursor-pointer"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <BookmarksPanel
            bookmarks={bookmarks}
            currentVideoId={video.id}
            onJumpToTime={(time) => setSeekTime(time)}
            onDeleteBookmark={(id) => onDeleteBookmark?.(id)}
            onUpdateBookmarkLabel={(id, label) => onUpdateBookmarkLabel?.(id, label)}
            onClearAllBookmarks={() => onClearAllBookmarks?.()}
          />

          <div className="flex items-center justify-between pb-1">
            <h3 className="text-sm font-bold text-[var(--ink)] uppercase tracking-wider font-mono">
              Up Next
            </h3>
            <label className="flex items-center gap-2 text-xs text-[var(--ink-medium)] cursor-pointer">
              <span>Autoplay</span>
              <input
                type="checkbox"
                checked={autoplayNext}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAutoplayNext(next);
                  localStorage.setItem('vio_pref_autoplay', String(next));
                }}
                className="h-3.5 w-3.5 rounded accent-[#155EEF]"
              />
            </label>
          </div>

          <div className="space-y-3">
            {recommendedVideos.map((rec) => {
              const recChannel = channels[rec.channelId];
              return (
                <div
                  key={rec.id}
                  onClick={() => onPlayVideo(rec)}
                  className="group flex gap-3 rounded-xl p-1.5 transition-colors hover:bg-[var(--surface)] cursor-pointer"
                >
                  {/* Thumbnail */}
                  <div className="relative aspect-video w-36 sm:w-40 shrink-0 overflow-hidden rounded-xl bg-black border border-[var(--ink-faint)]">
                    <img
                      src={rec.poster}
                      alt={rec.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget as HTMLImageElement;
                        const fallback = '/assets/defaults/default-poster.svg';
                        if (!target.src.endsWith(fallback)) target.src = fallback;
                      }}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <div className="absolute bottom-1 right-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-mono text-white">
                      {formatTime(rec.duration)}
                    </div>
                  </div>

                  {/* Metadata */}
                  <div className="flex-1 min-w-0">
                    <h4 className="line-clamp-2 text-xs font-bold text-[var(--ink)] group-hover:text-[var(--accent-ink)] transition-colors leading-snug">
                      {rec.title}
                    </h4>
                    <p className="mt-1 text-[11px] text-[var(--ink-medium)] truncate">
                      {recChannel?.name || 'Creator'}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--ink-medium)]">
                      <span>{formatViews(rec.views)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{rec.publishedAt}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Share & Copy Link Modal */}
      <ShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        video={video}
        currentTime={liveTime}
        onShareToDm={onShareVideoToDm}
      />

      {/* Save to Playlist Dialog */}
      {isPlaylistPopoverOpen && (
        <div
          onClick={() => setIsPlaylistPopoverOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] p-5 shadow-2xl text-[var(--ink)] space-y-4"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--ink-faint)]">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ListPlus className="h-4 w-4 text-[var(--accent-ink)]" />
                <span>Save video to playlist</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsPlaylistPopoverOpen(false)}
                className="text-xs font-semibold text-[var(--ink-medium)] hover:text-[var(--ink)] px-2 py-1 rounded-lg hover:bg-[var(--card-hover)] cursor-pointer"
              >
                Done
              </button>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {playlists.length === 0 ? (
                <p className="text-xs text-[var(--ink-medium)] py-2">
                  No playlists yet. Create one below to organize your favorite streams.
                </p>
              ) : (
                playlists.map((pl) => {
                  const checked = pl.videoIds.includes(video.id);
                  const validIds = pl.videoIds.filter((id) =>
                    catalogVideos.some((v) => v.id === id)
                  );
                  return (
                    <div
                      key={pl.id}
                      className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--card-hover)] transition-colors"
                    >
                      {editingPlaylistId === `modal-${pl.id}` ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (editingPlaylistName.trim() && onRenamePlaylist) {
                              onRenamePlaylist(pl.id, editingPlaylistName.trim());
                            }
                            setEditingPlaylistId(null);
                            setEditingPlaylistName('');
                          }}
                          className="flex flex-1 items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={editingPlaylistName}
                            onChange={(e) => setEditingPlaylistName(e.target.value)}
                            maxLength={150}
                            autoFocus
                            className="flex-1 min-w-0 rounded-lg border border-[#155EEF] bg-[var(--bg)] px-2 py-1 text-xs font-medium text-[var(--ink)] focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#155EEF] text-white cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onToggleVideoInPlaylist?.(pl.id, video.id)}
                            className="flex flex-1 items-center gap-2.5 min-w-0 py-1 text-left text-xs font-medium cursor-pointer"
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                checked
                                  ? 'bg-[#155EEF] border-[#155EEF] text-white'
                                  : 'border-[var(--ink-medium)]'
                              }`}
                            >
                              {checked && <Check className="h-3 w-3" />}
                            </span>
                            <span className="truncate">{pl.title}</span>
                            <span className="text-[11px] text-[var(--ink-medium)] tabular-nums shrink-0">
                              ({pl.videoIds.length})
                            </span>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            {onPlayQueue && validIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  onPlayQueue(pl.title, pl.videoIds, pl.id);
                                  setIsPlaylistPopoverOpen(false);
                                }}
                                title="Play playlist"
                                aria-label={`Play ${pl.title}`}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--bg)] hover:text-[#155EEF] cursor-pointer"
                              >
                                <Play className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {onRenamePlaylist && (
                              <button
                                type="button"
                                onClick={() => startEditingPlaylistName(`modal-${pl.id}`, pl.title)}
                                title="Rename playlist"
                                aria-label={`Rename ${pl.title}`}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--bg)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {onCreatePlaylist && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newPlaylistTitle.trim()) return;
                  onCreatePlaylist(newPlaylistTitle.trim(), video.id);
                  setNewPlaylistTitle('');
                }}
                className="flex items-center gap-2 pt-2 border-t border-[var(--ink-faint)]"
              >
                <input
                  type="text"
                  value={newPlaylistTitle}
                  onChange={(e) => setNewPlaylistTitle(e.target.value)}
                  maxLength={150}
                  placeholder="New playlist name..."
                  className="flex-1 min-h-[38px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newPlaylistTitle.trim()}
                  className="min-h-[38px] inline-flex items-center gap-1 rounded-xl bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Report Video Modal */}
      <ReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        targetId={video.id}
        targetType="video"
        targetTitle={video.title}
      />
    </div>
  );
};
