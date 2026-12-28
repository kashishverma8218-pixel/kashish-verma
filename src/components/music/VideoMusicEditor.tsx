import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Flag,
  Heart,
  Library,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Play,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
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
  UserFavorite,
  UserMusicUpload,
  VideoMusicMixConfig,
} from '../../types/music';
import {
  clampAudioTrimRange,
  clampVolume,
  evaluateMusicUsageRights,
  formatAudioTime,
  isSafeAudioUrl,
  mapLicensedTrackToSelection,
  mapUserUploadToSelection,
} from '../../services/musicHelpers';
import {
  decodeAudioFromSource,
  isVideoMixingSupported,
  mixVideoWithMusicToFile,
} from '../../services/musicAudioEngine';
import {
  deleteUserMusicUpload,
  fetchLicensedMusicTracks,
  fetchMusicCategories,
  fetchMusicFavorites,
  fetchMusicPlaylists,
  fetchMusicProviderStatus,
  fetchUserMusicUploads,
  toggleMusicFavorite,
} from '../../services/musicService';
import { WaveformTrimmer } from './WaveformTrimmer';
import { MusicUploadModal } from './MusicUploadModal';
import { CopyrightReportModal } from './CopyrightReportModal';

type PickerTab = 'library' | 'uploads' | 'favorites' | 'playlists';

interface VideoMusicEditorProps {
  target: 'reel' | 'video';
  videoFile: File | null;
  videoPreviewUrl: string | null;
  videoDurationSec: number;
  value: VideoMusicMixConfig | null;
  initialSelection?: MusicSelectionItem | null;
  openPickerSignal?: number;
  onOpenAuth?: () => void;
  onChange: (next: VideoMusicMixConfig | null) => void;
  onExportedMixedVideo?: (mixedFile: File) => void;
}

export const VideoMusicEditor: React.FC<VideoMusicEditorProps> = ({
  target,
  videoFile,
  videoPreviewUrl,
  videoDurationSec,
  value,
  initialSelection,
  openPickerSignal = 0,
  onOpenAuth,
  onChange,
  onExportedMixedVideo,
}) => {
  const { currentUser, userProfile } = useAuth();
  const uid = currentUser?.uid || null;

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>('library');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLang, setSelectedLang] = useState<MusicLanguageCategory | 'all'>('all');
  const [trendingOnly, setTrendingOnly] = useState(false);

  const [loadingPicker, setLoadingPicker] = useState(false);
  const [providerStatus, setProviderStatus] = useState<MusicProviderStatus | null>(null);
  const [categories, setCategories] = useState<MusicCategory[]>([]);
  const [licensedTracks, setLicensedTracks] = useState<MusicTrack[]>([]);
  const [uploads, setUploads] = useState<UserMusicUpload[]>([]);
  const [favorites, setFavorites] = useState<UserFavorite[]>([]);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);
  const [expandedPlaylistId, setExpandedPlaylistId] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{
    type: 'music_track' | 'user_music_upload';
    id: string;
    title: string;
  } | null>(null);

  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const pickerAudioRef = useRef<HTMLAudioElement | null>(null);

  const [peaks, setPeaks] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [mixing, setMixing] = useState(false);
  const [mixProgress, setMixProgress] = useState(0);
  const [mixExportedMsg, setMixExportedMsg] = useState<string | null>(null);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const appliedInitialRef = useRef<string | null>(null);
  const lastSignalRef = useRef<number>(openPickerSignal);

  const mixingSupported = useMemo(() => isVideoMixingSupported(), []);
  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.trackId)), [favorites]);

  const loadAllPickerData = useCallback(async () => {
    setLoadingPicker(true);
    setError(null);
    try {
      const [status, cats, catalog, userUploads, userFavs, userPlaylists] = await Promise.all([
        fetchMusicProviderStatus(),
        fetchMusicCategories(),
        fetchLicensedMusicTracks({
          language: selectedLang,
          trendingOnly,
          search: searchQuery.trim() || undefined,
        }),
        uid ? fetchUserMusicUploads(uid).catch(() => []) : Promise.resolve([]),
        uid ? fetchMusicFavorites().catch(() => []) : Promise.resolve([]),
        uid ? fetchMusicPlaylists().catch(() => []) : Promise.resolve([]),
      ]);
      setProviderStatus(status);
      setCategories(cats);
      setLicensedTracks(catalog.tracks);
      setUploads(userUploads);
      setFavorites(userFavs);
      setPlaylists(userPlaylists);
    } finally {
      setLoadingPicker(false);
    }
  }, [selectedLang, trendingOnly, searchQuery, uid]);

  // Open picker programmatically when triggered from Reels Step 1 ("Add Music")
  useEffect(() => {
    if (openPickerSignal > 0 && openPickerSignal !== lastSignalRef.current) {
      lastSignalRef.current = openPickerSignal;
      setPickerOpen(true);
      void loadAllPickerData();
    }
  }, [openPickerSignal, loadAllPickerData]);

  // Reload licensed catalog when filters change while picker is open
  useEffect(() => {
    if (!pickerOpen) return;
    const timer = window.setTimeout(() => {
      void loadAllPickerData();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [pickerOpen, loadAllPickerData]);

  // Apply preselected track if provided
  useEffect(() => {
    if (!initialSelection) return;
    if (appliedInitialRef.current === `${target}_${initialSelection.id}`) return;
    appliedInitialRef.current = `${target}_${initialSelection.id}`;
    const rights = evaluateMusicUsageRights({ item: initialSelection, target, userId: uid });
    if (!rights.allowed) {
      setError(rights.reason || 'This track cannot be used here.');
      return;
    }
    if (!isSafeAudioUrl(initialSelection.audioUrl)) {
      setError('Selected track audio URL is not permitted.');
      return;
    }
    const dur = Math.max(1, initialSelection.durationSeconds || 30);
    onChange({
      trackId: initialSelection.id,
      sourceKind: initialSelection.sourceKind,
      title: initialSelection.title,
      artist: initialSelection.artist,
      audioUrl: initialSelection.audioUrl,
      licenseId: initialSelection.licenseId,
      licenseExpiresAt: initialSelection.licenseExpiresAt,
      attributionText: initialSelection.attributionText,
      trimStartSec: 0,
      trimEndSec: dur,
      videoOffsetSec: 0,
      musicVolume: target === 'reel' ? 0.85 : 0.45,
      originalVolume: target === 'reel' ? 0.7 : 1,
      trackDurationSec: dur,
    });
    if (initialSelection.waveformPeaks?.length) {
      setPeaks(initialSelection.waveformPeaks);
    }
  }, [initialSelection, onChange, target, uid]);

  // Decode waveform for selected track when available
  useEffect(() => {
    if (!value?.audioUrl) {
      setPeaks([]);
      return;
    }
    let cancelled = false;
    void decodeAudioFromSource(value.audioUrl, 56)
      .then((res) => {
        if (!cancelled) setPeaks(res.peaks);
      })
      .catch(() => {
        // CORS may block remote decode; WaveformTrimmer renders clean neutral bars.
      });
    return () => {
      cancelled = true;
    };
  }, [value?.audioUrl]);

  const stopPickerPreview = () => {
    pickerAudioRef.current?.pause();
    setPreviewingId(null);
  };

  const togglePickerPreview = (item: MusicSelectionItem) => {
    const el = pickerAudioRef.current;
    if (!el || !item.audioUrl) return;
    if (!isSafeAudioUrl(item.audioUrl)) {
      setError('Preview blocked: audio URL is not a safe HTTPS source.');
      return;
    }
    if (previewingId === item.id) {
      stopPickerPreview();
      return;
    }
    setError(null);
    el.src = item.audioUrl;
    el.currentTime = 0;
    el.play()
      .then(() => setPreviewingId(item.id))
      .catch(() => {
        setPreviewingId(null);
        setError('Could not preview this audio track.');
      });
  };

  const resolveTrackById = useCallback(
    (trackId: string): MusicSelectionItem | null => {
      const licensed = licensedTracks.find((t) => t.id === trackId);
      if (licensed) return mapLicensedTrackToSelection(licensed);
      const uploaded = uploads.find((u) => u.id === trackId);
      if (uploaded) return mapUserUploadToSelection(uploaded);
      return null;
    },
    [licensedTracks, uploads]
  );

  const selectItem = (item: MusicSelectionItem) => {
    if (!isSafeAudioUrl(item.audioUrl)) {
      setError('Selection blocked: audio URL is not a safe HTTPS source.');
      return;
    }
    const rights = evaluateMusicUsageRights({ item, target, userId: uid });
    if (!rights.allowed) {
      setError(rights.reason || 'License restrictions prevent using this track here.');
      return;
    }
    stopPickerPreview();
    setError(null);
    setMixExportedMsg(null);
    const dur = Math.max(1, item.durationSeconds || 30);
    onChange({
      trackId: item.id,
      sourceKind: item.sourceKind,
      title: item.title,
      artist: item.artist,
      audioUrl: item.audioUrl,
      licenseId: item.licenseId,
      licenseExpiresAt: item.licenseExpiresAt,
      attributionText: item.attributionText,
      trimStartSec: 0,
      trimEndSec: dur,
      videoOffsetSec: 0,
      musicVolume: target === 'reel' ? 0.85 : 0.45,
      originalVolume: target === 'reel' ? 0.7 : 1,
      trackDurationSec: dur,
    });
    if (item.waveformPeaks?.length) {
      setPeaks(item.waveformPeaks);
    }
    setPickerOpen(false);
  };

  const handleToggleFavorite = async (item: MusicSelectionItem) => {
    if (!uid) {
      onOpenAuth?.();
      return;
    }
    const already = favoriteIds.has(item.id);
    try {
      await toggleMusicFavorite(item, already);
      if (already) {
        setFavorites((prev) => prev.filter((f) => f.trackId !== item.id));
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
      }
    } catch (err: any) {
      setError(err?.message || 'Could not update favorites.');
    }
  };

  const handleDeleteUpload = async (upload: UserMusicUpload) => {
    try {
      await deleteUserMusicUpload(upload);
      setUploads((prev) => prev.filter((u) => u.id !== upload.id));
      if (previewingId === upload.id) stopPickerPreview();
      if (value?.trackId === upload.id) onChange(null);
    } catch (err: any) {
      setError(err?.message || 'Could not delete uploaded audio.');
    }
  };

  // Synchronized preview playback for Reel or Long Video + Music
  const toggleSyncPreview = () => {
    const v = previewVideoRef.current;
    const a = previewAudioRef.current;
    if (!a || !value) return;

    stopPickerPreview();
    if (previewPlaying) {
      v?.pause();
      a.pause();
      setPreviewPlaying(false);
      return;
    }

    setError(null);
    a.volume = clampVolume(value.musicVolume);
    if (v) {
      v.volume = clampVolume(value.originalVolume);
      v.currentTime = 0;
      v.play().catch(() => {});
    }

    if (target === 'video' && value.videoOffsetSec > 0 && v) {
      a.currentTime = value.trimStartSec;
      setPreviewPlaying(true);
      const startListener = () => {
        if (v.currentTime >= value.videoOffsetSec) {
          v.removeEventListener('timeupdate', startListener);
          a.play().catch(() => {});
        }
      };
      v.addEventListener('timeupdate', startListener);
    } else {
      a.currentTime = value.trimStartSec;
      a.play()
        .then(() => setPreviewPlaying(true))
        .catch(() => setError('Could not play synchronized audio preview.'));
    }
  };

  const handleExportMixed = async () => {
    if (!value || !videoFile) {
      setError('Select a local video file to export a mixed video.');
      return;
    }
    if (!isSafeAudioUrl(value.audioUrl)) {
      setError('Cannot export mix: audio source URL failed security validation.');
      return;
    }
    setError(null);
    setMixExportedMsg(null);
    setMixing(true);
    setMixProgress(0);
    try {
      const mixedFile = await mixVideoWithMusicToFile({
        videoFile,
        musicUrl: value.audioUrl,
        trimStartSec: value.trimStartSec,
        trimEndSec: value.trimEndSec,
        videoOffsetSec: target === 'video' ? value.videoOffsetSec : 0,
        musicVolume: value.musicVolume,
        originalVolume: value.originalVolume,
        maxDurationSec: target === 'reel' ? 180 : 600,
        onProgress: setMixProgress,
      });
      onExportedMixedVideo?.(mixedFile);
      setMixExportedMsg(`Mixed video exported (${(mixedFile.size / (1024 * 1024)).toFixed(2)} MB) and attached for upload.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to export mixed video.');
    } finally {
      setMixing(false);
    }
  };

  const filteredUploads = useMemo(() => {
    if (!searchQuery.trim()) return uploads;
    const q = searchQuery.trim().toLowerCase();
    return uploads.filter(
      (u) => u.title.toLowerCase().includes(q) || u.artist.toLowerCase().includes(q) || u.category.includes(q)
    );
  }, [uploads, searchQuery]);

  const safeVideoDur = Math.max(1, Number.isFinite(videoDurationSec) ? videoDurationSec : 30);

  const openPicker = (defaultTab: PickerTab = 'library') => {
    setPickerTab(defaultTab);
    setPickerOpen(true);
    void loadAllPickerData();
  };

  const renderTrackRow = (item: MusicSelectionItem, options?: { isOwnerUpload?: boolean; rawUpload?: UserMusicUpload }) => {
    const rights = evaluateMusicUsageRights({ item, target, userId: uid });
    const isPreviewing = previewingId === item.id;
    const isFav = favoriteIds.has(item.id);
    const isSelected = value?.trackId === item.id;

    return (
      <div
        key={`${item.sourceKind}_${item.id}`}
        className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition-colors ${
          isSelected
            ? 'border-[#155EEF] bg-[#155EEF]/10'
            : 'border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)]/70'
        }`}
      >
        <button
          type="button"
          onClick={() => togglePickerPreview(item)}
          aria-label={isPreviewing ? `Pause ${item.title}` : `Preview ${item.title}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white cursor-pointer"
        >
          {isPreviewing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold truncate text-[var(--ink)]">
            <span className="truncate">{item.title}</span>
            {item.verifiedLicense && (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            )}
          </div>
          <div className="text-[11px] text-[var(--ink-medium)] truncate">
            {item.artist} · {formatAudioTime(item.durationSeconds)}
            {!rights.allowed && ` · ${rights.reason}`}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void handleToggleFavorite(item)}
            aria-label={isFav ? 'Remove favorite' : 'Add favorite'}
            className={`rounded-lg p-1.5 hover:bg-[var(--bg)] cursor-pointer ${
              isFav ? 'text-rose-500' : 'text-[var(--ink-medium)]'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
          </button>
          {options?.isOwnerUpload && options.rawUpload ? (
            <button
              type="button"
              onClick={() => void handleDeleteUpload(options.rawUpload!)}
              aria-label="Delete upload"
              className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!uid) {
                  onOpenAuth?.();
                  return;
                }
                setReportTarget({
                  type: item.sourceKind === 'licensed' ? 'music_track' : 'user_music_upload',
                  id: item.id,
                  title: item.title,
                });
              }}
              aria-label="Report copyright issue"
              className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:text-rose-500 cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={!rights.allowed}
            onClick={() => selectItem(item)}
            className="rounded-lg bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer"
          >
            {isSelected ? 'Selected' : 'Use'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-4">
      <audio ref={pickerAudioRef} onEnded={() => setPreviewingId(null)} className="hidden" />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white">
            <Music2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-[var(--ink)]">
              {target === 'reel' ? 'Add Music to Reel' : 'Background Music & Audio Mix'}
            </h4>
            <p className="text-[11px] text-[var(--ink-medium)]">
              {target === 'reel'
                ? 'Choose from Music Library, My Uploads, Favorites, or Playlists. Trim & balance audio.'
                : 'Add background music, position it on your timeline, balance volumes independently, and export.'}
            </p>
          </div>
        </div>
        {!value ? (
          <button
            type="button"
            onClick={() => openPicker('library')}
            className="shrink-0 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Add Music
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              previewVideoRef.current?.pause();
              previewAudioRef.current?.pause();
              setPreviewPlaying(false);
              onChange(null);
            }}
            aria-label="Remove music"
            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {mixExportedMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{mixExportedMsg}</span>
        </div>
      )}

      {/* Full Integrated Music Picker (Library / My Uploads / Favorites / Playlists) */}
      {pickerOpen && (
        <div className="rounded-2xl border border-[#155EEF]/30 bg-[var(--bg)] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
              <Music2 className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
              <span>Select Music</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!uid) {
                    onOpenAuth?.();
                    return;
                  }
                  setUploadOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#713BFF]/40 bg-[#713BFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#713BFF] dark:text-[#00CFE8] hover:bg-[#713BFF]/20 cursor-pointer"
              >
                <Upload className="h-3 w-3" />
                Upload / Record
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPickerPreview();
                  setPickerOpen(false);
                }}
                aria-label="Close music picker"
                className="rounded-lg p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 4 Requested Tabs */}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {[
              { id: 'library' as PickerTab, label: 'Music Library', icon: <Library className="h-3.5 w-3.5" /> },
              { id: 'uploads' as PickerTab, label: 'My Uploads', icon: <Upload className="h-3.5 w-3.5" /> },
              { id: 'favorites' as PickerTab, label: 'Favorites', icon: <Heart className="h-3.5 w-3.5" /> },
              { id: 'playlists' as PickerTab, label: 'Playlists', icon: <ListMusic className="h-3.5 w-3.5" /> },
            ].map((item) => {
              const active = pickerTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    stopPickerPreview();
                    setPickerTab(item.id);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#155EEF] text-white'
                      : 'bg-[var(--surface)] text-[var(--ink-medium)] border border-[var(--border-subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Search & Category Filter for Library / My Uploads */}
          {(pickerTab === 'library' || pickerTab === 'uploads') && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[var(--ink-medium)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={pickerTab === 'library' ? 'Search verified tracks or artists…' : 'Search your uploads…'}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] pl-8 pr-3 py-2 text-xs outline-none focus:border-[#155EEF]"
                />
              </div>

              {pickerTab === 'library' && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedLang('all')}
                    className={`rounded-md px-2.5 py-1 text-[10.5px] font-medium cursor-pointer ${
                      selectedLang === 'all'
                        ? 'bg-[#713BFF] text-white'
                        : 'bg-[var(--surface)] text-[var(--ink-medium)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    All
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedLang(cat.language)}
                      className={`rounded-md px-2.5 py-1 text-[10.5px] font-medium cursor-pointer ${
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
                    className={`rounded-md px-2.5 py-1 text-[10.5px] font-medium cursor-pointer ${
                      trendingOnly
                        ? 'bg-[#00CFE8] text-[#080D1C]'
                        : 'bg-[var(--surface)] text-[var(--ink-medium)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    Trending
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Picker List */}
          {loadingPicker ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--ink-medium)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading music…
            </div>
          ) : pickerTab === 'library' ? (
            licensedTracks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-5 text-center space-y-1.5">
                <p className="text-xs font-semibold text-[var(--ink)]">No verified licensed tracks available yet</p>
                <p className="text-[11px] text-[var(--ink-medium)] leading-relaxed">
                  {providerStatus && !providerStatus.configured
                    ? 'No external licensed music provider is configured. VIO never displays fake or unlicensed songs. Use "Upload / Record" to attach your own permitted audio.'
                    : 'No verified tracks match this filter.'}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {licensedTracks.map((t) => renderTrackRow(mapLicensedTrackToSelection(t)))}
              </div>
            )
          ) : pickerTab === 'uploads' ? (
            !uid ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-5 text-center space-y-2">
                <p className="text-xs text-[var(--ink-medium)]">Sign in to view, upload, or record your own audio.</p>
                <button
                  type="button"
                  onClick={() => onOpenAuth?.()}
                  className="rounded-lg bg-[#155EEF] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            ) : filteredUploads.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-5 text-center space-y-2">
                <p className="text-xs text-[var(--ink-medium)]">No uploaded audio yet. Upload from storage or record audio.</p>
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload / Record Audio
                </button>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {filteredUploads.map((u) =>
                  renderTrackRow(mapUserUploadToSelection(u), { isOwnerUpload: true, rawUpload: u })
                )}
              </div>
            )
          ) : pickerTab === 'favorites' ? (
            !uid ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-5 text-center space-y-2">
                <p className="text-xs text-[var(--ink-medium)]">Sign in to access your saved Favorites.</p>
                <button
                  type="button"
                  onClick={() => onOpenAuth?.()}
                  className="rounded-lg bg-[#155EEF] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            ) : favorites.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-5 text-center text-xs text-[var(--ink-medium)]">
                No favorite tracks saved yet. Tap the heart icon on any track to save it.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {favorites.map((fav) => {
                  const resolved = resolveTrackById(fav.trackId);
                  if (resolved) return renderTrackRow(resolved);
                  return (
                    <div
                      key={fav.id}
                      className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink-medium)]"
                    >
                      <span className="truncate">
                        {fav.title} · {fav.artist} (Unavailable)
                      </span>
                    </div>
                  );
                })}
              </div>
            )
          ) : !uid ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-5 text-center space-y-2">
              <p className="text-xs text-[var(--ink-medium)]">Sign in to browse your music Playlists.</p>
              <button
                type="button"
                onClick={() => onOpenAuth?.()}
                className="rounded-lg bg-[#155EEF] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                Sign in
              </button>
            </div>
          ) : playlists.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface)] p-5 text-center text-xs text-[var(--ink-medium)]">
              No music playlists yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {playlists.map((pl) => {
                const isExpanded = expandedPlaylistId === pl.id;
                return (
                  <div
                    key={pl.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedPlaylistId(isExpanded ? null : pl.id)}
                      className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)]/60 cursor-pointer"
                    >
                      <span className="truncate">
                        {pl.title} <span className="font-normal text-[var(--ink-medium)]">({pl.trackRefs.length})</span>
                      </span>
                      {isExpanded ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                    </button>
                    {isExpanded && (
                      <div className="border-t border-[var(--border-subtle)] p-2 space-y-1.5 bg-[var(--bg)]/60">
                        {pl.trackRefs.length === 0 ? (
                          <p className="text-[11px] text-[var(--ink-medium)] text-center py-2">Playlist is empty.</p>
                        ) : (
                          pl.trackRefs.map((ref) => {
                            const resolved = resolveTrackById(ref.trackId);
                            if (resolved) return renderTrackRow(resolved);
                            return (
                              <div
                                key={ref.trackId}
                                className="rounded-lg bg-[var(--surface)] px-2.5 py-2 text-[11px] text-[var(--ink-medium)] truncate"
                              >
                                {ref.title} · {ref.artist} (Unavailable)
                              </div>
                            );
                          })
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

      {/* Selected Track Controls */}
      {value && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#155EEF]/25 bg-[#155EEF]/[0.05] px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-bold truncate">
                <span className="truncate">{value.title}</span>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              </div>
              <div className="text-[11px] text-[var(--ink-medium)] truncate">
                {value.artist} · {value.sourceKind === 'licensed' ? 'Licensed Catalog' : 'User Upload'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => openPicker(value.sourceKind === 'licensed' ? 'library' : 'uploads')}
              className="shrink-0 text-xs font-semibold text-[#155EEF] dark:text-[#00CFE8] hover:underline cursor-pointer"
            >
              Change
            </button>
          </div>

          <WaveformTrimmer
            peaks={peaks}
            durationSeconds={value.trackDurationSec}
            trimStartSec={value.trimStartSec}
            trimEndSec={value.trimEndSec}
            currentTimeSec={audioCurrentTime}
            compact
            onTrimChange={(s, end) => {
              const clamped = clampAudioTrimRange(s, end, value.trackDurationSec);
              onChange({ ...value, trimStartSec: clamped.startSec, trimEndSec: clamped.endSec });
            }}
            onSeek={(t) => {
              if (previewAudioRef.current) previewAudioRef.current.currentTime = t;
              setAudioCurrentTime(t);
            }}
          />

          {/* Separate Volume Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {value.originalVolume > 0 ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5 text-rose-500" />}
                  Original Video Audio
                </span>
                <span className="tabular-nums font-semibold">{Math.round(value.originalVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={value.originalVolume}
                onChange={(e) => {
                  const v = clampVolume(Number(e.target.value));
                  onChange({ ...value, originalVolume: v });
                  if (previewVideoRef.current) previewVideoRef.current.volume = v;
                }}
                className="w-full accent-[#155EEF]"
              />
            </label>

            <label className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Music2 className="h-3.5 w-3.5 text-[#713BFF]" />
                  Music Volume
                </span>
                <span className="tabular-nums font-semibold">{Math.round(value.musicVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={value.musicVolume}
                onChange={(e) => {
                  const v = clampVolume(Number(e.target.value));
                  onChange({ ...value, musicVolume: v });
                  if (previewAudioRef.current) previewAudioRef.current.volume = v;
                }}
                className="w-full accent-[#713BFF]"
              />
            </label>
          </div>

          {/* Long Video Timeline Position / Offset Control */}
          {target === 'video' && (
            <label className="block space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium">Start music at video timestamp</span>
                <span className="tabular-nums font-semibold text-[#155EEF] dark:text-[#00CFE8]">
                  {formatAudioTime(value.videoOffsetSec)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, Number((safeVideoDur - 0.5).toFixed(1)))}
                step={0.5}
                value={value.videoOffsetSec}
                onChange={(e) => onChange({ ...value, videoOffsetSec: Number(e.target.value) })}
                className="w-full accent-[#00CFE8]"
              />
            </label>
          )}

          {/* Synchronized Preview Elements */}
          {videoPreviewUrl && (
            <video
              ref={previewVideoRef}
              src={videoPreviewUrl}
              playsInline
              onEnded={() => {
                previewAudioRef.current?.pause();
                setPreviewPlaying(false);
              }}
              className={`w-full rounded-xl bg-black object-contain ${
                target === 'reel' ? 'max-h-52' : 'max-h-44'
              }`}
            />
          )}
          <audio
            ref={previewAudioRef}
            src={value.audioUrl}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              setAudioCurrentTime(t);
              if (value.trimEndSec > 0 && t >= value.trimEndSec) {
                e.currentTarget.pause();
                previewVideoRef.current?.pause();
                setPreviewPlaying(false);
              }
            }}
            onEnded={() => setPreviewPlaying(false)}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSyncPreview}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
            >
              {previewPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {previewPlaying ? 'Pause Sync Preview' : 'Preview Mix'}
            </button>

            {videoFile && (
              <button
                type="button"
                disabled={mixing || !mixingSupported}
                onClick={() => void handleExportMixed()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {mixing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {mixing ? `Exporting ${mixProgress}%` : 'Export Mixed Video'}
              </button>
            )}
          </div>

          {!mixingSupported && videoFile && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              In-browser video re-encoding is unavailable on this WebView/browser; mix preview works and your mix metadata will be saved with the video.
            </p>
          )}
        </div>
      )}

      {/* Upload / Record Audio Modal launched straight from Reels/Video Music Picker */}
      <MusicUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        defaultArtist={userProfile?.displayName || currentUser?.displayName || ''}
        storageReady={Boolean(providerStatus?.storageReady)}
        storageError={providerStatus?.storageError}
        onUploaded={(u) => {
          setUploads((prev) => [u, ...prev]);
          setPickerTab('uploads');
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
