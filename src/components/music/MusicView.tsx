import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clapperboard,
  Clock,
  Disc3,
  Film,
  Flag,
  Heart,
  Library,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  MusicCategory,
  MusicLanguageCategory,
  MusicPlaylist,
  MusicProviderStatus,
  MusicSelectionItem,
  MusicTrack,
  RecentlyPlayedMusicEntry,
  UserFavorite,
  UserMusicUpload,
} from '../../types/music';
import {
  formatAudioTime,
  mapLicensedTrackToSelection,
  mapUserUploadToSelection,
} from '../../services/musicHelpers';
import {
  addTrackToMusicPlaylist,
  clearRecentlyPlayedMusic,
  createMusicPlaylist,
  deleteMusicPlaylist,
  deleteUserMusicUpload,
  fetchLicensedMusicTracks,
  fetchMusicCategories,
  fetchMusicFavorites,
  fetchMusicPlaylists,
  fetchMusicProviderStatus,
  fetchUserMusicUploads,
  getRecentlyPlayedMusic,
  recordRecentlyPlayedMusic,
  removeTrackFromMusicPlaylist,
  renameMusicPlaylist,
  toggleMusicFavorite,
  updateUserMusicUpload,
} from '../../services/musicService';
import { MusicUploadModal } from './MusicUploadModal';
import { CopyrightReportModal } from './CopyrightReportModal';

export type MusicSubTab = 'home' | 'library' | 'uploads' | 'recent' | 'favorites' | 'playlists' | 'search';

interface MusicViewProps {
  onOpenAuth: () => void;
  onUseMusicInVideo: (item: MusicSelectionItem, target: 'reel' | 'video') => void;
}

export const MusicView: React.FC<MusicViewProps> = ({ onOpenAuth, onUseMusicInVideo }) => {
  const { currentUser, userProfile } = useAuth();
  const uid = currentUser?.uid || null;

  const [tab, setTab] = useState<MusicSubTab>('home');
  const [selectedLang, setSelectedLang] = useState<MusicLanguageCategory | 'all'>('all');
  const [trendingOnly, setTrendingOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [providerStatus, setProviderStatus] = useState<MusicProviderStatus | null>(null);
  const [categories, setCategories] = useState<MusicCategory[]>([]);
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [uploads, setUploads] = useState<UserMusicUpload[]>([]);
  const [favorites, setFavorites] = useState<UserFavorite[]>([]);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);
  const [recent, setRecent] = useState<RecentlyPlayedMusicEntry[]>([]);

  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingUser, setLoadingUser] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{
    type: 'music_track' | 'user_music_upload';
    id: string;
    title: string;
  } | null>(null);
  const [playlistPickerItem, setPlaylistPickerItem] = useState<MusicSelectionItem | null>(null);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [editingUploadId, setEditingUploadId] = useState<string | null>(null);
  const [editingUploadTitle, setEditingUploadTitle] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editingPlaylistTitle, setEditingPlaylistTitle] = useState('');

  // Sticky audio player state
  const [activeTrack, setActiveTrack] = useState<MusicSelectionItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.trackId)), [favorites]);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const [status, cats, catalog] = await Promise.all([
        fetchMusicProviderStatus(),
        fetchMusicCategories(),
        fetchLicensedMusicTracks({
          language: selectedLang,
          trendingOnly,
          search: tab === 'search' ? searchQuery : undefined,
        }),
      ]);
      setProviderStatus(status);
      setCategories(cats);
      setTracks(catalog.tracks);
    } finally {
      setLoadingCatalog(false);
    }
  }, [selectedLang, trendingOnly, tab, searchQuery]);

  const loadUserLibrary = useCallback(async () => {
    setRecent(getRecentlyPlayedMusic(uid));
    if (!uid) {
      setUploads([]);
      setFavorites([]);
      setPlaylists([]);
      return;
    }
    setLoadingUser(true);
    try {
      const [u, f, p] = await Promise.all([
        fetchUserMusicUploads(uid).catch(() => []),
        fetchMusicFavorites().catch(() => []),
        fetchMusicPlaylists().catch(() => []),
      ]);
      setUploads(u);
      setFavorites(f);
      setPlaylists(p);
    } finally {
      setLoadingUser(false);
    }
  }, [uid]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    void loadUserLibrary();
  }, [loadUserLibrary]);

  const showToast = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 3200);
  };

  const playSelection = (item: MusicSelectionItem) => {
    setError(null);
    if (activeTrack?.id === item.id && activeTrack.sourceKind === item.sourceKind && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setError('Could not play this audio track.'));
      }
      return;
    }
    setActiveTrack(item);
    setCurrentTime(0);
    setPlayerDuration(item.durationSeconds);
    setIsPlaying(true);
    const updatedRecent = recordRecentlyPlayedMusic(
      {
        id: item.id,
        sourceKind: item.sourceKind,
        title: item.title,
        artist: item.artist,
        audioUrl: item.audioUrl,
        coverUrl: item.coverUrl,
        durationSeconds: item.durationSeconds,
      },
      uid
    );
    setRecent(updatedRecent);
  };

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !activeTrack) return;
    el.src = activeTrack.audioUrl;
    el.load();
    if (isPlaying) {
      el.play().catch(() => {
        setIsPlaying(false);
        setError('Playback failed. The audio host may be unreachable or blocked.');
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrack?.id, activeTrack?.audioUrl]);

  const handleToggleFav = async (item: MusicSelectionItem) => {
    if (!uid) {
      onOpenAuth();
      return;
    }
    const already = favoriteIds.has(item.id);
    try {
      await toggleMusicFavorite(item, already);
      if (already) {
        setFavorites((prev) => prev.filter((f) => f.trackId !== item.id));
        showToast('Removed from Favorites');
      } else {
        setFavorites((prev) => [
          {
            id: `${uid}_${item.id}`,
            userId: uid,
            trackId: item.id,
            sourceKind: item.sourceKind,
            title: item.title,
            artist: item.artist,
            durationSeconds: item.durationSeconds,
            coverUrl: item.coverUrl,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
        showToast('Added to Favorites');
      }
    } catch (err: any) {
      setError(err?.message || 'Could not update favorites.');
    }
  };

  const handleCreatePlaylist = async () => {
    if (!uid) {
      onOpenAuth();
      return;
    }
    if (!newPlaylistTitle.trim()) return;
    try {
      const created = await createMusicPlaylist({ title: newPlaylistTitle });
      setPlaylists((prev) => [created, ...prev]);
      setNewPlaylistTitle('');
      showToast(`Playlist "${created.title}" created`);
    } catch (err: any) {
      setError(err?.message || 'Could not create playlist.');
    }
  };

  const handleRenameUpload = async (uploadId: string) => {
    if (!editingUploadTitle.trim()) return;
    try {
      await updateUserMusicUpload(uploadId, { title: editingUploadTitle });
      setUploads((prev) =>
        prev.map((u) => (u.id === uploadId ? { ...u, title: editingUploadTitle.trim(), updatedAt: Date.now() } : u))
      );
      setEditingUploadId(null);
      showToast('Track renamed');
    } catch (err: any) {
      setError(err?.message || 'Could not rename track.');
    }
  };

  const handleDeleteUpload = async (upload: UserMusicUpload) => {
    try {
      await deleteUserMusicUpload(upload);
      setUploads((prev) => prev.filter((u) => u.id !== upload.id));
      if (activeTrack?.id === upload.id) {
        audioRef.current?.pause();
        setActiveTrack(null);
        setIsPlaying(false);
      }
      showToast('Upload deleted');
    } catch (err: any) {
      setError(err?.message || 'Could not delete upload.');
    }
  };

  const selectionFromFavorite = (fav: UserFavorite): MusicSelectionItem | null => {
    const matchedLicensed = tracks.find((t) => t.id === fav.trackId);
    if (matchedLicensed) return mapLicensedTrackToSelection(matchedLicensed);
    const matchedUpload = uploads.find((u) => u.id === fav.trackId);
    if (matchedUpload) return mapUserUploadToSelection(matchedUpload);
    return null;
  };

  const filteredUploads = useMemo(() => {
    if (tab !== 'search' || !searchQuery.trim()) return uploads;
    const q = searchQuery.trim().toLowerCase();
    return uploads.filter(
      (u) => u.title.toLowerCase().includes(q) || u.artist.toLowerCase().includes(q) || u.category.includes(q)
    );
  }, [uploads, tab, searchQuery]);

  const navTabs: Array<{ id: MusicSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Home', icon: <Music2 className="h-4 w-4" /> },
    { id: 'library', label: 'Licensed', icon: <Library className="h-4 w-4" /> },
    { id: 'uploads', label: 'My Uploads', icon: <Upload className="h-4 w-4" /> },
    { id: 'recent', label: 'Recent', icon: <Clock className="h-4 w-4" /> },
    { id: 'favorites', label: 'Favorites', icon: <Heart className="h-4 w-4" /> },
    { id: 'playlists', label: 'Playlists', icon: <ListMusic className="h-4 w-4" /> },
    { id: 'search', label: 'Search', icon: <Search className="h-4 w-4" /> },
  ];

  const renderTrackRow = (item: MusicSelectionItem, isOwnerUpload = false, rawUpload?: UserMusicUpload) => {
    const isCurrent = activeTrack?.id === item.id && activeTrack.sourceKind === item.sourceKind;
    const fav = favoriteIds.has(item.id);
    return (
      <div
        key={`${item.sourceKind}_${item.id}`}
        className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border p-3 transition-colors ${
          isCurrent
            ? 'border-[#155EEF]/50 bg-[#155EEF]/[0.06] dark:bg-[#155EEF]/15'
            : 'border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)]/60'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => playSelection(item)}
            aria-label={isCurrent && isPlaying ? `Pause ${item.title}` : `Play ${item.title}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-sm cursor-pointer active:scale-95"
          >
            {isCurrent && isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
          </button>

          <div className="min-w-0 flex-1">
            {isOwnerUpload && editingUploadId === item.id ? (
              <div className="flex items-center gap-1.5">
                <input
                  value={editingUploadTitle}
                  onChange={(e) => setEditingUploadTitle(e.target.value)}
                  className="flex-1 rounded-lg border border-[#155EEF] bg-[var(--bg)] px-2 py-1 text-sm outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => void handleRenameUpload(item.id)}
                  className="rounded-lg bg-[#155EEF] px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingUploadId(null)}
                  className="p-1 text-[var(--ink-medium)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate text-sm font-semibold text-[var(--ink)]">{item.title}</span>
                {item.verifiedLicense && (
                  <span title={item.sourceKind === 'licensed' ? `Verified: ${item.providerName}` : 'Ownership confirmed'}>
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  </span>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--ink-medium)] mt-0.5">
              <span className="truncate">{item.artist}</span>
              <span>·</span>
              <span className="tabular-nums">{formatAudioTime(item.durationSeconds)}</span>
              <span>·</span>
              <span className="capitalize">{item.language}</span>
              {item.sourceKind === 'licensed' && (
                <>
                  <span>·</span>
                  <span>{item.providerName}</span>
                </>
              )}
              {!item.allowedInReels && (
                <span className="text-amber-600 dark:text-amber-400">No Reels</span>
              )}
              {!item.allowedInLongVideos && (
                <span className="text-amber-600 dark:text-amber-400">No Long Videos</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
          {item.allowedInReels && (
            <button
              type="button"
              onClick={() => onUseMusicInVideo(item, 'reel')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#713BFF]/30 bg-[#713BFF]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#713BFF] dark:text-[#00CFE8] hover:bg-[#713BFF]/20 cursor-pointer"
            >
              <Clapperboard className="h-3.5 w-3.5" />
              Reel
            </button>
          )}
          {item.allowedInLongVideos && (
            <button
              type="button"
              onClick={() => onUseMusicInVideo(item, 'video')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#155EEF]/30 bg-[#155EEF]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#155EEF] dark:text-[#00CFE8] hover:bg-[#155EEF]/20 cursor-pointer"
            >
              <Film className="h-3.5 w-3.5" />
              Video
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleToggleFav(item)}
            aria-label={fav ? 'Remove favorite' : 'Add favorite'}
            className={`rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer ${
              fav ? 'text-rose-500' : 'text-[var(--ink-medium)]'
            }`}
          >
            <Heart className={`h-4 w-4 ${fav ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (!uid) {
                onOpenAuth();
                return;
              }
              setPlaylistPickerItem(item);
            }}
            aria-label="Add to playlist"
            className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
          </button>
          {isOwnerUpload && rawUpload ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingUploadId(rawUpload.id);
                  setEditingUploadTitle(rawUpload.title);
                }}
                aria-label="Rename upload"
                className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteUpload(rawUpload)}
                aria-label="Delete upload"
                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!uid) {
                  onOpenAuth();
                  return;
                }
                setReportTarget({
                  type: item.sourceKind === 'licensed' ? 'music_track' : 'user_music_upload',
                  id: item.id,
                  title: item.title,
                });
              }}
              aria-label="Report copyright issue"
              className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
            >
              <Flag className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderEmptyCatalog = () => (
    <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center space-y-2.5">
      <Disc3 className="h-10 w-10 text-[#155EEF] dark:text-[#00CFE8] mx-auto opacity-80" />
      <h4 className="text-sm font-bold text-[var(--ink)]">No verified licensed tracks available yet</h4>
      <p className="text-xs text-[var(--ink-medium)] max-w-md mx-auto leading-relaxed">
        {providerStatus && !providerStatus.configured
          ? 'No licensed music provider API is configured on this server. To protect creators from copyright strikes, VIO never displays fake or unlicensed songs. Connect a licensed provider or add admin-verified tracks in Firestore.'
          : 'No active licensed tracks match the selected category or search filter.'}
      </p>
      <div className="pt-2 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (!uid) {
              onOpenAuth();
              return;
            }
            setUploadOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload My Audio
        </button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl px-3 sm:px-6 py-4 pb-32 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-md">
            <Music2 className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--ink)] tracking-tight">VIO Music</h1>
            <p className="text-xs text-[var(--ink-medium)]">
              Verified licensed audio &amp; creator uploads for Reels and Long Videos
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!uid) {
              onOpenAuth();
              return;
            }
            setUploadOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 cursor-pointer"
        >
          <Upload className="h-4 w-4" />
          Upload Audio
        </button>
      </div>

      {/* Honest Storage / Provider Status Notice */}
      {providerStatus && !providerStatus.storageReady && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            <strong>Storage setup needed:</strong> {providerStatus.storageError || 'Firebase Storage bucket is not enabled yet.'} Live audio uploads are blocked until Cloud Storage is enabled in Firebase Console.
          </span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          {notice}
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-500">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Sub-Navigation */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {navTabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#155EEF] text-white shadow-xs'
                  : 'bg-[var(--surface)] text-[var(--ink-medium)] border border-[var(--border-subtle)] hover:text-[var(--ink)]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Category & Trending Filters for Home / Library / Search */}
      {(tab === 'home' || tab === 'library' || tab === 'search') && (
        <div className="space-y-3">
          {tab === 'search' && (
            <div className="relative">
              <Search className="h-4 w-4 text-[var(--ink-medium)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search verified songs, artists, categories, or your uploads…"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] pl-10 pr-4 py-2.5 text-sm outline-none focus:border-[#155EEF]"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedLang('all')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                selectedLang === 'all'
                  ? 'bg-[#713BFF] text-white'
                  : 'bg-[var(--surface)] text-[var(--ink-medium)] border border-[var(--border-subtle)]'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedLang(cat.language)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  selectedLang === cat.language
                    ? 'bg-[#713BFF] text-white'
                    : 'bg-[var(--surface)] text-[var(--ink-medium)] border border-[var(--border-subtle)]'
                }`}
              >
                {cat.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setTrendingOnly((v) => !v)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                trendingOnly
                  ? 'bg-[#00CFE8] text-[#080D1C]'
                  : 'bg-[var(--surface)] text-[var(--ink-medium)] border border-[var(--border-subtle)]'
              }`}
            >
              Trending
            </button>
          </div>
        </div>
      )}

      {/* TAB CONTENT */}
      {tab === 'home' && (
        <div className="space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--ink)]">Licensed Music Library</h2>
              <button
                type="button"
                onClick={() => setTab('library')}
                className="text-xs font-semibold text-[#155EEF] dark:text-[#00CFE8] hover:underline cursor-pointer"
              >
                Browse all
              </button>
            </div>
            {loadingCatalog ? (
              <div className="flex items-center gap-2 py-8 justify-center text-xs text-[var(--ink-medium)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading verified catalog…
              </div>
            ) : tracks.length > 0 ? (
              <div className="space-y-2">{tracks.slice(0, 8).map((t) => renderTrackRow(mapLicensedTrackToSelection(t)))}</div>
            ) : (
              renderEmptyCatalog()
            )}
          </section>

          {uid && uploads.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[var(--ink)]">Your Audio Uploads</h2>
                <button
                  type="button"
                  onClick={() => setTab('uploads')}
                  className="text-xs font-semibold text-[#155EEF] dark:text-[#00CFE8] hover:underline cursor-pointer"
                >
                  Manage
                </button>
              </div>
              <div className="space-y-2">
                {uploads.slice(0, 5).map((u) => renderTrackRow(mapUserUploadToSelection(u), true, u))}
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'library' && (
        <section className="space-y-3">
          {loadingCatalog ? (
            <div className="flex items-center gap-2 py-10 justify-center text-xs text-[var(--ink-medium)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading verified licensed tracks…
            </div>
          ) : tracks.length > 0 ? (
            <div className="space-y-2">{tracks.map((t) => renderTrackRow(mapLicensedTrackToSelection(t)))}</div>
          ) : (
            renderEmptyCatalog()
          )}
        </section>
      )}

      {tab === 'uploads' && (
        <section className="space-y-3">
          {!uid ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center space-y-3">
              <Upload className="h-9 w-9 text-[#155EEF] mx-auto" />
              <h3 className="text-sm font-bold">Sign in to upload and manage your audio</h3>
              <p className="text-xs text-[var(--ink-medium)]">
                Upload original music, sound effects, or voiceovers with verified ownership confirmation.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-xl bg-[#155EEF] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Sign in
              </button>
            </div>
          ) : loadingUser ? (
            <div className="flex items-center gap-2 py-8 justify-center text-xs text-[var(--ink-medium)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading your uploads…
            </div>
          ) : uploads.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center space-y-2.5">
              <Music2 className="h-9 w-9 text-[#713BFF] mx-auto opacity-80" />
              <h3 className="text-sm font-bold">No uploaded audio yet</h3>
              <p className="text-xs text-[var(--ink-medium)]">
                Upload from device storage or record straight from your microphone.
              </p>
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#713BFF] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Audio
              </button>
            </div>
          ) : (
            <div className="space-y-2">{uploads.map((u) => renderTrackRow(mapUserUploadToSelection(u), true, u))}</div>
          )}
        </section>
      )}

      {tab === 'recent' && (
        <section className="space-y-3">
          {recent.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  clearRecentlyPlayedMusic(uid);
                  setRecent([]);
                }}
                className="text-xs text-rose-500 hover:underline cursor-pointer"
              >
                Clear history
              </button>
            </div>
          )}
          {recent.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--ink-medium)]">
              Tracks you preview will appear here.
            </div>
          ) : (
            <div className="space-y-2">
              {recent.map((r) =>
                renderTrackRow({
                  id: r.id,
                  sourceKind: r.sourceKind,
                  title: r.title,
                  artist: r.artist,
                  audioUrl: r.audioUrl,
                  coverUrl: r.coverUrl,
                  durationSeconds: r.durationSeconds,
                  language: 'custom',
                  licenseType: r.sourceKind === 'licensed' ? 'commercial_licensed' : 'user_owned',
                  providerName: r.sourceKind === 'licensed' ? 'Licensed Catalog' : 'User Upload',
                  allowedInReels: true,
                  allowedInLongVideos: true,
                  attributionRequired: false,
                  verifiedLicense: true,
                  status: 'active',
                })
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'favorites' && (
        <section className="space-y-3">
          {!uid ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center space-y-3">
              <Heart className="h-9 w-9 text-rose-500 mx-auto" />
              <p className="text-xs text-[var(--ink-medium)]">Sign in to save your favorite tracks across devices.</p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-xl bg-[#155EEF] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Sign in
              </button>
            </div>
          ) : favorites.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--ink-medium)]">
              No favorite tracks yet. Tap the heart icon on any track to save it here.
            </div>
          ) : (
            <div className="space-y-2">
              {favorites.map((fav) => {
                const resolved = selectionFromFavorite(fav);
                if (resolved) return renderTrackRow(resolved);
                return (
                  <div
                    key={fav.id}
                    className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--ink)]">{fav.title}</div>
                      <div className="text-[var(--ink-medium)]">
                        {fav.artist} · {formatAudioTime(fav.durationSeconds)} · Currently unavailable
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleFav({
                          id: fav.trackId,
                          sourceKind: fav.sourceKind,
                          title: fav.title,
                          artist: fav.artist,
                          audioUrl: '',
                          durationSeconds: fav.durationSeconds,
                          language: 'custom',
                          licenseType: 'commercial_licensed',
                          providerName: '',
                          allowedInReels: false,
                          allowedInLongVideos: false,
                          attributionRequired: false,
                          verifiedLicense: false,
                          status: 'removed',
                        })
                      }
                      className="text-rose-500 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'playlists' && (
        <section className="space-y-4">
          {!uid ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center space-y-3">
              <ListMusic className="h-9 w-9 text-[#155EEF] mx-auto" />
              <p className="text-xs text-[var(--ink-medium)]">Sign in to create and organize music playlists.</p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-xl bg-[#155EEF] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Sign in
              </button>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPlaylistTitle}
                  onChange={(e) => setNewPlaylistTitle(e.target.value)}
                  maxLength={80}
                  placeholder="New playlist name (e.g. Travel Reels)"
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none focus:border-[#155EEF]"
                />
                <button
                  type="button"
                  onClick={() => void handleCreatePlaylist()}
                  disabled={!newPlaylistTitle.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#155EEF] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Create
                </button>
              </div>

              {playlists.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--ink-medium)]">
                  No playlists yet. Create one above and add tracks using the + icon.
                </div>
              ) : (
                <div className="space-y-3">
                  {playlists.map((pl) => (
                    <div
                      key={pl.id}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        {editingPlaylistId === pl.id ? (
                          <div className="flex items-center gap-1.5 flex-1">
                            <input
                              value={editingPlaylistTitle}
                              onChange={(e) => setEditingPlaylistTitle(e.target.value)}
                              className="flex-1 rounded-lg border border-[#155EEF] bg-[var(--bg)] px-2.5 py-1 text-sm outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const updated = await renameMusicPlaylist(pl, editingPlaylistTitle);
                                setPlaylists((prev) => prev.map((x) => (x.id === pl.id ? updated : x)));
                                setEditingPlaylistId(null);
                              }}
                              className="rounded-lg bg-[#155EEF] px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <div>
                            <h3 className="text-sm font-bold text-[var(--ink)]">{pl.title}</h3>
                            <p className="text-[11px] text-[var(--ink-medium)]">{pl.trackRefs.length} tracks</p>
                          </div>
                        )}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlaylistId(pl.id);
                              setEditingPlaylistTitle(pl.title);
                            }}
                            className="p-1.5 rounded-lg text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteMusicPlaylist(pl);
                              setPlaylists((prev) => prev.filter((x) => x.id !== pl.id));
                              showToast('Playlist deleted');
                            }}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {pl.trackRefs.length > 0 && (
                        <div className="space-y-1.5">
                          {pl.trackRefs.map((ref) => (
                            <div
                              key={ref.trackId}
                              className="flex items-center justify-between rounded-xl bg-[var(--bg)] px-3 py-2 text-xs"
                            >
                              <span className="truncate">
                                <strong>{ref.title}</strong> · {ref.artist} ({formatAudioTime(ref.durationSeconds)})
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const updated = await removeTrackFromMusicPlaylist(pl, ref.trackId);
                                  setPlaylists((prev) => prev.map((x) => (x.id === pl.id ? updated : x)));
                                }}
                                className="text-rose-500 hover:underline ml-2 shrink-0 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {tab === 'search' && (
        <section className="space-y-5">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-medium)]">
              Verified Licensed Tracks ({tracks.length})
            </h3>
            {tracks.length > 0 ? (
              <div className="space-y-2">{tracks.map((t) => renderTrackRow(mapLicensedTrackToSelection(t)))}</div>
            ) : (
              renderEmptyCatalog()
            )}
          </div>
          {filteredUploads.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-medium)]">
                My Uploads ({filteredUploads.length})
              </h3>
              <div className="space-y-2">
                {filteredUploads.map((u) => renderTrackRow(mapUserUploadToSelection(u), true, u))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Hidden HTMLAudioElement driving the sticky player */}
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setPlayerDuration(e.currentTarget.duration);
          }
        }}
        onEnded={() => setIsPlaying(false)}
        className="hidden"
      />

      {/* Sticky Mini Audio Player */}
      {activeTrack && (
        <div className="fixed bottom-[62px] md:bottom-4 inset-x-2 md:inset-x-auto md:right-6 md:w-[440px] z-40 rounded-2xl border border-[#155EEF]/35 bg-[#080D1C] text-white shadow-2xl p-3 space-y-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => playSelection(activeTrack)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white cursor-pointer"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold">{activeTrack.title}</div>
              <div className="truncate text-[11px] text-white/70">{activeTrack.artist}</div>
            </div>
            <button
              type="button"
              onClick={() => onUseMusicInVideo(activeTrack, 'reel')}
              className="rounded-lg bg-[#00CFE8]/20 px-2.5 py-1 text-[10px] font-bold text-[#00CFE8] hover:bg-[#00CFE8]/30 cursor-pointer"
            >
              Use
            </button>
            <button
              type="button"
              onClick={() => {
                audioRef.current?.pause();
                setActiveTrack(null);
                setIsPlaying(false);
              }}
              aria-label="Close player"
              className="p-1 text-white/60 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-center gap-2 text-[10px] tabular-nums text-white/70">
            <span>{formatAudioTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(1, playerDuration || activeTrack.durationSeconds)}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const t = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = t;
                setCurrentTime(t);
              }}
              className="flex-1 accent-[#00CFE8]"
            />
            <span>{formatAudioTime(playerDuration || activeTrack.durationSeconds)}</span>
          </div>
        </div>
      )}

      {/* Add to Playlist Picker */}
      {playlistPickerItem && (
        <div
          onClick={() => setPlaylistPickerItem(null)}
          className="fixed inset-0 z-[150] flex items-center justify-center bg-[#080D1C]/70 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">Add to Playlist</h4>
              <button type="button" onClick={() => setPlaylistPickerItem(null)} className="cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            {playlists.length === 0 ? (
              <p className="text-xs text-[var(--ink-medium)]">Create a playlist first in the Playlists tab.</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={async () => {
                      const updated = await addTrackToMusicPlaylist(pl, playlistPickerItem);
                      setPlaylists((prev) => prev.map((x) => (x.id === pl.id ? updated : x)));
                      setPlaylistPickerItem(null);
                      showToast(`Added to "${pl.title}"`);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] px-3 py-2.5 text-xs font-medium hover:bg-[var(--card-hover)] cursor-pointer"
                  >
                    <span className="truncate">{pl.title}</span>
                    <span className="text-[var(--ink-medium)]">{pl.trackRefs.length}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Upload & Copyright Report Modals */}
      <MusicUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        defaultArtist={userProfile?.displayName || currentUser?.displayName || ''}
        storageReady={Boolean(providerStatus?.storageReady)}
        storageError={providerStatus?.storageError}
        onUploaded={(u) => {
          setUploads((prev) => [u, ...prev]);
          setTab('uploads');
          showToast('Audio uploaded successfully');
        }}
      />

      {reportTarget && (
        <CopyrightReportModal
          open={Boolean(reportTarget)}
          onClose={() => setReportTarget(null)}
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          targetTitle={reportTarget.title}
          defaultClaimantName={userProfile?.displayName || currentUser?.displayName || ''}
          defaultClaimantEmail={currentUser?.email || ''}
        />
      )}
    </div>
  );
};
