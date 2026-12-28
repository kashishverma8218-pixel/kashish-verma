import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import {
  CopyrightReport,
  CopyrightReportReason,
  DEFAULT_MUSIC_CATEGORIES,
  MUSIC_MAX_PLAYLIST_TRACKS,
  MusicCategory,
  MusicLanguageCategory,
  MusicPlaylist,
  MusicProviderStatus,
  MusicSelectionItem,
  MusicSourceKind,
  MusicTrack,
  MusicUsageRecord,
  RIGHTS_DECLARATION_TEXT,
  RecentlyPlayedMusicEntry,
  UserFavorite,
  UserMusicUpload,
  VideoMusicMixConfig,
} from '../types/music';
import {
  clampAudioDuration,
  clampAudioTrimRange,
  defaultMusicRateLimiter,
  evaluateMusicUsageRights,
  isOwnedMusicStoragePath,
  isSafeAudioUrl,
  isValidMusicId,
  mapLicensedTrackToSelection,
  mapUserUploadToSelection,
  sanitizeMusicArtist,
  sanitizeMusicText,
  sanitizeMusicTitle,
  sanitizePlaylistTitle,
  sanitizeReportDetails,
  validateAudioFileIntegrity,
} from './musicHelpers';

const RECENTLY_PLAYED_PREFIX = 'vio_music_recent_v1_';
const MAX_RECENTLY_PLAYED = 30;

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(8);
    crypto.getRandomValues(arr);
    const hex = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${prefix}_${Date.now()}_${hex}`;
  }
  return `${prefix}_${Date.now()}_${Math.floor(performance.now() * 1000).toString(36)}`;
}

export async function fetchMusicProviderStatus(): Promise<MusicProviderStatus> {
  try {
    const res = await fetch('/api/music/health', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as MusicProviderStatus;
  } catch {
    return {
      configured: false,
      providerName: null,
      storageReady: false,
      bucketName: '',
      message: 'Could not reach the server music health check.',
    };
  }
}

export async function fetchMusicCategories(): Promise<MusicCategory[]> {
  try {
    const q = query(collection(db, 'musicCategories'), where('active', '==', true), limit(25));
    const snap = await getDocs(q);
    if (!snap.empty) {
      return snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MusicCategory, 'id'>) }))
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }
  } catch {
    // Fall back to static category labels (NOT fake songs — just category filter labels).
  }
  const now = Date.now();
  return DEFAULT_MUSIC_CATEGORIES.map((c) => ({ ...c, createdAt: now }));
}

export async function fetchLicensedMusicTracks(options?: {
  language?: MusicLanguageCategory | 'all';
  trendingOnly?: boolean;
  search?: string;
}): Promise<{ tracks: MusicTrack[]; providerConfigured: boolean; providerName: string | null }> {
  const firestoreTracks: MusicTrack[] = [];
  try {
    const constraints: any[] = [
      where('status', '==', 'active'),
      where('verifiedLicense', '==', true),
      limit(100),
    ];
    if (options?.language && options.language !== 'all') {
      constraints.unshift(where('language', '==', options.language));
    }
    const q = query(collection(db, 'musicTracks'), ...constraints);
    const snap = await getDocs(q);
    const now = Date.now();
    for (const d of snap.docs) {
      const data = d.data() as MusicTrack;
      const notExpired = !data.licenseExpiresAt || (Number.isFinite(data.licenseExpiresAt) && data.licenseExpiresAt > now);
      if (data.status === 'active' && data.verifiedLicense === true && notExpired && isSafeAudioUrl(data.audioUrl)) {
        firestoreTracks.push({ ...data, id: d.id });
      }
    }
  } catch {
    // Return empty list rather than fake songs.
  }

  let providerConfigured = false;
  let providerName: string | null = null;
  let externalTracks: MusicTrack[] = [];
  try {
    const params = new URLSearchParams();
    if (options?.search?.trim()) params.set('q', options.search.trim());
    if (options?.language && options.language !== 'all') params.set('language', options.language);
    if (options?.trendingOnly) params.set('trending', 'true');
    params.set('limit', '30');
    const res = await fetch(`/api/music/catalog?${params.toString()}`, { cache: 'no-store' });
    if (res.ok) {
      const body = await res.json();
      providerConfigured = Boolean(body?.configured);
      providerName = typeof body?.providerName === 'string' ? body.providerName : null;
      if (Array.isArray(body?.tracks)) {
        const now = Date.now();
        externalTracks = body.tracks.filter(
          (t: MusicTrack) =>
            t &&
            t.verifiedLicense === true &&
            t.status === 'active' &&
            (!t.licenseExpiresAt || (Number.isFinite(t.licenseExpiresAt) && t.licenseExpiresAt > now)) &&
            isSafeAudioUrl(t.audioUrl)
        );
      }
    }
  } catch {
    // Ignore transient proxy failure; keep verified Firestore tracks.
  }

  // Merge by ID without duplicating
  const byId = new Map<string, MusicTrack>();
  for (const t of [...firestoreTracks, ...externalTracks]) {
    byId.set(t.id, t);
  }
  let merged = Array.from(byId.values());

  if (options?.trendingOnly) {
    merged = merged.filter((t) => t.isTrending);
  }
  if (options?.search?.trim()) {
    const needle = options.search.trim().toLowerCase();
    merged = merged.filter(
      (t) =>
        t.title.toLowerCase().includes(needle) ||
        t.artist.toLowerCase().includes(needle) ||
        t.language.toLowerCase().includes(needle) ||
        (t.album || '').toLowerCase().includes(needle)
    );
  }

  merged.sort((a, b) => {
    if (a.isTrending !== b.isTrending) return a.isTrending ? -1 : 1;
    return (b.usageCount || 0) - (a.usageCount || 0) || (b.createdAt || 0) - (a.createdAt || 0);
  });

  return { tracks: merged, providerConfigured, providerName };
}

export async function fetchUserMusicUploads(ownerId?: string): Promise<UserMusicUpload[]> {
  const uid = ownerId || auth.currentUser?.uid;
  if (!uid) return [];
  const q = query(
    collection(db, 'userMusicUploads'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<UserMusicUpload, 'id'>) }))
    .filter((u) => u.status !== 'removed');
}

export async function uploadUserMusicFile(params: {
  file: File;
  title: string;
  artist: string;
  category: MusicLanguageCategory;
  durationSeconds: number;
  waveformPeaks?: number[];
  trimStartSec: number;
  trimEndSec: number;
  rightsConfirmed: boolean;
  visibility?: 'private' | 'public_reuse';
  onProgress?: (pct: number) => void;
}): Promise<UserMusicUpload> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to upload your audio.');
  }
  if (!params.rightsConfirmed) {
    throw new Error('You must confirm ownership or permission before uploading audio.');
  }

  const rl = defaultMusicRateLimiter.check('upload');
  if (!rl.allowed) {
    throw new Error(rl.reason);
  }

  const validation = await validateAudioFileIntegrity(params.file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const title = sanitizeMusicTitle(params.title || params.file.name.replace(/\.[^.]+$/, ''));
  if (!title) {
    throw new Error('Please enter a track title.');
  }
  const artist = sanitizeMusicArtist(params.artist || user.displayName || 'Creator');
  const durationSeconds = clampAudioDuration(params.durationSeconds);
  if (durationSeconds <= 0) {
    throw new Error('Could not determine audio duration. Please select a valid audio file.');
  }
  const trim = clampAudioTrimRange(params.trimStartSec, params.trimEndSec, durationSeconds);

  const uploadId = generateId('aud');
  const safeFileName = `${generateId('audio')}.${validation.ext}`;
  const storagePath = `musicUploads/${user.uid}/${uploadId}/${safeFileName}`;
  const storageRef = ref(storage, storagePath);

  let downloadUrl: string;
  try {
    downloadUrl = await new Promise<string>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, params.file, {
        contentType: validation.contentType,
        customMetadata: {
          ownerId: user.uid,
          uploadId,
          rightsConfirmed: 'true',
        },
      });
      task.on(
        'state_changed',
        (snap) => {
          if (snap.totalBytes > 0 && params.onProgress) {
            params.onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          }
        },
        (err: any) => {
          const code = err?.code || '';
          const msg = String(err?.message || '');
          if (code === 'storage/bucket-not-found' || code === 'storage/retry-limit-exceeded' || msg.includes('404')) {
            reject(
              new Error(
                'Firebase Storage bucket is not enabled yet for this project. Enable Cloud Storage in Firebase Console before uploading audio files.'
              )
            );
            return;
          }
          if (code === 'storage/unauthorized') {
            reject(new Error('Storage upload denied by security rules. Check that you are signed in and the file is under 25 MB.'));
            return;
          }
          reject(new Error(err?.message || 'Failed to upload audio file to Firebase Storage.'));
        },
        async () => {
          try {
            resolve(await getDownloadURL(task.snapshot.ref));
          } catch (urlErr: any) {
            reject(new Error(urlErr?.message || 'Audio uploaded but download URL could not be retrieved.'));
          }
        }
      );
    });
  } catch (err) {
    throw err;
  }

  const now = Date.now();
  const docData: UserMusicUpload = {
    id: uploadId,
    ownerId: user.uid,
    title,
    artist,
    category: params.category || 'custom',
    audioUrl: downloadUrl,
    storagePath,
    mimeType: validation.contentType,
    fileSizeBytes: params.file.size,
    durationSeconds,
    waveformPeaks: Array.isArray(params.waveformPeaks) ? params.waveformPeaks.slice(0, 128) : undefined,
    trimStartSec: trim.startSec,
    trimEndSec: trim.endSec,
    rightsConfirmed: true,
    rightsDeclarationText: RIGHTS_DECLARATION_TEXT,
    visibility: params.visibility === 'public_reuse' ? 'public_reuse' : 'private',
    allowedInReels: true,
    allowedInLongVideos: true,
    status: 'active',
    usageCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  // Atomic batch write enforcing server-time upload cooldown in firestore.rules
  const batch = writeBatch(db);
  batch.set(doc(db, 'musicRateLimits', user.uid), {
    uid: user.uid,
    lastUploadAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.set(doc(db, 'userMusicUploads', uploadId), {
    ...docData,
    waveformPeaks: docData.waveformPeaks || [],
  });
  await batch.commit();

  return docData;
}

export async function updateUserMusicUpload(
  uploadId: string,
  updates: {
    title?: string;
    artist?: string;
    category?: MusicLanguageCategory;
    trimStartSec?: number;
    trimEndSec?: number;
    durationSeconds?: number;
    visibility?: 'private' | 'public_reuse';
  }
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  if (!isValidMusicId(uploadId)) throw new Error('Invalid upload ID.');

  const payload: Record<string, unknown> = { updatedAt: Date.now() };
  if (updates.title !== undefined) {
    const clean = sanitizeMusicTitle(updates.title);
    if (!clean) throw new Error('Track title cannot be empty.');
    payload.title = clean;
  }
  if (updates.artist !== undefined) {
    payload.artist = sanitizeMusicArtist(updates.artist);
  }
  if (updates.category !== undefined) {
    payload.category = updates.category;
  }
  if (updates.visibility !== undefined) {
    payload.visibility = updates.visibility;
  }
  if (
    updates.trimStartSec !== undefined &&
    updates.trimEndSec !== undefined &&
    updates.durationSeconds !== undefined
  ) {
    const clamped = clampAudioTrimRange(updates.trimStartSec, updates.trimEndSec, updates.durationSeconds);
    payload.trimStartSec = clamped.startSec;
    payload.trimEndSec = clamped.endSec;
  }

  await updateDoc(doc(db, 'userMusicUploads', uploadId), payload);
}

export async function deleteUserMusicUpload(upload: UserMusicUpload): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.uid !== upload.ownerId) {
    throw new Error('You can only delete your own uploaded audio.');
  }
  if (!isValidMusicId(upload.id)) throw new Error('Invalid upload ID.');

  await deleteDoc(doc(db, 'userMusicUploads', upload.id));
  if (isOwnedMusicStoragePath(upload.storagePath, user.uid)) {
    await deleteObject(ref(storage, upload.storagePath)).catch(() => {
      // Storage object may already be deleted or bucket not enabled.
    });
  }
}

export async function fetchMusicFavorites(): Promise<UserFavorite[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const q = query(
    collection(db, 'musicFavorites'),
    where('userId', '==', user.uid),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserFavorite, 'id'>) }));
}

export async function toggleMusicFavorite(
  item: Pick<MusicSelectionItem, 'id' | 'sourceKind' | 'title' | 'artist' | 'durationSeconds' | 'coverUrl'>,
  currentlyFavorited: boolean
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to save favorites.');
  const rl = defaultMusicRateLimiter.check('favorite');
  if (!rl.allowed) throw new Error(rl.reason);

  const favId = `${user.uid}_${item.id}`;
  const favRef = doc(db, 'musicFavorites', favId);
  if (currentlyFavorited) {
    await deleteDoc(favRef);
    return false;
  }
  const favData: UserFavorite = {
    id: favId,
    userId: user.uid,
    trackId: item.id,
    sourceKind: item.sourceKind,
    title: sanitizeMusicTitle(item.title),
    artist: sanitizeMusicArtist(item.artist),
    durationSeconds: clampAudioDuration(item.durationSeconds),
    ...(item.coverUrl && isSafeAudioUrl(item.coverUrl) ? { coverUrl: item.coverUrl } : {}),
    createdAt: Date.now(),
  };
  await setDoc(favRef, favData);
  return true;
}

export async function fetchMusicPlaylists(): Promise<MusicPlaylist[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const q = query(
    collection(db, 'musicPlaylists'),
    where('ownerId', '==', user.uid),
    orderBy('updatedAt', 'desc'),
    limit(50)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MusicPlaylist, 'id'>) }));
}

export async function createMusicPlaylist(params: {
  title: string;
  description?: string;
  isPublic?: boolean;
}): Promise<MusicPlaylist> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to create playlists.');
  const rl = defaultMusicRateLimiter.check('playlist');
  if (!rl.allowed) throw new Error(rl.reason);

  const title = sanitizePlaylistTitle(params.title);
  if (!title) throw new Error('Playlist title is required.');

  const id = generateId('mpl');
  const now = Date.now();
  const data: MusicPlaylist = {
    id,
    ownerId: user.uid,
    title,
    description: sanitizeMusicText(params.description || '', 300),
    trackRefs: [],
    isPublic: Boolean(params.isPublic),
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(doc(db, 'musicPlaylists', id), data);
  return data;
}

export async function addTrackToMusicPlaylist(
  playlist: MusicPlaylist,
  item: Pick<MusicSelectionItem, 'id' | 'sourceKind' | 'title' | 'artist' | 'durationSeconds'>
): Promise<MusicPlaylist> {
  const user = auth.currentUser;
  if (!user || user.uid !== playlist.ownerId) throw new Error('Not authorized to edit this playlist.');
  if (playlist.trackRefs.some((r) => r.trackId === item.id)) {
    return playlist;
  }
  if (playlist.trackRefs.length >= MUSIC_MAX_PLAYLIST_TRACKS) {
    throw new Error(`Playlists can contain up to ${MUSIC_MAX_PLAYLIST_TRACKS} tracks.`);
  }
  const updatedRefs = [
    ...playlist.trackRefs,
    {
      trackId: item.id,
      sourceKind: item.sourceKind,
      title: sanitizeMusicTitle(item.title),
      artist: sanitizeMusicArtist(item.artist),
      durationSeconds: clampAudioDuration(item.durationSeconds),
      addedAt: Date.now(),
    },
  ];
  const updatedAt = Date.now();
  await updateDoc(doc(db, 'musicPlaylists', playlist.id), { trackRefs: updatedRefs, updatedAt });
  return { ...playlist, trackRefs: updatedRefs, updatedAt };
}

export async function removeTrackFromMusicPlaylist(
  playlist: MusicPlaylist,
  trackId: string
): Promise<MusicPlaylist> {
  const user = auth.currentUser;
  if (!user || user.uid !== playlist.ownerId) throw new Error('Not authorized to edit this playlist.');
  const updatedRefs = playlist.trackRefs.filter((r) => r.trackId !== trackId);
  const updatedAt = Date.now();
  await updateDoc(doc(db, 'musicPlaylists', playlist.id), { trackRefs: updatedRefs, updatedAt });
  return { ...playlist, trackRefs: updatedRefs, updatedAt };
}

export async function renameMusicPlaylist(playlist: MusicPlaylist, newTitle: string): Promise<MusicPlaylist> {
  const user = auth.currentUser;
  if (!user || user.uid !== playlist.ownerId) throw new Error('Not authorized to edit this playlist.');
  const title = sanitizePlaylistTitle(newTitle);
  if (!title) throw new Error('Playlist title cannot be empty.');
  const updatedAt = Date.now();
  await updateDoc(doc(db, 'musicPlaylists', playlist.id), { title, updatedAt });
  return { ...playlist, title, updatedAt };
}

export async function deleteMusicPlaylist(playlist: MusicPlaylist): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.uid !== playlist.ownerId) throw new Error('Not authorized to delete this playlist.');
  await deleteDoc(doc(db, 'musicPlaylists', playlist.id));
}

export async function verifyMusicTrackForPublish(params: {
  mix: VideoMusicMixConfig;
  target: 'reel' | 'video';
  userId?: string | null;
}): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  const { mix, target, userId } = params;
  if (!isValidMusicId(mix.trackId)) {
    return { allowed: false, reason: 'Selected music track ID is invalid.' };
  }
  if (!isSafeAudioUrl(mix.audioUrl)) {
    return { allowed: false, reason: 'Selected music audio URL failed security verification.' };
  }
  if (mix.sourceKind === 'licensed' && mix.licenseExpiresAt !== undefined) {
    if (!Number.isFinite(mix.licenseExpiresAt) || mix.licenseExpiresAt <= Date.now()) {
      return { allowed: false, reason: 'The selected music track license has expired.' };
    }
  }

  try {
    if (mix.sourceKind === 'user_upload') {
      const snap = await getDoc(doc(db, 'userMusicUploads', mix.trackId));
      if (!snap.exists()) {
        return { allowed: false, reason: 'The selected uploaded audio no longer exists or is private.' };
      }
      const upload = { id: snap.id, ...(snap.data() as Omit<UserMusicUpload, 'id'>) };
      const check = evaluateMusicUsageRights({
        item: mapUserUploadToSelection(upload),
        target,
        userId,
      });
      return check.allowed ? { allowed: true } : { allowed: false, reason: check.reason || 'Audio cannot be used here.' };
    }

    const snap = await getDoc(doc(db, 'musicTracks', mix.trackId));
    if (snap.exists()) {
      const track = { id: snap.id, ...(snap.data() as Omit<MusicTrack, 'id'>) };
      const check = evaluateMusicUsageRights({
        item: mapLicensedTrackToSelection(track),
        target,
        userId,
      });
      return check.allowed ? { allowed: true } : { allowed: false, reason: check.reason || 'Track license does not allow this use.' };
    }
    // External licensed provider track (not stored in Firestore): require non-empty licenseId.
    if (!mix.licenseId || !mix.licenseId.trim()) {
      return { allowed: false, reason: 'Licensed track is missing verified license metadata.' };
    }
    return { allowed: true };
  } catch {
    return { allowed: false, reason: 'Could not verify music license status right now. Please try again.' };
  }
}

export async function recordMusicUsage(params: {
  targetType: 'reel' | 'video';
  targetId: string;
  mix: VideoMusicMixConfig;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isValidMusicId(params.targetId) || !isValidMusicId(params.mix.trackId)) return;

  const usageId = generateId('muse');
  const record: MusicUsageRecord = {
    id: usageId,
    userId: user.uid,
    targetType: params.targetType,
    targetId: params.targetId,
    trackId: params.mix.trackId,
    sourceKind: params.mix.sourceKind,
    trackTitle: sanitizeMusicTitle(params.mix.title),
    trackArtist: sanitizeMusicArtist(params.mix.artist),
    ...(params.mix.licenseId ? { licenseId: params.mix.licenseId } : {}),
    trimStartSec: params.mix.trimStartSec,
    trimEndSec: params.mix.trimEndSec,
    offsetSec: params.mix.videoOffsetSec,
    musicVolume: params.mix.musicVolume,
    originalVolume: params.mix.originalVolume,
    createdAt: Date.now(),
  };
  await setDoc(doc(db, 'musicUsageRecords', usageId), record);
}

export async function submitCopyrightReport(params: {
  targetType: 'music_track' | 'user_music_upload' | 'video_usage';
  targetId: string;
  targetTitle: string;
  reason: CopyrightReportReason;
  details: string;
  claimantName: string;
  claimantEmail?: string;
  ownershipStatementConfirmed: boolean;
}): Promise<CopyrightReport> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to submit a copyright report.');
  if (!params.ownershipStatementConfirmed) {
    throw new Error('Please confirm the good-faith ownership statement before submitting.');
  }
  const rl = defaultMusicRateLimiter.check('report');
  if (!rl.allowed) throw new Error(rl.reason);

  const claimantName = sanitizeMusicText(params.claimantName, 120);
  if (!claimantName) throw new Error('Claimant name is required.');
  const details = sanitizeReportDetails(params.details);
  if (!details) throw new Error('Please explain the copyright concern.');

  const reportId = generateId('cpr');
  const now = Date.now();
  const report: CopyrightReport = {
    id: reportId,
    reporterId: user.uid,
    targetType: params.targetType,
    targetId: params.targetId,
    targetTitle: sanitizeMusicTitle(params.targetTitle),
    reason: params.reason,
    details,
    claimantName,
    ...(params.claimantEmail?.trim() ? { claimantEmail: params.claimantEmail.trim().slice(0, 200) } : {}),
    ownershipStatementConfirmed: true,
    status: 'open',
    createdAt: now,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'musicRateLimits', user.uid), {
    uid: user.uid,
    lastReportAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.set(doc(db, 'copyrightReports', reportId), report);
  await batch.commit();

  return report;
}

export function getRecentlyPlayedMusic(userId?: string | null): RecentlyPlayedMusicEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${RECENTLY_PLAYED_PREFIX}${userId || 'anon'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is RecentlyPlayedMusicEntry =>
        Boolean(e && typeof e.id === 'string' && typeof e.title === 'string' && isSafeAudioUrl(e.audioUrl))
    );
  } catch {
    return [];
  }
}

export function recordRecentlyPlayedMusic(
  entry: Omit<RecentlyPlayedMusicEntry, 'playedAt'>,
  userId?: string | null
): RecentlyPlayedMusicEntry[] {
  if (typeof window === 'undefined') return [];
  const next: RecentlyPlayedMusicEntry[] = [
    { ...entry, playedAt: Date.now() },
    ...getRecentlyPlayedMusic(userId).filter((e) => !(e.id === entry.id && e.sourceKind === entry.sourceKind)),
  ].slice(0, MAX_RECENTLY_PLAYED);
  try {
    window.localStorage.setItem(`${RECENTLY_PLAYED_PREFIX}${userId || 'anon'}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors.
  }
  return next;
}

export function clearRecentlyPlayedMusic(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${RECENTLY_PLAYED_PREFIX}${userId || 'anon'}`);
  } catch {
    // Ignore
  }
}

export function sourceKindLabel(kind: MusicSourceKind): string {
  return kind === 'licensed' ? 'Licensed Catalog' : 'User Upload';
}
