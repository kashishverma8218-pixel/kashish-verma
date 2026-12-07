import React, { useState, useEffect, useRef } from 'react';
import {
  History,
  ThumbsUp,
  Clock,
  Trash2,
  ListVideo,
  Bookmark,
  Plus,
  Play,
  Sparkles,
  X,
  Pencil,
  Check,
  ChevronUp,
  ChevronDown,
  GripVertical,
  Search,
  Download
} from 'lucide-react';
import { VideoItem, Channel, HistoryItem, PlaylistItem, ReelItem } from '../types/video';
import { VideoCard } from './VideoCard';
import { formatTime } from '../utils/formatTime';
import { exportPlaylistToCsv } from '../utils/exportPlaylistCsv';

export type LibraryTab = 'history' | 'liked' | 'watchLater' | 'playlists' | 'savedReels';

interface LibraryViewProps {
  initialTab?: LibraryTab;
  videos: VideoItem[];
  reels?: ReelItem[];
  channelsMap: Record<string, Channel>;
  history: HistoryItem[];
  likedVideoIds: string[];
  watchLaterIds: string[];
  playlists?: PlaylistItem[];
  onPlayVideo: (video: VideoItem) => void;
  onSelectChannel: (channelId: string) => void;
  onClearHistory: () => void;
  onToggleWatchLater: (videoId: string) => void;
  onRemoveFromHistory: (videoId: string) => void;
  onCreatePlaylist?: (title: string) => void;
  onRenamePlaylist?: (playlistId: string, newTitle: string) => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onToggleVideoInPlaylist?: (playlistId: string, videoId: string) => void;
  onAddVideoToPlaylist?: (playlistId: string, videoId: string) => void;
  onRemoveVideoFromPlaylist?: (playlistId: string, videoId: string) => void;
  onReorderPlaylistVideos?: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onOpenReel?: (reelId: string) => void;
  onToggleSaveReel?: (reelId: string) => void;
  onPlayQueue?: (
    title: string,
    videoIds: string[],
    playlistId?: string,
    startVideoId?: string
  ) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  initialTab = 'history',
  videos,
  reels = [],
  channelsMap,
  history,
  likedVideoIds,
  watchLaterIds,
  playlists = [],
  onPlayVideo,
  onSelectChannel,
  onClearHistory,
  onToggleWatchLater,
  onRemoveFromHistory,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onToggleVideoInPlaylist,
  onAddVideoToPlaylist,
  onRemoveVideoFromPlaylist,
  onReorderPlaylistVideos,
  onOpenReel,
  onToggleSaveReel,
  onPlayQueue,
}) => {
  const [activeTab, setActiveTab] = useState<LibraryTab>(initialTab);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [isRenamingSelected, setIsRenamingSelected] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [showAddVideos, setShowAddVideos] = useState(false);
  const [addSearchQuery, setAddSearchQuery] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [armedDragIndex, setArmedDragIndex] = useState<number | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setIsRenamingSelected(false);
    setShowAddVideos(false);
    setAddSearchQuery('');
    setExportNotice(null);
    setDragIndex(null);
    setDragOverIndex(null);
    setArmedDragIndex(null);
  }, [selectedPlaylistId]);

  const historyVideos = history
    .map((h) => {
      const vid = videos.find((v) => v.id === h.videoId);
      return vid ? { video: vid, progress: h.progressSeconds / (vid.duration || 1) } : null;
    })
    .filter(Boolean) as { video: VideoItem; progress: number }[];

  const likedVideos = videos.filter((v) => likedVideoIds.includes(v.id) || v.userLiked);
  const watchLaterVideos = videos.filter((v) => watchLaterIds.includes(v.id));
  const savedReels = reels.filter((r) => r.userSaved);

  const selectedPlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) || playlists[0] || null;
  const selectedPlaylistEntries = selectedPlaylist
    ? (selectedPlaylist.videoIds
        .map((id, rawIndex) => {
          const vid = videos.find((v) => v.id === id);
          return vid ? { video: vid, rawIndex } : null;
        })
        .filter(Boolean) as { video: VideoItem; rawIndex: number }[])
    : [];
  const selectedPlaylistVideos = selectedPlaylistEntries.map((entry) => entry.video);

  const reorderSelectedPlaylistItems = (fromListIdx: number, toListIdx: number) => {
    if (!selectedPlaylist || !onReorderPlaylistVideos || fromListIdx === toListIdx) return;
    const fromEntry = selectedPlaylistEntries[fromListIdx];
    const toEntry = selectedPlaylistEntries[toListIdx];
    if (!fromEntry || !toEntry) return;
    onReorderPlaylistVideos(selectedPlaylist.id, fromEntry.rawIndex, toEntry.rawIndex);
  };

  const handleTouchHandlePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (
      e.pointerType === 'mouse' ||
      !onReorderPlaylistVideos ||
      selectedPlaylistEntries.length < 2
    ) {
      return;
    }
    e.preventDefault();
    setDragIndex(idx);
    setDragOverIndex(idx);
    let latestTarget = idx;

    const findRowAtY = (clientY: number): number => {
      for (let i = 0; i < selectedPlaylistEntries.length; i++) {
        const el = rowRefs.current[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientY >= rect.top && clientY <= rect.bottom) {
          return i;
        }
      }
      const firstRect = rowRefs.current[0]?.getBoundingClientRect();
      if (firstRect && clientY < firstRect.top) return 0;
      return selectedPlaylistEntries.length - 1;
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const target = findRowAtY(moveEvent.clientY);
      latestTarget = target;
      setDragOverIndex(target);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      setDragIndex(null);
      setDragOverIndex(null);
    };

    const handlePointerUp = () => {
      if (latestTarget !== idx) {
        reorderSelectedPlaylistItems(idx, latestTarget);
      }
      cleanup();
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  const handleExportPlaylistCsv = () => {
    if (!selectedPlaylist || selectedPlaylistVideos.length === 0) return;
    const exported = exportPlaylistToCsv(selectedPlaylist.title, selectedPlaylistVideos);
    if (exported) {
      const msg = `Exported "${selectedPlaylist.title}" (${selectedPlaylistVideos.length} ${
        selectedPlaylistVideos.length === 1 ? 'video' : 'videos'
      }) as CSV`;
      setExportNotice(msg);
      window.setTimeout(() => {
        setExportNotice((curr) => (curr === msg ? null : curr));
      }, 3000);
    }
  };

  return (
    <div className="mx-auto max-w-[1680px] px-3.5 sm:px-6 py-5 sm:py-7 space-y-5 sm:space-y-6">
      {/* Library Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[var(--ink)] tracking-tight">
            Library
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-medium)] mt-0.5 tabular-nums">
            {historyVideos.length} watched · {watchLaterVideos.length} saved · {playlists.length} playlists · {savedReels.length} reels
          </p>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-3 overflow-x-auto scrollbar-none">
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`min-h-[40px] flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'history'
              ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm shadow-[#155EEF]/25'
              : 'bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <History className="h-4 w-4" />
          <span className="tabular-nums">History ({historyVideos.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('liked')}
          className={`min-h-[40px] flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'liked'
              ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm shadow-[#155EEF]/25'
              : 'bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <ThumbsUp className="h-4 w-4" />
          <span className="tabular-nums">Liked Videos ({likedVideos.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('watchLater')}
          className={`min-h-[40px] flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'watchLater'
              ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm shadow-[#155EEF]/25'
              : 'bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <Clock className="h-4 w-4" />
          <span className="tabular-nums">Watch Later ({watchLaterVideos.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('playlists')}
          className={`min-h-[40px] flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'playlists'
              ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm shadow-[#155EEF]/25'
              : 'bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <ListVideo className="h-4 w-4" />
          <span className="tabular-nums">Playlists ({playlists.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('savedReels')}
          className={`min-h-[40px] flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'savedReels'
              ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm shadow-[#155EEF]/25'
              : 'bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <Bookmark className="h-4 w-4" />
          <span className="tabular-nums">Saved Reels ({savedReels.length})</span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ink-faint)]">
            <h2 className="text-lg font-bold text-[var(--ink)]">Watch History</h2>
            {historyVideos.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="min-h-[40px] flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Clear all watch history</span>
              </button>
            )}
          </div>

          {historyVideos.length === 0 ? (
            <div className="py-16 text-center text-[var(--ink-medium)]">
              <History className="h-12 w-12 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-semibold text-[var(--ink)]">No watch history yet</p>
              <p className="text-xs mt-1">Videos you watch will show up here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
              {historyVideos.map(({ video, progress }) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  channel={channelsMap[video.channelId]}
                  onPlay={onPlayVideo}
                  onSelectChannel={onSelectChannel}
                  onToggleWatchLater={onToggleWatchLater}
                  isWatchLater={watchLaterIds.includes(video.id)}
                  watchProgress={progress}
                  playlists={playlists}
                  onAddToPlaylist={onToggleVideoInPlaylist}
                  onRemoveFromHistory={onRemoveFromHistory}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'liked' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ink-faint)]">
            <h2 className="text-lg font-bold text-[var(--ink)]">
              Liked Videos
            </h2>
            {likedVideos.length > 0 && onPlayQueue && (
              <button
                type="button"
                onClick={() => onPlayQueue('Liked Videos', likedVideos.map((v) => v.id))}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-[#155EEF] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] transition-colors shrink-0 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-white" />
                <span>Play all</span>
              </button>
            )}
          </div>
          {likedVideos.length === 0 ? (
            <div className="py-16 text-center text-[var(--ink-medium)]">
              <ThumbsUp className="h-12 w-12 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-semibold text-[var(--ink)]">No liked videos yet</p>
              <p className="text-xs mt-1">Click the thumbs-up button under any video to save it here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
              {likedVideos.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  channel={channelsMap[video.channelId]}
                  onPlay={onPlayVideo}
                  onSelectChannel={onSelectChannel}
                  onToggleWatchLater={onToggleWatchLater}
                  isWatchLater={watchLaterIds.includes(video.id)}
                  playlists={playlists}
                  onAddToPlaylist={onToggleVideoInPlaylist}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'watchLater' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ink-faint)]">
            <h2 className="text-lg font-bold text-[var(--ink)]">
              Watch Later
            </h2>
            {watchLaterVideos.length > 0 && onPlayQueue && (
              <button
                type="button"
                onClick={() => onPlayQueue('Watch Later', watchLaterVideos.map((v) => v.id))}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-[#155EEF] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] transition-colors shrink-0 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-white" />
                <span>Play all</span>
              </button>
            )}
          </div>
          {watchLaterVideos.length === 0 ? (
            <div className="py-16 text-center text-[var(--ink-medium)]">
              <Clock className="h-12 w-12 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-semibold text-[var(--ink)]">No videos saved for later</p>
              <p className="text-xs mt-1">Use the menu or Watch Later button on any video to save it here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
              {watchLaterVideos.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  channel={channelsMap[video.channelId]}
                  onPlay={onPlayVideo}
                  onSelectChannel={onSelectChannel}
                  onToggleWatchLater={onToggleWatchLater}
                  isWatchLater={true}
                  playlists={playlists}
                  onAddToPlaylist={onToggleVideoInPlaylist}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'playlists' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--ink-faint)]">
            <div>
              <h2 className="text-lg font-bold text-[var(--ink)]">Your Playlists</h2>
              <p className="text-xs text-[var(--ink-medium)]">
                Organize saved streams into custom collections
              </p>
            </div>

            {onCreatePlaylist && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newPlaylistTitle.trim()) return;
                  onCreatePlaylist(newPlaylistTitle.trim());
                  setNewPlaylistTitle('');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={newPlaylistTitle}
                  onChange={(e) => setNewPlaylistTitle(e.target.value)}
                  placeholder="Create new playlist..."
                  className="min-h-[40px] w-full sm:w-56 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3.5 py-2 text-base sm:text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newPlaylistTitle.trim()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#155EEF] px-4 py-2 text-xs font-bold text-white hover:bg-[#0F4ACC] disabled:opacity-40 shrink-0 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create</span>
                </button>
              </form>
            )}
          </div>

          {playlists.length === 0 ? (
            <div className="py-16 text-center text-[var(--ink-medium)]">
              <ListVideo className="h-12 w-12 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-semibold text-[var(--ink)]">No playlists yet</p>
              <p className="text-xs mt-1">Create a playlist above or save any video to a playlist from its menu.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Playlist Selector Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {playlists.map((pl) => {
                  const isActive = selectedPlaylist?.id === pl.id;
                  const coverVid = pl.videoIds
                    .map((id) => videos.find((v) => v.id === id))
                    .find(Boolean);
                  return (
                    <div
                      key={pl.id}
                      className={`flex items-center justify-between gap-3 rounded-2xl border p-3 transition-colors ${
                        isActive
                          ? 'border-[#155EEF] bg-[var(--surface-elevated)]'
                          : 'border-[var(--ink-faint)] bg-[var(--surface)] hover:bg-[var(--card-hover)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedPlaylistId(pl.id)}
                        className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
                      >
                        <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-[var(--thumb-bg)]">
                          {coverVid?.poster ? (
                            <img
                              src={coverVid.poster}
                              alt={pl.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[var(--ink-medium)]">
                              <ListVideo className="h-5 w-5" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-[var(--ink)] truncate">
                            {pl.title}
                          </h3>
                          <p className="text-xs text-[var(--ink-medium)] tabular-nums">
                            {pl.videoIds.length} {pl.videoIds.length === 1 ? 'video' : 'videos'}
                          </p>
                        </div>
                      </button>

                      {onDeletePlaylist && (
                        <button
                          type="button"
                          onClick={() => onDeletePlaylist(pl.id)}
                          aria-label={`Delete playlist ${pl.title}`}
                          title="Delete playlist"
                          className="p-2 rounded-lg text-[var(--ink-medium)] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Selected Playlist Videos & Editor */}
              {selectedPlaylist && (
                <div className="space-y-4 rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--ink-faint)]">
                    <div className="min-w-0 flex-1">
                      {isRenamingSelected && onRenamePlaylist ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (renameDraft.trim()) {
                              onRenamePlaylist(selectedPlaylist.id, renameDraft.trim());
                            }
                            setIsRenamingSelected(false);
                          }}
                          className="flex items-center gap-2 max-w-md"
                        >
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            maxLength={150}
                            autoFocus
                            className="flex-1 min-w-0 rounded-xl border border-[#155EEF] bg-[var(--bg)] px-3 py-1.5 text-sm font-bold text-[var(--ink)] focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded-xl bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsRenamingSelected(false)}
                            className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-base font-bold text-[var(--ink)] truncate">
                            {selectedPlaylist.title}
                          </h3>
                          <span className="text-xs font-medium text-[var(--ink-medium)] tabular-nums shrink-0">
                            ({selectedPlaylistVideos.length})
                          </span>
                          {onRenamePlaylist && (
                            <button
                              type="button"
                              onClick={() => {
                                setRenameDraft(selectedPlaylist.title);
                                setIsRenamingSelected(true);
                              }}
                              title="Rename playlist"
                              aria-label="Rename playlist"
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onAddVideoToPlaylist && (
                        <button
                          type="button"
                          onClick={() => setShowAddVideos((prev) => !prev)}
                          className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                            showAddVideos
                              ? 'border-[#155EEF] bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]'
                              : 'border-[var(--ink-faint)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add videos</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={selectedPlaylistVideos.length === 0}
                        onClick={handleExportPlaylistCsv}
                        title={
                          selectedPlaylistVideos.length > 0
                            ? 'Export playlist video titles and durations as CSV'
                            : 'Add videos to export CSV'
                        }
                        aria-label="Export playlist as CSV"
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-[var(--ink-faint)] bg-[var(--bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--ink)] hover:bg-[var(--card-hover)] disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export CSV</span>
                      </button>
                      {selectedPlaylistVideos.length > 0 && onPlayQueue && (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayQueue(
                              selectedPlaylist.title,
                              selectedPlaylistVideos.map((v) => v.id),
                              selectedPlaylist.id
                            )
                          }
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-[#155EEF] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] transition-colors shrink-0 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-white" />
                          <span>Play all</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {exportNotice && (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>{exportNotice}</span>
                    </div>
                  )}

                  {/* Add Videos Picker */}
                  {showAddVideos && onAddVideoToPlaylist && (() => {
                    const existingSet = new Set(selectedPlaylist.videoIds);
                    const availableToAdd = videos.filter((v) => {
                      if (existingSet.has(v.id)) return false;
                      const q = addSearchQuery.trim().toLowerCase();
                      if (!q) return true;
                      const chName = (channelsMap[v.channelId]?.name || v.author || '').toLowerCase();
                      return v.title.toLowerCase().includes(q) || chName.includes(q);
                    });
                    return (
                      <div className="rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] p-3 space-y-2.5">
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-medium)]" />
                          <input
                            type="text"
                            value={addSearchQuery}
                            onChange={(e) => setAddSearchQuery(e.target.value)}
                            placeholder="Search videos to add to this playlist..."
                            className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] pl-9 pr-3 py-2 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                          />
                        </div>
                        <div className="max-h-52 overflow-y-auto divide-y divide-[var(--ink-faint)]/60">
                          {availableToAdd.length === 0 ? (
                            <p className="py-3 text-center text-xs text-[var(--ink-medium)]">
                              No additional matching videos available to add.
                            </p>
                          ) : (
                            availableToAdd.slice(0, 15).map((cand) => (
                              <div
                                key={`lib-add-${cand.id}`}
                                className="flex items-center justify-between gap-3 py-2 px-1"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <img
                                    src={cand.poster}
                                    alt={cand.title}
                                    referrerPolicy="no-referrer"
                                    className="h-10 w-18 shrink-0 rounded-lg object-cover bg-black"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[var(--ink)] truncate">
                                      {cand.title}
                                    </p>
                                    <p className="text-[11px] text-[var(--ink-medium)] truncate">
                                      {channelsMap[cand.channelId]?.name || cand.author || 'Creator'} · {formatTime(cand.duration)}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onAddVideoToPlaylist(selectedPlaylist.id, cand.id)}
                                  className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  <span>Add</span>
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {selectedPlaylistVideos.length === 0 ? (
                    <div className="rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)]/50 py-10 text-center text-xs text-[var(--ink-medium)]">
                      This playlist is empty. Click "Add videos" above or save any video from the player.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--ink-faint)]/70 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)]/40">
                      {selectedPlaylistEntries.map(({ video }, idx) => {
                        const ch = channelsMap[video.channelId];
                        const canReorder =
                          Boolean(onReorderPlaylistVideos) && selectedPlaylistEntries.length > 1;
                        const isDragging = dragIndex === idx;
                        const isDropBefore =
                          dragIndex !== null && dragOverIndex === idx && dragIndex > idx;
                        const isDropAfter =
                          dragIndex !== null && dragOverIndex === idx && dragIndex < idx;
                        return (
                          <div
                            key={`${selectedPlaylist.id}-${video.id}-${idx}`}
                            ref={(el) => {
                              rowRefs.current[idx] = el;
                            }}
                            draggable={canReorder && armedDragIndex === idx}
                            onDragStart={(e) => {
                              if (!canReorder || armedDragIndex !== idx) {
                                e.preventDefault();
                                return;
                              }
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', String(idx));
                              setDragIndex(idx);
                              setDragOverIndex(idx);
                            }}
                            onDragOver={(e) => {
                              if (!canReorder || dragIndex === null) return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverIndex !== idx) {
                                setDragOverIndex(idx);
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (canReorder && dragIndex !== null && dragIndex !== idx) {
                                reorderSelectedPlaylistItems(dragIndex, idx);
                              }
                              setDragIndex(null);
                              setDragOverIndex(null);
                              setArmedDragIndex(null);
                            }}
                            onDragEnd={() => {
                              setDragIndex(null);
                              setDragOverIndex(null);
                              setArmedDragIndex(null);
                            }}
                            className={`flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 transition-all ${
                              isDragging
                                ? 'opacity-50 bg-[var(--surface)] scale-[0.99]'
                                : isDropBefore
                                ? 'border-t-2 border-t-[#155EEF] bg-[#155EEF]/5'
                                : isDropAfter
                                ? 'border-b-2 border-b-[#155EEF] bg-[#155EEF]/5'
                                : 'hover:bg-[var(--card-hover)]'
                            }`}
                          >
                            {canReorder && (
                              <button
                                type="button"
                                onMouseDown={() => setArmedDragIndex(idx)}
                                onMouseUp={() => setArmedDragIndex(null)}
                                onPointerDown={(e) => handleTouchHandlePointerDown(e, idx)}
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowUp' && idx > 0) {
                                    e.preventDefault();
                                    reorderSelectedPlaylistItems(idx, idx - 1);
                                  } else if (
                                    e.key === 'ArrowDown' &&
                                    idx < selectedPlaylistEntries.length - 1
                                  ) {
                                    e.preventDefault();
                                    reorderSelectedPlaylistItems(idx, idx + 1);
                                  }
                                }}
                                title="Drag to reorder (or press Up/Down arrows)"
                                aria-label={`Reorder ${video.title}`}
                                className="touch-none flex h-8 w-7 items-center justify-center rounded-lg cursor-grab active:cursor-grabbing text-[var(--ink-medium)]/70 hover:bg-[var(--surface)] hover:text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[#155EEF]/40 shrink-0"
                              >
                                <GripVertical className="h-4 w-4" />
                              </button>
                            )}

                            <span className="w-6 shrink-0 text-center text-xs font-mono font-bold text-[var(--ink-medium)] tabular-nums">
                              {idx + 1}
                            </span>

                            <button
                              type="button"
                              onClick={() =>
                                onPlayQueue
                                  ? onPlayQueue(
                                      selectedPlaylist.title,
                                      selectedPlaylistVideos.map((v) => v.id),
                                      selectedPlaylist.id,
                                      video.id
                                    )
                                  : onPlayVideo(video)
                              }
                              className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
                            >
                              <div className="relative aspect-video w-28 sm:w-36 shrink-0 overflow-hidden rounded-xl bg-black">
                                <img
                                  src={video.poster}
                                  alt={video.title}
                                  draggable={false}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                                <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-mono text-white tabular-nums">
                                  {formatTime(video.duration)}
                                </span>
                              </div>
                              <div className="min-w-0 flex-1">
                                <h4 className="line-clamp-2 text-xs sm:text-sm font-bold text-[var(--ink)] hover:text-[var(--accent-ink)] leading-snug">
                                  {video.title}
                                </h4>
                                <p className="mt-1 text-[11px] text-[var(--ink-medium)] truncate">
                                  {ch?.name || video.author || 'Creator'}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              {canReorder && (
                                <>
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => reorderSelectedPlaylistItems(idx, idx - 1)}
                                    title="Move up"
                                    aria-label={`Move ${video.title} up`}
                                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--surface)] hover:text-[var(--ink)] disabled:opacity-25 cursor-pointer"
                                  >
                                    <ChevronUp className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === selectedPlaylistEntries.length - 1}
                                    onClick={() => reorderSelectedPlaylistItems(idx, idx + 1)}
                                    title="Move down"
                                    aria-label={`Move ${video.title} down`}
                                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-[var(--surface)] hover:text-[var(--ink)] disabled:opacity-25 cursor-pointer"
                                  >
                                    <ChevronDown className="h-4 w-4" />
                                  </button>
                                </>
                              )}
                              {(onRemoveVideoFromPlaylist || onToggleVideoInPlaylist) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRemoveVideoFromPlaylist
                                      ? onRemoveVideoFromPlaylist(selectedPlaylist.id, video.id)
                                      : onToggleVideoInPlaylist?.(selectedPlaylist.id, video.id)
                                  }
                                  title="Remove from playlist"
                                  aria-label={`Remove ${video.title} from playlist`}
                                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-medium)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'savedReels' && (
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--ink)] pb-2 border-b border-[var(--ink-faint)]">
            Saved Reels
          </h2>
          {savedReels.length === 0 ? (
            <div className="py-16 text-center text-[var(--ink-medium)]">
              <Sparkles className="h-12 w-12 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-semibold text-[var(--ink)]">No saved reels yet</p>
              <p className="text-xs mt-1">Tap Save inside Reels to bookmark short clips here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {savedReels.map((reel) => {
                const ch = channelsMap[reel.channelId];
                return (
                  <div
                    key={reel.id}
                    className="group relative aspect-[9/16] overflow-hidden rounded-2xl bg-[var(--thumb-bg)] border border-[var(--ink-faint)] cursor-pointer"
                    onClick={() => onOpenReel?.(reel.id)}
                  >
                    <img
                      src={reel.poster}
                      alt={reel.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />

                    {onToggleSaveReel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleSaveReel(reel.id);
                        }}
                        aria-label="Remove from saved reels"
                        title="Remove saved reel"
                        className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white hover:bg-rose-600 transition-colors cursor-pointer"
                      >
                        <Bookmark className="h-4 w-4 fill-current" />
                      </button>
                    )}

                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#155EEF] text-white shadow-xl">
                        <Play className="h-5 w-5 fill-white ml-0.5" />
                      </div>
                    </div>

                    <div className="absolute bottom-2.5 inset-x-2.5 text-white">
                      <p className="text-xs font-bold line-clamp-2 drop-shadow-sm">{reel.title}</p>
                      <p className="text-[10px] text-white/75 truncate mt-0.5">
                        {ch?.name || 'Creator'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
