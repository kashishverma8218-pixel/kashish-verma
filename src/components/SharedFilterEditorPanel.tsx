import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  SlidersHorizontal,
  RotateCcw,
  Check,
  Film,
  Loader2,
  Download,
} from 'lucide-react';
import {
  DEFAULT_VIDEO_FILTER_ADJUSTMENTS,
  describeActiveFilter,
  isFilterConfigNeutral,
  SHARED_VIDEO_FILTER_PRESETS,
  SharedFilterCategory,
  VideoFilterAdjustments,
} from '../types/videoFilters';

interface SharedFilterEditorPanelProps {
  value: VideoFilterAdjustments;
  onChange: (next: VideoFilterAdjustments) => void;
  /** 'dark' for live camera studio overlay; 'surface' for upload/edit panels */
  variant?: 'dark' | 'surface';
  /** Compact mode slightly tightens spacing for mobile camera bottom tray */
  compact?: boolean;
  /** Optional real export-baking action for uploaded Reels & Long Videos */
  onExportFilteredVideo?: () => void;
  isExporting?: boolean;
  exportProgress?: number;
  exportStatusMessage?: string | null;
  exportError?: string | null;
  isBaked?: boolean;
  exportLabel?: string;
}

const CATEGORY_TABS: { id: SharedFilterCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'beauty', label: 'Beauty' },
  { id: 'lighting', label: 'Lighting' },
  { id: 'color', label: 'Color' },
  { id: 'face', label: 'Face' },
];

export const SharedFilterEditorPanel: React.FC<SharedFilterEditorPanelProps> = ({
  value,
  onChange,
  variant = 'surface',
  compact = false,
  onExportFilteredVideo,
  isExporting = false,
  exportProgress = 0,
  exportStatusMessage = null,
  exportError = null,
  isBaked = false,
  exportLabel = 'Apply Filters to Video File',
}) => {
  const [mode, setMode] = useState<'filters' | 'adjust'>('filters');
  const [category, setCategory] = useState<SharedFilterCategory>('all');

  const isDark = variant === 'dark';
  const isNeutral = useMemo(() => isFilterConfigNeutral(value), [value]);
  const activeSummary = useMemo(() => describeActiveFilter(value), [value]);

  const filteredPresets = useMemo(() => {
    if (category === 'all') return SHARED_VIDEO_FILTER_PRESETS;
    return SHARED_VIDEO_FILTER_PRESETS.filter(
      (p) => p.id === 'normal' || p.category === category
    );
  }, [category]);

  const updateField = <K extends keyof VideoFilterAdjustments>(
    key: K,
    nextVal: VideoFilterAdjustments[K]
  ) => {
    onChange({ ...value, [key]: nextVal });
  };

  const handleReset = () => {
    onChange({ ...DEFAULT_VIDEO_FILTER_ADJUSTMENTS });
  };

  const containerCls = isDark
    ? 'rounded-2xl border border-white/15 bg-[#080D1C]/82 backdrop-blur-xl text-white p-2.5'
    : 'rounded-2xl border border-[var(--ink-faint)] bg-[var(--bg)] text-[var(--ink)] p-3';

  const subtleTextCls = isDark ? 'text-white/65' : 'text-[var(--ink-medium)]';
  const inactiveChipCls = isDark
    ? 'bg-white/10 text-white/75 hover:bg-white/15 border-white/10'
    : 'bg-[var(--surface)] text-[var(--ink-medium)] hover:text-[var(--ink)] border-[var(--ink-faint)]';

  return (
    <div className={containerCls}>
      {/* Header Row: Mode Switcher + Active Indicator + Reset */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div
          className={`inline-flex items-center gap-1 rounded-full p-0.5 border ${
            isDark
              ? 'bg-white/10 border-white/10'
              : 'bg-[var(--surface)] border-[var(--ink-faint)]'
          }`}
        >
          <button
            type="button"
            disabled={isExporting}
            onClick={() => setMode('filters')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
              mode === 'filters'
                ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm'
                : subtleTextCls
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Filters
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => setMode('adjust')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
              mode === 'adjust'
                ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-sm'
                : subtleTextCls
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
            Adjust
          </button>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold truncate max-w-[140px] border ${
              isNeutral
                ? isDark
                  ? 'bg-white/5 border-white/10 text-white/60'
                  : 'bg-[var(--surface)] border-[var(--ink-faint)] text-[var(--ink-medium)]'
                : 'bg-[#00CFE8]/15 border-[#00CFE8]/40 text-[#00CFE8]'
            }`}
            title={`Active filter: ${activeSummary}`}
          >
            {activeSummary}
          </span>
          {!isNeutral && (
            <button
              type="button"
              disabled={isExporting}
              onClick={handleReset}
              aria-label="Reset filters and adjustments"
              className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${inactiveChipCls}`}
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Filters Mode */}
      {mode === 'filters' && (
        <div className={compact ? 'mt-2 space-y-2' : 'mt-2.5 space-y-2.5'}>
          {/* Category Pills */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                disabled={isExporting}
                onClick={() => setCategory(cat.id)}
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 border transition-colors cursor-pointer disabled:opacity-50 ${
                  category === cat.id
                    ? isDark
                      ? 'bg-white text-[#080D1C] border-white'
                      : 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                    : inactiveChipCls
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Preset Swatch Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
            {filteredPresets.map((preset) => {
              const selected = value.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => updateField('presetId', preset.id)}
                  className="flex flex-col items-center gap-1 shrink-0 w-14 cursor-pointer group disabled:opacity-50"
                >
                  <span
                    className={`relative flex ${
                      compact ? 'h-9 w-9' : 'h-11 w-11'
                    } items-center justify-center rounded-full border-2 transition-all overflow-hidden ${
                      selected
                        ? 'border-[#00CFE8] scale-105 shadow-[0_0_12px_rgba(0,207,232,0.45)]'
                        : isDark
                        ? 'border-white/25 group-hover:border-white/60'
                        : 'border-[var(--ink-faint)] group-hover:border-[#155EEF]/60'
                    }`}
                    style={{ background: preset.swatch }}
                  >
                    {selected && (
                      <Check className="h-3.5 w-3.5 text-white drop-shadow" />
                    )}
                  </span>
                  <span
                    className={`text-[10px] font-semibold text-center leading-tight line-clamp-1 ${
                      selected ? 'text-[#00CFE8]' : subtleTextCls
                    }`}
                  >
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Quick Intensity Slider (visible whenever a preset other than Original is selected) */}
          {value.presetId !== 'normal' && (
            <div className="pt-0.5">
              <div className="flex items-center justify-between text-[10px] font-bold mb-1">
                <span className={subtleTextCls}>Filter Intensity</span>
                <span className="font-mono tabular-nums text-[#00CFE8]">
                  {value.intensity}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={isExporting}
                value={value.intensity}
                aria-label="Filter intensity"
                onChange={(e) => updateField('intensity', Number(e.target.value))}
                className="w-full h-1.5 rounded-full accent-[#00CFE8] cursor-pointer"
              />
            </div>
          )}
        </div>
      )}

      {/* Adjust Mode */}
      {mode === 'adjust' && (
        <div
          className={`mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 ${
            compact ? 'max-h-[150px] overflow-y-auto pr-1' : ''
          }`}
        >
          {(
            [
              {
                key: 'beauty',
                label: 'Beauty & Smooth',
                min: 0,
                max: 100,
                suffix: '%',
                val: value.beauty,
              },
              {
                key: 'faceEnhance',
                label: 'Face Enhance',
                min: 0,
                max: 100,
                suffix: '%',
                val: value.faceEnhance,
              },
              {
                key: 'brightness',
                label: 'Brightness',
                min: -50,
                max: 50,
                suffix: '',
                val: value.brightness,
              },
              {
                key: 'contrast',
                label: 'Contrast',
                min: -50,
                max: 50,
                suffix: '',
                val: value.contrast,
              },
              {
                key: 'saturation',
                label: 'Saturation',
                min: -50,
                max: 50,
                suffix: '',
                val: value.saturation,
              },
              {
                key: 'temperature',
                label: 'Temperature',
                min: -50,
                max: 50,
                suffix: '',
                val: value.temperature,
              },
              {
                key: 'backgroundBlur',
                label: 'Portrait Blur',
                min: 0,
                max: 100,
                suffix: '%',
                val: value.backgroundBlur,
              },
              {
                key: 'vignette',
                label: 'Vignette',
                min: 0,
                max: 100,
                suffix: '%',
                val: value.vignette,
              },
            ] as const
          ).map((slider) => (
            <div key={slider.key}>
              <div className="flex items-center justify-between text-[10px] font-bold mb-0.5">
                <span className={subtleTextCls}>{slider.label}</span>
                <span className="font-mono tabular-nums text-[#00CFE8]">
                  {slider.min < 0 && slider.val > 0 ? `+${slider.val}` : slider.val}
                  {slider.suffix}
                </span>
              </div>
              <input
                type="range"
                min={slider.min}
                max={slider.max}
                step={1}
                disabled={isExporting}
                value={slider.val}
                aria-label={slider.label}
                onChange={(e) => updateField(slider.key, Number(e.target.value))}
                className="w-full h-1.5 rounded-full accent-[#155EEF] cursor-pointer"
              />
            </div>
          ))}

          {/* Film Grain Toggle */}
          <div className="sm:col-span-2 flex items-center justify-between pt-1">
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${subtleTextCls}`}>
              <Film className="h-3.5 w-3.5 text-[#713BFF]" />
              Film Grain Texture
            </span>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => updateField('grain', !value.grain)}
              className={`rounded-full px-3 py-1 text-[10px] font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                value.grain
                  ? 'bg-[#713BFF] border-[#713BFF] text-white'
                  : inactiveChipCls
              }`}
            >
              {value.grain ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      )}

      {/* Optional Bake/Export Filtered Video Action */}
      {onExportFilteredVideo && (
        <div
          className={`mt-2.5 pt-2.5 border-t space-y-1.5 ${
            isDark ? 'border-white/10' : 'border-[var(--ink-faint)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className={`text-[10px] leading-snug ${subtleTextCls}`}>
              {isBaked
                ? 'Effects are baked directly into this video file.'
                : isNeutral
                ? 'Choose a filter or adjustment to bake into the exported file.'
                : 'Bake effects into the video file so every player preserves them.'}
            </span>
            <button
              type="button"
              onClick={onExportFilteredVideo}
              disabled={isExporting || isNeutral || isBaked}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              {isExporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Encoding {exportProgress}%
                </>
              ) : isBaked ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Baked in File
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  {exportLabel}
                </>
              )}
            </button>
          </div>
          {isExporting && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/15 dark:bg-white/15">
              <div
                className="h-full bg-gradient-to-r from-[#155EEF] via-[#713BFF] to-[#00CFE8] transition-all duration-150"
                style={{ width: `${Math.max(4, exportProgress)}%` }}
              />
            </div>
          )}
          {exportStatusMessage && !exportError && (
            <p className="text-[10px] font-semibold text-emerald-500">
              {exportStatusMessage}
            </p>
          )}
          {exportError && (
            <p className="text-[10px] font-semibold text-rose-500">
              {exportError}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
