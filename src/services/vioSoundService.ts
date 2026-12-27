export type VioSoundId =
  | 'signature-logo'
  | 'app-opening'
  | 'new-message'
  | 'incoming-call'
  | 'call-connected'
  | 'call-ended'
  | 'new-subscriber'
  | 'new-video';

export interface VioSoundAsset {
  id: VioSoundId;
  slug: string;
  label: string;
  description: string;
  durationLabel: string;
  durationSeconds: number;
  category: 'brand' | 'notification' | 'call';
  loopable?: boolean;
  wavUrl: string;
  mp3Url: string;
  oggUrl: string;
}

export interface VioSoundPreferences {
  notificationsEnabled: boolean;
  appOpeningEnabled: boolean;
  callSoundsEnabled: boolean;
  messageSoundEnabled: boolean;
  subscriberSoundEnabled: boolean;
  videoSoundEnabled: boolean;
  volume: number; // 0.0 to 1.0
}

export const VIO_SOUND_PREF_KEYS = {
  notificationsEnabled: 'vio_pref_notify_sound',
  appOpeningEnabled: 'vio_pref_sound_app_opening',
  callSoundsEnabled: 'vio_pref_sound_calls',
  messageSoundEnabled: 'vio_pref_sound_messages',
  subscriberSoundEnabled: 'vio_pref_sound_subscribers',
  videoSoundEnabled: 'vio_pref_sound_videos',
  volume: 'vio_pref_sound_volume',
} as const;

export const VIO_SOUND_CATALOG: ReadonlyArray<VioSoundAsset> = [
  {
    id: 'signature-logo',
    slug: 'vio-signature-logo',
    label: 'VIO Signature Audio Logo',
    description: 'Full 5-second cinematic sonic logo (Dmaj9 · A4–D5–F#5 motif)',
    durationLabel: '5.0s',
    durationSeconds: 5.0,
    category: 'brand',
    wavUrl: '/assets/audio/vio-signature-logo.wav',
    mp3Url: '/assets/audio/vio-signature-logo.mp3',
    oggUrl: '/assets/audio/vio-signature-logo.ogg',
  },
  {
    id: 'app-opening',
    slug: 'vio-app-opening',
    label: 'App Opening Sound',
    description: 'Sleek launch chime played when VIO Streaming opens',
    durationLabel: '2.2s',
    durationSeconds: 2.2,
    category: 'brand',
    wavUrl: '/assets/audio/vio-app-opening.wav',
    mp3Url: '/assets/audio/vio-app-opening.mp3',
    oggUrl: '/assets/audio/vio-app-opening.ogg',
  },
  {
    id: 'new-message',
    slug: 'vio-new-message',
    label: 'New Message Alert',
    description: 'Warm tactile double chime for incoming direct messages',
    durationLabel: '0.85s',
    durationSeconds: 0.85,
    category: 'notification',
    wavUrl: '/assets/audio/vio-new-message.wav',
    mp3Url: '/assets/audio/vio-new-message.mp3',
    oggUrl: '/assets/audio/vio-new-message.ogg',
  },
  {
    id: 'incoming-call',
    slug: 'vio-incoming-call',
    label: 'Incoming Call Ringtone',
    description: 'Loopable melodic ringtone for video and audio calls',
    durationLabel: '4.0s',
    durationSeconds: 4.0,
    category: 'call',
    loopable: true,
    wavUrl: '/assets/audio/vio-incoming-call.wav',
    mp3Url: '/assets/audio/vio-incoming-call.mp3',
    oggUrl: '/assets/audio/vio-incoming-call.ogg',
  },
  {
    id: 'call-connected',
    slug: 'vio-call-connected',
    label: 'Call Connected',
    description: 'Crisp ascending tone when a call links successfully',
    durationLabel: '0.95s',
    durationSeconds: 0.95,
    category: 'call',
    wavUrl: '/assets/audio/vio-call-connected.wav',
    mp3Url: '/assets/audio/vio-call-connected.mp3',
    oggUrl: '/assets/audio/vio-call-connected.ogg',
  },
  {
    id: 'call-ended',
    slug: 'vio-call-ended',
    label: 'Call Ended',
    description: 'Calm descending cadence when a call finishes',
    durationLabel: '1.05s',
    durationSeconds: 1.05,
    category: 'call',
    wavUrl: '/assets/audio/vio-call-ended.wav',
    mp3Url: '/assets/audio/vio-call-ended.mp3',
    oggUrl: '/assets/audio/vio-call-ended.ogg',
  },
  {
    id: 'new-subscriber',
    slug: 'vio-new-subscriber',
    label: 'New Subscriber',
    description: 'Uplifting rising arpeggio when your channel gains a subscriber',
    durationLabel: '1.55s',
    durationSeconds: 1.55,
    category: 'notification',
    wavUrl: '/assets/audio/vio-new-subscriber.wav',
    mp3Url: '/assets/audio/vio-new-subscriber.mp3',
    oggUrl: '/assets/audio/vio-new-subscriber.ogg',
  },
  {
    id: 'new-video',
    slug: 'vio-new-video',
    label: 'New Video Alert',
    description: 'Energetic premiere cue for new uploads from followed creators',
    durationLabel: '1.35s',
    durationSeconds: 1.35,
    category: 'notification',
    wavUrl: '/assets/audio/vio-new-video.wav',
    mp3Url: '/assets/audio/vio-new-video.mp3',
    oggUrl: '/assets/audio/vio-new-video.ogg',
  },
];

const ASSET_MAP = new Map<VioSoundId, VioSoundAsset>(
  VIO_SOUND_CATALOG.map((asset) => [asset.id, asset])
);

const MIN_NOTIFICATION_GAP_MS = 1200;

export function getVioSoundAsset(id: VioSoundId): VioSoundAsset | undefined {
  return ASSET_MAP.get(id);
}

export function clampSoundVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.75;
  return Math.max(0, Math.min(1, value));
}

export function getVioSoundPreferences(): VioSoundPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {
      notificationsEnabled: true,
      appOpeningEnabled: true,
      callSoundsEnabled: true,
      messageSoundEnabled: true,
      subscriberSoundEnabled: true,
      videoSoundEnabled: true,
      volume: 0.75,
    };
  }
  try {
    const rawVolume = Number(window.localStorage.getItem(VIO_SOUND_PREF_KEYS.volume));
    return {
      notificationsEnabled: window.localStorage.getItem(VIO_SOUND_PREF_KEYS.notificationsEnabled) !== 'false',
      appOpeningEnabled: window.localStorage.getItem(VIO_SOUND_PREF_KEYS.appOpeningEnabled) !== 'false',
      callSoundsEnabled: window.localStorage.getItem(VIO_SOUND_PREF_KEYS.callSoundsEnabled) !== 'false',
      messageSoundEnabled: window.localStorage.getItem(VIO_SOUND_PREF_KEYS.messageSoundEnabled) !== 'false',
      subscriberSoundEnabled: window.localStorage.getItem(VIO_SOUND_PREF_KEYS.subscriberSoundEnabled) !== 'false',
      videoSoundEnabled: window.localStorage.getItem(VIO_SOUND_PREF_KEYS.videoSoundEnabled) !== 'false',
      volume: Number.isFinite(rawVolume) && window.localStorage.getItem(VIO_SOUND_PREF_KEYS.volume) !== null
        ? clampSoundVolume(rawVolume)
        : 0.75,
    };
  } catch {
    return {
      notificationsEnabled: true,
      appOpeningEnabled: true,
      callSoundsEnabled: true,
      messageSoundEnabled: true,
      subscriberSoundEnabled: true,
      videoSoundEnabled: true,
      volume: 0.75,
    };
  }
}

export function saveVioSoundPreference<K extends keyof VioSoundPreferences>(
  key: K,
  value: VioSoundPreferences[K]
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const storageKey = VIO_SOUND_PREF_KEYS[key];
    if (key === 'volume') {
      window.localStorage.setItem(storageKey, String(clampSoundVolume(value as number)));
    } else {
      window.localStorage.setItem(storageKey, String(Boolean(value)));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function shouldPlayVioSound(params: {
  id: VioSoundId;
  prefs: VioSoundPreferences;
  isCallActive: boolean;
  isPreview?: boolean;
}): boolean {
  const { id, prefs, isCallActive, isPreview = false } = params;
  if (prefs.volume <= 0) return false;

  if (isPreview) {
    // Never blast preview audio over an active voice/video call
    return !isCallActive;
  }

  switch (id) {
    case 'incoming-call':
    case 'call-connected':
    case 'call-ended':
      return prefs.callSoundsEnabled;
    case 'app-opening':
      return !isCallActive && prefs.appOpeningEnabled;
    case 'signature-logo':
      return !isCallActive && prefs.appOpeningEnabled;
    case 'new-message':
      return !isCallActive && prefs.notificationsEnabled && prefs.messageSoundEnabled;
    case 'new-subscriber':
      return !isCallActive && prefs.notificationsEnabled && prefs.subscriberSoundEnabled;
    case 'new-video':
      return !isCallActive && prefs.notificationsEnabled && prefs.videoSoundEnabled;
    default:
      return false;
  }
}

// Runtime playback manager
let activeCallInProgress = false;
let ringtoneAudio: HTMLAudioElement | null = null;
let previewAudio: HTMLAudioElement | null = null;
let previewSoundId: VioSoundId | null = null;
let appOpeningPlayedThisSession = false;
const lastPlayedAt = new Map<VioSoundId, number>();
let preferredFormatCache: 'mp3' | 'ogg' | 'wav' | null = null;

function resolvePreferredAudioFormat(): 'mp3' | 'ogg' | 'wav' {
  if (preferredFormatCache) return preferredFormatCache;
  if (typeof document === 'undefined') return 'mp3';
  const probe = document.createElement('audio');
  if (probe.canPlayType('audio/mpeg')) {
    preferredFormatCache = 'mp3';
  } else if (probe.canPlayType('audio/ogg; codecs="vorbis"')) {
    preferredFormatCache = 'ogg';
  } else {
    preferredFormatCache = 'wav';
  }
  return preferredFormatCache;
}

export function getBestAudioUrl(asset: VioSoundAsset): string {
  const fmt = resolvePreferredAudioFormat();
  if (fmt === 'ogg') return asset.oggUrl;
  if (fmt === 'wav') return asset.wavUrl;
  return asset.mp3Url;
}

export function setCallActiveForSounds(isActive: boolean): void {
  activeCallInProgress = isActive;
  if (isActive && previewAudio) {
    stopVioSoundPreview();
  }
}

export function isCallActiveForSounds(): boolean {
  return activeCallInProgress;
}

function createAudioElement(asset: VioSoundAsset, loop = false): HTMLAudioElement {
  const audio = new Audio(getBestAudioUrl(asset));
  audio.preload = 'auto';
  audio.loop = loop;
  audio.setAttribute('playsinline', 'true');
  return audio;
}

export function playVioSound(id: VioSoundId, options?: { forceBypassGap?: boolean }): boolean {
  if (typeof window === 'undefined') return false;
  const asset = getVioSoundAsset(id);
  if (!asset) return false;

  const prefs = getVioSoundPreferences();
  if (
    !shouldPlayVioSound({
      id,
      prefs,
      isCallActive: activeCallInProgress,
    })
  ) {
    return false;
  }

  const now = Date.now();
  if (!options?.forceBypassGap && asset.category === 'notification') {
    const prev = lastPlayedAt.get(id) ?? 0;
    if (now - prev < MIN_NOTIFICATION_GAP_MS) {
      return false;
    }
  }
  lastPlayedAt.set(id, now);

  try {
    const audio = createAudioElement(asset, false);
    audio.volume = prefs.volume;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Browser autoplay policy or interrupted media — fail silently
      });
    }
    return true;
  } catch {
    return false;
  }
}

export function playVioAppOpeningOnce(): void {
  if (typeof window === 'undefined' || appOpeningPlayedThisSession) return;
  const prefs = getVioSoundPreferences();
  if (
    !shouldPlayVioSound({
      id: 'app-opening',
      prefs,
      isCallActive: activeCallInProgress,
    })
  ) {
    return;
  }

  const asset = getVioSoundAsset('app-opening');
  if (!asset) return;

  const attemptPlay = () => {
    if (appOpeningPlayedThisSession || activeCallInProgress) return false;
    try {
      const audio = createAudioElement(asset, false);
      audio.volume = Math.min(prefs.volume, 0.85);
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          appOpeningPlayedThisSession = true;
        }).catch(() => {
          // Will retry once on the first user gesture if autoplay was blocked
        });
      } else {
        appOpeningPlayedThisSession = true;
      }
      return true;
    } catch {
      return false;
    }
  };

  attemptPlay();

  const onFirstInteraction = () => {
    if (!appOpeningPlayedThisSession) {
      attemptPlay();
    }
    window.removeEventListener('pointerdown', onFirstInteraction);
    window.removeEventListener('keydown', onFirstInteraction);
  };
  window.addEventListener('pointerdown', onFirstInteraction, { passive: true, once: true });
  window.addEventListener('keydown', onFirstInteraction, { passive: true, once: true });
}

export function startIncomingCallRingtone(): void {
  if (typeof window === 'undefined') return;
  stopIncomingCallRingtone();

  const prefs = getVioSoundPreferences();
  if (
    !shouldPlayVioSound({
      id: 'incoming-call',
      prefs,
      isCallActive: activeCallInProgress,
    })
  ) {
    return;
  }

  const asset = getVioSoundAsset('incoming-call');
  if (!asset) return;

  try {
    const audio = createAudioElement(asset, true);
    audio.volume = prefs.volume;
    ringtoneAudio = audio;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Autoplay restricted before gesture on some browsers
      });
    }
  } catch {
    ringtoneAudio = null;
  }
}

export function stopIncomingCallRingtone(): void {
  if (!ringtoneAudio) return;
  try {
    ringtoneAudio.pause();
    ringtoneAudio.currentTime = 0;
    ringtoneAudio.src = '';
  } catch {
    // ignore cleanup errors
  }
  ringtoneAudio = null;
}

export function getActivePreviewSoundId(): VioSoundId | null {
  return previewSoundId;
}

export function stopVioSoundPreview(): void {
  if (previewAudio) {
    try {
      previewAudio.pause();
      previewAudio.currentTime = 0;
      previewAudio.src = '';
    } catch {
      // ignore cleanup errors
    }
    previewAudio = null;
  }
  previewSoundId = null;
}

export function previewVioSound(
  id: VioSoundId,
  onEnded?: () => void
): 'playing' | 'stopped' | 'blocked-by-call' | 'unavailable' {
  if (typeof window === 'undefined') return 'unavailable';
  const wasSame = previewSoundId === id;
  stopVioSoundPreview();
  if (wasSame) {
    onEnded?.();
    return 'stopped';
  }
  if (activeCallInProgress) {
    return 'blocked-by-call';
  }

  const asset = getVioSoundAsset(id);
  if (!asset) return 'unavailable';

  const prefs = getVioSoundPreferences();
  try {
    const audio = createAudioElement(asset, false);
    audio.volume = prefs.volume > 0 ? prefs.volume : 0.75;
    previewAudio = audio;
    previewSoundId = id;
    audio.addEventListener('ended', () => {
      if (previewSoundId === id) {
        stopVioSoundPreview();
        onEnded?.();
      }
    });
    audio.addEventListener('error', () => {
      if (previewSoundId === id) {
        stopVioSoundPreview();
        onEnded?.();
      }
    });
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (previewSoundId === id) {
          stopVioSoundPreview();
          onEnded?.();
        }
      });
    }
    return 'playing';
  } catch {
    stopVioSoundPreview();
    return 'unavailable';
  }
}
