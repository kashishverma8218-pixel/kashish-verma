import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VIO_SOUND_CATALOG,
  clampSoundVolume,
  shouldPlayVioSound,
  VioSoundPreferences,
} from './vioSoundService';

const defaultPrefs: VioSoundPreferences = {
  notificationsEnabled: true,
  appOpeningEnabled: true,
  callSoundsEnabled: true,
  messageSoundEnabled: true,
  subscriberSoundEnabled: true,
  videoSoundEnabled: true,
  volume: 0.75,
};

// 1. Catalog completeness & real audio files exist on disk
assert.equal(VIO_SOUND_CATALOG.length, 8, 'Expected exactly 8 VIO audio assets');
for (const asset of VIO_SOUND_CATALOG) {
  for (const url of [asset.wavUrl, asset.mp3Url, asset.oggUrl]) {
    const filePath = path.join(process.cwd(), 'public', url.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(filePath), `Missing audio asset file: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1000, `Audio file too small / possibly corrupt: ${filePath} (${stat.size} bytes)`);
  }
}

// 2. Call-safety: notification & opening sounds MUST be blocked during active calls
assert.equal(shouldPlayVioSound({ id: 'new-message', prefs: defaultPrefs, isCallActive: true }), false);
assert.equal(shouldPlayVioSound({ id: 'new-subscriber', prefs: defaultPrefs, isCallActive: true }), false);
assert.equal(shouldPlayVioSound({ id: 'new-video', prefs: defaultPrefs, isCallActive: true }), false);
assert.equal(shouldPlayVioSound({ id: 'app-opening', prefs: defaultPrefs, isCallActive: true }), false);
assert.equal(shouldPlayVioSound({ id: 'signature-logo', prefs: defaultPrefs, isCallActive: true }), false);
assert.equal(shouldPlayVioSound({ id: 'signature-logo', prefs: defaultPrefs, isCallActive: true, isPreview: true }), false);

// 3. Call cues remain permitted when callSoundsEnabled is true
assert.equal(shouldPlayVioSound({ id: 'call-connected', prefs: defaultPrefs, isCallActive: true }), true);
assert.equal(shouldPlayVioSound({ id: 'call-ended', prefs: defaultPrefs, isCallActive: true }), true);
assert.equal(shouldPlayVioSound({ id: 'incoming-call', prefs: defaultPrefs, isCallActive: false }), true);
assert.equal(
  shouldPlayVioSound({ id: 'incoming-call', prefs: { ...defaultPrefs, callSoundsEnabled: false }, isCallActive: false }),
  false
);

// 4. Master mute disables all notifications while preserving call cues
const mutedNotifs: VioSoundPreferences = { ...defaultPrefs, notificationsEnabled: false };
assert.equal(shouldPlayVioSound({ id: 'new-message', prefs: mutedNotifs, isCallActive: false }), false);
assert.equal(shouldPlayVioSound({ id: 'new-subscriber', prefs: mutedNotifs, isCallActive: false }), false);
assert.equal(shouldPlayVioSound({ id: 'new-video', prefs: mutedNotifs, isCallActive: false }), false);
assert.equal(shouldPlayVioSound({ id: 'call-connected', prefs: mutedNotifs, isCallActive: false }), true);

// 5. Per-event toggles & volume clamping
assert.equal(
  shouldPlayVioSound({ id: 'new-message', prefs: { ...defaultPrefs, messageSoundEnabled: false }, isCallActive: false }),
  false
);
assert.equal(
  shouldPlayVioSound({ id: 'app-opening', prefs: { ...defaultPrefs, appOpeningEnabled: false }, isCallActive: false }),
  false
);
assert.equal(shouldPlayVioSound({ id: 'new-video', prefs: { ...defaultPrefs, volume: 0 }, isCallActive: false }), false);
assert.equal(clampSoundVolume(-0.4), 0);
assert.equal(clampSoundVolume(1.8), 1);
assert.equal(clampSoundVolume(0.55), 0.55);

console.log('PASS: All VIO sound identity, asset existence, call-safety, and preference tests passed.');
