import type { CallEffectsState } from './callEffects';

export type SharedFilterCategory = 'all' | 'beauty' | 'lighting' | 'color' | 'face';

export type SharedFilterPresetId =
  | 'normal'
  | 'soft_beauty'
  | 'porcelain_glow'
  | 'face_enhance'
  | 'daylight'
  | 'soft_glow'
  | 'warm_cinema'
  | 'golden_hour'
  | 'cool_studio'
  | 'low_light'
  | 'vivid_hdr'
  | 'teal_orange'
  | 'vintage'
  | 'noir'
  | 'pastel_dream'
  | 'neon_night'
  | 'crisp_hd'
  | 'frost';

export interface VideoFilterAdjustments {
  presetId: SharedFilterPresetId;
  /** Overall preset intensity (0–100). */
  intensity: number;
  /** Edge-preserving skin smoothing / beauty pass (0–100). */
  beauty: number;
  /** Midtone face lift & clarity enhancement (0–100). */
  faceEnhance: number;
  /** Exposure/brightness adjustment (-50 to +50, 0 neutral). */
  brightness: number;
  /** Contrast adjustment (-50 to +50, 0 neutral). */
  contrast: number;
  /** Saturation adjustment (-50 to +50, 0 neutral). */
  saturation: number;
  /** Color temperature (-50 cool cyan/blue to +50 warm amber). */
  temperature: number;
  /** Portrait radial background blur baked into video frames (0–100). */
  backgroundBlur: number;
  /** Subtle edge vignette (0–100). */
  vignette: number;
  /** Optional analog film grain overlay. */
  grain: boolean;
}

export const DEFAULT_VIDEO_FILTER_ADJUSTMENTS: VideoFilterAdjustments = {
  presetId: 'normal',
  intensity: 100,
  beauty: 0,
  faceEnhance: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  backgroundBlur: 0,
  vignette: 0,
  grain: false,
};

export interface SharedFilterPreset {
  id: SharedFilterPresetId;
  label: string;
  category: Exclude<SharedFilterCategory, 'all'>;
  swatch: string;
  /** Base multipliers/offsets applied at 100% intensity */
  brightness: number; // multiplier, 1 = neutral
  contrast: number; // multiplier, 1 = neutral
  saturation: number; // multiplier, 1 = neutral
  sepia: number; // 0..1
  grayscale: number; // 0..1
  hueRotate: number; // degrees
  temperature: number; // -1..1
  beauty: number; // 0..1
  faceEnhance: number; // 0..1
  vignette: number; // 0..1
  grain?: boolean;
}

export const SHARED_VIDEO_FILTER_PRESETS: SharedFilterPreset[] = [
  {
    id: 'normal',
    label: 'Original',
    category: 'lighting',
    swatch: 'linear-gradient(135deg,#334155,#0F172A)',
    brightness: 1,
    contrast: 1,
    saturation: 1,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0,
    beauty: 0,
    faceEnhance: 0,
    vignette: 0,
  },
  // Beauty & Face Effects
  {
    id: 'soft_beauty',
    label: 'Soft Beauty',
    category: 'beauty',
    swatch: 'linear-gradient(135deg,#FECACA,#FDE68A)',
    brightness: 1.06,
    contrast: 0.96,
    saturation: 1.04,
    sepia: 0.04,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0.12,
    beauty: 0.72,
    faceEnhance: 0.35,
    vignette: 0.05,
  },
  {
    id: 'porcelain_glow',
    label: 'Porcelain',
    category: 'beauty',
    swatch: 'linear-gradient(135deg,#FCE7F3,#E0F2FE)',
    brightness: 1.11,
    contrast: 0.94,
    saturation: 0.96,
    sepia: 0.02,
    grayscale: 0,
    hueRotate: 2,
    temperature: -0.05,
    beauty: 0.85,
    faceEnhance: 0.45,
    vignette: 0,
  },
  {
    id: 'face_enhance',
    label: 'Face HD',
    category: 'face',
    swatch: 'linear-gradient(135deg,#BAE6FD,#155EEF)',
    brightness: 1.07,
    contrast: 1.08,
    saturation: 1.06,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0.06,
    beauty: 0.4,
    faceEnhance: 0.85,
    vignette: 0.08,
  },
  // Lighting
  {
    id: 'soft_glow',
    label: 'Soft Glow',
    category: 'lighting',
    swatch: 'linear-gradient(135deg,#FDE68A,#FBCFE8)',
    brightness: 1.12,
    contrast: 0.95,
    saturation: 1.08,
    sepia: 0.06,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0.15,
    beauty: 0.25,
    faceEnhance: 0.25,
    vignette: 0.05,
  },
  {
    id: 'daylight',
    label: 'Daylight',
    category: 'lighting',
    swatch: 'linear-gradient(135deg,#E0F2FE,#FEF9C3)',
    brightness: 1.16,
    contrast: 1.04,
    saturation: 1.1,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0.04,
    beauty: 0,
    faceEnhance: 0.2,
    vignette: 0,
  },
  {
    id: 'low_light',
    label: 'Low-Light',
    category: 'lighting',
    swatch: 'linear-gradient(135deg,#334155,#60A5FA)',
    brightness: 1.24,
    contrast: 1.05,
    saturation: 1.02,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0.05,
    beauty: 0.35,
    faceEnhance: 0.45,
    vignette: 0,
  },
  {
    id: 'golden_hour',
    label: 'Golden Hour',
    category: 'lighting',
    swatch: 'linear-gradient(135deg,#FDBA74,#EA580C)',
    brightness: 1.08,
    contrast: 1.06,
    saturation: 1.24,
    sepia: 0.24,
    grayscale: 0,
    hueRotate: -4,
    temperature: 0.45,
    beauty: 0.1,
    faceEnhance: 0.15,
    vignette: 0.16,
  },
  {
    id: 'cool_studio',
    label: 'Cool Studio',
    category: 'lighting',
    swatch: 'linear-gradient(135deg,#38BDF8,#1D4ED8)',
    brightness: 1.06,
    contrast: 1.08,
    saturation: 0.96,
    sepia: 0,
    grayscale: 0,
    hueRotate: 6,
    temperature: -0.35,
    beauty: 0.1,
    faceEnhance: 0.25,
    vignette: 0.08,
  },
  // Color Grades
  {
    id: 'vivid_hdr',
    label: 'Vivid HDR',
    category: 'color',
    swatch: 'linear-gradient(135deg,#F43F5E,#F59E0B)',
    brightness: 1.05,
    contrast: 1.18,
    saturation: 1.38,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0.08,
    beauty: 0,
    faceEnhance: 0.35,
    vignette: 0.05,
  },
  {
    id: 'teal_orange',
    label: 'Teal & Orange',
    category: 'color',
    swatch: 'linear-gradient(135deg,#0891B2,#EA580C)',
    brightness: 1.03,
    contrast: 1.18,
    saturation: 1.24,
    sepia: 0.06,
    grayscale: 0,
    hueRotate: -9,
    temperature: 0.22,
    beauty: 0,
    faceEnhance: 0.2,
    vignette: 0.22,
  },
  {
    id: 'warm_cinema',
    label: 'Warm Cinema',
    category: 'color',
    swatch: 'linear-gradient(135deg,#F59E0B,#7C2D12)',
    brightness: 1.03,
    contrast: 1.12,
    saturation: 1.12,
    sepia: 0.2,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0.32,
    beauty: 0,
    faceEnhance: 0.1,
    vignette: 0.22,
  },
  {
    id: 'frost',
    label: 'Cool Frost',
    category: 'color',
    swatch: 'linear-gradient(135deg,#7DD3FC,#4F46E5)',
    brightness: 1.06,
    contrast: 1.06,
    saturation: 1.08,
    sepia: 0,
    grayscale: 0,
    hueRotate: 12,
    temperature: -0.4,
    beauty: 0,
    faceEnhance: 0.1,
    vignette: 0.1,
  },
  {
    id: 'pastel_dream',
    label: 'Pastel Dream',
    category: 'color',
    swatch: 'linear-gradient(135deg,#FBCFE8,#C4B5FD)',
    brightness: 1.1,
    contrast: 0.9,
    saturation: 1.16,
    sepia: 0.05,
    grayscale: 0,
    hueRotate: 6,
    temperature: 0.12,
    beauty: 0.35,
    faceEnhance: 0.15,
    vignette: 0,
  },
  {
    id: 'vintage',
    label: 'Vintage 90s',
    category: 'color',
    swatch: 'linear-gradient(135deg,#CA8A04,#78350F)',
    brightness: 1.04,
    contrast: 0.96,
    saturation: 0.88,
    sepia: 0.42,
    grayscale: 0,
    hueRotate: -2,
    temperature: 0.25,
    beauty: 0,
    faceEnhance: 0,
    vignette: 0.28,
    grain: true,
  },
  {
    id: 'neon_night',
    label: 'Neon Night',
    category: 'color',
    swatch: 'linear-gradient(135deg,#00CFE8,#713BFF)',
    brightness: 1.04,
    contrast: 1.24,
    saturation: 1.46,
    sepia: 0,
    grayscale: 0,
    hueRotate: -16,
    temperature: -0.25,
    beauty: 0,
    faceEnhance: 0.2,
    vignette: 0.24,
  },
  {
    id: 'crisp_hd',
    label: 'Crisp Studio',
    category: 'face',
    swatch: 'linear-gradient(135deg,#F8FAFC,#155EEF)',
    brightness: 1.03,
    contrast: 1.22,
    saturation: 1.1,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
    temperature: 0,
    beauty: 0.15,
    faceEnhance: 0.65,
    vignette: 0.1,
  },
  {
    id: 'noir',
    label: 'Noir B&W',
    category: 'color',
    swatch: 'linear-gradient(135deg,#F8FAFC,#18181B)',
    brightness: 1.02,
    contrast: 1.32,
    saturation: 0,
    sepia: 0.04,
    grayscale: 1,
    hueRotate: 0,
    temperature: 0,
    beauty: 0,
    faceEnhance: 0.25,
    vignette: 0.32,
    grain: true,
  },
];

export interface ResolvedFilterUniforms {
  brightness: number; // multiplier around 1.0
  contrast: number; // multiplier around 1.0
  saturation: number; // multiplier around 1.0
  temperature: number; // -1.0 to +1.0
  sepia: number; // 0.0 to 1.0
  grayscale: number; // 0.0 to 1.0
  hueRotateRad: number; // radians
  hueRotateDeg: number; // degrees
  beauty: number; // 0.0 to 1.0
  faceEnhance: number; // 0.0 to 1.0
  backgroundBlur: number; // 0.0 to 1.0
  vignette: number; // 0.0 to 1.0
  grain: number; // 0.0 to 1.0
  isNeutral: boolean;
}

export function clampAdj(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function getSharedFilterPreset(id?: string | null): SharedFilterPreset {
  return SHARED_VIDEO_FILTER_PRESETS.find((p) => p.id === id) || SHARED_VIDEO_FILTER_PRESETS[0];
}

export function sanitizeFilterAdjustments(raw: Partial<VideoFilterAdjustments>): VideoFilterAdjustments {
  const preset = getSharedFilterPreset(raw.presetId);
  return {
    presetId: preset.id,
    intensity: clampAdj(raw.intensity ?? 100, 0, 100),
    beauty: clampAdj(raw.beauty ?? 0, 0, 100),
    faceEnhance: clampAdj(raw.faceEnhance ?? 0, 0, 100),
    brightness: clampAdj(raw.brightness ?? 0, -50, 50),
    contrast: clampAdj(raw.contrast ?? 0, -50, 50),
    saturation: clampAdj(raw.saturation ?? 0, -50, 50),
    temperature: clampAdj(raw.temperature ?? 0, -50, 50),
    backgroundBlur: clampAdj(raw.backgroundBlur ?? 0, 0, 100),
    vignette: clampAdj(raw.vignette ?? 0, 0, 100),
    grain: Boolean(raw.grain),
  };
}

/**
 * Resolves preset + intensity + user adjustment sliders into exact normalized GPU shader uniforms.
 * Guarantees 1:1 parity between live WebGL preview, WebRTC call output, Reel recording, and exported videos.
 */
export function resolveFilterUniforms(config: VideoFilterAdjustments): ResolvedFilterUniforms {
  const safe = sanitizeFilterAdjustments(config);
  const preset = getSharedFilterPreset(safe.presetId);
  const t = safe.intensity / 100;

  // Combine preset (scaled by intensity) with explicit manual adjustment sliders
  const brightness = Math.max(
    0.35,
    Math.min(1.85, lerp(1, preset.brightness, t) * (1 + safe.brightness / 100))
  );
  const contrast = Math.max(
    0.35,
    Math.min(2.0, lerp(1, preset.contrast, t) * (1 + safe.contrast / 100))
  );
  const saturation = Math.max(
    0,
    Math.min(2.4, lerp(1, preset.saturation, t) * (1 + safe.saturation / 100))
  );
  const temperature = Math.max(-1, Math.min(1, preset.temperature * t + safe.temperature / 50));
  const sepia = Math.max(0, Math.min(1, preset.sepia * t));
  const grayscale = Math.max(0, Math.min(1, preset.grayscale * t));
  const hueRotateDeg = preset.hueRotate * t;
  const hueRotateRad = (hueRotateDeg * Math.PI) / 180;
  const beauty = Math.max(0, Math.min(1, preset.beauty * t + safe.beauty / 100));
  const faceEnhance = Math.max(0, Math.min(1, preset.faceEnhance * t + safe.faceEnhance / 100));
  const backgroundBlur = Math.max(0, Math.min(1, safe.backgroundBlur / 100));
  const vignette = Math.max(0, Math.min(1, preset.vignette * t + safe.vignette / 100));
  const grain = safe.grain || (preset.grain && t > 0.2) ? Math.max(0.25, t) : 0;

  const isNeutral =
    Math.abs(brightness - 1) < 0.005 &&
    Math.abs(contrast - 1) < 0.005 &&
    Math.abs(saturation - 1) < 0.005 &&
    Math.abs(temperature) < 0.01 &&
    sepia < 0.005 &&
    grayscale < 0.005 &&
    Math.abs(hueRotateDeg) < 0.2 &&
    beauty < 0.01 &&
    faceEnhance < 0.01 &&
    backgroundBlur < 0.01 &&
    vignette < 0.01 &&
    grain < 0.01;

  return {
    brightness: Number(brightness.toFixed(4)),
    contrast: Number(contrast.toFixed(4)),
    saturation: Number(saturation.toFixed(4)),
    temperature: Number(temperature.toFixed(4)),
    sepia: Number(sepia.toFixed(4)),
    grayscale: Number(grayscale.toFixed(4)),
    hueRotateRad: Number(hueRotateRad.toFixed(5)),
    hueRotateDeg: Number(hueRotateDeg.toFixed(2)),
    beauty: Number(beauty.toFixed(4)),
    faceEnhance: Number(faceEnhance.toFixed(4)),
    backgroundBlur: Number(backgroundBlur.toFixed(4)),
    vignette: Number(vignette.toFixed(4)),
    grain: Number(grain.toFixed(4)),
    isNeutral,
  };
}

export function isFilterConfigNeutral(config: VideoFilterAdjustments): boolean {
  return resolveFilterUniforms(config).isNeutral;
}

/**
 * Generates an accurate CSS filter approximation for fast non-WebGL thumbnails & fallback previews.
 * Matches resolveFilterUniforms() closely (note: temperature/beauty/backgroundBlur are rendered natively by WebGL).
 */
export function buildCssFilterFromAdjustments(
  config: VideoFilterAdjustments,
  lowPower = false
): string {
  const u = resolveFilterUniforms(config);
  if (u.isNeutral) return 'none';

  const parts: string[] = [];
  const effBrightness = u.brightness + u.faceEnhance * 0.06;
  const effContrast = u.contrast + u.faceEnhance * 0.05 - u.beauty * 0.03;
  const effSepia = Math.min(1, u.sepia + Math.max(0, u.temperature) * 0.28);
  const effHue = u.hueRotateDeg + (u.temperature < 0 ? Math.abs(u.temperature) * 14 : 0);
  const softBlur = lowPower ? 0 : u.beauty * 0.6;

  if (Math.abs(effBrightness - 1) > 0.005) parts.push(`brightness(${effBrightness.toFixed(2)})`);
  if (Math.abs(effContrast - 1) > 0.005) parts.push(`contrast(${effContrast.toFixed(2)})`);
  if (Math.abs(u.saturation - 1) > 0.005) parts.push(`saturate(${u.saturation.toFixed(2)})`);
  if (effSepia > 0.005) parts.push(`sepia(${effSepia.toFixed(2)})`);
  if (u.grayscale > 0.005) parts.push(`grayscale(${u.grayscale.toFixed(2)})`);
  if (Math.abs(effHue) > 0.2) parts.push(`hue-rotate(${Math.round(effHue)}deg)`);
  if (softBlur > 0.06) parts.push(`blur(${softBlur.toFixed(2)}px)`);

  return parts.length ? parts.join(' ') : 'none';
}

export function describeActiveFilter(config: VideoFilterAdjustments): string {
  const preset = getSharedFilterPreset(config.presetId);
  const u = resolveFilterUniforms(config);
  if (u.isNeutral) return 'Original';
  const extras: string[] = [];
  if (config.beauty > 0) extras.push(`Beauty ${config.beauty}%`);
  if (config.faceEnhance > 0) extras.push(`Face ${config.faceEnhance}%`);
  if (config.backgroundBlur > 0) extras.push(`Blur ${config.backgroundBlur}%`);
  if (config.temperature !== 0) extras.push(config.temperature > 0 ? 'Warm' : 'Cool');
  if (preset.id === 'normal') {
    return extras.length ? extras.join(' · ') : 'Custom Adjust';
  }
  return extras.length ? `${preset.label} · ${extras[0]}` : `${preset.label}`;
}

/**
 * Maps legacy CallEffectsState (Video Calling overlay) into shared VideoFilterAdjustments
 * so Video Calls execute on the exact same WebGL/Canvas filter engine as Reels & Long Videos.
 */
export function callEffectsStateToVideoAdjustments(
  state: Pick<
    CallEffectsState,
    | 'lighting'
    | 'colorGrade'
    | 'portrait'
    | 'background'
    | 'intensity'
    | 'rawBypass'
    | 'beautyLevel'
    | 'faceEnhanceLevel'
    | 'brightnessAdj'
    | 'contrastAdj'
    | 'saturationAdj'
    | 'temperatureAdj'
  >
): VideoFilterAdjustments {
  if (state.rawBypass) {
    return { ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS };
  }
  const t = clampAdj(state.intensity, 0, 100) / 100;

  let presetId: SharedFilterPresetId = 'normal';
  if (state.colorGrade === 'teal_orange') presetId = 'teal_orange';
  else if (state.colorGrade === 'monochrome_classic') presetId = 'noir';
  else if (state.colorGrade === 'pastel_dream') presetId = 'pastel_dream';
  else if (state.colorGrade === 'neon_night') presetId = 'neon_night';
  else if (state.colorGrade === 'high_contrast_crisp') presetId = 'crisp_hd';
  else if (state.colorGrade === 'film_grain') presetId = 'vintage';
  else if (state.lighting === 'golden_hour') presetId = 'golden_hour';
  else if (state.lighting === 'warm_cinema') presetId = 'warm_cinema';
  else if (state.lighting === 'cool_studio') presetId = 'cool_studio';
  else if (state.lighting === 'daylight_boost') presetId = 'daylight';
  else if (state.lighting === 'soft_glow') presetId = 'soft_glow';
  else if (state.lighting === 'low_light_denoise') presetId = 'low_light';
  else if (state.lighting === 'auto_exposure') presetId = 'daylight';

  let beauty = clampAdj(state.beautyLevel ?? 0, 0, 100);
  if (state.portrait === 'skin_smoothing') beauty = Math.max(beauty, Math.round(75 * t));
  if (state.portrait === 'under_eye_soften') beauty = Math.max(beauty, Math.round(50 * t));

  let faceEnhance = clampAdj(state.faceEnhanceLevel ?? 0, 0, 100);
  if (state.portrait === 'eye_brighten') faceEnhance = Math.max(faceEnhance, Math.round(75 * t));
  if (state.portrait === 'sharpness_clarity') faceEnhance = Math.max(faceEnhance, Math.round(80 * t));

  let backgroundBlur = 0;
  if (state.background === 'soft_blur') backgroundBlur = Math.round(50 * t);
  else if (state.background === 'heavy_blur') backgroundBlur = Math.round(92 * t);

  return sanitizeFilterAdjustments({
    presetId,
    intensity: presetId === 'normal' ? 100 : clampAdj(state.intensity, 0, 100),
    beauty,
    faceEnhance,
    brightness: state.brightnessAdj ?? 0,
    contrast: state.contrastAdj ?? 0,
    saturation: state.saturationAdj ?? 0,
    temperature: state.temperatureAdj ?? 0,
    backgroundBlur,
    vignette: presetId === 'noir' ? 25 : 0,
    grain: state.colorGrade === 'film_grain',
  });
}
