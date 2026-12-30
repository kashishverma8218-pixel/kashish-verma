import assert from 'node:assert/strict';
import {
  formatDurationCompact,
  MAX_LONG_VIDEO_DURATION_SECONDS,
  MAX_REEL_DURATION_SECONDS,
  parseVideoContainerDurationSeconds,
  validateVideoDuration,
} from './videoDuration';
import { isSafeRemoteVideoUrl } from '../server/videoDurationValidator';

function makeMp4BufferWithMvhdV0(durationSeconds: number, timescale = 1000, trailingMoov = false): Uint8Array {
  const ftyp = Buffer.alloc(16);
  ftyp.writeUInt32BE(16, 0);
  ftyp.write('ftyp', 4, 'ascii');
  ftyp.write('isom', 8, 'ascii');

  // mvhd v0 payload: 1 byte version + 3 bytes flags + 4 creation + 4 mod + 4 timescale + 4 duration = 20 bytes
  // plus standard matrix/footer to make it 108 bytes total box
  const mvhdSize = 8 + 100;
  const mvhd = Buffer.alloc(mvhdSize);
  mvhd.writeUInt32BE(mvhdSize, 0);
  mvhd.write('mvhd', 4, 'ascii');
  mvhd[8] = 0; // version 0
  mvhd.writeUInt32BE(timescale, 8 + 12);
  mvhd.writeUInt32BE(Math.round(durationSeconds * timescale), 8 + 16);

  const moov = Buffer.alloc(8 + mvhd.length);
  moov.writeUInt32BE(moov.length, 0);
  moov.write('moov', 4, 'ascii');
  mvhd.copy(moov, 8);

  if (!trailingMoov) {
    return new Uint8Array(Buffer.concat([ftyp, moov]));
  }

  const mdat = Buffer.alloc(32);
  mdat.writeUInt32BE(32, 0);
  mdat.write('mdat', 4, 'ascii');
  return new Uint8Array(Buffer.concat([ftyp, mdat, moov]));
}

function makeMp4BufferWithMvhdV1(durationSeconds: number, timescale = 1000): Uint8Array {
  const ftyp = Buffer.alloc(16);
  ftyp.writeUInt32BE(16, 0);
  ftyp.write('ftyp', 4, 'ascii');
  ftyp.write('isom', 8, 'ascii');

  const mvhdSize = 8 + 112;
  const mvhd = Buffer.alloc(mvhdSize);
  mvhd.writeUInt32BE(mvhdSize, 0);
  mvhd.write('mvhd', 4, 'ascii');
  mvhd[8] = 1; // version 1 (64-bit duration)
  mvhd.writeUInt32BE(timescale, 8 + 20);
  const ticks = BigInt(Math.round(durationSeconds * timescale));
  mvhd.writeBigUInt64BE(ticks, 8 + 24);

  const moov = Buffer.alloc(8 + mvhd.length);
  moov.writeUInt32BE(moov.length, 0);
  moov.write('moov', 4, 'ascii');
  mvhd.copy(moov, 8);

  return new Uint8Array(Buffer.concat([ftyp, moov]));
}

function makeWebmBuffer(durationSeconds: number, timecodeScaleNs = 1_000_000): Uint8Array {
  // EBML header: 0x1A45DFA3, size 0x81 (1 byte), payload 0x00
  const ebml = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x81, 0x00]);

  // TimecodeScale element: 0x2AD7B1, size 4 (0x84)
  const scaleEl = Buffer.alloc(8);
  scaleEl.set([0x2a, 0xd7, 0xb1, 0x84], 0);
  scaleEl.writeUInt32BE(timecodeScaleNs, 4);

  // Duration element: 0x4489, size 8 (0x88), float64 in TimecodeScale ticks
  const durTicks = (durationSeconds * 1_000_000_000) / timecodeScaleNs;
  const durEl = Buffer.alloc(11);
  durEl.set([0x44, 0x89, 0x88], 0);
  durEl.writeDoubleBE(durTicks, 3);

  const infoPayload = Buffer.concat([scaleEl, durEl]);
  const infoEl = Buffer.concat([
    Buffer.from([0x15, 0x49, 0xa9, 0x66, 0x80 | infoPayload.length]),
    infoPayload,
  ]);

  const segEl = Buffer.concat([
    Buffer.from([0x18, 0x53, 0x80, 0x67, 0x80 | infoEl.length]),
    infoEl,
  ]);

  return new Uint8Array(Buffer.concat([ebml, segEl]));
}

// 1. Constants check
assert.equal(MAX_LONG_VIDEO_DURATION_SECONDS, 300);
assert.equal(MAX_REEL_DURATION_SECONDS, 30);
assert.equal(formatDurationCompact(30), '0:30');
assert.equal(formatDurationCompact(300), '5:00');
assert.equal(formatDurationCompact(301), '5:01');

// 2. Required Duration Matrix
assert.equal(validateVideoDuration(30, 'video').valid, true, 'Long video 30s must PASS');
assert.equal(validateVideoDuration(300, 'video').valid, true, 'Long video 5m (300s) must PASS');
{
  const res = validateVideoDuration(301, 'video');
  assert.equal(res.valid, false, 'Long video 5m1s (301s) must REJECT');
  assert.equal(res.code, 'DURATION_EXCEEDED');
}

assert.equal(validateVideoDuration(30, 'reel').valid, true, 'Reel 30s must PASS');
{
  const res = validateVideoDuration(31, 'reel');
  assert.equal(res.valid, false, 'Reel 31s must REJECT');
  assert.equal(res.code, 'DURATION_EXCEEDED');
}

// 3. Missing / Invalid / Corrupted metadata MUST REJECT
for (const bad of [undefined, null, '', '30', NaN, Infinity, -Infinity, 0, -5, 9999999]) {
  assert.equal(validateVideoDuration(bad, 'video').valid, false, `Invalid long duration ${String(bad)} must REJECT`);
  assert.equal(validateVideoDuration(bad, 'reel').valid, false, `Invalid reel duration ${String(bad)} must REJECT`);
}

// 4. Real binary MP4 parsing (mvhd v0, v1, trailing moov)
{
  const mp4_30 = parseVideoContainerDurationSeconds(makeMp4BufferWithMvhdV0(30));
  assert.equal(mp4_30.container, 'mp4');
  assert.equal(mp4_30.durationSeconds, 30);
  assert.equal(validateVideoDuration(mp4_30.durationSeconds, 'reel').valid, true);

  const mp4_300_trailing = parseVideoContainerDurationSeconds(makeMp4BufferWithMvhdV0(300, 1000, true));
  assert.equal(mp4_300_trailing.durationSeconds, 300);
  assert.equal(validateVideoDuration(mp4_300_trailing.durationSeconds, 'video').valid, true);

  const mp4_301_v1 = parseVideoContainerDurationSeconds(makeMp4BufferWithMvhdV1(301));
  assert.equal(mp4_301_v1.durationSeconds, 301);
  assert.equal(validateVideoDuration(mp4_301_v1.durationSeconds, 'video').valid, false);
}

// 5. Real binary WebM EBML parsing
{
  const webm_30 = parseVideoContainerDurationSeconds(makeWebmBuffer(30));
  assert.equal(webm_30.container, 'webm');
  assert.ok(webm_30.durationSeconds !== null && Math.abs(webm_30.durationSeconds - 30) < 0.01);
  assert.equal(validateVideoDuration(webm_30.durationSeconds, 'reel').valid, true);

  const webm_31 = parseVideoContainerDurationSeconds(makeWebmBuffer(31));
  assert.equal(validateVideoDuration(webm_31.durationSeconds, 'reel').valid, false);
}

// 6. Client-side API bypass simulation (spoofed clientDuration: 10 on real 35s MP4 buffer -> REJECT!)
{
  const spoofedClientDuration = 10;
  const realFileBytes = makeMp4BufferWithMvhdV0(35);
  assert.equal(validateVideoDuration(spoofedClientDuration, 'reel').valid, true);
  const serverParsed = parseVideoContainerDurationSeconds(realFileBytes);
  const serverCheck = validateVideoDuration(serverParsed.durationSeconds, 'reel');
  assert.equal(serverCheck.valid, false, 'Server must reject real 35s reel even if client claims 10s');
  assert.equal(serverCheck.code, 'DURATION_EXCEEDED');
}

// 7. Corrupted binary container -> REJECT
{
  const garbage = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x00, 0x11, 0x22, 0x33]);
  const parsed = parseVideoContainerDurationSeconds(garbage);
  assert.equal(parsed.durationSeconds, null);
  assert.equal(validateVideoDuration(parsed.durationSeconds, 'video').valid, false);
}

// 8. Remote URL safety guard
assert.equal(isSafeRemoteVideoUrl('https://cdn.example.com/video.mp4').ok, true);
assert.equal(isSafeRemoteVideoUrl('http://cdn.example.com/video.mp4').ok, false);
assert.equal(isSafeRemoteVideoUrl('https://localhost/video.mp4').ok, false);
assert.equal(isSafeRemoteVideoUrl('https://127.0.0.1/video.mp4').ok, false);
assert.equal(isSafeRemoteVideoUrl('https://169.254.169.254/latest/meta-data').ok, false);
assert.equal(isSafeRemoteVideoUrl('https://10.0.0.5/internal.mp4').ok, false);
assert.equal(isSafeRemoteVideoUrl('https://user:pass@cdn.example.com/v.mp4').ok, false);

console.log('videoDuration.test.ts: ALL assertions passed');
