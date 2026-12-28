import {
  MUSIC_ALLOWED_AUDIO_TYPES,
  MUSIC_MAX_ARTIST_LENGTH,
  MUSIC_MAX_AUDIO_BYTES,
  MUSIC_MAX_DURATION_SEC,
  MUSIC_MAX_PLAYLIST_TITLE_LENGTH,
  MUSIC_MAX_REPORT_DETAILS_LENGTH,
  MUSIC_MAX_TITLE_LENGTH,
  MUSIC_MIN_TRIM_DURATION_SEC,
  MusicSelectionItem,
  MusicTrack,
  UserMusicUpload,
} from '../types/music';

const SAFE_MUSIC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidMusicId(id: string): boolean {
  return typeof id === 'string' && SAFE_MUSIC_ID_RE.test(id);
}

export function isSafeAudioUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 4096) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isOwnedMusicStoragePath(path: string, ownerId: string): boolean {
  if (typeof path !== 'string' || !ownerId) return false;
  const trimmed = path.trim();
  if (!trimmed || trimmed.length > 1024 || trimmed.includes('..')) return false;
  const parts = trimmed.split('/');
  return parts.length >= 4 && parts[0] === 'musicUploads' && parts[1] === ownerId;
}

export function sanitizeMusicText(value: string, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function sanitizeMusicTitle(value: string): string {
  return sanitizeMusicText(value, MUSIC_MAX_TITLE_LENGTH);
}

export function sanitizeMusicArtist(value: string): string {
  return sanitizeMusicText(value, MUSIC_MAX_ARTIST_LENGTH);
}

export function sanitizePlaylistTitle(value: string): string {
  return sanitizeMusicText(value, MUSIC_MAX_PLAYLIST_TITLE_LENGTH);
}

export function sanitizeReportDetails(value: string): string {
  return sanitizeMusicText(value, MUSIC_MAX_REPORT_DETAILS_LENGTH);
}

export function validateAudioFile(
  file: Pick<File, 'name' | 'type' | 'size'>
): { ok: true; contentType: string; ext: string } | { ok: false; error: string } {
  const rawMime = (file.type || '').toLowerCase().split(';')[0].trim();
  const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';

  let resolvedMime = rawMime;
  if (!resolvedMime) {
    if (ext === 'mp3') resolvedMime = 'audio/mpeg';
    else if (ext === 'm4a') resolvedMime = 'audio/mp4';
    else if (ext === 'aac') resolvedMime = 'audio/aac';
    else if (ext === 'wav') resolvedMime = 'audio/wav';
    else if (ext === 'ogg' || ext === 'oga') resolvedMime = 'audio/ogg';
    else if (ext === 'webm') resolvedMime = 'audio/webm';
  }

  const allowed = (MUSIC_ALLOWED_AUDIO_TYPES as readonly string[]).includes(resolvedMime);
  if (!allowed) {
    return {
      ok: false,
      error: 'Unsupported audio format. Choose MP3, M4A, AAC, WAV, OGG, or WebM audio.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'Selected audio file is empty.' };
  }
  if (file.size > MUSIC_MAX_AUDIO_BYTES) {
    return { ok: false, error: 'Audio file exceeds the 25 MB limit.' };
  }

  const safeExt =
    ext && /^[a-z0-9]{2,5}$/.test(ext)
      ? ext
      : resolvedMime.includes('mpeg')
        ? 'mp3'
        : resolvedMime.includes('wav')
          ? 'wav'
          : resolvedMime.includes('ogg')
            ? 'ogg'
            : resolvedMime.includes('webm')
              ? 'webm'
              : 'm4a';

  return {
    ok: true,
    contentType: resolvedMime === 'audio/mp3' ? 'audio/mpeg' : resolvedMime,
    ext: safeExt,
  };
}

export function clampAudioDuration(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.min(MUSIC_MAX_DURATION_SEC, Math.max(0.5, Number(seconds.toFixed(2))));
}

export function clampAudioTrimRange(
  startSec: number,
  endSec: number,
  totalDurationSec: number
): { startSec: number; endSec: number } {
  const safeTotal = Math.max(MUSIC_MIN_TRIM_DURATION_SEC, Number.isFinite(totalDurationSec) ? totalDurationSec : 1);
  let start = Number.isFinite(startSec) ? Math.max(0, startSec) : 0;
  let end = Number.isFinite(endSec) ? Math.min(safeTotal, endSec) : safeTotal;
  if (end - start < MUSIC_MIN_TRIM_DURATION_SEC) {
    if (start + MUSIC_MIN_TRIM_DURATION_SEC <= safeTotal) {
      end = start + MUSIC_MIN_TRIM_DURATION_SEC;
    } else {
      start = Math.max(0, safeTotal - MUSIC_MIN_TRIM_DURATION_SEC);
      end = safeTotal;
    }
  }
  return {
    startSec: Number(start.toFixed(2)),
    endSec: Number(end.toFixed(2)),
  };
}

export function clampVolume(vol: number): number {
  if (!Number.isFinite(vol)) return 1;
  return Math.min(1, Math.max(0, Number(vol.toFixed(2))));
}

export function formatAudioTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function computeWaveformPeaks(channelData: ArrayLike<number>, barCount = 64): number[] {
  const count = Math.max(8, Math.min(256, Math.floor(barCount)));
  const len = channelData.length;
  if (len === 0) return Array(count).fill(0.12);

  const blockSize = Math.max(1, Math.floor(len / count));
  const raw: number[] = [];
  let maxPeak = 0;

  for (let i = 0; i < count; i++) {
    const start = i * blockSize;
    const end = Math.min(len, start + blockSize);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(channelData[j] || 0);
      if (abs > peak) peak = abs;
    }
    raw.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  if (maxPeak <= 0.0001) return Array(count).fill(0.12);
  return raw.map((v) => Number(Math.max(0.08, Math.min(1, v / maxPeak)).toFixed(3)));
}

export function evaluateMusicUsageRights(params: {
  item: Pick<
    MusicSelectionItem,
    'status' | 'sourceKind' | 'verifiedLicense' | 'allowedInReels' | 'allowedInLongVideos' | 'ownerId'
  >;
  target: 'reel' | 'video';
  userId?: string | null;
}): { allowed: boolean; reason?: string } {
  const { item, target, userId } = params;
  if (item.status !== 'active') {
    return { allowed: false, reason: 'This audio track is unavailable or has been taken down.' };
  }
  if (item.sourceKind === 'licensed' && !item.verifiedLicense) {
    return { allowed: false, reason: 'This track does not have a verified license for creator use.' };
  }
  if (item.sourceKind === 'user_upload' && item.ownerId && userId && item.ownerId !== userId) {
    return { allowed: false, reason: 'Only the owner or permitted users can attach this uploaded audio.' };
  }
  if (target === 'reel' && !item.allowedInReels) {
    return { allowed: false, reason: 'This track’s license does not permit use in Reels.' };
  }
  if (target === 'video' && !item.allowedInLongVideos) {
    return { allowed: false, reason: 'This track’s license does not permit use in Long Videos.' };
  }
  return { allowed: true };
}

export function mapLicensedTrackToSelection(track: MusicTrack): MusicSelectionItem {
  return {
    id: track.id,
    sourceKind: 'licensed',
    title: track.title,
    artist: track.artist,
    audioUrl: track.audioUrl,
    coverUrl: track.coverUrl,
    durationSeconds: track.durationSeconds,
    language: track.language,
    waveformPeaks: track.waveformPeaks,
    licenseId: track.licenseId,
    licenseType: track.licenseType,
    providerName: track.providerName,
    allowedInReels: track.allowedInReels,
    allowedInLongVideos: track.allowedInLongVideos,
    attributionRequired: track.attributionRequired,
    attributionText: track.attributionText,
    verifiedLicense: track.verifiedLicense,
    status: track.status,
  };
}

export function mapUserUploadToSelection(upload: UserMusicUpload): MusicSelectionItem {
  return {
    id: upload.id,
    sourceKind: 'user_upload',
    title: upload.title,
    artist: upload.artist,
    audioUrl: upload.audioUrl,
    durationSeconds: upload.durationSeconds,
    language: upload.category,
    waveformPeaks: upload.waveformPeaks,
    licenseType: 'user_owned',
    providerName: 'User Upload',
    allowedInReels: upload.allowedInReels,
    allowedInLongVideos: upload.allowedInLongVideos,
    attributionRequired: false,
    verifiedLicense: upload.rightsConfirmed,
    status: upload.status,
    ownerId: upload.ownerId,
  };
}

/**
 * Pure PCM 16-bit WAV encoder (works in browser & Node unit tests).
 */
export function encodePcmSamplesToWavArrayBuffer(
  channels: ArrayLike<number>[],
  sampleRate: number
): ArrayBuffer {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const numSamples = channels[0]?.length || 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, Number(channels[ch]?.[i] || 0)));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}

export class MusicRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(
    scope: 'upload' | 'report' | 'playlist' | 'favorite',
    now = Date.now()
  ): { allowed: true } | { allowed: false; retryAfterMs: number; reason: string } {
    const config: Record<typeof scope, { max: number; windowMs: number; minMs: number; msg: string }> = {
      upload: {
        max: 10,
        windowMs: 60 * 60 * 1000,
        minMs: 3_000,
        msg: 'Please wait a moment before uploading another audio file.',
      },
      report: {
        max: 8,
        windowMs: 60 * 60 * 1000,
        minMs: 5_000,
        msg: 'Please wait before submitting another copyright report.',
      },
      playlist: {
        max: 20,
        windowMs: 60 * 1000,
        minMs: 400,
        msg: 'Slow down with playlist changes for a second.',
      },
      favorite: {
        max: 30,
        windowMs: 60 * 1000,
        minMs: 250,
        msg: 'Please wait a moment before toggling favorites again.',
      },
    };

    const cfg = config[scope];
    const prev = (this.buckets.get(scope) || []).filter((ts) => now - ts < cfg.windowMs);
    const last = prev[prev.length - 1];
    if (last !== undefined && now - last < cfg.minMs) {
      return { allowed: false, retryAfterMs: cfg.minMs - (now - last), reason: cfg.msg };
    }
    if (prev.length >= cfg.max) {
      return { allowed: false, retryAfterMs: Math.max(500, cfg.windowMs - (now - prev[0])), reason: cfg.msg };
    }
    prev.push(now);
    this.buckets.set(scope, prev);
    return { allowed: true };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const defaultMusicRateLimiter = new MusicRateLimiter();
