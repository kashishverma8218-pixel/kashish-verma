import assert from 'node:assert/strict';
import {
  buildCssFilterFromAdjustments,
  callEffectsStateToVideoAdjustments,
  clampAdj,
  DEFAULT_VIDEO_FILTER_ADJUSTMENTS,
  describeActiveFilter,
  isFilterConfigNeutral,
  resolveFilterUniforms,
  sanitizeFilterAdjustments,
  SHARED_VIDEO_FILTER_PRESETS,
} from '../types/videoFilters';
import { DEFAULT_CALL_EFFECTS_STATE } from '../types/callEffects';
import { scaleDimensionsKeepingAspect } from './vioFilterEngine';

// 1. Default config is neutral & Original
assert.equal(isFilterConfigNeutral(DEFAULT_VIDEO_FILTER_ADJUSTMENTS), true);
assert.equal(buildCssFilterFromAdjustments(DEFAULT_VIDEO_FILTER_ADJUSTMENTS), 'none');
assert.equal(describeActiveFilter(DEFAULT_VIDEO_FILTER_ADJUSTMENTS), 'Original');

// 2. Numeric clamping & sanitization
assert.equal(clampAdj(-99, -50, 50), -50);
assert.equal(clampAdj(120, 0, 100), 100);
assert.equal(clampAdj(Number.NaN, 0, 100), 0);

const sanitized = sanitizeFilterAdjustments({
  presetId: 'unknown_preset' as never,
  intensity: 160,
  beauty: -10,
  faceEnhance: 80.6,
  brightness: 99,
  contrast: -80,
  saturation: 25,
  temperature: -70,
  backgroundBlur: 120,
  vignette: -5,
  grain: true,
});
assert.equal(sanitized.presetId, 'normal');
assert.equal(sanitized.intensity, 100);
assert.equal(sanitized.beauty, 0);
assert.equal(sanitized.faceEnhance, 81);
assert.equal(sanitized.brightness, 50);
assert.equal(sanitized.contrast, -50);
assert.equal(sanitized.saturation, 25);
assert.equal(sanitized.temperature, -50);
assert.equal(sanitized.backgroundBlur, 100);
assert.equal(sanitized.vignette, 0);
assert.equal(sanitized.grain, true);

// 3. Preset + intensity scaling & manual sliders combine accurately
const beautyUniforms = resolveFilterUniforms({
  ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS,
  presetId: 'soft_beauty',
  intensity: 100,
  beauty: 20,
  temperature: 15,
  backgroundBlur: 40,
});
assert.equal(beautyUniforms.isNeutral, false);
assert.ok(beautyUniforms.beauty > 0.85, 'Expected combined beauty pass');
assert.ok(beautyUniforms.temperature > 0.35, 'Expected warm temperature boost');
assert.equal(beautyUniforms.backgroundBlur, 0.4);

// At 0% intensity with no manual sliders, any preset resolves neutral
assert.equal(
  isFilterConfigNeutral({
    ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS,
    presetId: 'noir',
    intensity: 0,
  }),
  true
);

// 4. Every preset in catalog produces distinct valid CSS or neutral for Original
assert.ok(SHARED_VIDEO_FILTER_PRESETS.length >= 16);
for (const preset of SHARED_VIDEO_FILTER_PRESETS) {
  const css = buildCssFilterFromAdjustments({
    ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS,
    presetId: preset.id,
    intensity: 100,
  });
  if (preset.id === 'normal') {
    assert.equal(css, 'none');
  } else {
    assert.notEqual(css, 'none', `Preset ${preset.id} should produce non-neutral output`);
  }
}

// 5. Low-power CSS drops beauty blur
const beautyCssNormal = buildCssFilterFromAdjustments(
  { ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS, beauty: 80 },
  false
);
const beautyCssLowPower = buildCssFilterFromAdjustments(
  { ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS, beauty: 80 },
  true
);
assert.ok(beautyCssNormal.includes('blur('));
assert.ok(!beautyCssLowPower.includes('blur('));

// 6. Active filter label formatting
assert.equal(
  describeActiveFilter({
    ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS,
    presetId: 'golden_hour',
    beauty: 35,
  }),
  'Golden Hour · Beauty 35%'
);
assert.equal(
  describeActiveFilter({
    ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS,
    temperature: -20,
  }),
  'Cool'
);

// 7. Aspect-ratio-preserving even dimension scaling for WebGL & MediaRecorder
assert.deepEqual(scaleDimensionsKeepingAspect(1920, 1080, 1920), { width: 1920, height: 1080 });
assert.deepEqual(scaleDimensionsKeepingAspect(3840, 2160, 1920), { width: 1920, height: 1080 });
assert.deepEqual(scaleDimensionsKeepingAspect(1080, 1920, 720), { width: 404, height: 720 });
const oddScaled = scaleDimensionsKeepingAspect(1079, 1919, 1080);
assert.equal(oddScaled.width % 2, 0);
assert.equal(oddScaled.height % 2, 0);

// 8. CallEffectsState adapter maps Video Call filters/blur/sliders faithfully
assert.equal(isFilterConfigNeutral(callEffectsStateToVideoAdjustments(DEFAULT_CALL_EFFECTS_STATE)), true);
const callMapped = callEffectsStateToVideoAdjustments({
  ...DEFAULT_CALL_EFFECTS_STATE,
  colorGrade: 'teal_orange',
  portrait: 'skin_smoothing',
  background: 'heavy_blur',
  intensity: 80,
  beautyLevel: 50,
  faceEnhanceLevel: 40,
  brightnessAdj: 10,
  contrastAdj: 15,
  saturationAdj: -5,
  temperatureAdj: 20,
});
assert.equal(callMapped.presetId, 'teal_orange');
assert.equal(callMapped.intensity, 80);
assert.ok(callMapped.beauty >= 60, 'Portrait smoothing should apply');
assert.equal(callMapped.faceEnhance, 40);
assert.equal(callMapped.brightness, 10);
assert.equal(callMapped.contrast, 15);
assert.equal(callMapped.saturation, -5);
assert.equal(callMapped.temperature, 20);
assert.ok(callMapped.backgroundBlur >= 70, 'Heavy blur should map to high portrait blur');

// Raw bypass immediately resets everything to neutral
assert.equal(
  isFilterConfigNeutral(
    callEffectsStateToVideoAdjustments({
      ...DEFAULT_CALL_EFFECTS_STATE,
      colorGrade: 'neon_night',
      background: 'heavy_blur',
      beautyLevel: 90,
      rawBypass: true,
    })
  ),
  true
);

console.log('ALL_VIO_FILTER_ENGINE_TESTS_PASSED');
