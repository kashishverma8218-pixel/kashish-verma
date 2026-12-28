import React, { useState, useRef, useEffect } from 'react';
import { MoreVertical, Clock, Share2, Copy, Check, CheckCircle2, ListPlus, Trash2, Download, Loader2, Play } from 'lucide-react';
import { VideoItem, Channel, PlaylistItem } from '../types/video';
import { formatTime } from '../utils/formatTime';
import { ShareModal } from './ShareModal';
import { useLanguage } from '../context/LanguageContext';

interface VideoCardProps {
  video: VideoItem;
  channel?: Channel;
  onPlay: (video: VideoItem) => void;
  onSelectChannel: (channelId: string) => void;
  onToggleWatchLater: (videoId: string) => void;
  isWatchLater?: boolean;
  watchProgress?: number; // 0 to 1
  playlists?: PlaylistItem[];
  onAddToPlaylist?: (playlistId: string, videoId: string) => void;
  onCreatePlaylist?: (title: string, initialVideoId?: string) => void;
  onRemoveFromHistory?: (videoId: string) => void;
  edgeToEdgeMobile?: boolean;
}

function formatVideoTitle(title: string): string {
  if (!title) return 'Untitled Video';
  let cleaned = title.replace(/\.(mp4|mov|webm|mkv|avi|flv)$/i, '');
  if (!cleaned.includes(' ') && (cleaned.includes('_') || cleaned.includes('-'))) {
    cleaned = cleaned.replace(/[-_]+/g, ' ');
  }
  if (cleaned === cleaned.toLowerCase()) {
    cleaned = cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return cleaned;
}

function buildDownloadFilename(title: string, videoUrl: string): string {
  const safeBase =
    (title || 'vio-video')
      .replace(/[^a-z0-9\-_\s]/gi, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'vio-video';
  const extMatch = videoUrl.split('?')[0].match(/\.(mp4|mov|webm|m4v|mkv)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';
  return `${safeBase}.${ext}`;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  video,
  channel,
  onPlay,
  onSelectChannel,
  onToggleWatchLater,
  isWatchLater = false,
  watchProgress = 0,
  playlists = [],
  onAddToPlaylist,
  onCreatePlaylist,
  onRemoveFromHistory,
  edgeToEdgeMobile = false,
}) => {
  const { formatViewsLocalized, formatRelativeTime } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [channel?.avatar]);

  useEffect(() => {
    setThumbFailed(false);
  }, [video.poster]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [menuOpen]);

  const displayTitle = formatVideoTitle(video.title);

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const shareUrl = `${window.location.origin}${window.location.pathname}?v=${video.id}`;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = shareUrl;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        textArea.remove();
      }
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        setMenuOpen(false);
      }, 1500);
    } catch {
      setShareModalOpen(true);
      setMenuOpen(false);
    }
  };

  const handleOpenShare = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    setShareModalOpen(true);
  };

  const triggerAnchorDownload = (href: string, filename: string, newTabFallback = false) => {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    if (newTabFallback) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => link.remove(), 150);
  };

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const sourceUrl = (video.url || '').trim();
    if (!sourceUrl || isDownloading) return;

    const filename = buildDownloadFilename(displayTitle, sourceUrl);
    setIsDownloading(true);

    try {
      const isDirectLocal =
        sourceUrl.startsWith('blob:') ||
        sourceUrl.startsWith('data:') ||
        sourceUrl.startsWith(window.location.origin);

      if (isDirectLocal) {
        triggerAnchorDownload(sourceUrl, filename);
      } else {
        const response = await fetch(sourceUrl);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        triggerAnchorDownload(objectUrl, filename);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
      }
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 2000);
    } catch {
      // Fallback for CORS-restricted external CDNs
      triggerAnchorDownload(sourceUrl, filename, true);
    } finally {
      setIsDownloading(false);
      setMenuOpen(false);
    }
  };

  return (
    <div className="group relative flex flex-col cursor-pointer">
      {/* Edge-to-edge on mobile home feed like YouTube, sleek rounded cards elsewhere */}
      <div
        onClick={() => onPlay(video)}
        className={`relative aspect-video w-full overflow-hidden bg-[var(--thumb-bg)] transition-all duration-200 sm:rounded-2xl sm:ring-1 sm:ring-[var(--border-subtle)] sm:group-hover:ring-[#155EEF]/40 sm:group-hover:shadow-lg sm:group-hover:shadow-[#155EEF]/10 ${
          edgeToEdgeMobile ? 'rounded-none' : 'rounded-xl ring-1 ring-[var(--border-subtle)]'
        }`}
      >
        {video.poster && !thumbFailed ? (
          <img
            src={video.poster}
            alt={displayTitle}
            referrerPolicy="no-referrer"
            onError={() => setThumbFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#155EEF]/15 via-[#713BFF]/10 to-[var(--thumb-bg)] px-4 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface-elevated)]/85 text-[#155EEF] dark:text-[#00CFE8] shadow-sm ring-1 ring-[var(--border-subtle)]">
              <Play className="h-5 w-5 fill-current ml-0.5" />
            </div>
            <span className="line-clamp-1 text-xs font-medium text-[var(--ink-medium)] max-w-[85%]">
              {displayTitle}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#080D1C]/70 via-[#080D1C]/20 to-transparent" />

        {/* Optional Remove from History Button (Top-Left, non-overlapping) */}
        {onRemoveFromHistory && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemoveFromHistory(video.id);
            }}
            title="Remove from Watch history"
            aria-label={`Remove ${displayTitle} from Watch history`}
            className="absolute top-2.5 left-2.5 flex h-7 w-7 items-center justify-center rounded-lg bg-[#080D1C]/80 backdrop-blur-sm text-white opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-rose-600 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Quick Thumbnail Actions on Hover (Top-Right: Download & Watch Later) */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
          {video.url && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading}
              title={isDownloading ? 'Downloading...' : downloaded ? 'Downloaded' : 'Download'}
              aria-label={`Download ${displayTitle}`}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#080D1C]/80 backdrop-blur-sm text-white hover:bg-[#155EEF] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {isDownloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : downloaded ? (
                <Check className="h-4 w-4 text-[#00CFE8]" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWatchLater(video.id);
            }}
            title={isWatchLater ? 'Remove from Watch later' : 'Watch later'}
            aria-label={isWatchLater ? 'Remove from Watch later' : 'Watch later'}
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#080D1C]/80 backdrop-blur-sm text-white hover:bg-[#155EEF] transition-colors cursor-pointer"
          >
            {isWatchLater ? <Check className="h-4 w-4 text-[#00CFE8]" /> : <Clock className="h-4 w-4" />}
          </button>
        </div>

        {/* Bottom-Right Duration Timestamp */}
        <div className="absolute bottom-2.5 right-2.5 bg-[#080D1C]/85 backdrop-blur-xs px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums rounded-md leading-tight">
          {formatTime(video.duration)}
        </div>

        {/* VIO Gradient Watch Progress Bar */}
        {watchProgress > 0 && (
          <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
            <div
              className="h-full bg-gradient-to-r from-[#155EEF] via-[#713BFF] to-[#00CFE8]"
              style={{ width: `${Math.min(100, watchProgress * 100)}%` }}
            />
          </div>
        )}
      </div>

      {/* Card Body: 36px Avatar | Clean Title & Meta | 3-Dot Menu */}
      <div className={`mt-2.5 sm:mt-3 flex items-start gap-2.5 sm:gap-3 ${edgeToEdgeMobile ? 'px-3 sm:px-0' : ''}`}>
        {/* Channel Avatar */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onSelectChannel(video.channelId);
          }}
          aria-label={`Visit ${channel?.name || 'creator'} channel`}
          className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)] transition-opacity hover:opacity-90 focus:outline-none mt-0.5"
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
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-xs font-bold text-white uppercase">
              {(channel?.name || displayTitle).charAt(0)}
            </div>
          )}
        </button>

        {/* Details: Title + Inline Mobile Meta / Stacked Desktop Meta */}
        <div className="flex-1 min-w-0" onClick={() => onPlay(video)}>
          <h3 className="line-clamp-2 text-[14.5px] font-semibold text-[var(--ink)] leading-[1.32] tracking-[-0.01em] group-hover:text-[#155EEF] dark:group-hover:text-[#00CFE8] transition-colors">
            {displayTitle}
          </h3>

          {/* Mobile compact single-line YouTube metadata */}
          <div className="sm:hidden mt-1 flex items-center gap-1 text-[12px] text-[var(--ink-medium)] tabular-nums truncate">
            <span className="truncate font-medium">{channel?.name || 'Creator'}</span>
            {channel?.verified && (
              <CheckCircle2 className="h-3 w-3 shrink-0 text-[#155EEF] dark:text-[#00CFE8]" />
            )}
            <span className="mx-0.5 shrink-0" aria-hidden="true">·</span>
            <span className="shrink-0">{formatViewsLocalized(video.views)}</span>
            <span className="mx-0.5 shrink-0" aria-hidden="true">·</span>
            <span className="shrink-0">{video.createdAt ? formatRelativeTime(video.createdAt) : (video.publishedAt || 'Recently')}</span>
          </div>

          {/* Desktop stacked metadata */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectChannel(video.channelId);
            }}
            className="hidden sm:flex mt-1 items-center gap-1 text-[12.5px] text-[var(--ink-medium)] hover:text-[var(--ink)] transition-colors max-w-full"
          >
            <span className="truncate">{channel?.name || 'Creator'}</span>
            {channel?.verified && (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#155EEF] dark:text-[#00CFE8]" />
            )}
          </button>

          <div className="hidden sm:block text-[12.5px] text-[var(--ink-medium)] tabular-nums truncate">
            <span>{formatViewsLocalized(video.views)}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{video.createdAt ? formatRelativeTime(video.createdAt) : (video.publishedAt || 'Recently')}</span>
          </div>
        </div>

        {/* 3-Dot Menu */}
        <div ref={menuRef} className="relative shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(!menuOpen);
            }}
            aria-label="More options"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-medium)] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[var(--ink)] hover:bg-[var(--card-hover)] transition-all focus:opacity-100"
          >
            <MoreVertical className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-9 z-30 w-52 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] p-1.5 shadow-xl transition-all text-xs"
            >
              <button
                onClick={handleCopyLink}
                className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--ink)]/90 hover:bg-[var(--card-hover)] transition-colors font-medium"
              >
                {copied ? <Check className="h-4 w-4 text-[var(--accent-ink)]" /> : <Copy className="h-4 w-4 text-[var(--ink-medium)]" />}
                <span className={copied ? 'text-[var(--accent-ink)] font-semibold' : ''}>
                  {copied ? 'Link Copied' : 'Copy Video Link'}
                </span>
              </button>

              <button
                onClick={handleOpenShare}
                className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--ink)]/90 hover:bg-[var(--card-hover)] transition-colors"
              >
                <Share2 className="h-4 w-4 text-[var(--ink-medium)]" />
                <span>Share</span>
              </button>

              {video.url && (
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--ink)]/90 hover:bg-[var(--card-hover)] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isDownloading ? (
                    <Loader2 className="h-4 w-4 text-[var(--ink-medium)] animate-spin" />
                  ) : downloaded ? (
                    <Check className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Download className="h-4 w-4 text-[var(--ink-medium)]" />
                  )}
                  <span>{isDownloading ? 'Downloading...' : downloaded ? 'Downloaded' : 'Download'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onToggleWatchLater(video.id);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--ink)]/90 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <Clock className="h-4 w-4 text-[var(--ink-medium)]" />
                <span>{isWatchLater ? 'Remove from Watch later' : 'Save to Watch later'}</span>
              </button>

              {(onAddToPlaylist || onCreatePlaylist) && (
                <div className="border-t border-[var(--ink-faint)] mt-1 pt-1">
                  <button
                    type="button"
                    onClick={() => setPlaylistMenuOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 rounded-lg text-[var(--ink)]/90 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <ListPlus className="h-4 w-4 text-[var(--ink-medium)]" />
                      <span>Save to playlist</span>
                    </span>
                    <span className="text-[10px] text-[var(--ink-medium)]">{playlistMenuOpen ? '−' : '+'}</span>
                  </button>
                  {playlistMenuOpen && (
                    <div className="mt-1 space-y-0.5 pl-2 max-h-36 overflow-y-auto">
                      {playlists.map((pl) => {
                        const inPlaylist = pl.videoIds.includes(video.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              onAddToPlaylist?.(pl.id, video.id);
                              setMenuOpen(false);
                            }}
                            className="flex w-full items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            <span className="truncate">{pl.title}</span>
                            {inPlaylist && <Check className="h-3.5 w-3.5 text-[#155EEF] dark:text-[#00CFE8] shrink-0" />}
                          </button>
                        );
                      })}
                      {onCreatePlaylist && (
                        <button
                          type="button"
                          onClick={() => {
                            onCreatePlaylist('Favorites', video.id);
                            setMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#00CFE8] hover:bg-[var(--card-hover)] cursor-pointer"
                        >
                          <span>+ Create & add to Favorites</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {onRemoveFromHistory && (
                <button
                  type="button"
                  onClick={() => {
                    onRemoveFromHistory(video.id);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Remove from history</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <ShareModal
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        video={video}
      />
    </div>
  );
};
