import React, { useCallback, useEffect, useRef } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { clampAudioTrimRange, formatAudioTime } from '../../services/musicHelpers';

interface WaveformTrimmerProps {
  peaks: number[];
  durationSeconds: number;
  trimStartSec: number;
  trimEndSec: number;
  currentTimeSec?: number;
  volume?: number;
  onTrimChange: (startSec: number, endSec: number) => void;
  onSeek?: (timeSec: number) => void;
  onVolumeChange?: (vol: number) => void;
  showVolume?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

type DragTarget = 'start' | 'end' | 'scrub' | null;

export const WaveformTrimmer: React.FC<WaveformTrimmerProps> = ({
  peaks,
  durationSeconds,
  trimStartSec,
  trimEndSec,
  currentTimeSec = 0,
  volume = 1,
  onTrimChange,
  onSeek,
  onVolumeChange,
  showVolume = false,
  compact = false,
  disabled = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragTarget>(null);

  const safeDuration = Math.max(1, Number.isFinite(durationSeconds) ? durationSeconds : 1);
  const startPct = Math.max(0, Math.min(100, (trimStartSec / safeDuration) * 100));
  const endPct = Math.max(startPct, Math.min(100, (trimEndSec / safeDuration) * 100));
  const playPct = Math.max(0, Math.min(100, (currentTimeSec / safeDuration) * 100));
  const safePeaks = peaks.length > 0 ? peaks : Array(48).fill(0.35);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || (compact ? 48 : 68);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const barCount = safePeaks.length;
    const step = width / barCount;
    const barWidth = Math.max(2, step * 0.62);
    const midY = height / 2;

    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0, '#155EEF');
    grad.addColorStop(0.55, '#713BFF');
    grad.addColorStop(1, '#00CFE8');

    for (let i = 0; i < barCount; i++) {
      const peak = Math.max(0.08, Math.min(1, safePeaks[i] || 0.1));
      const barH = Math.max(4, peak * (height - 10));
      const x = i * step + (step - barWidth) / 2;
      const pct = ((i + 0.5) / barCount) * 100;
      const inRange = pct >= startPct && pct <= endPct;
      ctx.fillStyle = inRange ? grad : 'rgba(148, 163, 184, 0.35)';
      ctx.beginPath();
      ctx.roundRect(x, midY - barH / 2, barWidth, barH, Math.min(3, barWidth / 2));
      ctx.fill();
    }
  }, [safePeaks, startPct, endPct, compact]);

  const timeFromClientX = useCallback(
    (clientX: number): number => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * safeDuration;
    },
    [safeDuration]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragRef.current || disabled) return;
      const t = timeFromClientX(e.clientX);
      if (dragRef.current === 'start') {
        const clamped = clampAudioTrimRange(Math.min(t, trimEndSec - 1), trimEndSec, safeDuration);
        onTrimChange(clamped.startSec, clamped.endSec);
      } else if (dragRef.current === 'end') {
        const clamped = clampAudioTrimRange(trimStartSec, Math.max(t, trimStartSec + 1), safeDuration);
        onTrimChange(clamped.startSec, clamped.endSec);
      } else if (dragRef.current === 'scrub' && onSeek) {
        onSeek(Math.max(0, Math.min(safeDuration, t)));
      }
    },
    [disabled, onSeek, onTrimChange, safeDuration, timeFromClientX, trimEndSec, trimStartSec]
  );

  const stopDrag = () => {
    dragRef.current = null;
  };

  return (
    <div className="space-y-2.5 select-none">
      <div className="flex items-center justify-between text-[11px] font-medium text-[var(--ink-medium)] tabular-nums">
        <span>Start: {formatAudioTime(trimStartSec)}</span>
        <span className="font-semibold text-[#155EEF] dark:text-[#00CFE8]">
          Clip: {formatAudioTime(Math.max(0, trimEndSec - trimStartSec))}
        </span>
        <span>End: {formatAudioTime(trimEndSec)}</span>
      </div>

      <div
        ref={containerRef}
        onPointerMove={handlePointerMove}
        onPointerUp={stopDrag}
        onPointerLeave={stopDrag}
        onPointerDown={(e) => {
          if (disabled) return;
          if ((e.target as HTMLElement).dataset.handle) return;
          dragRef.current = 'scrub';
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          if (onSeek) onSeek(timeFromClientX(e.clientX));
        }}
        className={`relative w-full ${compact ? 'h-12' : 'h-[68px]'} rounded-xl border border-[var(--border-subtle)] bg-[#080D1C]/[0.04] dark:bg-white/[0.04] overflow-hidden touch-none ${
          disabled ? 'opacity-60' : 'cursor-pointer'
        }`}
      >
        <canvas ref={canvasRef} className="block w-full h-full" />

        {/* Selected region highlight frame */}
        <div
          style={{ left: `${startPct}%`, width: `${Math.max(1, endPct - startPct)}%` }}
          className="pointer-events-none absolute inset-y-0 border-y-2 border-[#713BFF]/80 bg-[#713BFF]/[0.08]"
        />

        {/* Playhead */}
        {currentTimeSec > 0 && (
          <div
            style={{ left: `${playPct}%` }}
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#00CFE8] shadow-[0_0_8px_#00CFE8]"
          />
        )}

        {/* Start Trim Handle */}
        <button
          type="button"
          data-handle="start"
          aria-label="Trim start"
          disabled={disabled}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (disabled) return;
            dragRef.current = 'start';
            containerRef.current?.setPointerCapture(e.pointerId);
          }}
          style={{ left: `${startPct}%` }}
          className="absolute inset-y-0 -translate-x-1/2 w-3.5 rounded-l-md bg-[#155EEF] text-white flex items-center justify-center shadow cursor-ew-resize"
        >
          <span className="h-4 w-0.5 rounded-full bg-white/90" />
        </button>

        {/* End Trim Handle */}
        <button
          type="button"
          data-handle="end"
          aria-label="Trim end"
          disabled={disabled}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (disabled) return;
            dragRef.current = 'end';
            containerRef.current?.setPointerCapture(e.pointerId);
          }}
          style={{ left: `${endPct}%` }}
          className="absolute inset-y-0 -translate-x-1/2 w-3.5 rounded-r-md bg-[#713BFF] text-white flex items-center justify-center shadow cursor-ew-resize"
        >
          <span className="h-4 w-0.5 rounded-full bg-white/90" />
        </button>
      </div>

      {/* Accessible range sliders for keyboard & precise mobile trimming */}
      <div className="grid grid-cols-2 gap-3 text-[11px] text-[var(--ink-medium)]">
        <label className="flex flex-col gap-1">
          <span>Trim start ({formatAudioTime(trimStartSec)})</span>
          <input
            type="range"
            min={0}
            max={Math.max(0, Number((safeDuration - 1).toFixed(2)))}
            step={0.1}
            disabled={disabled}
            value={trimStartSec}
            onChange={(e) => {
              const next = clampAudioTrimRange(Number(e.target.value), trimEndSec, safeDuration);
              onTrimChange(next.startSec, next.endSec);
            }}
            className="w-full accent-[#155EEF]"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span>Trim end ({formatAudioTime(trimEndSec)})</span>
          <input
            type="range"
            min={1}
            max={safeDuration}
            step={0.1}
            disabled={disabled}
            value={trimEndSec}
            onChange={(e) => {
              const next = clampAudioTrimRange(trimStartSec, Number(e.target.value), safeDuration);
              onTrimChange(next.startSec, next.endSec);
            }}
            className="w-full accent-[#713BFF]"
          />
        </label>
      </div>

      {showVolume && onVolumeChange && (
        <label className="flex items-center gap-2.5 text-xs text-[var(--ink-medium)]">
          <button
            type="button"
            onClick={() => onVolumeChange(volume > 0 ? 0 : 0.8)}
            aria-label={volume > 0 ? 'Mute audio' : 'Unmute audio'}
            className="p-1 rounded-lg hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer"
          >
            {volume > 0 ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-rose-500" />}
          </button>
          <span className="w-16 shrink-0">Volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            disabled={disabled}
            value={volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="flex-1 accent-[#155EEF]"
          />
          <span className="w-10 text-right tabular-nums font-medium text-[var(--ink)]">
            {Math.round(volume * 100)}%
          </span>
        </label>
      )}
    </div>
  );
};
