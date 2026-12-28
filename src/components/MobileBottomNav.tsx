import React, { useState } from 'react';
import { Home, Clapperboard, LayoutGrid, Plus, Tv, Video, Radio, X } from 'lucide-react';
import { NavigationPage } from './Sidebar';
import { useLanguage } from '../context/LanguageContext';

interface MobileBottomNavProps {
  currentPage: string;
  unreadDmCount?: number;
  userAvatar?: string | null;
  userName?: string | null;
  onNavigate: (page: NavigationPage) => void;
  onOpenStudio: () => void;
  onOpenCreate: (target?: 'video' | 'reel') => void;
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
  onOpenOwnChannel?: () => void;
  onCreateSheetOpenChange?: (open: boolean) => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentPage,
  onNavigate,
  onOpenStudio,
  onOpenCreate,
  onCreateSheetOpenChange,
}) => {
  const { t } = useLanguage();
  const [createSheetOpen, setCreateSheetOpen] = useState(false);

  const updateCreateSheetOpen = (next: boolean) => {
    setCreateSheetOpen(next);
    onCreateSheetOpenChange?.(next);
  };

  return (
    <>
      {/* Mobile + Create Bottom Sheet */}
      {createSheetOpen && (
        <div
          onClick={() => updateCreateSheetOpen(false)}
          className="fixed inset-0 z-50 md:hidden flex items-end bg-[#080D1C]/70 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl border-t border-[var(--ink-faint)] bg-[var(--surface-elevated)] text-[var(--ink)] px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3 animate-in slide-in-from-bottom duration-200"
          >
            <div className="w-10 h-1 rounded-full bg-[var(--ink-medium)]/30 mx-auto" />

            <div className="flex items-center justify-between px-1">
              <h3 className="text-base font-bold text-[var(--ink)]">
                {t('upload.title', 'Create & Upload')}
              </h3>
              <button
                type="button"
                onClick={() => updateCreateSheetOpen(false)}
                aria-label="Close create options"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  updateCreateSheetOpen(false);
                  onOpenCreate('video');
                }}
                className="flex w-full items-center gap-3.5 min-h-[58px] rounded-2xl border border-[#155EEF]/20 bg-[#155EEF]/[0.06] dark:bg-[#155EEF]/12 px-4 py-3 text-left active:scale-[0.99] transition-all cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#155EEF] text-white shadow-sm">
                  <Video className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[var(--ink)]">
                    {t('nav.uploadLong', 'Upload Long Video')}
                  </div>
                  <div className="text-xs text-[var(--ink-medium)]">16:9 widescreen · MP4, MOV, WebM</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  updateCreateSheetOpen(false);
                  onOpenCreate('reel');
                }}
                className="flex w-full items-center gap-3.5 min-h-[58px] rounded-2xl border border-[#713BFF]/25 bg-gradient-to-r from-[#713BFF]/10 to-[#00CFE8]/10 px-4 py-3 text-left active:scale-[0.99] transition-all cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#713BFF] to-[#00CFE8] text-white shadow-sm">
                  <Clapperboard className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[var(--ink)]">
                    {t('nav.uploadReel', 'Upload Reels')}
                  </div>
                  <div className="text-xs text-[var(--ink-medium)]">9:16 vertical feed · Up to 3 minutes</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  updateCreateSheetOpen(false);
                  onOpenStudio();
                }}
                className="flex w-full items-center gap-3.5 min-h-[58px] rounded-2xl border border-rose-500/20 bg-rose-500/[0.06] px-4 py-3 text-left active:scale-[0.99] transition-all cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-[#713BFF] text-white shadow-sm">
                  <Radio className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[var(--ink)]">Go Live in Studio</div>
                  <div className="text-xs text-[var(--ink-medium)]">Camera preview, filters &amp; tools</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 inset-x-0 z-40 md:hidden border-t border-[var(--border-subtle)] bg-[var(--bg)]/98 backdrop-blur-xl px-1.5 pt-1 pb-[max(0.3rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(8,13,28,0.08)] dark:shadow-[0_-6px_24px_rgba(0,0,0,0.45)] transition-colors"
      >
        <div className="flex items-center justify-around max-w-md mx-auto">
          {/* 1. Home Tab */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className={`relative flex flex-col items-center justify-center py-1 px-2.5 min-w-[58px] min-h-[46px] rounded-xl transition-all duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'home'
                ? 'text-[#155EEF] dark:text-[#00CFE8] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            {currentPage === 'home' && (
              <span aria-hidden="true" className="absolute -top-1 h-0.5 w-6 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF]" />
            )}
            <Home className={`h-5 w-5 transition-transform duration-150 ${currentPage === 'home' ? 'stroke-[2.4] -translate-y-[1px]' : ''}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.home', 'Home')}
            </span>
          </button>

          {/* 2. Reels Tab */}
          <button
            type="button"
            onClick={() => onNavigate('reels')}
            className={`relative flex flex-col items-center justify-center py-1 px-2.5 min-w-[58px] min-h-[46px] rounded-xl transition-all duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'reels'
                ? 'text-[#155EEF] dark:text-[#00CFE8] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            {currentPage === 'reels' && (
              <span aria-hidden="true" className="absolute -top-1 h-0.5 w-6 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF]" />
            )}
            <Clapperboard className={`h-5 w-5 transition-transform duration-150 ${currentPage === 'reels' ? 'stroke-[2.4] -translate-y-[1px]' : ''}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.reelsShort', 'Reels')}
            </span>
          </button>

          {/* 3. Center + Create Action */}
          <button
            type="button"
            onClick={() => updateCreateSheetOpen(true)}
            aria-label={t('nav.create', 'Create')}
            title={t('nav.create', 'Create')}
            className="flex flex-col items-center justify-center active:scale-90 transition-transform duration-150 px-2 py-0.5 min-w-[56px] min-h-[46px] cursor-pointer"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-[0_6px_18px_rgba(21,94,239,0.38)] ring-2 ring-[var(--bg)] transition-all">
              <Plus className="h-5 w-5 stroke-[2.5]" />
            </div>
          </button>

          {/* 4. Following Tab */}
          <button
            type="button"
            onClick={() => onNavigate('subscriptions')}
            className={`relative flex flex-col items-center justify-center py-1 px-2.5 min-w-[58px] min-h-[46px] rounded-xl transition-all duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'subscriptions'
                ? 'text-[#155EEF] dark:text-[#00CFE8] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            {currentPage === 'subscriptions' && (
              <span aria-hidden="true" className="absolute -top-1 h-0.5 w-6 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF]" />
            )}
            <Tv className={`h-5 w-5 transition-transform duration-150 ${currentPage === 'subscriptions' ? 'stroke-[2.4] -translate-y-[1px]' : ''}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.following', 'Following')}
            </span>
          </button>

          {/* 5. Studio Tab */}
          <button
            type="button"
            onClick={onOpenStudio}
            className={`relative flex flex-col items-center justify-center py-1 px-2.5 min-w-[58px] min-h-[46px] rounded-xl transition-all duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'studio'
                ? 'text-[#155EEF] dark:text-[#00CFE8] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            {currentPage === 'studio' && (
              <span aria-hidden="true" className="absolute -top-1 h-0.5 w-6 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF]" />
            )}
            <LayoutGrid className={`h-5 w-5 transition-transform duration-150 ${currentPage === 'studio' ? 'stroke-[2.4] -translate-y-[1px]' : ''}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.studioShort', 'Studio')}
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};
