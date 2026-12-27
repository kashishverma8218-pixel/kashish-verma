import React, { useEffect, useState } from 'react';
import {
  ArOverlayId,
  BackgroundEffectId,
  FloatingOverlayItem,
  PinnedStickerItem,
} from '../../types/callEffects';

interface ArOverlayLayerProps {
  overlay: ArOverlayId;
  intensity: number;
  rawBypass: boolean;
  lowPower: boolean;
}

export const ArOverlayLayer: React.FC<ArOverlayLayerProps> = ({
  overlay,
  intensity,
  rawBypass,
  lowPower,
}) => {
  if (rawBypass || overlay === 'none' || intensity <= 0) return null;
  const opacity = Math.max(0.2, Math.min(1, intensity / 100));

  if (overlay === 'dynamic_sunglasses') {
    return (
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center pb-[12%]"
        style={{ opacity }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 180 64" className="w-[62%] max-w-[140px] drop-shadow-[0_4px_12px_rgba(0,207,232,0.5)]">
          <defs>
            <linearGradient id="vioLensGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#080D1C" stopOpacity="0.92" />
              <stop offset="55%" stopColor="#155EEF" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#00CFE8" stopOpacity="0.9" />
            </linearGradient>
          </defs>
          <path d="M12 18 H78 L72 48 Q45 58 20 46 Z" fill="url(#vioLensGrad)" stroke="#00CFE8" strokeWidth="2.5" />
          <path d="M102 18 H168 L160 46 Q135 58 108 48 Z" fill="url(#vioLensGrad)" stroke="#00CFE8" strokeWidth="2.5" />
          <path d="M78 24 Q90 16 102 24" fill="none" stroke="#00CFE8" strokeWidth="3" strokeLinecap="round" />
          <line x1="22" y1="24" x2="36" y2="42" stroke="rgba(255,255,255,0.45)" strokeWidth="3" strokeLinecap="round" />
          <line x1="112" y1="24" x2="126" y2="42" stroke="rgba(255,255,255,0.45)" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  if (overlay === 'line_art_halo') {
    return (
      <div
        className="pointer-events-none absolute inset-x-0 top-[8%] flex justify-center"
        style={{ opacity }}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 160 48"
          className={`w-[58%] max-w-[120px] ${lowPower ? '' : 'animate-pulse'}`}
        >
          <ellipse
            cx="80"
            cy="24"
            rx="56"
            ry="13"
            fill="none"
            stroke="#FEF08A"
            strokeWidth="3.5"
            className="drop-shadow-[0_0_12px_rgba(254,240,138,0.85)]"
          />
          <ellipse cx="80" cy="24" rx="46" ry="9" fill="none" stroke="#00CFE8" strokeWidth="1.2" opacity="0.7" />
        </svg>
      </div>
    );
  }

  if (overlay === 'seasonal_frame') {
    return (
      <div
        className="pointer-events-none absolute inset-0 rounded-[inherit] border-[3px] border-amber-300/80 shadow-[inset_0_0_24px_rgba(244,63,94,0.45)]"
        style={{ opacity }}
        aria-hidden="true"
      >
        <span className="absolute left-1.5 top-1.5 text-sm leading-none">✨</span>
        <span className="absolute right-1.5 top-1.5 text-sm leading-none">🍂</span>
        <span className="absolute bottom-1.5 left-1.5 text-sm leading-none">🍂</span>
        <span className="absolute bottom-1.5 right-1.5 text-sm leading-none">✨</span>
      </div>
    );
  }

  if (overlay === 'pixel_retro') {
    return (
      <div
        className="pointer-events-none absolute inset-0 mix-blend-overlay"
        style={{
          opacity: opacity * 0.65,
          backgroundImage:
            'linear-gradient(rgba(0,207,232,0.3) 1px, transparent 1px), linear-gradient(90deg, rgba(0,207,232,0.3) 1px, transparent 1px)',
          backgroundSize: '8px 8px',
        }}
        aria-hidden="true"
      />
    );
  }

  if (overlay === 'sparkle_aura') {
    return (
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ opacity }}
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(0,207,232,0.32),transparent_42%),radial-gradient(circle_at_82%_30%,rgba(196,181,253,0.32),transparent_45%),radial-gradient(circle_at_50%_88%,rgba(113,59,255,0.28),transparent_48%)]" />
        <span className={`absolute left-[14%] top-[16%] text-xs ${lowPower ? '' : 'animate-pulse'}`}>✦</span>
        <span className={`absolute right-[16%] top-[24%] text-sm text-[#00CFE8] ${lowPower ? '' : 'animate-ping'}`}>✧</span>
        <span className={`absolute left-[22%] bottom-[22%] text-xs text-[#FEF08A] ${lowPower ? '' : 'animate-pulse'}`}>✦</span>
      </div>
    );
  }

  if (overlay === 'comic_sketch') {
    return (
      <div
        className="pointer-events-none absolute inset-0 border-2 border-yellow-300/90 shadow-[inset_0_0_0_2px_rgba(8,13,28,0.8)]"
        style={{
          opacity: opacity * 0.8,
          backgroundImage:
            'radial-gradient(rgba(8,13,28,0.38) 1px, transparent 1.2px)',
          backgroundSize: '7px 7px',
        }}
        aria-hidden="true"
      />
    );
  }

  return null;
};

interface BackgroundAmbienceLayerProps {
  background: BackgroundEffectId;
  solidColor: string;
  customUrl: string | null;
  intensity: number;
  rawBypass: boolean;
  lowPower: boolean;
  /** 'frame' wraps PiP/local video backdrop; 'ambient' tints the outer video edge */
  mode?: 'frame' | 'ambient';
}

export const BackgroundAmbienceLayer: React.FC<BackgroundAmbienceLayerProps> = ({
  background,
  solidColor,
  customUrl,
  intensity,
  rawBypass,
  lowPower,
  mode = 'frame',
}) => {
  if (rawBypass || background === 'none' || background === 'soft_blur' || background === 'heavy_blur') {
    return null;
  }
  const strength = Math.max(0.25, Math.min(0.95, intensity / 100));

  if (background === 'solid_studio') {
    return (
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            mode === 'frame'
              ? `radial-gradient(circle at 50% 42%, transparent 46%, ${solidColor} 92%)`
              : solidColor,
          opacity: mode === 'frame' ? strength : 0.9,
        }}
        aria-hidden="true"
      />
    );
  }

  if (background === 'custom_image' && customUrl) {
    return (
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center"
        style={{
          backgroundImage: `url(${customUrl})`,
          maskImage:
            mode === 'frame'
              ? 'radial-gradient(ellipse at center, transparent 42%, black 88%)'
              : undefined,
          WebkitMaskImage:
            mode === 'frame'
              ? 'radial-gradient(ellipse at center, transparent 42%, black 88%)'
              : undefined,
          opacity: strength,
        }}
        aria-hidden="true"
      />
    );
  }

  const ambienceGradient: Record<string, string> = {
    rainy_window: 'linear-gradient(160deg, rgba(30,58,95,0.92), rgba(15,23,42,0.88), rgba(0,207,232,0.32))',
    sunset_terrace: 'linear-gradient(160deg, rgba(124,45,18,0.86), rgba(234,88,12,0.75), rgba(251,191,36,0.55))',
    neon_loft: 'linear-gradient(160deg, rgba(8,13,28,0.9), rgba(113,59,255,0.72), rgba(0,207,232,0.5))',
    cozy_library: 'linear-gradient(160deg, rgba(59,35,20,0.92), rgba(120,53,15,0.82), rgba(217,119,6,0.55))',
  };

  const bg = ambienceGradient[background];
  if (!bg) return null;

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${lowPower ? '' : 'transition-opacity duration-500'}`}
      style={{
        background: bg,
        maskImage:
          mode === 'frame'
            ? 'radial-gradient(ellipse at center, transparent 40%, black 86%)'
            : undefined,
        WebkitMaskImage:
          mode === 'frame'
            ? 'radial-gradient(ellipse at center, transparent 40%, black 86%)'
            : undefined,
        opacity: strength * 0.92,
      }}
      aria-hidden="true"
    >
      {background === 'rainy_window' && !lowPower && (
        <div className="absolute inset-0 opacity-35 bg-[repeating-linear-gradient(108deg,transparent_0px,transparent_18px,rgba(186,230,253,0.4)_19px,transparent_21px)] animate-pulse" />
      )}
      {background === 'neon_loft' && !lowPower && (
        <div className="absolute -inset-6 bg-[radial-gradient(circle_at_30%_75%,rgba(0,207,232,0.35),transparent_50%),radial-gradient(circle_at_75%_25%,rgba(113,59,255,0.35),transparent_50%)] animate-pulse" />
      )}
    </div>
  );
};

interface FloatingReactionsLayerProps {
  items: FloatingOverlayItem[];
  pinnedSticker: PinnedStickerItem | null;
  waveActive: boolean;
  lowPower: boolean;
}

export const FloatingReactionsLayer: React.FC<FloatingReactionsLayerProps> = ({
  items,
  pinnedSticker,
  waveActive,
  lowPower,
}) => {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden" aria-hidden="true">
      {/* Wave gesture neon ripple border */}
      {waveActive && (
        <div
          className={`absolute inset-2 rounded-3xl border-4 border-[#00CFE8]/80 shadow-[0_0_40px_rgba(0,207,232,0.65),inset_0_0_32px_rgba(113,59,255,0.5)] ${
            lowPower ? '' : 'animate-pulse'
          }`}
        />
      )}

      {/* Pinned Sticker Drop (fades after 5s) */}
      {pinnedSticker && (
        <div className="absolute left-5 top-24 flex items-center gap-2 rounded-2xl border border-white/25 bg-[#080D1C]/70 px-3 py-2 backdrop-blur-md shadow-2xl">
          <span className="text-3xl leading-none">{pinnedSticker.emoji}</span>
          <span className="text-[11px] font-semibold text-white/85">{pinnedSticker.senderLabel}</span>
        </div>
      )}

      {/* Floating reaction & gesture bursts (2–3s non-blocking) */}
      {items.map((item) => (
        <FloatingBubble key={item.id} item={item} lowPower={lowPower} />
      ))}
    </div>
  );
};

const FloatingBubble: React.FC<{ item: FloatingOverlayItem; lowPower: boolean }> = ({
  item,
  lowPower,
}) => {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      style={{
        left: `${item.xPercent}%`,
        transitionDuration: `${item.durationMs}ms`,
        transform: lowPower
          ? 'translate(-50%, 0)'
          : entered
            ? 'translate(-50%, -220px) scale(1.18)'
            : 'translate(-50%, 0) scale(0.75)',
        opacity: entered ? 0 : 1,
      }}
      className="absolute bottom-32 flex flex-col items-center gap-1 transition-all ease-out"
    >
      <span
        className="text-4xl sm:text-5xl leading-none"
        style={{ filter: lowPower ? undefined : `drop-shadow(0 0 16px ${item.color})` }}
      >
        {item.emoji}
      </span>
      <span
        className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white shadow-md backdrop-blur-sm"
        style={{ backgroundColor: `${item.color}CC` }}
      >
        {item.fromPeer ? `${item.label}` : item.label}
      </span>
    </div>
  );
};

interface ScreenEdgeAmbientPulseProps {
  volume: number; // 0..1
  accentColor: string;
  lowPower: boolean;
}

export const ScreenEdgeAmbientPulse: React.FC<ScreenEdgeAmbientPulseProps> = ({
  volume,
  accentColor,
  lowPower,
}) => {
  const strength = lowPower ? 0 : Math.min(1, Math.max(0, volume));
  if (strength < 0.08) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-150"
      style={{
        opacity: Math.min(0.85, strength * 1.05),
        boxShadow: `inset 0 0 ${Math.round(28 + strength * 44)}px ${accentColor}`,
      }}
      aria-hidden="true"
    />
  );
};
