import assert from 'node:assert/strict';
import {
  VIO_FEATURE_FLAGS,
  isFeatureEnabled,
  listFeatureFlagsByMaturity,
} from '../config/featureFlags';
import {
  classifyNetworkTier,
  classifyViewportFormFactor,
  evaluateDeviceCapabilities,
} from '../utils/deviceCapabilities';

// 1. Feature flag maturity truthfulness & safety guardrails
const implemented = listFeatureFlagsByMaturity('implemented');
const planned = listFeatureFlagsByMaturity('planned-future');
const ready = listFeatureFlagsByMaturity('architecture-ready');

assert.ok(implemented.length >= 6, 'Expected core implemented capabilities to be registered');
assert.ok(ready.length >= 4, 'Expected architecture-ready extension seams');
assert.ok(planned.length >= 3, 'Expected planned-future slots');

// Planned-future capabilities MUST remain disabled even if overridden
assert.equal(isFeatureEnabled('spatialXrMedia', { spatialXrMedia: true }), false);
assert.equal(isFeatureEnabled('ultraLowLatencyLive', { ultraLowLatencyLive: true }), false);
assert.equal(isFeatureEnabled('voiceNavigation', { voiceNavigation: true }), false);
assert.equal(isFeatureEnabled('tvAndWearableShell', { tvAndWearableShell: true }), false);

// Implemented features default on; architecture-ready features default off
assert.equal(VIO_FEATURE_FLAGS.adaptiveHlsStreaming.defaultEnabled, true);
assert.equal(VIO_FEATURE_FLAGS.vioSoundIdentity.defaultEnabled, true);
assert.equal(VIO_FEATURE_FLAGS.uhd4k8kPlayback.defaultEnabled, false);
assert.equal(VIO_FEATURE_FLAGS.creatorSponsorships.defaultEnabled, false);
assert.equal(isFeatureEnabled('uhd4k8kPlayback', { uhd4k8kPlayback: true }), true);

// 2. Form-factor classification (phone / foldable-tablet / desktop / TV)
assert.equal(classifyViewportFormFactor(390), 'compact-phone');
assert.equal(classifyViewportFormFactor(768), 'foldable-or-tablet');
assert.equal(classifyViewportFormFactor(1280), 'desktop');
assert.equal(classifyViewportFormFactor(2560), 'large-tv');

// 3. Network & low-end device-aware media guidance
assert.equal(classifyNetworkTier('2g'), 'slow');
assert.equal(classifyNetworkTier('4g', true), 'slow');
assert.equal(classifyNetworkTier('4g', false), 'fast');
assert.equal(classifyNetworkTier(undefined, false), 'standard');

const lowEnd = evaluateDeviceCapabilities({
  viewportWidth: 360,
  deviceMemoryGb: 2,
  hardwareConcurrency: 2,
  effectiveConnectionType: '4g',
});
assert.equal(lowEnd.isLowEndDevice, true);
assert.equal(lowEnd.recommendedMaxResolution, '720p');

const dataSaver = evaluateDeviceCapabilities({
  viewportWidth: 1920,
  deviceMemoryGb: 8,
  hardwareConcurrency: 8,
  effectiveConnectionType: '4g',
  saveData: true,
});
assert.equal(dataSaver.recommendedMaxResolution, '480p');

const tvFast = evaluateDeviceCapabilities({
  viewportWidth: 2560,
  deviceMemoryGb: 8,
  hardwareConcurrency: 8,
  effectiveConnectionType: '4g',
});
assert.equal(tvFast.formFactor, 'large-tv');
assert.equal(tvFast.recommendedMaxResolution, '1080p'); // truthful cap matching active transcoder ladder

console.log('PASS: All future-ready feature flag, guardrail, and device capability tests passed.');
