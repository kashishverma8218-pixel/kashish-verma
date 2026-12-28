import {
  CallEffectEvent,
  CallEffectsState,
  GestureId,
  ReactionId,
} from '../types/callEffects';

const VALID_REACTIONS = new Set<ReactionId>(['heart', 'fire', 'clap', 'laugh', 'hundred', 'party']);
const VALID_GESTURES = new Set<GestureId>(['thumbs_up', 'heart_hands', 'peace_sign', 'wave']);
const ALLOWED_BG_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BG_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB local-only background preview

function lerp(a: number, b: number, t: number): number {
  return Number((a + (b - a) * t).toFixed(3));
}

export function clampIntensity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Builds a single GPU-friendly CSS filter string combining Lighting, Color Grade,
 * and Portrait Touch-Up presets scaled by the shared 0-100 intensity slider.
 */
export function buildCssFilterString(
  state: Pick<
    CallEffectsState,
    | 'lighting'
    | 'colorGrade'
    | 'portrait'
    | 'intensity'
    | 'rawBypass'
    | 'beautyLevel'
    | 'faceEnhanceLevel'
    | 'brightnessAdj'
    | 'contrastAdj'
    | 'saturationAdj'
    | 'temperatureAdj'
  >,
  lowPower = false
): string {
  if (state.rawBypass) return 'none';
  const t = clampIntensity(state.intensity) / 100;
  const hasManualAdj =
    (state.beautyLevel ?? 0) > 0 ||
    (state.faceEnhanceLevel ?? 0) > 0 ||
    (state.brightnessAdj ?? 0) !== 0 ||
    (state.contrastAdj ?? 0) !== 0 ||
    (state.saturationAdj ?? 0) !== 0 ||
    (state.temperatureAdj ?? 0) !== 0;
  if (t <= 0 && !hasManualAdj) return 'none';

  let brightness = 1;
  let contrast = 1;
  let saturate = 1;
  let sepia = 0;
  let grayscale = 0;
  let hueRotate = 0;
  let blurPx = 0;

  switch (state.lighting) {
    case 'soft_glow':
      brightness *= lerp(1, 1.12, t);
      contrast *= lerp(1, 0.94, t);
      saturate *= lerp(1, 1.08, t);
      blurPx += lowPower ? 0 : lerp(0, 0.35, t);
      break;
    case 'daylight_boost':
      brightness *= lerp(1, 1.18, t);
      contrast *= lerp(1, 1.04, t);
      saturate *= lerp(1, 1.12, t);
      break;
    case 'warm_cinema':
      brightness *= lerp(1, 1.03, t);
      contrast *= lerp(1, 1.1, t);
      sepia += lerp(0, 0.24, t);
      saturate *= lerp(1, 1.14, t);
      break;
    case 'golden_hour':
      brightness *= lerp(1, 1.08, t);
      sepia += lerp(0, 0.3, t);
      saturate *= lerp(1, 1.25, t);
      hueRotate += lerp(0, -6, t);
      break;
    case 'cool_studio':
      brightness *= lerp(1, 1.06, t);
      contrast *= lerp(1, 1.08, t);
      saturate *= lerp(1, 0.96, t);
      hueRotate += lerp(0, 10, t);
      break;
    case 'low_light_denoise':
      brightness *= lerp(1, 1.26, t);
      contrast *= lerp(1, 1.05, t);
      blurPx += lowPower ? 0 : lerp(0, 0.45, t);
      break;
    case 'auto_exposure':
      brightness *= lerp(1, 1.14, t);
      contrast *= lerp(1, 1.07, t);
      saturate *= lerp(1, 1.05, t);
      break;
    default:
      break;
  }

  switch (state.colorGrade) {
    case 'film_grain':
      contrast *= lerp(1, 1.08, t);
      sepia += lerp(0, 0.14, t);
      saturate *= lerp(1, 0.9, t);
      break;
    case 'teal_orange':
      contrast *= lerp(1, 1.16, t);
      saturate *= lerp(1, 1.22, t);
      hueRotate += lerp(0, -10, t);
      break;
    case 'monochrome_classic':
      grayscale = Math.min(1, grayscale + t);
      contrast *= lerp(1, 1.18, t);
      break;
    case 'pastel_dream':
      brightness *= lerp(1, 1.1, t);
      contrast *= lerp(1, 0.88, t);
      saturate *= lerp(1, 1.18, t);
      hueRotate += lerp(0, 8, t);
      break;
    case 'neon_night':
      contrast *= lerp(1, 1.22, t);
      saturate *= lerp(1, 1.38, t);
      hueRotate += lerp(0, -14, t);
      break;
    case 'high_contrast_crisp':
      contrast *= lerp(1, 1.28, t);
      brightness *= lerp(1, 1.02, t);
      saturate *= lerp(1, 1.08, t);
      break;
    default:
      break;
  }

  switch (state.portrait) {
    case 'skin_smoothing':
      brightness *= lerp(1, 1.05, t);
      contrast *= lerp(1, 0.94, t);
      blurPx += lowPower ? 0 : lerp(0, 0.65, t);
      break;
    case 'eye_brighten':
      brightness *= lerp(1, 1.08, t);
      contrast *= lerp(1, 1.1, t);
      break;
    case 'under_eye_soften':
      brightness *= lerp(1, 1.06, t);
      contrast *= lerp(1, 0.93, t);
      break;
    case 'sharpness_clarity':
      contrast *= lerp(1, 1.2, t);
      saturate *= lerp(1, 1.08, t);
      break;
    default:
      break;
  }

  // Manual fine-tune sliders (active independent of preset intensity)
  const beautyNorm = clampIntensity(state.beautyLevel ?? 0) / 100;
  const faceNorm = clampIntensity(state.faceEnhanceLevel ?? 0) / 100;
  const bAdj = Math.max(-50, Math.min(50, state.brightnessAdj ?? 0));
  const cAdj = Math.max(-50, Math.min(50, state.contrastAdj ?? 0));
  const sAdj = Math.max(-50, Math.min(50, state.saturationAdj ?? 0));
  const tAdj = Math.max(-50, Math.min(50, state.temperatureAdj ?? 0));

  if (beautyNorm > 0.01) {
    brightness *= 1 + beautyNorm * 0.04;
    contrast *= 1 - beautyNorm * 0.04;
    if (!lowPower) blurPx += beautyNorm * 0.55;
  }
  if (faceNorm > 0.01) {
    brightness *= 1 + faceNorm * 0.06;
    contrast *= 1 + faceNorm * 0.06;
  }
  if (bAdj !== 0) brightness *= 1 + bAdj / 100;
  if (cAdj !== 0) contrast *= 1 + cAdj / 100;
  if (sAdj !== 0) saturate *= Math.max(0, 1 + sAdj / 100);
  if (tAdj > 0) sepia += (tAdj / 50) * 0.25;
  if (tAdj < 0) hueRotate += (Math.abs(tAdj) / 50) * 12;

  const parts: string[] = [];
  if (Math.abs(brightness - 1) > 0.005) parts.push(`brightness(${brightness.toFixed(2)})`);
  if (Math.abs(contrast - 1) > 0.005) parts.push(`contrast(${contrast.toFixed(2)})`);
  if (Math.abs(saturate - 1) > 0.005) parts.push(`saturate(${saturate.toFixed(2)})`);
  if (sepia > 0.005) parts.push(`sepia(${Math.min(1, sepia).toFixed(2)})`);
  if (grayscale > 0.005) parts.push(`grayscale(${Math.min(1, grayscale).toFixed(2)})`);
  if (Math.abs(hueRotate) > 0.2) parts.push(`hue-rotate(${Math.round(hueRotate)}deg)`);
  if (blurPx > 0.05) parts.push(`blur(${blurPx.toFixed(2)}px)`);

  return parts.length ? parts.join(' ') : 'none';
}

export function getAutoFrameScale(enabled: boolean, rawBypass: boolean): number {
  if (!enabled || rawBypass) return 1;
  return 1.14;
}

export function getBackgroundBlurPx(
  background: CallEffectsState['background'],
  intensity: number,
  rawBypass: boolean,
  lowPower = false
): number {
  if (rawBypass) return 0;
  const t = clampIntensity(intensity) / 100;
  if (t <= 0) return 0;
  if (background === 'soft_blur') return Math.round(lerp(2, lowPower ? 6 : 12, t));
  if (background === 'heavy_blur') return Math.round(lerp(6, lowPower ? 12 : 24, t));
  return 0;
}

export function shouldUseLowPowerFallback(params: {
  reducedMotion: boolean;
  batteryLevel?: number | null;
  charging?: boolean | null;
  deviceMemory?: number | null;
}): { lowPower: boolean; reason: string | null } {
  if (params.reducedMotion) {
    return { lowPower: true, reason: 'Reduced motion active — animations softened.' };
  }
  if (
    typeof params.batteryLevel === 'number' &&
    params.batteryLevel <= 0.2 &&
    params.charging === false
  ) {
    return { lowPower: true, reason: 'Low battery mode — lightweight effects active.' };
  }
  if (typeof params.deviceMemory === 'number' && params.deviceMemory > 0 && params.deviceMemory <= 2) {
    return { lowPower: true, reason: 'Thermal/memory saver — simplified overlays active.' };
  }
  return { lowPower: false, reason: null };
}

export function validateBackgroundImageFile(file: {
  type: string;
  size: number;
}): { ok: boolean; error?: string } {
  if (!ALLOWED_BG_MIME_TYPES.has(file.type)) {
    return { ok: false, error: 'Use a JPG, PNG, or WebP image for your studio background.' };
  }
  if (file.size <= 0 || file.size > MAX_BG_IMAGE_BYTES) {
    return { ok: false, error: 'Background image must be under 5 MB.' };
  }
  return { ok: true };
}

export function countActiveEffects(state: CallEffectsState): number {
  if (state.rawBypass) return 0;
  let count = 0;
  if (state.lighting !== 'none') count += 1;
  if (state.colorGrade !== 'none') count += 1;
  if (state.portrait !== 'none') count += 1;
  if (state.arOverlay !== 'none') count += 1;
  if (state.autoFraming) count += 1;
  if (state.background !== 'none') count += 1;
  if (state.audioMode !== 'voice_clarity' && state.audioMode !== 'raw') count += 1;
  if (state.spotlightLocal) count += 1;
  if (state.splitMode) count += 1;
  const hasManualVideoAdj =
    (state.beautyLevel ?? 0) > 0 ||
    (state.faceEnhanceLevel ?? 0) > 0 ||
    (state.brightnessAdj ?? 0) !== 0 ||
    (state.contrastAdj ?? 0) !== 0 ||
    (state.saturationAdj ?? 0) !== 0 ||
    (state.temperatureAdj ?? 0) !== 0;
  if (hasManualVideoAdj) count += 1;
  return count;
}

export function sanitizeEffectEvent(raw: unknown): CallEffectEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const senderId = typeof obj.senderId === 'string' ? obj.senderId.slice(0, 128) : '';
  const ts = typeof obj.ts === 'number' && Number.isFinite(obj.ts) ? obj.ts : Date.now();
  if (!senderId) return null;

  if (obj.type === 'reaction' && typeof obj.reaction === 'string' && VALID_REACTIONS.has(obj.reaction as ReactionId)) {
    return { type: 'reaction', reaction: obj.reaction as ReactionId, senderId, ts };
  }
  if (obj.type === 'gesture' && typeof obj.gesture === 'string' && VALID_GESTURES.has(obj.gesture as GestureId)) {
    return { type: 'gesture', gesture: obj.gesture as GestureId, senderId, ts };
  }
  if (obj.type === 'sticker' && typeof obj.emoji === 'string') {
    const emoji = obj.emoji.trim().slice(0, 8);
    if (!emoji) return null;
    return { type: 'sticker', emoji, senderId, ts };
  }
  if (obj.type === 'layout') {
    return {
      type: 'layout',
      spotlight: Boolean(obj.spotlight),
      splitMode: Boolean(obj.splitMode),
      senderId,
      ts,
    };
  }
  return null;
}

export function getActiveEffectSummaryLabel(state: CallEffectsState): string {
  if (state.rawBypass) return 'Raw feed';
  const count = countActiveEffects(state);
  if (count === 0) {
    return state.audioMode === 'voice_clarity' ? 'Voice Clarity' : 'Standard';
  }
  if (count === 1) {
    if (state.lighting !== 'none') return 'Lighting';
    if (state.colorGrade !== 'none') return 'Color Grade';
    if (state.portrait !== 'none') return 'Touch-Up';
    if (state.arOverlay !== 'none') return 'AR Filter';
    if (state.autoFraming) return 'Auto-Frame';
    if (state.background !== 'none') return 'Background';
    if (state.audioMode !== 'voice_clarity' && state.audioMode !== 'raw') return 'Audio FX';
    if (state.spotlightLocal) return 'Spotlight';
    if (state.splitMode) return 'Split View';
    if (
      (state.beautyLevel ?? 0) > 0 ||
      (state.faceEnhanceLevel ?? 0) > 0 ||
      (state.brightnessAdj ?? 0) !== 0 ||
      (state.contrastAdj ?? 0) !== 0 ||
      (state.saturationAdj ?? 0) !== 0 ||
      (state.temperatureAdj ?? 0) !== 0
    ) {
      return 'Adjust';
    }
  }
  return `${count} effects active`;
}
