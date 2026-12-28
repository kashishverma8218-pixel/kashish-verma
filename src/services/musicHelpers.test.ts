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
} from './musicHelpers';
import { MUSIC_MAX_AUDIO_BYTES } from '../types/music';

function runMusicHelperTests() {
  // 1. ID & URL safety
  assert.equal(isValidMusicId('aud_123_abc-def'), true);
  assert.equal(isValidMusicId('../etc/passwd'), false);
  assert.equal(isValidMusicId(''), false);

  assert.equal(isSafeAudioUrl('https://cdn.example.com/audio.mp3'), true);
  assert.equal(isSafeAudioUrl('http://insecure.example.com/audio.mp3'), false);
  assert.equal(isSafeAudioUrl('javascript:alert(1)'), false);

  // 2. Ownership path enforcement
  assert.equal(isOwnedMusicStoragePath('musicUploads/user123/aud_1/audio.mp3', 'user123'), true);
  assert.equal(isOwnedMusicStoragePath('musicUploads/otherUser/aud_1/audio.mp3', 'user123'), false);
  assert.equal(isOwnedMusicStoragePath('musicUploads/user123/../other/audio.mp3', 'user123'), false);
  assert.equal(isOwnedMusicStoragePath('videos/user123/aud_1/audio.mp3', 'user123'), false);

  // 3. File validation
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

  // 7. Usage rights & copyright enforcement
  assert.equal(
    evaluateMusicUsageRights({
      item: {
        status: 'active',
        sourceKind: 'licensed',
        verifiedLicense: true,
        allowedInReels: true,
        allowedInLongVideos: false,
      },
      target: 'reel',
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
        allowedInLongVideos: false,
      },
      target: 'video',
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
      },
      target: 'reel',
      userId: 'user_b',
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
