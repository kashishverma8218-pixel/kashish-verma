import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  onFinish: () => void;
  minDurationMs?: number;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onFinish,
  minDurationMs = 750,
}) => {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFadingOut(true);
      setTimeout(() => {
        onFinish();
      }, 300);
    }, minDurationMs);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFadingOut(true);
        setTimeout(onFinish, 150);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [minDurationMs, onFinish]);

  return (
    <div
      onClick={() => {
        setFadingOut(true);
        setTimeout(onFinish, 180);
      }}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg)] transition-opacity duration-300 select-none cursor-pointer ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle VIO brand ambient lighting */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] sm:w-[520px] h-[360px] sm:h-[520px] rounded-full bg-gradient-to-tr from-[#155EEF]/16 via-[#713BFF]/14 to-[#00CFE8]/14 blur-3xl" />
      </div>

      {/* Main Logo Card */}
      <div className="relative z-10 flex flex-col items-center text-center px-4 animate-in fade-in zoom-in-95 duration-300">
        <div className="relative mb-6">
          <div className="absolute -inset-1 rounded-[1.75rem] bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] opacity-30 blur-md" />
          <div className="relative h-24 w-24 sm:h-32 sm:w-32 rounded-3xl p-3 bg-white dark:bg-[#0F172D] border border-[var(--ink-faint)] shadow-2xl flex items-center justify-center overflow-hidden">
            <img
              src="/assets/logo.png"
              alt="Vio Streaming Logo"
              className="w-full h-full object-contain filter drop-shadow-sm"
            />
          </div>
        </div>

        {/* Brand Title */}
        <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-[-0.04em] text-[var(--ink)] flex items-center gap-2.5 uppercase">
          <span className="vio-gradient-text">VIO</span>
          <span className="text-xs sm:text-sm font-semibold uppercase tracking-[0.22em] text-[var(--ink-medium)] self-center">
            streaming
          </span>
        </h1>

        <p className="mt-2.5 text-xs sm:text-sm text-[var(--ink-medium)] max-w-xs font-medium">
          Discover, Stream &amp; Share Worldwide
        </p>

        {/* Loading Progress Bar */}
        <div className="mt-8 w-44 h-1 rounded-full bg-[var(--ink-faint)] overflow-hidden">
          <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-[#155EEF] via-[#713BFF] to-[#00CFE8] animate-[progress_1s_ease-in-out_infinite]" />
        </div>
      </div>

      {/* Footer Branding */}
      <div className="absolute bottom-6 inset-x-0 text-center text-[11px] text-[var(--ink-medium)]/80 tracking-wide">
        <span>Vio streaming · Click anywhere to enter</span>
      </div>
    </div>
  );
};
