import React from 'react';

interface VioLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export const VioLogo: React.FC<VioLogoProps> = ({
  className = '',
  size = 'md',
  showWordmark = false,
}) => {
  const iconSizes = {
    sm: 'h-8 w-8',
    md: 'h-9 w-9 sm:h-10 sm:w-10',
    lg: 'h-12 w-12 sm:h-14 sm:w-14',
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-lg sm:text-xl',
    lg: 'text-2xl sm:text-3xl',
  };

  return (
    <div className={`flex items-center gap-2 select-none shrink-0 ${className}`}>
      {/* Official Vio Brand Logo Mark (transparent background, unmodified icon) */}
      <img
        src="/assets/logo.png?v=2"
        alt="Vio"
        referrerPolicy="no-referrer"
        className={`${iconSizes[size]} shrink-0 object-contain bg-transparent drop-shadow-[0_2px_8px_rgba(113,59,255,0.22)] transition-transform duration-200 group-hover:scale-105`}
      />

      {showWordmark && (
        <div className="flex items-baseline gap-1 leading-none whitespace-nowrap">
          <span className={`font-sans font-extrabold ${textSizes[size]} tracking-[-0.04em] text-[var(--ink)]`}>
            Vio
          </span>
          <span className="hidden sm:inline font-sans text-[11px] font-medium tracking-tight text-[var(--ink-medium)]">
            streaming
          </span>
        </div>
      )}
    </div>
  );
};
