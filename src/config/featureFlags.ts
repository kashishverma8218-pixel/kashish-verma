export type CapabilityMaturity =
  | 'implemented'
  | 'architecture-ready'
  | 'planned-future';

export type FeatureFlagKey =
  | 'adaptiveHlsStreaming'
  | 'offlinePersistentCache'
  | 'directMessaging'
  | 'webrtcCalling'
  | 'callEffects'
  | 'vioSoundIdentity'
  | 'multilingualUi'
  | 'uhd4k8kPlayback'
  | 'ultraLowLatencyLive'
  | 'spatialXrMedia'
  | 'aiCaptionsAndTranslation'
  | 'aiRecommendations'
  | 'aiModerationAndSafety'
  | 'voiceNavigation'
  | 'creatorSponsorships'
  | 'tvAndWearableShell'
  | 'nextGenCodecs';

export interface FeatureFlagDefinition {
  key: FeatureFlagKey;
  label: string;
  maturity: CapabilityMaturity;
  defaultEnabled: boolean;
  horizon: '2026-2030' | '2030-2040' | '2040-2050' | '2050-2060' | '2060-2076';
  description: string;
}

/**
 * Central VIO Streaming capability registry.
 * Strictly distinguishes live implemented capabilities from future-ready
 * extension seams so the app never claims unsupported features are active.
 */
export const VIO_FEATURE_FLAGS: Readonly<Record<FeatureFlagKey, FeatureFlagDefinition>> = {
  adaptiveHlsStreaming: {
    key: 'adaptiveHlsStreaming',
    label: 'Adaptive HLS Streaming (360p–1080p)',
    maturity: 'implemented',
    defaultEnabled: true,
    horizon: '2026-2030',
    description: 'Active HLS playback via hls.js and Cloud Transcoder ladder.',
  },
  offlinePersistentCache: {
    key: 'offlinePersistentCache',
    label: 'Persistent Offline Data Cache',
    maturity: 'implemented',
    defaultEnabled: true,
    horizon: '2026-2030',
    description: 'Multi-tab IndexedDB Firestore caching with memory fallback.',
  },
  directMessaging: {
    key: 'directMessaging',
    label: 'One-to-One Direct Messaging',
    maturity: 'implemented',
    defaultEnabled: true,
    horizon: '2026-2030',
    description: 'Private participant-only Firestore messaging with blocking and presence.',
  },
  webrtcCalling: {
    key: 'webrtcCalling',
    label: 'Real-Time Audio & Video Calling',
    maturity: 'implemented',
    defaultEnabled: true,
    horizon: '2026-2030',
    description: 'WebRTC peer calling signaled through secured Firestore rules.',
  },
  callEffects: {
    key: 'callEffects',
    label: 'Live Call Filters & Interactive Reactions',
    maturity: 'implemented',
    defaultEnabled: true,
    horizon: '2026-2030',
    description: 'Client-side video/audio filters and WebRTC data-channel reactions.',
  },
  vioSoundIdentity: {
    key: 'vioSoundIdentity',
    label: 'VIO Original Signature Sound Identity',
    maturity: 'implemented',
    defaultEnabled: true,
    horizon: '2026-2030',
    description: 'Original synthesized WAV/MP3/OGG sonic branding with call-safe playback.',
  },
  multilingualUi: {
    key: 'multilingualUi',
    label: 'Global Multilingual Interface',
    maturity: 'implemented',
    defaultEnabled: true,
    horizon: '2026-2030',
    description: 'Language context supporting global localization expansion.',
  },
  uhd4k8kPlayback: {
    key: 'uhd4k8kPlayback',
    label: '4K / 8K & Future High-Resolution Video',
    maturity: 'architecture-ready',
    defaultEnabled: false,
    horizon: '2030-2040',
    description: 'Adapter contract prepared; requires higher transcoding tiers and CDN cost review.',
  },
  ultraLowLatencyLive: {
    key: 'ultraLowLatencyLive',
    label: 'Ultra-Low-Latency Live Streaming',
    maturity: 'planned-future',
    defaultEnabled: false,
    horizon: '2030-2040',
    description: 'Future LL-HLS / WebRTC-broadcast ingest integration slot.',
  },
  spatialXrMedia: {
    key: 'spatialXrMedia',
    label: 'Spatial, VR, AR & 3D Media Experiences',
    maturity: 'planned-future',
    defaultEnabled: false,
    horizon: '2040-2050',
    description: 'Future immersive viewport and WebXR/native spatial playback slot.',
  },
  aiCaptionsAndTranslation: {
    key: 'aiCaptionsAndTranslation',
    label: 'AI-Generated Captions & Translations',
    maturity: 'architecture-ready',
    defaultEnabled: false,
    horizon: '2030-2040',
    description: 'Replaceable AI adapter seam; disabled until provider and privacy review are approved.',
  },
  aiRecommendations: {
    key: 'aiRecommendations',
    label: 'Personalized AI Recommendations',
    maturity: 'architecture-ready',
    defaultEnabled: false,
    horizon: '2030-2040',
    description: 'Optional ranking adapter seam; never overrides explicit user controls.',
  },
  aiModerationAndSafety: {
    key: 'aiModerationAndSafety',
    label: 'Automated Moderation & Abuse Detection',
    maturity: 'architecture-ready',
    defaultEnabled: false,
    horizon: '2030-2040',
    description: 'Replaceable spam, fake-account, and safety-scoring adapter seam.',
  },
  voiceNavigation: {
    key: 'voiceNavigation',
    label: 'Voice-Based Navigation & Accessibility Assist',
    maturity: 'planned-future',
    defaultEnabled: false,
    horizon: '2040-2050',
    description: 'Future voice-command interface layered on accessible semantic controls.',
  },
  creatorSponsorships: {
    key: 'creatorSponsorships',
    label: 'Creator Sponsorships & Memberships Marketplace',
    maturity: 'architecture-ready',
    defaultEnabled: false,
    horizon: '2030-2040',
    description: 'Ledger adapter seam defined; real payments require explicit owner approval.',
  },
  tvAndWearableShell: {
    key: 'tvAndWearableShell',
    label: 'Smart TV & Wearable Device Profiles',
    maturity: 'planned-future',
    defaultEnabled: false,
    horizon: '2040-2050',
    description: 'Viewport profiler includes TV/tablet/foldable tiers for future UI shells.',
  },
  nextGenCodecs: {
    key: 'nextGenCodecs',
    label: 'Replaceable Next-Gen Audio & Video Codecs',
    maturity: 'architecture-ready',
    defaultEnabled: false,
    horizon: '2050-2060',
    description: 'Codec adapter interface decouples AV1/VVC/future codecs from player UI.',
  },
};

const OVERRIDE_STORAGE_KEY = 'vio_feature_flag_overrides_v1';

export function isFeatureEnabled(
  key: FeatureFlagKey,
  overrides?: Partial<Record<FeatureFlagKey, boolean>>
): boolean {
  const def = VIO_FEATURE_FLAGS[key];
  if (!def) return false;
  // Guardrail: planned-future flags cannot be accidentally forced on in production
  if (def.maturity === 'planned-future') {
    return false;
  }
  if (overrides && typeof overrides[key] === 'boolean') {
    return Boolean(overrides[key]);
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(OVERRIDE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<FeatureFlagKey, boolean>>;
        if (typeof parsed[key] === 'boolean') {
          return Boolean(parsed[key]);
        }
      }
    } catch {
      // ignore malformed local overrides
    }
  }
  return def.defaultEnabled;
}

export function listFeatureFlagsByMaturity(maturity: CapabilityMaturity): FeatureFlagDefinition[] {
  return Object.values(VIO_FEATURE_FLAGS).filter((flag) => flag.maturity === maturity);
}
