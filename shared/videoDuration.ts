export type VideoUploadTarget = 'video' | 'reel';

export const MAX_LONG_VIDEO_DURATION_SECONDS = 300; // 5 minutes
export const MAX_REEL_DURATION_SECONDS = 30; // 30 seconds
export const DURATION_EPSILON_SECONDS = 0.05; // tiny container tick rounding only

export interface DurationValidationResult {
  valid: boolean;
  code?: 'INVALID_METADATA' | 'DURATION_EXCEEDED';
  error?: string;
  durationSeconds?: number;
  maxSeconds: number;
  target: VideoUploadTarget;
}

export function getMaxDurationSeconds(target: VideoUploadTarget): number {
  return target === 'reel' ? MAX_REEL_DURATION_SECONDS : MAX_LONG_VIDEO_DURATION_SECONDS;
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function validateVideoDuration(
  rawDuration: unknown,
  target: VideoUploadTarget
): DurationValidationResult {
  const maxSeconds = getMaxDurationSeconds(target);
  const label = target === 'reel' ? 'Reels / Shorts' : 'Long videos';

  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    return {
      valid: false,
      code: 'INVALID_METADATA',
      error:
        'Video duration metadata is missing, corrupted, or invalid. Please select a valid MP4, MOV, or WebM video.',
      maxSeconds,
      target,
    };
  }

  // Guard against absurd/corrupted uint64 overflow values
  if (rawDuration > 86400 * 7) {
    return {
      valid: false,
      code: 'INVALID_METADATA',
      error: 'Video duration metadata appears corrupted or unverifiable.',
      maxSeconds,
      target,
    };
  }

  if (rawDuration > maxSeconds + DURATION_EPSILON_SECONDS) {
    const actualRounded = Number(rawDuration.toFixed(1));
    return {
      valid: false,
      code: 'DURATION_EXCEEDED',
      error:
        target === 'reel'
          ? `${label} must be ${maxSeconds} seconds or shorter. This video is ${actualRounded}s (${formatDurationCompact(actualRounded)}).`
          : `${label} must be 5 minutes (${maxSeconds} seconds) or shorter. This video is ${formatDurationCompact(actualRounded)} (${actualRounded}s).`,
      durationSeconds: rawDuration,
      maxSeconds,
      target,
    };
  }

  return {
    valid: true,
    durationSeconds: Number(rawDuration.toFixed(3)),
    maxSeconds,
    target,
  };
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) >>> 0) +
    ((buf[offset + 1] << 16) >>> 0) +
    ((buf[offset + 2] << 8) >>> 0) +
    (buf[offset + 3] >>> 0)
  );
}

function readUint64BE(buf: Uint8Array, offset: number): number {
  const high = readUint32BE(buf, offset);
  const low = readUint32BE(buf, offset + 4);
  return high * 0x100000000 + low;
}

function readAscii4(buf: Uint8Array, offset: number): string {
  return String.fromCharCode(
    buf[offset],
    buf[offset + 1],
    buf[offset + 2],
    buf[offset + 3]
  );
}

function parseMvhdDuration(buf: Uint8Array, start: number, end: number): number | null {
  if (start + 20 > end) return null;
  const version = buf[start];
  if (version === 0) {
    if (start + 20 > end) return null;
    const timescale = readUint32BE(buf, start + 12);
    const duration = readUint32BE(buf, start + 16);
    if (!timescale || duration === 0xffffffff) return null;
    return duration / timescale;
  }
  if (version === 1) {
    if (start + 32 > end) return null;
    const timescale = readUint32BE(buf, start + 20);
    const duration = readUint64BE(buf, start + 24);
    if (!timescale || !Number.isFinite(duration)) return null;
    return duration / timescale;
  }
  return null;
}

function parseMp4Boxes(
  buf: Uint8Array,
  start: number,
  end: number,
  depth = 0
): { mvhdDuration: number | null; sawMoov: boolean } {
  let pos = start;
  let sawMoov = false;
  let mvhdDuration: number | null = null;
  const MAX_DEPTH = 4;
  let iterations = 0;

  while (pos + 8 <= end && iterations < 512) {
    iterations += 1;
    let size = readUint32BE(buf, pos);
    const type = readAscii4(buf, pos + 4);
    let headerSize = 8;

    if (size === 1) {
      if (pos + 16 > end) break;
      size = readUint64BE(buf, pos + 8);
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }

    if (size < headerSize || !Number.isFinite(size)) break;
    const boxEnd = Math.min(end, pos + size);
    const payloadStart = pos + headerSize;

    if (type === 'moov') {
      sawMoov = true;
      if (depth < MAX_DEPTH) {
        const inner = parseMp4Boxes(buf, payloadStart, boxEnd, depth + 1);
        if (inner.mvhdDuration !== null) return { mvhdDuration: inner.mvhdDuration, sawMoov: true };
      }
    } else if (type === 'mvhd') {
      const dur = parseMvhdDuration(buf, payloadStart, boxEnd);
      if (dur !== null && Number.isFinite(dur) && dur > 0) {
        mvhdDuration = dur;
        return { mvhdDuration, sawMoov: true };
      }
    } else if (type === 'trak' || type === 'mdia') {
      // Only descend if needed (fallback when mvhd wasn't found yet)
      if (depth < MAX_DEPTH && boxEnd - payloadStart > 8) {
        const inner = parseMp4Boxes(buf, payloadStart, boxEnd, depth + 1);
        if (inner.mvhdDuration !== null) return { mvhdDuration: inner.mvhdDuration, sawMoov };
      }
    }

    if (boxEnd <= pos) break;
    pos = boxEnd;
  }

  return { mvhdDuration, sawMoov };
}

export function isMp4OrMovBuffer(buf: Uint8Array): boolean {
  if (buf.length < 12) return false;
  const type = readAscii4(buf, 4);
  return type === 'ftyp' || type === 'moov' || type === 'wide' || type === 'free' || type === 'mdat';
}

export function parseMp4DurationSeconds(buf: Uint8Array): number | null {
  if (buf.length < 16) return null;
  const result = parseMp4Boxes(buf, 0, buf.length, 0);
  if (result.mvhdDuration !== null && Number.isFinite(result.mvhdDuration) && result.mvhdDuration > 0) {
    return result.mvhdDuration;
  }
  return null;
}

function readEbmlVint(
  buf: Uint8Array,
  offset: number,
  end: number,
  maskLeadingBit: boolean
): { value: number; length: number } | null {
  if (offset >= end) return null;
  const first = buf[offset];
  if (first === 0) return null;

  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > end) return null;

  let value = maskLeadingBit ? first & (mask - 1) : first;
  for (let i = 1; i < length; i += 1) {
    value = value * 256 + buf[offset + i];
  }
  return { value, length };
}

export function isWebmBuffer(buf: Uint8Array): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  );
}

export function parseWebmDurationSeconds(buf: Uint8Array): number | null {
  if (!isWebmBuffer(buf)) return null;
  const end = buf.length;
  let pos = 0;
  let timecodeScale = 1_000_000; // default 1ms in nanoseconds
  let rawDuration: number | null = null;
  let steps = 0;

  // Walk top-level elements to find Segment (0x18538067)
  while (pos < end && steps < 64) {
    steps += 1;
    const id = readEbmlVint(buf, pos, end, false);
    if (!id) break;
    const sz = readEbmlVint(buf, pos + id.length, end, true);
    if (!sz) break;
    const dataStart = pos + id.length + sz.length;
    const dataEnd = sz.value > 0 ? Math.min(end, dataStart + sz.value) : end;

    if (id.value === 0x18538067) {
      // Inside Segment: look for Info (0x1549A966)
      let sPos = dataStart;
      let sSteps = 0;
      while (sPos < dataEnd && sSteps < 128) {
        sSteps += 1;
        const sId = readEbmlVint(buf, sPos, dataEnd, false);
        if (!sId) break;
        const sSz = readEbmlVint(buf, sPos + sId.length, dataEnd, true);
        if (!sSz) break;
        const sStart = sPos + sId.length + sSz.length;
        const sEnd = Math.min(dataEnd, sStart + sSz.value);

        if (sId.value === 0x1549a966) {
          // Inside Info: parse TimecodeScale (0x2AD7B1) & Duration (0x4489)
          let iPos = sStart;
          let iSteps = 0;
          while (iPos < sEnd && iSteps < 128) {
            iSteps += 1;
            const iId = readEbmlVint(buf, iPos, sEnd, false);
            if (!iId) break;
            const iSz = readEbmlVint(buf, iPos + iId.length, sEnd, true);
            if (!iSz) break;
            const iStart = iPos + iId.length + iSz.length;
            const iEnd = Math.min(sEnd, iStart + iSz.value);

            if (iId.value === 0x2ad7b1 && iEnd - iStart > 0 && iEnd - iStart <= 8) {
              let val = 0;
              for (let b = iStart; b < iEnd; b += 1) {
                val = val * 256 + buf[b];
              }
              if (val > 0) timecodeScale = val;
            } else if (iId.value === 0x4489) {
              const view = new DataView(buf.buffer, buf.byteOffset + iStart, iEnd - iStart);
              if (iEnd - iStart === 4) {
                rawDuration = view.getFloat32(0, false);
              } else if (iEnd - iStart === 8) {
                rawDuration = view.getFloat64(0, false);
              }
            }

            if (iEnd <= iPos) break;
            iPos = iEnd;
          }
          break;
        }

        if (sEnd <= sPos) break;
        sPos = sEnd;
      }
      break;
    }

    if (dataEnd <= pos) break;
    pos = dataEnd;
  }

  if (rawDuration !== null && Number.isFinite(rawDuration) && rawDuration > 0 && timecodeScale > 0) {
    return (rawDuration * timecodeScale) / 1_000_000_000;
  }
  return null;
}

export function parseVideoContainerDurationSeconds(buf: Uint8Array): {
  durationSeconds: number | null;
  container: 'mp4' | 'webm' | 'unknown';
} {
  if (isWebmBuffer(buf)) {
    return { durationSeconds: parseWebmDurationSeconds(buf), container: 'webm' };
  }
  if (isMp4OrMovBuffer(buf)) {
    return { durationSeconds: parseMp4DurationSeconds(buf), container: 'mp4' };
  }
  // Also allow scanning for a moov box in tail-slice buffers
  const tailAttempt = parseMp4DurationSeconds(buf);
  if (tailAttempt !== null) {
    return { durationSeconds: tailAttempt, container: 'mp4' };
  }
  return { durationSeconds: null, container: 'unknown' };
}
