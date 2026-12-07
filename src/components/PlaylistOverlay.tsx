import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  ListVideo,
  Play,
  Plus,
  Check,
  Pencil,
  Trash2,
  GripVertical,
  ChevronUp,
  ChevronDown,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Search,
  Save,
  FolderOpen,
  Download,
  Upload,
  RefreshCw,
} from 'lucide-react';
import { VideoItem, Channel, PlaylistItem } from '../types/video';
import { formatTime } from '../utils/formatTime';
import { exportPlaylistToCsv } from '../utils/exportPlaylistCsv';

export interface ActivePlayerPlaylist {
  id?: string;
  title: string;
  videos: VideoItem[];
  shuffle: boolean;
  loop: boolean;
}

interface PlaylistOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  currentVideo: VideoItem;
  catalogVideos: VideoItem[];
  channels: Record<string, Channel>;
  playlists: PlaylistItem[];
  activePlaylist: ActivePlayerPlaylist | null;
  hasNextVideo?: boolean;
  hasPrevVideo?: boolean;
  onNextVideo?: () => void;
  onPrevVideo?: () => void;
  onPlayVideo: (video: VideoItem) => void;
  onPlayQueue?: (
    title: string,
    videoIds: string[],
    playlistId?: string,
    startVideoId?: string
  ) => void;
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
  onToggleQueueLoop?: () => void;
  onToggleQueueShuffle?: () => void;
  onCloseQueue?: () => void;
  onSyncPlaylists?: () => Promise<void> | void;
}

export const PlaylistOverlay: React.FC<PlaylistOverlayProps> = ({
  isOpen,
  onClose,
  currentVideo,
  catalogVideos,
  channels,
  playlists,
  activePlaylist,
  hasNextVideo,
  hasPrevVideo,
  onNextVideo,
  onPrevVideo,
  onPlayVideo,
  onPlayQueue,
  onCreatePlaylist,
  onSaveQueueAsPlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onAddVideoToPlaylist,
  onRemoveVideoFromPlaylist,
  onReorderPlaylistVideos,
  onEnsureQueueAndAddVideo,
  onToggleQueueLoop,
  onToggleQueueShuffle,
  onCloseQueue,
  onSyncPlaylists,
}) => {
  const [viewTab, setViewTab] = useState<'queue' | 'load'>(() =>
    activePlaylist ? 'queue' : 'load'
  );
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [saveTitle, setSaveTitle] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setViewTab(activePlaylist ? 'queue' : 'load');
      setShowSaveForm(false);
      setEditingTitle(false);
    }
  }, [isOpen, activePlaylist?.id, activePlaylist?.title]);

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  const queueVideos = activePlaylist?.videos || [];
  const activeTargetId = activePlaylist?.id || '__queue__';
  const currentIndex = queueVideos.findIndex((v) => v.id === currentVideo.id);
  const activeIdSet = useMemo(() => new Set(queueVideos.map((v) => v.id)), [queueVideos]);

  const addCandidates = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return catalogVideos.filter((v) => {
      if (activePlaylist && activeIdSet.has(v.id)) return false;
      if (!q) return true;
      const chName = (channels[v.channelId]?.name || v.author || '').toLowerCase();
      return v.title.toLowerCase().includes(q) || chName.includes(q);
    });
  }, [catalogVideos, activePlaylist, activeIdSet, addSearch, channels]);

  if (!isOpen) return null;

  const handleSaveCurrentQueue = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = saveTitle.trim();
    if (!clean || !onSaveQueueAsPlaylist) return;
    const ids = queueVideos.length > 0 ? queueVideos.map((v) => v.id) : [currentVideo.id];
    const savedId = onSaveQueueAsPlaylist(clean, ids);
    if (savedId) {
      setSaveTitle('');
      setShowSaveForm(false);
      showNotice(`Saved "${clean}"`);
    }
  };

  const handleExportPlaylistJson = (title: string, videoIds: string[]) => {
    try {
      const payload = {
        format: 'vio-playlist-v1',
        title,
        exportedAt: new Date().toISOString(),
        videoIds,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'playlist'}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showNotice(`Exported "${title}"`);
    } catch {
      showNotice('Could not export playlist file.');
    }
  };

  const handleExportPlaylistCsv = () => {
    if (!activePlaylist || queueVideos.length === 0) {
      showNotice('Add videos to export CSV.');
      return;
    }
    const ok = exportPlaylistToCsv(activePlaylist.title, queueVideos);
    showNotice(ok ? `Exported "${activePlaylist.title}" CSV` : 'Could not export CSV file.');
  };

  const handleImportPlaylistFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const raw = String(ev.target?.result || '');
        const parsed = JSON.parse(raw);
        const importedIds: string[] = Array.isArray(parsed?.videoIds)
          ? parsed.videoIds.filter(
              (id: unknown): id is string =>
                typeof id === 'string' && catalogVideos.some((v) => v.id === id)
            )
          : [];
        const importedTitle =
          typeof parsed?.title === 'string' && parsed.title.trim()
            ? parsed.title.trim().slice(0, 150)
            : file.name.replace(/\.json$/i, '').slice(0, 150) || 'Imported Playlist';

        if (importedIds.length === 0) {
          showNotice('No matching videos found in playlist file.');
          return;
        }

        if (onSaveQueueAsPlaylist) {
          const newId = onSaveQueueAsPlaylist(importedTitle, importedIds);
          onPlayQueue?.(importedTitle, importedIds, newId);
          setViewTab('queue');
          showNotice(`Loaded "${importedTitle}" (${importedIds.length} videos)`);
        } else {
          onPlayQueue?.(importedTitle, importedIds);
          setViewTab('queue');
          showNotice(`Loaded "${importedTitle}"`);
        }
      } catch {
        showNotice('Invalid playlist JSON file.');
      }
    };
    reader.readAsText(file);
    if (importInputRef.current) importInputRef.current.value = '';
  };

  const handleSyncFromCloud = async () => {
    if (!onSyncPlaylists) return;
    setIsSyncing(true);
    try {
      await onSyncPlaylists();
      showNotice('Playlists synced');
    } catch {
      showNotice('Sync failed');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-0 z-40 flex justify-end bg-black/65 backdrop-blur-xs transition-opacity"
    >
      <div className="flex-1 cursor-pointer" onClick={onClose} />

      <div className="relative flex h-full w-full max-w-md flex-col bg-zinc-950/95 border-l border-white/10 text-white shadow-2xl backdrop-blur-xl">
        {/* Top Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <ListVideo className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8] shrink-0" />
            <h2 className="text-sm font-bold tracking-tight truncate">Player Playlist</h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center rounded-lg bg-white/10 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewTab('queue')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewTab === 'queue'
                    ? 'bg-[#155EEF] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Queue{queueVideos.length > 0 ? ` (${queueVideos.length})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setViewTab('load')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewTab === 'load'
                    ? 'bg-[#155EEF] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Load ({playlists.length})
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close playlist drawer"
              title="Close (Esc)"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Status Feedback Banner */}
        {statusNotice && (
          <div className="flex items-center gap-2 border-b border-emerald-500/20 bg-emerald-500/15 px-4 py-1.5 text-xs font-medium text-emerald-300">
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{statusNotice}</span>
          </div>
        )}

        {/* QUEUE TAB */}
        {viewTab === 'queue' && (
          <>
            {!activePlaylist ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white">Start a Sequential Playlist</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Add videos to queue them in sequence, reorder tracks, or load one of your saved playlists.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {onEnsureQueueAndAddVideo && (
                      <button
                        type="button"
                        onClick={() => {
                          onEnsureQueueAndAddVideo(currentVideo.id, currentVideo.id);
                          setShowAddPicker(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#155EEF] px-3 py-2 text-xs font-bold text-white hover:bg-[#0F4ACC] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add current video to queue</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setViewTab('load')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Load saved playlist</span>
                    </button>
                  </div>
                </div>

                {/* Quick-add catalog videos to start a queue immediately */}
                {onEnsureQueueAndAddVideo && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-300">Quick-add videos</span>
                    </div>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={addSearch}
                        onChange={(e) => setAddSearch(e.target.value)}
                        placeholder="Search videos to queue..."
                        className="w-full rounded-lg border border-white/10 bg-white/5 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:border-[#155EEF] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      {addCandidates.slice(0, 8).map((cand) => (
                        <div
                          key={`empty-q-add-${cand.id}`}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-white/10"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <img
                              src={cand.poster}
                              alt={cand.title}
                              referrerPolicy="no-referrer"
                              className="h-8 w-14 shrink-0 rounded object-cover bg-black"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">{cand.title}</p>
                              <p className="text-[10px] text-slate-400 truncate tabular-nums">
                                {channels[cand.channelId]?.name || cand.author || 'Creator'} · {formatTime(cand.duration)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onEnsureQueueAndAddVideo(cand.id, currentVideo.id);
                              showNotice(`Added "${cand.title}"`);
                            }}
                            className="shrink-0 inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#155EEF] transition-colors cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Add</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Active Playlist Header & Save Controls */}
                <div className="border-b border-white/10 px-4 py-3 space-y-2.5 bg-white/[0.03]">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-[140px] flex-1">
                      {editingTitle && onRenamePlaylist ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (titleDraft.trim()) {
                              onRenamePlaylist(activeTargetId, titleDraft.trim());
                              showNotice('Playlist renamed');
                            }
                            setEditingTitle(false);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={titleDraft}
                            onChange={(e) => setTitleDraft(e.target.value)}
                            maxLength={150}
                            autoFocus
                            className="flex-1 min-w-0 rounded-lg border border-[#155EEF] bg-black/70 px-2.5 py-1 text-xs font-bold text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#155EEF] text-white cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h3 className="text-sm font-bold text-white truncate">
                            {activePlaylist.title}
                          </h3>
                          {onRenamePlaylist && (
                            <button
                              type="button"
                              onClick={() => {
                                setTitleDraft(activePlaylist.title);
                                setEditingTitle(true);
                              }}
                              title="Rename playlist"
                              aria-label="Rename playlist"
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        {queueVideos.length > 0
                          ? `${currentIndex >= 0 ? currentIndex + 1 : 1} / ${queueVideos.length}`
                          : '0'}{' '}
                        videos · {activePlaylist.shuffle ? 'Shuffle' : 'Sequential'}
                        {activePlaylist.loop ? ' · Loop' : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onAddVideoToPlaylist && (
                        <button
                          type="button"
                          onClick={() => setShowAddPicker((prev) => !prev)}
                          title="Add videos"
                          aria-label="Add videos to playlist"
                          className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            showAddPicker
                              ? 'bg-[#155EEF] text-white'
                              : 'bg-white/10 text-white hover:bg-white/20'
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add</span>
                        </button>
                      )}
                      {onSaveQueueAsPlaylist && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!activePlaylist.id) {
                              setSaveTitle(activePlaylist.title);
                              setShowSaveForm((prev) => !prev);
                            } else {
                              setSaveTitle(`${activePlaylist.title} (Copy)`);
                              setShowSaveForm((prev) => !prev);
                            }
                          }}
                          title={activePlaylist.id ? 'Save a copy' : 'Save playlist'}
                          aria-label="Save playlist"
                          className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            showSaveForm
                              ? 'bg-emerald-600 text-white'
                              : !activePlaylist.id
                              ? 'bg-emerald-600/90 text-white hover:bg-emerald-500'
                              : 'bg-white/10 text-slate-200 hover:bg-white/20'
                          }`}
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>{activePlaylist.id ? 'Save as' : 'Save'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={queueVideos.length === 0}
                        onClick={handleExportPlaylistCsv}
                        title="Export playlist titles and durations as CSV"
                        aria-label="Export playlist as CSV"
                        className="flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/20 hover:text-white disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export</span>
                      </button>
                    </div>
                  </div>

                  {/* Save Queue as Named Playlist Form */}
                  {showSaveForm && onSaveQueueAsPlaylist && (
                    <form onSubmit={handleSaveCurrentQueue} className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={saveTitle}
                        onChange={(e) => setSaveTitle(e.target.value)}
                        maxLength={150}
                        placeholder="Playlist name..."
                        autoFocus
                        className="flex-1 min-w-0 rounded-lg border border-white/20 bg-black/60 px-2.5 py-1.5 text-xs text-white focus:border-[#155EEF] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!saveTitle.trim()}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Save Playlist
                      </button>
                    </form>
                  )}

                  {/* Add Videos Search Picker */}
                  {showAddPicker && onAddVideoToPlaylist && (
                    <div className="space-y-2 rounded-xl border border-white/10 bg-black/50 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-300">Add videos</span>
                        {!activeIdSet.has(currentVideo.id) && (
                          <button
                            type="button"
                            onClick={() => {
                              onAddVideoToPlaylist(activeTargetId, currentVideo.id);
                              showNotice('Added current video');
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-[#155EEF] px-2 py-1 text-[11px] font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Current video</span>
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                        <input
                          type="text"
                          value={addSearch}
                          onChange={(e) => setAddSearch(e.target.value)}
                          placeholder="Search videos to add..."
                          className="w-full rounded-lg border border-white/10 bg-white/5 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:border-[#155EEF] focus:outline-none"
                        />
                      </div>
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {addCandidates.length === 0 ? (
                          <p className="py-2 text-center text-[11px] text-slate-400">
                            All matching videos are already in this playlist.
                          </p>
                        ) : (
                          addCandidates.slice(0, 10).map((cand) => (
                            <div
                              key={`ov-add-${cand.id}`}
                              className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 hover:bg-white/10"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <img
                                  src={cand.poster}
                                  alt={cand.title}
                                  referrerPolicy="no-referrer"
                                  className="h-7 w-12 shrink-0 rounded object-cover bg-black"
                                />
                                <span className="text-xs text-white truncate">{cand.title}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  onAddVideoToPlaylist(activeTargetId, cand.id);
                                  showNotice(`Added "${cand.title}"`);
                                }}
                                className="shrink-0 rounded-md bg-white/10 px-2 py-1 text-[11px] font-bold text-white hover:bg-[#155EEF] cursor-pointer"
                              >
                                Add
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Ordered Sequential Track List */}
                <div className="flex-1 overflow-y-auto divide-y divide-white/10">
                  {queueVideos.length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <p className="text-xs text-slate-400">This playlist is currently empty.</p>
                      {onAddVideoToPlaylist && (
                        <button
                          type="button"
                          onClick={() => onAddVideoToPlaylist(activeTargetId, currentVideo.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add current video</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    queueVideos.map((qVid, idx) => {
                      const isCurrent = qVid.id === currentVideo.id;
                      const qCh = channels[qVid.channelId];
                      const isDropTarget = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;
                      return (
                        <div
                          key={`ov-q-${qVid.id}-${idx}`}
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
                          className={`flex items-center gap-1.5 px-3 py-2 transition-colors ${
                            isDropTarget
                              ? 'border-t-2 border-t-[#155EEF] bg-[#155EEF]/15'
                              : isCurrent
                              ? 'bg-[#155EEF]/15'
                              : 'hover:bg-white/5'
                          }`}
                        >
                          {onReorderPlaylistVideos && (
                            <span
                              title="Drag to reorder"
                              className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-white shrink-0"
                            >
                              <GripVertical className="h-3.5 w-3.5" />
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => onPlayVideo(qVid)}
                            className="flex flex-1 items-center gap-2 min-w-0 text-left cursor-pointer"
                          >
                            <span className="w-5 shrink-0 text-center text-[11px] font-mono font-bold text-slate-400 tabular-nums">
                              {isCurrent ? (
                                <Play className="h-3.5 w-3.5 text-[#155EEF] dark:text-[#00CFE8] fill-[#155EEF] mx-auto" />
                              ) : (
                                idx + 1
                              )}
                            </span>
                            <div className="relative aspect-video w-16 shrink-0 overflow-hidden rounded bg-black">
                              <img
                                src={qVid.poster}
                                alt={qVid.title}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className={`line-clamp-2 text-xs font-semibold leading-snug ${
                                isCurrent ? 'text-white' : 'text-slate-200'
                              }`}>
                                {qVid.title}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate mt-0.5 tabular-nums">
                                {qCh?.name || qVid.author || 'Creator'} · {formatTime(qVid.duration)}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {onReorderPlaylistVideos && queueVideos.length > 1 && (
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => onReorderPlaylistVideos(activeTargetId, idx, idx - 1)}
                                  title="Move up"
                                  aria-label={`Move ${qVid.title} up`}
                                  className="flex h-5 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25 cursor-pointer"
                                >
                                  <ChevronUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === queueVideos.length - 1}
                                  onClick={() => onReorderPlaylistVideos(activeTargetId, idx, idx + 1)}
                                  title="Move down"
                                  aria-label={`Move ${qVid.title} down`}
                                  className="flex h-5 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25 cursor-pointer"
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
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/20 hover:text-rose-400 cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Footer Sequential Playback Controls */}
                <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-black/40 px-3 py-2.5 text-xs">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!hasPrevVideo || !onPrevVideo}
                      onClick={onPrevVideo}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 font-semibold text-white hover:bg-white/20 disabled:opacity-35 cursor-pointer"
                    >
                      <SkipBack className="h-3.5 w-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={!hasNextVideo || !onNextVideo}
                      onClick={onNextVideo}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 font-semibold text-white hover:bg-white/20 disabled:opacity-35 cursor-pointer"
                    >
                      <span>Next</span>
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {onToggleQueueLoop && (
                      <button
                        type="button"
                        onClick={onToggleQueueLoop}
                        title="Loop playlist"
                        aria-label="Loop playlist"
                        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                          activePlaylist.loop
                            ? 'bg-[#155EEF] text-white'
                            : 'bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white'
                        }`}
                      >
                        <Repeat className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {onToggleQueueShuffle && (
                      <button
                        type="button"
                        onClick={onToggleQueueShuffle}
                        title="Shuffle playlist"
                        aria-label="Shuffle playlist"
                        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                          activePlaylist.shuffle
                            ? 'bg-[#155EEF] text-white'
                            : 'bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white'
                        }`}
                      >
                        <Shuffle className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {onCloseQueue && (
                      <button
                        type="button"
                        onClick={onCloseQueue}
                        title="Clear active queue"
                        className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* LOAD / SAVE PLAYLISTS TAB */}
        {viewTab === 'load' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Create & Save New Playlist */}
            {onCreatePlaylist && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newPlaylistName.trim();
                  if (!clean) return;
                  onCreatePlaylist(clean, currentVideo.id, { autoPlay: true });
                  setNewPlaylistName('');
                  setViewTab('queue');
                  showNotice(`Created & loaded "${clean}"`);
                }}
                className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3"
              >
                <label className="block text-[11px] font-semibold text-slate-300">
                  Create & save new playlist (with current video)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    maxLength={150}
                    placeholder="Playlist name..."
                    className="flex-1 min-w-0 rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:border-[#155EEF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!newPlaylistName.trim()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0F4ACC] disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </form>
            )}

            {/* Cloud Reload & File Import */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">
                Saved Playlists ({playlists.length})
              </span>
              <div className="flex items-center gap-1.5">
                {onSyncPlaylists && (
                  <button
                    type="button"
                    onClick={handleSyncFromCloud}
                    disabled={isSyncing}
                    title="Reload saved playlists from Firestore"
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>Reload</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  title="Load playlist from .json file"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20 cursor-pointer"
                >
                  <Upload className="h-3 w-3" />
                  <span>Import</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportPlaylistFile}
                  className="hidden"
                />
              </div>
            </div>

            {playlists.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-white/[0.02] py-10 px-4 text-center text-xs text-slate-400">
                No saved playlists yet. Create one above or import a playlist file.
              </div>
            ) : (
              <div className="space-y-2">
                {playlists.map((pl) => {
                  const isLoaded = activePlaylist?.id === pl.id;
                  const coverVid = pl.videoIds
                    .map((id) => catalogVideos.find((v) => v.id === id))
                    .find(Boolean);
                  return (
                    <div
                      key={`ov-load-${pl.id}`}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border p-2.5 transition-colors ${
                        isLoaded
                          ? 'border-[#155EEF] bg-[#155EEF]/10'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="relative h-11 w-20 shrink-0 overflow-hidden rounded-lg bg-black">
                          {coverVid?.poster ? (
                            <img
                              src={coverVid.poster}
                              alt={pl.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-slate-500">
                              <ListVideo className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{pl.title}</p>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {pl.videoIds.length} {pl.videoIds.length === 1 ? 'video' : 'videos'}
                            {isLoaded && ' · Active'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {onPlayQueue && (
                          <button
                            type="button"
                            onClick={() => {
                              onPlayQueue(pl.title, pl.videoIds, pl.id);
                              setViewTab('queue');
                              showNotice(`Loaded "${pl.title}"`);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#0F4ACC] cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Play className="h-3 w-3 fill-white" />
                            <span>Load</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExportPlaylistJson(pl.title, pl.videoIds)}
                          title="Export playlist (.json)"
                          aria-label={`Export ${pl.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {onDeletePlaylist && (
                          <button
                            type="button"
                            onClick={() => {
                              onDeletePlaylist(pl.id);
                              showNotice(`Deleted "${pl.title}"`);
                            }}
                            title="Delete playlist"
                            aria-label={`Delete ${pl.title}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/20 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
    </div>
  );
};
