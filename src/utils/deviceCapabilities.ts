import type { SupportedResolutionTier } from '../architecture/contracts';

export type ViewportFormFactor =
  | 'compact-phone'
  | 'foldable-or-tablet'
  | 'desktop'
  | 'large-tv';

export type NetworkQualityTier = 'slow' | 'standard' | 'fast';

export interface DeviceCapabilityInput {
  viewportWidth: number;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  effectiveConnectionType?: string;
  saveData?: boolean;
  prefersReducedMotion?: boolean;
}

export interface DeviceCapabilityProfile {
  formFactor: ViewportFormFactor;
  networkTier: NetworkQualityTier;
  isLowEndDevice: boolean;
  saveData: boolean;
  prefersReducedMotion: boolean;
  recommendedMaxResolution: SupportedResolutionTier;
}

export function classifyViewportFormFactor(width: number): ViewportFormFactor {
  if (!Number.isFinite(width) || width < 640) return 'compact-phone';
  if (width < 1024) return 'foldable-or-tablet';
  if (width < 1920) return 'desktop';
  return 'large-tv';
}

export function classifyNetworkTier(
  effectiveType?: string,
  saveData = false
): NetworkQualityTier {
  if (saveData) return 'slow';
  const normalized = (effectiveType || '').trim().toLowerCase();
  if (normalized === 'slow-2g' || normalized === '2g' || normalized === '3g') {
    return 'slow';
  }
  if (normalized === '4g' || normalized === '5g' || normalized === 'wifi' || normalized === 'ethernet') {
    return 'fast';
  }
  return 'standard';
}

/**
 * Computes safe, bandwidth- and hardware-aware streaming guidance without
 * over-requesting high-bitrate ladders on low-end Android phones or slow links.
 */
export function evaluateDeviceCapabilities(
  input: DeviceCapabilityInput
): DeviceCapabilityProfile {
  const formFactor = classifyViewportFormFactor(input.viewportWidth);
  const saveData = Boolean(input.saveData);
  const networkTier = classifyNetworkTier(input.effectiveConnectionType, saveData);
  const lowMemory = typeof input.deviceMemoryGb === 'number' && input.deviceMemoryGb > 0 && input.deviceMemoryGb <= 2;
  const lowCpu = typeof input.hardwareConcurrency === 'number' && input.hardwareConcurrency > 0 && input.hardwareConcurrency <= 2;
  const isLowEndDevice = lowMemory || lowCpu;

  let recommendedMaxResolution: SupportedResolutionTier = '1080p';
  if (saveData || networkTier === 'slow') {
    recommendedMaxResolution = '480p';
  } else if (isLowEndDevice) {
    recommendedMaxResolution = '720p';
  } else if (formFactor === 'compact-phone') {
    recommendedMaxResolution = '1080p';
  } else if (formFactor === 'large-tv' && networkTier === 'fast') {
    // Future 4K/8K ladder slot; current active transcoder ladder caps at 1080p
    recommendedMaxResolution = '1080p';
  }

  return {
    formFactor,
    networkTier,
    isLowEndDevice,
    saveData,
    prefersReducedMotion: Boolean(input.prefersReducedMotion),
    recommendedMaxResolution,
  };
}

export function probeRuntimeDeviceCapabilities(): DeviceCapabilityProfile {
  if (typeof window === 'undefined') {
    return evaluateDeviceCapabilities({ viewportWidth: 1280 });
  }
  const nav = window.navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; saveData?: boolean };
  };
  const reducedMotion =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;

  return evaluateDeviceCapabilities({
    viewportWidth: window.innerWidth,
    deviceMemoryGb: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    effectiveConnectionType: nav.connection?.effectiveType,
    saveData: nav.connection?.saveData,
    prefersReducedMotion: reducedMotion,
  });
}
