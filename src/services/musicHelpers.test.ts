import assert from 'node:assert/strict';
import {
  clampAudioDuration,
  clampAudioTrimRange,
  clampVolume,
  computeWaveformPeaks,
  encodePcmSamplesToWavArrayBuffer,
  evaluateMusicUsageRights,
  formatAudioTime,
  isOwnedMusicStoragePath,
  isSafeAudioUrl,
  isValidMusicId,
  MusicRateLimiter,
  validateAudioFile,
  validateAudioSignature,
} from './musicHelpers';
import { MUSIC_MAX_AUDIO_BYTES } from '../types/music';
import { isBlockedInternalHostname, isSafePublicHttpsUrl } from '../../server/musicRoutes';

function asciiBytes(str: string): Uint8Array {
  return new Uint8Array(Array.from(str, (c) => c.charCodeAt(0)));
}

function runMusicHelperTests() {
  // 1. ID & URL safety (including SSRF / credential / control char checks)
  assert.equal(isValidMusicId('aud_123_abc-def'), true);
  assert.equal(isValidMusicId('../etc/passwd'), false);
  assert.equal(isValidMusicId(''), false);

  assert.equal(isSafeAudioUrl('https://cdn.example.com/audio.mp3'), true);
  assert.equal(isSafeAudioUrl('http://insecure.example.com/audio.mp3'), false);
  assert.equal(isSafeAudioUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAudioUrl('https://user:pass@cdn.example.com/audio.mp3'), false);
  assert.equal(isSafeAudioUrl('https://localhost/audio.mp3'), false);
  assert.equal(isSafeAudioUrl('https://127.0.0.1/audio.mp3'), false);
  assert.equal(isSafeAudioUrl('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafeAudioUrl('https://metadata.google.internal/computeMetadata/v1/'), false);
  assert.equal(isSafeAudioUrl('https://10.0.0.1/internal.mp3'), false);
  assert.equal(isSafeAudioUrl('https://192.168.1.5/internal.mp3'), false);
  assert.equal(isSafeAudioUrl('https://[::1]/audio.mp3'), false);
  assert.equal(isSafeAudioUrl('https://[::ffff:127.0.0.1]/audio.mp3'), false);
  assert.equal(isSafeAudioUrl('https://cdn.example.com/audio\r\n.mp3'), false);

  // Server-side SSRF URL policy parity
  assert.equal(isBlockedInternalHostname('localhost'), true);
  assert.equal(isBlockedInternalHostname('metadata.google.internal'), true);
  assert.equal(isBlockedInternalHostname('100.64.0.1'), true);
  assert.equal(isBlockedInternalHostname('172.16.5.4'), true);
  assert.equal(isBlockedInternalHostname('service.internal'), true);
  assert.equal(isBlockedInternalHostname('printer.local'), true);
  assert.equal(isBlockedInternalHostname('fc00::1'), true);
  assert.equal(isBlockedInternalHostname('fe80::1'), true);
  assert.equal(isBlockedInternalHostname('api.licensed-music.example'), false);
  assert.equal(isSafePublicHttpsUrl('https://api.licensed-music.example/v1'), true);
  assert.equal(isSafePublicHttpsUrl('https://admin:secret@api.licensed-music.example/v1'), false);
  assert.equal(isSafePublicHttpsUrl('https://169.254.169.254/latest/meta-data'), false);

  // 2. Ownership path enforcement (strict 4 segments, no traversal, safe filename)
  assert.equal(isOwnedMusicStoragePath('musicUploads/user123/aud_1/audio.mp3', 'user123'), true);
  assert.equal(isOwnedMusicStoragePath('musicUploads/otherUser/aud_1/audio.mp3', 'user123'), false);
  assert.equal(isOwnedMusicStoragePath('musicUploads/user123/../other/audio.mp3', 'user123'), false);
  assert.equal(isOwnedMusicStoragePath('musicUploads/user123/aud_1/nested/audio.mp3', 'user123'), false);
  assert.equal(isOwnedMusicStoragePath('musicUploads/user123/aud_1/bad name!.mp3', 'user123'), false);
  assert.equal(isOwnedMusicStoragePath('musicUploads/user123/aud_1/audio\\evil.mp3', 'user123'), false);
  assert.equal(isOwnedMusicStoragePath('videos/user123/aud_1/audio.mp3', 'user123'), false);

  // 3. File validation (MIME, size, extension)
  const okMp3 = validateAudioFile({ name: 'beat.mp3', type: 'audio/mpeg', size: 1024 * 500 });
  assert.equal(okMp3.ok, true);
  if (okMp3.ok) {
    assert.equal(okMp3.contentType, 'audio/mpeg');
    assert.equal(okMp3.ext, 'mp3');
  }

  const okFallbackExt = validateAudioFile({ name: 'voice.m4a', type: '', size: 2048 });
  assert.equal(okFallbackExt.ok, true);
  if (okFallbackExt.ok) {
    assert.equal(okFallbackExt.contentType, 'audio/mp4');
  }

  assert.equal(validateAudioFile({ name: 'script.js', type: 'application/javascript', size: 100 }).ok, false);
  assert.equal(validateAudioFile({ name: 'empty.mp3', type: 'audio/mpeg', size: 0 }).ok, false);
  assert.equal(
    validateAudioFile({ name: 'huge.wav', type: 'audio/wav', size: MUSIC_MAX_AUDIO_BYTES + 1 }).ok,
    false
  );

  // 3b. Binary magic-byte signature validation (valid formats)
  assert.equal(validateAudioSignature(asciiBytes('ID3\x04\x00\x00\x00\x00'), 'audio/mpeg').ok, true);
  assert.equal(validateAudioSignature(new Uint8Array([0xff, 0xfb, 0x90, 0x64]), 'audio/mpeg').ok, true);
  assert.equal(validateAudioSignature(asciiBytes('RIFF\x24\x00\x00\x00WAVEfmt '), 'audio/wav').ok, true);
  assert.equal(validateAudioSignature(asciiBytes('OggS\x00\x02\x00\x00'), 'audio/ogg').ok, true);
  assert.equal(validateAudioSignature(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]), 'audio/webm').ok, true);
  assert.equal(validateAudioSignature(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]), 'audio/mp4').ok, true);
  assert.equal(validateAudioSignature(new Uint8Array([0xff, 0xf1, 0x50, 0x80]), 'audio/aac').ok, true);

  // 3c. Disguised non-audio payloads & mismatches MUST be rejected
  assert.equal(validateAudioSignature(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]), 'audio/mpeg').ok, false); // PE/EXE
  assert.equal(validateAudioSignature(new Uint8Array([0x7f, 0x45, 0x4c, 0x46]), 'audio/mpeg').ok, false); // ELF
  assert.equal(validateAudioSignature(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'audio/mp4').ok, false); // ZIP/APK
  assert.equal(validateAudioSignature(asciiBytes('%PDF-1.7'), 'audio/wav').ok, false); // PDF
  assert.equal(validateAudioSignature(asciiBytes('<!DOCTYPE html><html>'), 'audio/mpeg').ok, false); // HTML
  assert.equal(validateAudioSignature(asciiBytes('<script>alert(1)</script>'), 'audio/ogg').ok, false); // Script
  assert.equal(validateAudioSignature(asciiBytes('<svg xmlns="http://www.w3.org/2000/svg">'), 'audio/webm').ok, false); // SVG
  assert.equal(validateAudioSignature(asciiBytes('#!/bin/sh\necho hi'), 'audio/aac').ok, false); // Shebang
  assert.equal(validateAudioSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'audio/mpeg').ok, false); // PNG
  assert.equal(validateAudioSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'audio/mpeg').ok, false); // JPEG
  assert.equal(validateAudioSignature(new Uint8Array([0x01, 0x02]), 'audio/mpeg').ok, false); // Truncated
  assert.equal(validateAudioSignature(asciiBytes('OggS\x00\x02\x00\x00'), 'audio/wav').ok, false); // MIME mismatch

  // 4. Trim, duration, volume & formatting
  assert.equal(clampAudioDuration(9999), 600);
  assert.equal(clampAudioDuration(0), 0);
  assert.deepEqual(clampAudioTrimRange(-2, 40, 30), { startSec: 0, endSec: 30 });
  assert.deepEqual(clampAudioTrimRange(15, 15.2, 30), { startSec: 15, endSec: 16 });
  assert.deepEqual(clampAudioTrimRange(29.8, 30, 30), { startSec: 29, endSec: 30 });
  assert.equal(clampVolume(1.5), 1);
  assert.equal(clampVolume(-0.3), 0);
  assert.equal(formatAudioTime(125), '2:05');

  // 5. Waveform peaks normalization
  const samples = new Float32Array([0, 0.5, -1, 0.25, 0.1, 0.2, 0.8, 0.4]);
  const peaks = computeWaveformPeaks(samples, 8);
  assert.equal(peaks.length, 8);
  assert.equal(Math.max(...peaks), 1);
  assert.ok(peaks.every((p) => p >= 0.08 && p <= 1));

  // 6. Real PCM 16-bit WAV encoder header & payload check
  const wav = encodePcmSamplesToWavArrayBuffer([[0, 0.5, -0.5, 1]], 44100);
  const view = new DataView(wav);
  const ascii = (offset: number, len: number) =>
    String.fromCharCode(...new Uint8Array(wav, offset, len));
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint32(40, true), 8); // 4 samples * 2 bytes
  assert.equal(wav.byteLength, 52);

  // 7. Usage rights, license expiry, takedown, and cross-user isolation
  const now = 1_750_000_000_000;
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'licensed',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: false,
        licenseExpiresAt: now + 60_000,
      },
      target: 'reel',
      now,
    }).allowed,
    true
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'licensed',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: true,
        licenseExpiresAt: now - 1_000, // expired
      },
      target: 'reel',
      now,
    }).allowed,
    false
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'licensed',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: false,
      },
      target: 'video',
      now,
    }).allowed,
    false
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'licensed',
        verifiedLicense: false,
        allowedInReels: true,
        allowedInLongVideos: true,
      },
      target: 'reel',
      now,
    }).allowed,
    false
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'takedown',
        sourceKind: 'licensed',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: true,
      },
      target: 'reel',
      now,
    }).allowed,
    false
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'user_upload',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: true,
        ownerId: 'owner_a',
        visibility: 'private',
      },
      target: 'reel',
      userId: 'user_b',
      now,
    }).allowed,
    false
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'user_upload',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: true,
        ownerId: 'owner_a',
        visibility: 'private',
      },
      target: 'reel',
      userId: null, // unauthenticated must NOT access private upload
      now,
    }).allowed,
    false
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'user_upload',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: true,
        ownerId: 'owner_a',
        visibility: 'public_reuse',
      },
      target: 'reel',
      userId: 'user_b',
      now,
    }).allowed,
    true
  );
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'user_upload',
        verifiedLicense: false, // rights not confirmed
        allowedInReels: true,
        allowedInLongVideos: true,
        ownerId: 'owner_a',
        visibility: 'private',
      },
      target: 'reel',
      userId: 'owner_a',
      now,
    }).allowed,
    false
  );

  // 8. Rate limiter cooldowns
  const rl = new MusicRateLimiter();
  assert.equal(rl.check('upload', 1000).allowed, true);
  assert.equal(rl.check('upload', 2000).allowed, false);
  assert.equal(rl.check('upload', 5000).allowed, true);

  assert.equal(rl.check('report', 1000).allowed, true);
  assert.equal(rl.check('report', 3000).allowed, false);
  assert.equal(rl.check('report', 7000).allowed, true);

  console.log('musicHelpers.test.ts: ALL PASSED');
}

runMusicHelperTests();
