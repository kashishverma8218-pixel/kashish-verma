import assert from 'node:assert/strict';
import { DEFAULT_CALL_EFFECTS_STATE } from '../types/callEffects';
import {
  buildCssFilterString,
  clampIntensity,
  countActiveEffects,
  getActiveEffectSummaryLabel,
  getAutoFrameScale,
  getBackgroundBlurPx,
  sanitizeEffectEvent,
  shouldUseLowPowerFallback,
  validateBackgroundImageFile,
} from './callEffectsHelpers';

// Intensity clamping
assert.equal(clampIntensity(-25), 0);
assert.equal(clampIntensity(140), 100);
assert.equal(clampIntensity(64.6), 65);
assert.equal(clampIntensity(Number.NaN), 0);

// Filter string generation & raw bypass
assert.equal(buildCssFilterString(DEFAULT_CALL_EFFECTS_STATE), 'none');
const warmFilter = buildCssFilterString({
  ...DEFAULT_CALL_EFFECTS_STATE,
  lighting: 'golden_hour',
  colorGrade: 'teal_orange',
  intensity: 80,
});
assert.ok(warmFilter.includes('brightness('), 'Expected brightness in warm filter');
assert.ok(warmFilter.includes('sepia('), 'Expected sepia in golden hour');
assert.ok(warmFilter.includes('hue-rotate('), 'Expected hue-rotate in teal/orange');

const bypassed = buildCssFilterString({
  ...DEFAULT_CALL_EFFECTS_STATE,
  lighting: 'golden_hour',
  rawBypass: true,
});
assert.equal(bypassed, 'none');

// Low power disables blur inside portrait/lighting filters
const lowPowerSmooth = buildCssFilterString(
  { ...DEFAULT_CALL_EFFECTS_STATE, portrait: 'skin_smoothing', intensity: 100 },
  true
);
assert.ok(!lowPowerSmooth.includes('blur('), 'Low power mode must drop filter blur');

// Auto framing scale & background blur
assert.equal(getAutoFrameScale(true, false), 1.14);
assert.equal(getAutoFrameScale(true, true), 1);
assert.equal(getBackgroundBlurPx('soft_blur', 100, false, false), 12);
assert.equal(getBackgroundBlurPx('heavy_blur', 100, false, true), 12);
assert.equal(getBackgroundBlurPx('heavy_blur', 100, true, false), 0);

// Low power fallback detection
assert.equal(shouldUseLowPowerFallback({ reducedMotion: true }).lowPower, true);
assert.equal(
  shouldUseLowPowerFallback({ reducedMotion: false, batteryLevel: 0.15, charging: false }).lowPower,
  true
);
assert.equal(
  shouldUseLowPowerFallback({ reducedMotion: false, batteryLevel: 0.15, charging: true }).lowPower,
  false
);
assert.equal(
  shouldUseLowPowerFallback({ reducedMotion: false, deviceMemory: 2 }).lowPower,
  true
);
assert.equal(
  shouldUseLowPowerFallback({ reducedMotion: false, batteryLevel: 0.8, charging: false, deviceMemory: 8 }).lowPower,
  false
);

// Background image validation
assert.equal(validateBackgroundImageFile({ type: 'image/png', size: 512_000 }).ok, true);
assert.equal(validateBackgroundImageFile({ type: 'image/gif', size: 512_000 }).ok, false);
assert.equal(validateBackgroundImageFile({ type: 'image/jpeg', size: 10 * 1024 * 1024 }).ok, false);

// Active effects counter & label
assert.equal(countActiveEffects(DEFAULT_CALL_EFFECTS_STATE), 0);
assert.equal(getActiveEffectSummaryLabel(DEFAULT_CALL_EFFECTS_STATE), 'Voice Clarity');
const multiState = {
  ...DEFAULT_CALL_EFFECTS_STATE,
  lighting: 'soft_glow' as const,
  arOverlay: 'line_art_halo' as const,
  audioMode: 'studio_warmth' as const,
};
assert.equal(countActiveEffects(multiState), 3);
assert.equal(getActiveEffectSummaryLabel(multiState), '3 effects active');
assert.equal(countActiveEffects({ ...multiState, rawBypass: true }), 0);
assert.equal(getActiveEffectSummaryLabel({ ...multiState, rawBypass: true }), 'Raw feed');

// DataChannel effect event sanitization
assert.deepEqual(
  sanitizeEffectEvent({ type: 'reaction', reaction: 'fire', senderId: 'u1', ts: 1000 }),
  { type: 'reaction', reaction: 'fire', senderId: 'u1', ts: 1000 }
);
assert.equal(sanitizeEffectEvent({ type: 'reaction', reaction: 'hack', senderId: 'u1', ts: 1000 }), null);
assert.equal(sanitizeEffectEvent({ type: 'gesture', gesture: 'wave', senderId: '', ts: 1000 }), null);
assert.deepEqual(
  sanitizeEffectEvent({ type: 'gesture', gesture: 'wave', senderId: 'u2', ts: 2000 }),
  { type: 'gesture', gesture: 'wave', senderId: 'u2', ts: 2000 }
);
assert.deepEqual(
  sanitizeEffectEvent({ type: 'sticker', emoji: '✨', senderId: 'u3', ts: 3000 }),
  { type: 'sticker', emoji: '✨', senderId: 'u3', ts: 3000 }
);
assert.deepEqual(
  sanitizeEffectEvent({ type: 'layout', spotlight: true, splitMode: false, senderId: 'u3', ts: 4000 }),
  { type: 'layout', spotlight: true, splitMode: false, senderId: 'u3', ts: 4000 }
);

// Manual video adjust sliders work independently of preset intensity
const adjOnlyState = {
  ...DEFAULT_CALL_EFFECTS_STATE,
  intensity: 0,
  beautyLevel: 60,
  faceEnhanceLevel: 40,
  temperatureAdj: 25,
};
assert.equal(countActiveEffects(adjOnlyState), 1);
assert.equal(getActiveEffectSummaryLabel(adjOnlyState), 'Adjust');
const adjCss = buildCssFilterString(adjOnlyState, false);
assert.ok(adjCss.includes('brightness('), 'Expected brightness boost from beauty/face adjust');
assert.ok(adjCss.includes('sepia('), 'Expected warmth sepia shift from positive temperatureAdj');
assert.equal(buildCssFilterString({ ...adjOnlyState, rawBypass: true }), 'none');

console.log('ALL_CALL_EFFECTS_TESTS_PASSED');
