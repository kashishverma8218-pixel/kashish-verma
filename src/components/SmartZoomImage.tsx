import React from 'react';
import { RotateCcw } from 'lucide-react';
import { useSmartMediaZoom } from '../hooks/useSmartMediaZoom';

interface SmartZoomImageProps {
  src: string;
  alt: string;
  className?: string;
}

export const SmartZoomImage: React.FC<SmartZoomImageProps> = ({ src, alt, className = '' }) => {
  const { scale, isZoomed, zoomStyle, resetZoom, zoomHandlers } = useSmartMediaZoom({
    minScale: 1,
    maxScale: 4,
    doubleTapScale: 2.25,
    enableDoubleTap: true,
    resetKey: src,
  });

  return (
    <div
      {...zoomHandlers}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="relative flex max-h-[90dvh] max-w-[94vw] items-center justify-center overflow-hidden touch-none select-none"
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        style={zoomStyle}
        className={`rounded-xl object-contain ${className}`}
      />
      {isZoomed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            resetZoom();
          }}
          aria-label="Reset zoom"
          className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[95] inline-flex items-center gap-1.5 rounded-full bg-black/75 border border-white/20 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-md shadow-xl cursor-pointer"
        >
          <span className="tabular-nums">{scale.toFixed(1)}×</span>
          <RotateCcw className="h-3.5 w-3.5 text-[#00CFE8]" />
          <span>Reset</span>
        </button>
      )}
    </div>
  );
};
