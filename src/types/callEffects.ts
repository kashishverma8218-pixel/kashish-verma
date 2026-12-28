export type CallEffectsTab = 'filters' | 'backgrounds' | 'reactions' | 'audio';

export type LightingFilterId =
  | 'none'
  | 'soft_glow'
  | 'daylight_boost'
  | 'warm_cinema'
  | 'golden_hour'
  | 'cool_studio'
  | 'low_light_denoise'
  | 'auto_exposure';

export type ColorGradeFilterId =
  | 'none'
  | 'film_grain'
  | 'teal_orange'
  | 'monochrome_classic'
  | 'pastel_dream'
  | 'neon_night'
  | 'high_contrast_crisp';

export type PortraitFilterId =
  | 'none'
  | 'skin_smoothing'
  | 'eye_brighten'
  | 'under_eye_soften'
  | 'sharpness_clarity';

export type ArOverlayId =
  | 'none'
  | 'dynamic_sunglasses'
  | 'seasonal_frame'
  | 'line_art_halo'
  | 'pixel_retro'
  | 'sparkle_aura'
  | 'comic_sketch';

export type BackgroundEffectId =
  | 'none'
  | 'soft_blur'
  | 'heavy_blur'
  | 'solid_studio'
  | 'custom_image'
  | 'rainy_window'
  | 'sunset_terrace'
  | 'neon_loft'
  | 'cozy_library';

export type ReactionId =
  | 'heart'
  | 'fire'
  | 'clap'
  | 'laugh'
  | 'hundred'
  | 'party';

export type GestureId =
  | 'thumbs_up'
  | 'heart_hands'
  | 'peace_sign'
  | 'wave';

export type AudioEffectModeId =
  | 'voice_clarity'
  | 'studio_warmth'
  | 'echo_hall'
  | 'radio_vintage'
  | 'deep_bass'
  | 'helium'
  | 'raw';

export interface CallFilterPreset<T extends string = string> {
  id: T;
  label: string;
  category: 'lighting' | 'color' | 'portrait' | 'ar';
  swatch: string; // CSS gradient/color for circular carousel preview
  cssBase?: string;
}

export interface BackgroundPreset {
  id: BackgroundEffectId;
  label: string;
  swatch: string;
  animated?: boolean;
  requiresUpload?: boolean;
}

export interface ReactionPreset {
  id: ReactionId;
  label: string;
  emoji: string;
  color: string;
}

export interface GesturePreset {
  id: GestureId;
  label: string;
  emoji: string;
  effectLabel: string;
  color: string;
}

export interface AudioModePreset {
  id: AudioEffectModeId;
  label: string;
  subtitle: string;
  swatch: string;
  isFun?: boolean;
}

export interface CallEffectsState {
  lighting: LightingFilterId;
  colorGrade: ColorGradeFilterId;
  portrait: PortraitFilterId;
  arOverlay: ArOverlayId;
  autoFraming: boolean;
  background: BackgroundEffectId;
  customBackgroundUrl: string | null;
  solidStudioColor: string;
  intensity: number; // 0-100 single shared slider
  audioMode: AudioEffectModeId;
  spotlightLocal: boolean;
  splitMode: boolean;
  rawBypass: boolean;
  beautyLevel?: number; // 0-100 skin smoothing
  faceEnhanceLevel?: number; // 0-100 midtone face lift & clarity
  brightnessAdj?: number; // -50 to +50
  contrastAdj?: number; // -50 to +50
  saturationAdj?: number; // -50 to +50
  temperatureAdj?: number; // -50 (cool) to +50 (warm)
}

export const DEFAULT_CALL_EFFECTS_STATE: CallEffectsState = {
  lighting: 'none',
  colorGrade: 'none',
  portrait: 'none',
  arOverlay: 'none',
  autoFraming: false,
  background: 'none',
  customBackgroundUrl: null,
  solidStudioColor: '#0F1E3D',
  intensity: 65,
  audioMode: 'voice_clarity', // Voice Clarity ON by default
  spotlightLocal: false,
  splitMode: false,
  rawBypass: false,
  beautyLevel: 0,
  faceEnhanceLevel: 0,
  brightnessAdj: 0,
  contrastAdj: 0,
  saturationAdj: 0,
  temperatureAdj: 0,
};

export const SOLID_STUDIO_COLORS = [
  '#0F1E3D',
  '#155EEF',
  '#3A1D6E',
  '#0F3D3E',
  '#2D2A32',
  '#F5EFE6',
] as const;

export const LIGHTING_PRESETS: CallFilterPreset<LightingFilterId>[] = [
  { id: 'none', label: 'Off', category: 'lighting', swatch: 'linear-gradient(135deg,#1E293B,#0F172A)' },
  { id: 'soft_glow', label: 'Soft Glow', category: 'lighting', swatch: 'linear-gradient(135deg,#FDE68A,#FBCFE8)' },
  { id: 'daylight_boost', label: 'Daylight', category: 'lighting', swatch: 'linear-gradient(135deg,#E0F2FE,#FEF9C3)' },
  { id: 'warm_cinema', label: 'Warm Cinema', category: 'lighting', swatch: 'linear-gradient(135deg,#F59E0B,#7C2D12)' },
  { id: 'golden_hour', label: 'Golden Hour', category: 'lighting', swatch: 'linear-gradient(135deg,#FDBA74,#EA580C)' },
  { id: 'cool_studio', label: 'Cool Studio', category: 'lighting', swatch: 'linear-gradient(135deg,#38BDF8,#1D4ED8)' },
  { id: 'low_light_denoise', label: 'Low-Light', category: 'lighting', swatch: 'linear-gradient(135deg,#334155,#60A5FA)' },
  { id: 'auto_exposure', label: 'Auto Exposure', category: 'lighting', swatch: 'linear-gradient(135deg,#F1F5F9,#64748B)' },
];

export const COLOR_GRADE_PRESETS: CallFilterPreset<ColorGradeFilterId>[] = [
  { id: 'none', label: 'Off', category: 'color', swatch: 'linear-gradient(135deg,#1E293B,#0F172A)' },
  { id: 'film_grain', label: 'Film Grain', category: 'color', swatch: 'linear-gradient(135deg,#A8A29E,#44403C)' },
  { id: 'teal_orange', label: 'Teal & Orange', category: 'color', swatch: 'linear-gradient(135deg,#0891B2,#EA580C)' },
  { id: 'monochrome_classic', label: 'Monochrome', category: 'color', swatch: 'linear-gradient(135deg,#F8FAFC,#18181B)' },
  { id: 'pastel_dream', label: 'Pastel Dream', category: 'color', swatch: 'linear-gradient(135deg,#FBCFE8,#C4B5FD)' },
  { id: 'neon_night', label: 'Neon Night', category: 'color', swatch: 'linear-gradient(135deg,#00CFE8,#713BFF)' },
  { id: 'high_contrast_crisp', label: 'Crisp Contrast', category: 'color', swatch: 'linear-gradient(135deg,#FFFFFF,#020617)' },
];

export const PORTRAIT_PRESETS: CallFilterPreset<PortraitFilterId>[] = [
  { id: 'none', label: 'Natural', category: 'portrait', swatch: 'linear-gradient(135deg,#1E293B,#0F172A)' },
  { id: 'skin_smoothing', label: 'Smooth', category: 'portrait', swatch: 'linear-gradient(135deg,#FECACA,#FDE68A)' },
  { id: 'eye_brighten', label: 'Eye Brighten', category: 'portrait', swatch: 'linear-gradient(135deg,#BAE6FD,#FFFFFF)' },
  { id: 'under_eye_soften', label: 'Soften', category: 'portrait', swatch: 'linear-gradient(135deg,#FDE2E4,#E2ECE9)' },
  { id: 'sharpness_clarity', label: 'Clarity', category: 'portrait', swatch: 'linear-gradient(135deg,#94A3B8,#155EEF)' },
];

export const AR_OVERLAY_PRESETS: CallFilterPreset<ArOverlayId>[] = [
  { id: 'none', label: 'None', category: 'ar', swatch: 'linear-gradient(135deg,#1E293B,#0F172A)' },
  { id: 'dynamic_sunglasses', label: 'Shades', category: 'ar', swatch: 'linear-gradient(135deg,#0F172A,#00CFE8)' },
  { id: 'seasonal_frame', label: 'Season Frame', category: 'ar', swatch: 'linear-gradient(135deg,#F43F5E,#F59E0B)' },
  { id: 'line_art_halo', label: 'Halo', category: 'ar', swatch: 'linear-gradient(135deg,#FEF08A,#00CFE8)' },
  { id: 'pixel_retro', label: 'Pixel Retro', category: 'ar', swatch: 'linear-gradient(135deg,#10B981,#155EEF)' },
  { id: 'sparkle_aura', label: 'Sparkle Aura', category: 'ar', swatch: 'linear-gradient(135deg,#C4B5FD,#00CFE8)' },
  { id: 'comic_sketch', label: 'Comic Sketch', category: 'ar', swatch: 'linear-gradient(135deg,#FDE047,#111827)' },
];

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'none', label: 'Original', swatch: 'linear-gradient(135deg,#1E293B,#0F172A)' },
  { id: 'soft_blur', label: 'Soft Blur', swatch: 'radial-gradient(circle,#94A3B8,#1E293B)' },
  { id: 'heavy_blur', label: 'Heavy Blur', swatch: 'radial-gradient(circle,#CBD5E1,#0F172A)' },
  { id: 'solid_studio', label: 'Studio Color', swatch: 'linear-gradient(135deg,#155EEF,#0F1E3D)' },
  { id: 'custom_image', label: 'Custom Image', swatch: 'linear-gradient(135deg,#334155,#475569)', requiresUpload: true },
  { id: 'rainy_window', label: 'Rainy Window', swatch: 'linear-gradient(160deg,#1E3A5F,#334155,#0B132B)', animated: true },
  { id: 'sunset_terrace', label: 'Sunset Terrace', swatch: 'linear-gradient(160deg,#7C2D12,#EA580C,#FBBF24)', animated: true },
  { id: 'neon_loft', label: 'Neon Loft', swatch: 'linear-gradient(160deg,#080D1C,#713BFF,#00CFE8)', animated: true },
  { id: 'cozy_library', label: 'Cozy Library', swatch: 'linear-gradient(160deg,#3B2314,#78350F,#D97706)', animated: true },
];

export const REACTION_PRESETS: ReactionPreset[] = [
  { id: 'heart', label: 'Heart', emoji: '❤️', color: '#F43F5E' },
  { id: 'fire', label: 'Fire', emoji: '🔥', color: '#F97316' },
  { id: 'clap', label: 'Clap', emoji: '👏', color: '#FACC15' },
  { id: 'laugh', label: 'Laugh', emoji: '😂', color: '#38BDF8' },
  { id: 'hundred', label: '100%', emoji: '💯', color: '#10B981' },
  { id: 'party', label: 'Party', emoji: '🎉', color: '#A855F7' },
];

export const GESTURE_PRESETS: GesturePreset[] = [
  { id: 'thumbs_up', label: 'Thumbs Up', emoji: '👍', effectLabel: 'Gold sparks', color: '#FBBF24' },
  { id: 'heart_hands', label: 'Heart Hands', emoji: '🫶', effectLabel: 'Glowing hearts', color: '#FB7185' },
  { id: 'peace_sign', label: 'Peace Sign', emoji: '✌️', effectLabel: 'Sparkle shimmer', color: '#00CFE8' },
  { id: 'wave', label: 'Wave', emoji: '👋', effectLabel: 'Neon ripple', color: '#713BFF' },
];

export const AUDIO_MODE_PRESETS: AudioModePreset[] = [
  { id: 'voice_clarity', label: 'Voice Clarity', subtitle: 'Default noise reduction & vocal focus', swatch: 'linear-gradient(135deg,#155EEF,#00CFE8)' },
  { id: 'studio_warmth', label: 'Studio Warmth', subtitle: 'Podcast EQ presence', swatch: 'linear-gradient(135deg,#D97706,#78350F)' },
  { id: 'raw', label: 'Raw Mic', subtitle: 'Bypass audio shaping', swatch: 'linear-gradient(135deg,#475569,#1E293B)' },
  { id: 'echo_hall', label: 'Echo Hall', subtitle: 'Subtle room ambience', swatch: 'linear-gradient(135deg,#713BFF,#1E1B4B)', isFun: true },
  { id: 'radio_vintage', label: 'Radio', subtitle: 'Warm vintage broadcast', swatch: 'linear-gradient(135deg,#B45309,#292524)', isFun: true },
  { id: 'deep_bass', label: 'Deep Bass', subtitle: 'Low-end vocal warmth', swatch: 'linear-gradient(135deg,#0EA5E9,#0F172A)', isFun: true },
  { id: 'helium', label: 'Bright Air', subtitle: 'Playful high-frequency lift', swatch: 'linear-gradient(135deg,#EC4899,#8B5CF6)', isFun: true },
];

export type CallEffectEvent =
  | { type: 'reaction'; reaction: ReactionId; senderId: string; ts: number }
  | { type: 'gesture'; gesture: GestureId; senderId: string; ts: number }
  | { type: 'sticker'; emoji: string; senderId: string; ts: number }
  | { type: 'layout'; spotlight: boolean; splitMode: boolean; senderId: string; ts: number };

export interface FloatingOverlayItem {
  id: string;
  kind: 'reaction' | 'gesture';
  emoji: string;
  color: string;
  label: string;
  xPercent: number;
  createdAt: number;
  durationMs: number;
  fromPeer?: boolean;
}

export interface PinnedStickerItem {
  id: string;
  emoji: string;
  senderLabel: string;
  expiresAt: number;
}
