import crypto from 'crypto';
import net from 'net';
import { getMediaBucket } from './storageService';
import { serverConfig } from './config';
import {
  DurationValidationResult,
  parseVideoContainerDurationSeconds,
  validateVideoDuration,
  VideoUploadTarget,
} from '../shared/videoDuration';

const HEADER_PROBE_BYTES = 512 * 1024; // 512 KB
const TAIL_PROBE_BYTES = 2 * 1024 * 1024; // 2 MB (catches MP4 files where moov is at the end)
const REMOTE_FETCH_TIMEOUT_MS = 8000;

export interface VerifiedDurationPayload {
  uid: string;
  target: VideoUploadTarget;
  sourceRef: string;
  durationSeconds: number;
  container: 'mp4' | 'webm';
  exp: number;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipKind = net.isIP(lower);
  if (ipKind === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  } else if (ipKind === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

export function isSafeRemoteVideoUrl(rawUrl: string): { ok: boolean; error?: string; parsed?: URL } {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    return { ok: false, error: 'Invalid video URL.' };
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only HTTPS video URLs are allowed.' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: 'Video URLs with embedded credentials are not allowed.' };
    }
    if (isBlockedPrivateHost(parsed.hostname)) {
      return { ok: false, error: 'Private or loopback video URLs are blocked.' };
    }
    return { ok: true, parsed };
  } catch {
    return { ok: false, error: 'Malformed video URL.' };
  }
}

export function signDurationVerificationToken(payload: VerifiedDurationPayload): string | null {
  if (!serverConfig.playbackTokenSecret) return null;
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', serverConfig.playbackTokenSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyDurationVerificationToken(token: string): VerifiedDurationPayload | null {
  if (!token || typeof token !== 'string' || !serverConfig.playbackTokenSecret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', serverConfig.playbackTokenSecret)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as VerifiedDurationPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.target !== 'video' && parsed.target !== 'reel') return null;
    if (typeof parsed.durationSeconds !== 'number' || !Number.isFinite(parsed.durationSeconds)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseTrailingMp4MoovDuration(buf: Uint8Array): {
  durationSeconds: number | null;
  container: 'mp4' | 'unknown';
} {
  const target = Buffer.from('moov', 'ascii');
  const nodeBuf = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  let searchFrom = 4;
  let attempts = 0;

  while (searchFrom + 4 <= buf.length && attempts < 32) {
    const idx = nodeBuf.indexOf(target, searchFrom);
    if (idx < 4 || idx + 4 > buf.length) break;
    attempts += 1;
    const start = idx - 4;
    const candidateSize =
      ((buf[start] << 24) >>> 0) +
      ((buf[start + 1] << 16) >>> 0) +
      ((buf[start + 2] << 8) >>> 0) +
      (buf[start + 3] >>> 0);
    if (candidateSize >= 16 && start + candidateSize <= buf.length + 1024) {
      const parsed = parseVideoContainerDurationSeconds(buf.subarray(start));
      if (parsed.durationSeconds !== null) {
        return { durationSeconds: parsed.durationSeconds, container: 'mp4' };
      }
    }
    searchFrom = idx + 4;
  }

  return { durationSeconds: null, container: 'unknown' };
}

/**
 * Verifies real video duration strictly from uploaded Google Cloud Storage object bytes
 * (head 512 KB + tail 2 MB for MP4 files with trailing moov atoms).
 * NEVER trusts client-submitted duration numbers.
 */
export async function inspectGcsVideoDuration(
  objectPath: string,
  target: VideoUploadTarget
): Promise<DurationValidationResult & { container?: 'mp4' | 'webm' | 'unknown' }> {
  const bucket = getMediaBucket();
  const file = bucket.file(objectPath);
  const [meta] = await file.getMetadata();
  const totalSize = Number(meta.size || 0);
  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    return {
      ...validateVideoDuration(null, target),
      error: 'Uploaded video file is empty or unreadable.',
      container: 'unknown',
    };
  }

  // 1. Read header chunk
  const headEnd = Math.min(totalSize - 1, HEADER_PROBE_BYTES - 1);
  const [headBuf] = await file.download({ start: 0, end: headEnd });
  const headParsed = parseVideoContainerDurationSeconds(new Uint8Array(headBuf));
  if (headParsed.durationSeconds !== null) {
    return {
      ...validateVideoDuration(headParsed.durationSeconds, target),
      container: headParsed.container,
    };
  }

  // 2. If MP4/MOV had trailing `moov` atom after `mdat`, read tail slice
  if (totalSize > HEADER_PROBE_BYTES) {
    const tailStart = Math.max(0, totalSize - TAIL_PROBE_BYTES);
    const [tailBuf] = await file.download({ start: tailStart, end: totalSize - 1 });
    const tailBytes = new Uint8Array(tailBuf);
    const directTail = parseVideoContainerDurationSeconds(tailBytes);
    if (directTail.durationSeconds !== null) {
      return {
        ...validateVideoDuration(directTail.durationSeconds, target),
        container: directTail.container,
      };
    }
    const moovParsed = parseTrailingMp4MoovDuration(tailBytes);
    if (moovParsed.durationSeconds !== null) {
      return {
        ...validateVideoDuration(moovParsed.durationSeconds, target),
        container: moovParsed.container,
      };
    }
  }

  return {
    ...validateVideoDuration(null, target),
    error: 'Could not verify actual video duration from file metadata. The file may be corrupted or unsupported.',
    container: headParsed.container,
  };
}

/**
 * Verifies real video duration from a safe external HTTPS stream URL using bounded byte-range requests.
 * Blocks private IPs, HTTP downgrades, credentials, and redirects.
 */
export async function inspectRemoteVideoDuration(
  rawUrl: string,
  target: VideoUploadTarget
): Promise<DurationValidationResult & { container?: 'mp4' | 'webm' | 'unknown' }> {
  const urlCheck = isSafeRemoteVideoUrl(rawUrl);
  if (!urlCheck.ok || !urlCheck.parsed) {
    return {
      ...validateVideoDuration(null, target),
      error: urlCheck.error || 'Invalid video URL.',
      container: 'unknown',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS);

  try {
    const headRes = await fetch(urlCheck.parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: { Range: `bytes=0-${HEADER_PROBE_BYTES - 1}` },
      signal: controller.signal,
    });
    if (headRes.status >= 300 && headRes.status < 400) {
      return {
        ...validateVideoDuration(null, target),
        error: 'Redirects are not allowed during video duration verification.',
        container: 'unknown',
      };
    }
    if (!headRes.ok && headRes.status !== 206) {
      return {
        ...validateVideoDuration(null, target),
        error: `Unable to inspect video URL metadata (HTTP ${headRes.status}).`,
        container: 'unknown',
      };
    }

    const headBuf = await headRes.arrayBuffer();
    const headBytes = new Uint8Array(headBuf.slice(0, HEADER_PROBE_BYTES));
    const headParsed = parseVideoContainerDurationSeconds(headBytes);
    if (headParsed.durationSeconds !== null) {
      return {
        ...validateVideoDuration(headParsed.durationSeconds, target),
        container: headParsed.container,
      };
    }

    // Check Content-Range total size to probe tail for trailing moov atom
    const contentRange = headRes.headers.get('content-range') || '';
    const match = /\/(\d+)$/.exec(contentRange);
    const totalSize = match ? Number(match[1]) : 0;
    if (totalSize > HEADER_PROBE_BYTES && headParsed.container === 'mp4') {
      const tailStart = Math.max(0, totalSize - TAIL_PROBE_BYTES);
      const tailRes = await fetch(urlCheck.parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: { Range: `bytes=${tailStart}-${totalSize - 1}` },
        signal: controller.signal,
      });
      if (tailRes.ok || tailRes.status === 206) {
        const tailBytes = new Uint8Array((await tailRes.arrayBuffer()).slice(0, TAIL_PROBE_BYTES));
        const directTail = parseVideoContainerDurationSeconds(tailBytes);
        if (directTail.durationSeconds !== null) {
          return {
            ...validateVideoDuration(directTail.durationSeconds, target),
            container: directTail.container,
          };
        }
        const tailParsed = parseTrailingMp4MoovDuration(tailBytes);
        if (tailParsed.durationSeconds !== null) {
          return {
            ...validateVideoDuration(tailParsed.durationSeconds, target),
            container: tailParsed.container,
          };
        }
      }
    }

    return {
      ...validateVideoDuration(null, target),
      error: 'Could not verify actual video duration from remote URL metadata.',
      container: headParsed.container,
    };
  } catch {
    return {
      ...validateVideoDuration(null, target),
      error: 'Timed out or failed while verifying video URL duration metadata.',
      container: 'unknown',
    };
  } finally {
    clearTimeout(timeout);
  }
}
