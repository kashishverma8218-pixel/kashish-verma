import React, { useRef, useState } from 'react';
import {
  Sparkles,
  Image as ImageIcon,
  Smile,
  Sliders,
  RotateCcw,
  X,
  ShieldCheck,
  Upload,
  Maximize2,
  Columns2,
  Focus,
  Zap,
} from 'lucide-react';
import {
  AR_OVERLAY_PRESETS,
  AUDIO_MODE_PRESETS,
  BACKGROUND_PRESETS,
  CallEffectsState,
  CallEffectsTab,
  COLOR_GRADE_PRESETS,
  GESTURE_PRESETS,
  GestureId,
  LIGHTING_PRESETS,
  PORTRAIT_PRESETS,
  REACTION_PRESETS,
  ReactionId,
  SOLID_STUDIO_COLORS,
} from '../../types/callEffects';
import {
  buildCssFilterString,
  validateBackgroundImageFile,
} from '../../services/callEffectsHelpers';

type FilterSubCategory = 'lighting' | 'color' | 'portrait' | 'adjust' | 'ar';

interface CallEffectsTrayProps {
  isOpen: boolean;
  isVideoCall: boolean;
  state: CallEffectsState;
  lowPowerReason: string | null;
  onClose: () => void;
  onUpdate: (patch: Partial<CallEffectsState>) => void;
  onResetAll: () => void;
  onTriggerReaction: (id: ReactionId) => void;
  onTriggerGesture: (id: GestureId) => void;
  onDropSticker: (emoji: string) => void;
  onToggleSpotlight: () => void;
  onToggleSplitMode: () => void;
  onBgError: (msg: string) => void;
}

export const CallEffectsTray: React.FC<CallEffectsTrayProps> = ({
  isOpen,
  isVideoCall,
  state,
  lowPowerReason,
  onClose,
  onUpdate,
  onResetAll,
  onTriggerReaction,
  onTriggerGesture,
  onDropSticker,
  onToggleSpotlight,
  onToggleSplitMode,
  onBgError,
}) => {
  const [activeTab, setActiveTab] = useState<CallEffectsTab>(isVideoCall ? 'filters' : 'audio');
  const [filterSub, setFilterSub] = useState<FilterSubCategory>('lighting');
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const tabs: { id: CallEffectsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'filters', label: 'Filters', icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: 'backgrounds', label: 'Backgrounds', icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: 'reactions', label: 'Reactions', icon: <Smile className="h-3.5 w-3.5" /> },
    { id: 'audio', label: 'Audio', icon: <Sliders className="h-3.5 w-3.5" /> },
  ];

  const handleUploadBg = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const validation = validateBackgroundImageFile({ type: file.type, size: file.size });
    if (!validation.ok) {
      onBgError(validation.error || 'Invalid image file.');
      return;
    }
    if (state.customBackgroundUrl && state.customBackgroundUrl.startsWith('blob:')) {
      URL.revokeObjectURL(state.customBackgroundUrl);
    }
    const url = URL.createObjectURL(file);
    onUpdate({
      background: 'custom_image',
      customBackgroundUrl: url,
      rawBypass: false,
    });
  };

  const renderFilterCarousel = () => {
    const showIntensity = activeTab === 'filters' || activeTab === 'backgrounds';
    return (
      <>
        {showIntensity && (
          <div className="mb-3 px-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-white/75 mb-1.5">
              <span>Effect Intensity</span>
              <span className="font-mono tabular-nums text-[#00CFE8]">{state.intensity}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={state.intensity}
              aria-label="Effect intensity"
              onChange={(e) => onUpdate({ intensity: Number(e.target.value), rawBypass: false })}
              className="w-full h-1.5 rounded-full bg-white/20 accent-[#00CFE8] cursor-pointer"
            />
          </div>
        )}
      </>
    );
  };

  const activeFilterList =
    filterSub === 'lighting'
      ? LIGHTING_PRESETS
      : filterSub === 'color'
        ? COLOR_GRADE_PRESETS
        : filterSub === 'portrait'
          ? PORTRAIT_PRESETS
          : AR_OVERLAY_PRESETS;

  const isPresetSelected = (category: FilterSubCategory, id: string): boolean => {
    if (category === 'lighting') return state.lighting === id;
    if (category === 'color') return state.colorGrade === id;
    if (category === 'portrait') return state.portrait === id;
    return state.arOverlay === id;
  };

  const selectFilterPreset = (category: FilterSubCategory, id: string) => {
    if (category === 'lighting') onUpdate({ lighting: id as CallEffectsState['lighting'], rawBypass: false });
    else if (category === 'color') onUpdate({ colorGrade: id as CallEffectsState['colorGrade'], rawBypass: false });
    else if (category === 'portrait') onUpdate({ portrait: id as CallEffectsState['portrait'], rawBypass: false });
    else onUpdate({ arOverlay: id as CallEffectsState['arOverlay'], rawBypass: false });
  };

  return (
    <div
      role="region"
      aria-label="Call effects tray"
      className="relative z-30 mx-auto w-full max-w-xl px-3 pb-2"
    >
      <div className="rounded-3xl border border-white/15 bg-[#080D1C]/80 backdrop-blur-2xl shadow-2xl overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 text-[#00CFE8] shrink-0" />
            <span className="text-sm font-bold tracking-tight">Effects</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 shrink-0">
              <ShieldCheck className="h-3 w-3" />
              On-device
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onResetAll}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-white/90 cursor-pointer transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close effects tray"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white/80 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Low-battery / reduced-motion fallback banner */}
        {lowPowerReason && (
          <div className="flex items-center gap-1.5 bg-amber-500/15 border-b border-amber-400/20 px-4 py-1.5 text-[11px] font-medium text-amber-200">
            <Zap className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{lowPowerReason}</span>
          </div>
        )}

        {/* Segmented 4-Tab Bar */}
        <div className="grid grid-cols-4 gap-1 px-3 pt-2.5 pb-2">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-md'
                    : 'bg-white/5 hover:bg-white/10 text-white/70'
                }`}
              >
                {tab.icon}
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tab Body */}
        <div className="px-4 pb-3.5 pt-1 max-h-[260px] overflow-y-auto">
          {activeTab === 'filters' && (
            <div>
              {/* Sub-category switcher */}
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'lighting', label: 'Lighting' },
                      { id: 'color', label: 'Color' },
                      { id: 'portrait', label: 'Portrait' },
                      { id: 'adjust', label: 'Adjust' },
                      { id: 'ar', label: 'AR' },
                    ] as const
                  ).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setFilterSub(sub.id)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                        filterSub === sub.id
                          ? 'bg-white text-[#080D1C]'
                          : 'bg-white/10 text-white/70 hover:bg-white/15'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>

                {filterSub === 'portrait' && (
                  <button
                    type="button"
                    onClick={() => onUpdate({ autoFraming: !state.autoFraming, rawBypass: false })}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold shrink-0 cursor-pointer border transition-colors ${
                      state.autoFraming
                        ? 'bg-[#00CFE8]/20 border-[#00CFE8] text-[#00CFE8]'
                        : 'bg-white/5 border-white/15 text-white/75'
                    }`}
                  >
                    <Maximize2 className="h-3 w-3" />
                    Center Stage
                  </button>
                )}
              </div>

              {filterSub === 'adjust' ? (
                <div className="space-y-2.5 pt-1">
                  {!isVideoCall && (
                    <p className="text-[11px] text-amber-200/85">
                      Video adjustments transmit live once your camera is on during a video call.
                    </p>
                  )}
                  {(
                    [
                      { key: 'beautyLevel', label: 'Beauty & Skin Smooth', min: 0, max: 100, suffix: '%', value: state.beautyLevel ?? 0 },
                      { key: 'faceEnhanceLevel', label: 'Face Enhancement', min: 0, max: 100, suffix: '%', value: state.faceEnhanceLevel ?? 0 },
                      { key: 'brightnessAdj', label: 'Brightness', min: -50, max: 50, suffix: '', value: state.brightnessAdj ?? 0 },
                      { key: 'contrastAdj', label: 'Contrast', min: -50, max: 50, suffix: '', value: state.contrastAdj ?? 0 },
                      { key: 'saturationAdj', label: 'Saturation', min: -50, max: 50, suffix: '', value: state.saturationAdj ?? 0 },
                      { key: 'temperatureAdj', label: 'Temperature (Cool / Warm)', min: -50, max: 50, suffix: '', value: state.temperatureAdj ?? 0 },
                    ] as const
                  ).map((item) => (
                    <div key={item.key} className="px-1">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-white/80 mb-1">
                        <span>{item.label}</span>
                        <span className="font-mono tabular-nums text-[#00CFE8]">
                          {item.min < 0 && item.value > 0 ? `+${item.value}` : item.value}
                          {item.suffix}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        step={1}
                        value={item.value}
                        aria-label={item.label}
                        onChange={(e) =>
                          onUpdate({
                            [item.key]: Number(e.target.value),
                            rawBypass: false,
                          } as Partial<CallEffectsState>)
                        }
                        className="w-full h-1.5 rounded-full bg-white/20 accent-[#00CFE8] cursor-pointer"
                      />
                    </div>
                  ))}
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdate({
                          beautyLevel: 0,
                          faceEnhanceLevel: 0,
                          brightnessAdj: 0,
                          contrastAdj: 0,
                          saturationAdj: 0,
                          temperatureAdj: 0,
                        })
                      }
                      className="rounded-full bg-white/10 hover:bg-white/20 px-3 py-1 text-[10px] font-bold text-white/85 cursor-pointer"
                    >
                      Reset Adjustments
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {renderFilterCarousel()}

                  {!isVideoCall && (
                    <p className="mb-2 text-[11px] text-amber-200/85">
                      Video filters preview once your camera is on during a video call.
                    </p>
                  )}

                  {/* Horizontal scrollable circular thumbnail carousel */}
                  <div className="flex items-center gap-3 overflow-x-auto pb-1 no-scrollbar">
                    {activeFilterList.map((preset) => {
                      const selected = isPresetSelected(filterSub, preset.id);
                      const previewFilter =
                        filterSub === 'lighting'
                          ? buildCssFilterString({ ...state, lighting: preset.id as CallEffectsState['lighting'], rawBypass: false })
                          : filterSub === 'color'
                            ? buildCssFilterString({ ...state, colorGrade: preset.id as CallEffectsState['colorGrade'], rawBypass: false })
                            : filterSub === 'portrait'
                              ? buildCssFilterString({ ...state, portrait: preset.id as CallEffectsState['portrait'], rawBypass: false })
                              : 'none';
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => selectFilterPreset(filterSub, preset.id)}
                          className="flex flex-col items-center gap-1.5 shrink-0 w-16 cursor-pointer group"
                        >
                          <span
                            className={`relative flex h-12 w-12 items-center justify-center rounded-full border-2 transition-all overflow-hidden ${
                              selected
                                ? 'border-[#00CFE8] scale-105 shadow-[0_0_16px_rgba(0,207,232,0.45)]'
                                : 'border-white/20 group-hover:border-white/50'
                            }`}
                            style={{ background: preset.swatch, filter: previewFilter !== 'none' ? previewFilter : undefined }}
                          >
                            <span className="h-4 w-4 rounded-full bg-white/30 backdrop-blur-sm" />
                          </span>
                          <span className={`text-[10px] font-semibold text-center leading-tight line-clamp-1 ${selected ? 'text-[#00CFE8]' : 'text-white/75'}`}>
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'backgrounds' && (
            <div>
              {renderFilterCarousel()}

              <input
                ref={bgFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleUploadBg}
              />

              <div className="flex items-center gap-3 overflow-x-auto pb-1 no-scrollbar">
                {BACKGROUND_PRESETS.map((bg) => {
                  const selected = state.background === bg.id;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => {
                        if (bg.requiresUpload) {
                          bgFileInputRef.current?.click();
                        } else {
                          onUpdate({ background: bg.id, rawBypass: false });
                        }
                      }}
                      className="flex flex-col items-center gap-1.5 shrink-0 w-16 cursor-pointer group"
                    >
                      <span
                        className={`relative flex h-12 w-12 items-center justify-center rounded-full border-2 transition-all overflow-hidden ${
                          selected
                            ? 'border-[#00CFE8] scale-105 shadow-[0_0_16px_rgba(0,207,232,0.45)]'
                            : 'border-white/20 group-hover:border-white/50'
                        }`}
                        style={
                          bg.id === 'custom_image' && state.customBackgroundUrl
                            ? { backgroundImage: `url(${state.customBackgroundUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
                            : { background: bg.swatch }
                        }
                      >
                        {bg.requiresUpload && !state.customBackgroundUrl && (
                          <Upload className="h-4 w-4 text-white" />
                        )}
                      </span>
                      <span className={`text-[10px] font-semibold text-center leading-tight line-clamp-1 ${selected ? 'text-[#00CFE8]' : 'text-white/75'}`}>
                        {bg.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {state.background === 'solid_studio' && (
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="text-[10px] font-semibold text-white/60">Studio tint:</span>
                  {SOLID_STUDIO_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select studio color ${hex}`}
                      onClick={() => onUpdate({ solidStudioColor: hex, rawBypass: false })}
                      className={`h-6 w-6 rounded-full border-2 cursor-pointer transition-transform ${
                        state.solidStudioColor === hex ? 'border-[#00CFE8] scale-110' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              )}

              <p className="mt-2 text-[10px] text-white/55">
                On-device portrait radial blur is applied directly to your outgoing video stream; studio backdrops remain local previews.
              </p>
            </div>
          )}

          {activeTab === 'reactions' && (
            <div className="space-y-3">
              {/* Tap-to-Send Reactions */}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/60 mb-1.5">
                  Tap-to-Send Reactions
                </div>
                <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
                  {REACTION_PRESETS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onTriggerReaction(r.id)}
                      className="flex flex-col items-center gap-1 rounded-2xl bg-white/10 hover:bg-white/20 px-3 py-2 shrink-0 cursor-pointer active:scale-90 transition-all"
                    >
                      <span className="text-2xl leading-none">{r.emoji}</span>
                      <span className="text-[10px] font-semibold text-white/80">{r.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Gesture Quick-Triggers */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/60">
                    Gesture Effects (Quick-Trigger)
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {GESTURE_PRESETS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onTriggerGesture(g.id)}
                      className="flex items-center gap-2 rounded-xl bg-white/8 hover:bg-white/15 border border-white/10 px-2.5 py-2 text-left cursor-pointer active:scale-95 transition-all"
                    >
                      <span className="text-lg leading-none">{g.emoji}</span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-white truncate">{g.label}</div>
                        <div className="text-[9px] text-white/60 truncate">{g.effectLabel}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Co-Presence Mini-Effects */}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/60 mb-1.5">
                  Co-Presence
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={onToggleSpotlight}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold cursor-pointer border transition-colors ${
                      state.spotlightLocal
                        ? 'bg-[#155EEF] border-[#00CFE8] text-white'
                        : 'bg-white/10 border-white/15 text-white/85 hover:bg-white/15'
                    }`}
                  >
                    <Focus className="h-3.5 w-3.5" />
                    Spotlight
                  </button>
                  <button
                    type="button"
                    onClick={onToggleSplitMode}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold cursor-pointer border transition-colors ${
                      state.splitMode
                        ? 'bg-[#713BFF] border-[#00CFE8] text-white'
                        : 'bg-white/10 border-white/15 text-white/85 hover:bg-white/15'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    Split View
                  </button>
                  <button
                    type="button"
                    onClick={() => onDropSticker('✨')}
                    className="inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 px-3 py-1.5 text-[11px] font-semibold text-white/85 cursor-pointer"
                  >
                    ✨ Drop Sticker
                  </button>
                </div>
                <p className="mt-1.5 text-[10px] text-white/50">
                  Reactions, stickers &amp; layout sync directly peer-to-peer over your call.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'audio' && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-3 overflow-x-auto pb-1 no-scrollbar">
                {AUDIO_MODE_PRESETS.map((mode) => {
                  const selected = state.audioMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() =>
                        onUpdate({
                          audioMode: selected && mode.isFun ? 'voice_clarity' : mode.id,
                          rawBypass: false,
                        })
                      }
                      className="flex flex-col items-center gap-1.5 shrink-0 w-18 cursor-pointer group"
                    >
                      <span
                        className={`flex h-12 w-12 items-center justify-center rounded-full border-2 text-xs font-bold transition-all ${
                          selected
                            ? 'border-[#00CFE8] scale-105 shadow-[0_0_16px_rgba(0,207,232,0.45)]'
                            : 'border-white/20 group-hover:border-white/50'
                        }`}
                        style={{ background: mode.swatch }}
                      >
                        {mode.isFun ? 'FX' : 'HD'}
                      </span>
                      <span className={`text-[10px] font-semibold text-center leading-tight ${selected ? 'text-[#00CFE8]' : 'text-white/75'}`}>
                        {mode.label}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-[11px] text-white/75">
                {AUDIO_MODE_PRESETS.find((m) => m.id === state.audioMode)?.subtitle ||
                  'Voice Clarity enabled by default.'}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
