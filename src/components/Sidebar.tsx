import React, { useState } from 'react';
import {
  Home,
  Flame,
  Tv,
  History,
  Clock,
  ThumbsUp,
  ChevronRight,
  LayoutDashboard,
  X,
  Sparkles,
  Cpu,
  Moon,
  Sun,
  Sliders,
  Keyboard,
  User,
  LogOut,
  Settings,
  UserCircle2,
  ListVideo,
  Globe,
  Search,
  Mail,
  HardDrive,
  Video,
  MessageCircle
} from 'lucide-react';
import { Channel } from '../types/video';
import { useAuth } from '../context/AuthContext';
import { useLanguage, filterLanguages } from '../context/LanguageContext';
import { VioLogo } from './VioLogo';
import { DEFAULT_AVATAR_URL } from '../utils/defaultAssets';

export type NavigationPage =
  | 'home'
  | 'customFeed'
  | 'reels'
  | 'trending'
  | 'subscriptions'
  | 'history'
  | 'liked'
  | 'watchLater'
  | 'playlists'
  | 'channel'
  | 'studio'
  | 'gmail'
  | 'drive'
  | 'meet'
  | 'messages';

interface SidebarProps {
  currentPage: NavigationPage;
  onNavigate: (page: NavigationPage) => void;
  channels: Channel[];
  onSelectChannel: (channelId: string) => void;
  isCollapsed: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  isDarkMode?: boolean;
  toggleDarkMode?: () => void;
  onOpenFilters?: () => void;
  onOpenShortcuts?: () => void;
  onOpenCreate?: () => void;
  onOpenAuth?: () => void;
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
  autoplayNext?: boolean;
  onToggleAutoplay?: () => void;
  unreadDmCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentPage,
  onNavigate,
  channels,
  onSelectChannel,
  isCollapsed,
  mobileOpen = false,
  onCloseMobile,
  isDarkMode = false,
  toggleDarkMode,
  onOpenFilters,
  onOpenShortcuts,
  onOpenAuth,
  onOpenProfile,
  onOpenSettings,
  unreadDmCount = 0,
}) => {
  const { currentUser, userProfile, signOutUser } = useAuth();
  const { language, setLanguage, t, activeOption } = useLanguage();
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [langSearch, setLangSearch] = useState('');
  const followedChannels = channels.filter((c) => c.isSubscribed);

  const handleNav = (page: NavigationPage) => {
    onNavigate(page);
    onCloseMobile?.();
  };

  const handleChannelSelect = (channelId: string) => {
    onSelectChannel(channelId);
    onCloseMobile?.();
  };

  const navItemClass = (active: boolean) =>
    `flex w-full items-center gap-3.5 px-3 min-h-[42px] py-2 rounded-xl text-[13.5px] transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.985] ${
      active
        ? 'bg-gradient-to-r from-[#155EEF]/12 to-[#713BFF]/10 dark:from-[#155EEF]/22 dark:to-[#713BFF]/18 text-[#155EEF] dark:text-[#00CFE8] font-semibold'
        : 'text-[var(--ink)]/85 font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
    }`;

  const renderFullGuideSections = (isMobileDrawer: boolean) => (
    <>
      {/* 1. Primary Group: Home, Reels, Following */}
      <div className="space-y-0.5">
        <button
          onClick={() => (isMobileDrawer ? handleNav('home') : onNavigate('home'))}
          className={navItemClass(currentPage === 'home')}
        >
          <Home className="h-5 w-5 shrink-0" />
          <span>{t('nav.home', 'Home')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('reels') : onNavigate('reels'))}
          className={navItemClass(currentPage === 'reels')}
        >
          <Sparkles className="h-5 w-5 shrink-0" />
          <span>{t('nav.reels', 'Reels')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('subscriptions') : onNavigate('subscriptions'))}
          className={navItemClass(currentPage === 'subscriptions')}
        >
          <Tv className="h-5 w-5 shrink-0" />
          <span>{t('nav.following', 'Following')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('messages') : onNavigate('messages'))}
          className={navItemClass(currentPage === 'messages')}
        >
          <MessageCircle className="h-5 w-5 shrink-0" />
          <span className="flex-1 text-left">Messages</span>
          {unreadDmCount > 0 && (
            <span className="rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
              {unreadDmCount > 99 ? '99+' : unreadDmCount}
            </span>
          )}
        </button>
      </div>

      <div className="my-3 border-t border-[var(--ink-faint)]" />

      {/* 2. You > Section */}
      <div className="space-y-0.5">
        <button
          onClick={() => (isMobileDrawer ? handleNav('history') : onNavigate('history'))}
          className="flex w-full items-center gap-1.5 px-3 py-2 rounded-[10px] text-[15px] font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)]/70 transition-colors"
        >
          <span>{t('nav.you', 'You')}</span>
          <ChevronRight className="h-4 w-4 text-[var(--ink-medium)]" />
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('history') : onNavigate('history'))}
          className={navItemClass(currentPage === 'history')}
        >
          <History className="h-5 w-5 shrink-0" />
          <span>{t('nav.history', 'History')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('watchLater') : onNavigate('watchLater'))}
          className={navItemClass(currentPage === 'watchLater')}
        >
          <Clock className="h-5 w-5 shrink-0" />
          <span>{t('nav.watchLater', 'Watch later')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('playlists') : onNavigate('playlists'))}
          className={navItemClass(currentPage === 'playlists')}
        >
          <ListVideo className="h-5 w-5 shrink-0" />
          <span>{t('nav.playlists', 'Playlists')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('liked') : onNavigate('liked'))}
          className={navItemClass(currentPage === 'liked')}
        >
          <ThumbsUp className="h-5 w-5 shrink-0" />
          <span>{t('nav.likedVideos', 'Liked videos')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('studio') : onNavigate('studio'))}
          className={navItemClass(currentPage === 'studio')}
        >
          <LayoutDashboard className="h-5 w-5 shrink-0" />
          <span>{t('nav.studio', 'Creator Studio')}</span>
        </button>
      </div>

      <div className="my-3 border-t border-[var(--ink-faint)]" />

      {/* 3. Following Channels Section */}
      <div className="space-y-0.5">
        <div className="px-3 py-1.5 text-[15px] font-semibold text-[var(--ink)]">
          {t('nav.following', 'Following')}
        </div>

        {followedChannels.length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-[var(--ink-medium)] leading-relaxed">
            Follow channels to keep up with new uploads here.
          </p>
        ) : (
          <div className="space-y-0.5">
            {followedChannels.map((channel) => (
              <button
                key={channel.id}
                onClick={() => (isMobileDrawer ? handleChannelSelect(channel.id) : onSelectChannel(channel.id))}
                className="flex w-full items-center gap-3.5 px-3 min-h-[40px] py-1.5 rounded-xl text-[13.5px] font-medium text-[var(--ink)]/85 hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-all duration-150 active:scale-[0.985] cursor-pointer"
              >
                <img
                  src={channel.avatar}
                  alt={channel.name}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-6 w-6 rounded-full object-cover shrink-0 bg-[var(--card-hover)]"
                />
                <span className="truncate">{channel.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="my-3 border-t border-[var(--ink-faint)]" />

      {/* 4. Explore Section */}
      <div className="space-y-0.5">
        <div className="px-3 py-1.5 text-[15px] font-semibold text-[var(--ink)]">
          {t('nav.explore', 'Explore')}
        </div>

        <button
          onClick={() => (isMobileDrawer ? handleNav('trending') : onNavigate('trending'))}
          className={navItemClass(currentPage === 'trending')}
        >
          <Flame className="h-5 w-5 shrink-0" />
          <span>{t('nav.trending', 'Trending')}</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('customFeed') : onNavigate('customFeed'))}
          className={navItemClass(currentPage === 'customFeed')}
        >
          <Cpu className="h-5 w-5 shrink-0" />
          <span>{t('nav.customFeed', 'Custom Feed')}</span>
        </button>
      </div>

      <div className="my-3 border-t border-[var(--ink-faint)]" />

      {/* 4b. Google Workspace Section */}
      <div className="space-y-0.5">
        <div className="px-3 py-1.5 text-[15px] font-semibold text-[var(--ink)]">
          Workspace
        </div>

        <button
          onClick={() => (isMobileDrawer ? handleNav('gmail') : onNavigate('gmail'))}
          className={navItemClass(currentPage === 'gmail')}
        >
          <Mail className="h-5 w-5 shrink-0" />
          <span>Gmail</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('drive') : onNavigate('drive'))}
          className={navItemClass(currentPage === 'drive')}
        >
          <HardDrive className="h-5 w-5 shrink-0" />
          <span>Google Drive</span>
        </button>

        <button
          onClick={() => (isMobileDrawer ? handleNav('meet') : onNavigate('meet'))}
          className={navItemClass(currentPage === 'meet')}
        >
          <Video className="h-5 w-5 shrink-0" />
          <span>Google Meet</span>
        </button>
      </div>

      <div className="my-3 border-t border-[var(--ink-faint)]" />

      {/* 5. Settings & Tools Section */}
      <div className="space-y-0.5">
        {onOpenSettings && (
          <button
            onClick={() => {
              if (isMobileDrawer) onCloseMobile?.();
              onOpenSettings();
            }}
            className={navItemClass(false)}
          >
            <Settings className="h-5 w-5 shrink-0" />
            <span>{t('nav.settings', 'Settings')}</span>
          </button>
        )}

        {/* Collapsible Searchable Global Language Switcher */}
        <div className="rounded-xl">
          <button
            type="button"
            onClick={() => setLangPickerOpen((prev) => !prev)}
            className="flex w-full items-center justify-between gap-2 px-3 min-h-[42px] py-2 rounded-xl text-[13.5px] font-medium text-[var(--ink)]/85 hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-all duration-150 active:scale-[0.985] cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <Globe className="h-5 w-5 shrink-0" />
              <span className="truncate">{t('nav.language', 'Language')}: {activeOption.nativeLabel}</span>
            </div>
            <ChevronRight className={`h-4 w-4 shrink-0 text-[var(--ink-medium)] transition-transform duration-150 ${langPickerOpen ? 'rotate-90' : ''}`} />
          </button>

          {langPickerOpen && (
            <div className="mt-1 mx-1 p-2 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] space-y-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-medium)]" />
                <input
                  type="text"
                  value={langSearch}
                  onChange={(e) => setLangSearch(e.target.value)}
                  placeholder="Country or language..."
                  className="w-full rounded-lg border border-[var(--ink-faint)] bg-[var(--bg)] py-1.5 pl-8 pr-2 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
                />
              </div>
              <div className="max-h-52 overflow-y-auto space-y-0.5 pr-0.5">
                {filterLanguages(langSearch).map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => {
                      setLanguage(opt.code);
                      setLangSearch('');
                      setLangPickerOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[11.5px] transition-all cursor-pointer ${
                      language === opt.code
                        ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white font-semibold'
                        : 'text-[var(--ink)] hover:bg-[var(--card-hover)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate leading-tight">{opt.nativeLabel}</div>
                      <div className={`text-[10px] truncate ${language === opt.code ? 'text-white/80' : 'text-[var(--ink-medium)]'}`}>
                        {opt.label} · {opt.country}
                      </div>
                    </div>
                  </button>
                ))}
                {filterLanguages(langSearch).length === 0 && (
                  <div className="py-3 text-center text-[11px] text-[var(--ink-medium)]">
                    No language found
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {toggleDarkMode && (
          <button
            type="button"
            onClick={toggleDarkMode}
            role="switch"
            aria-checked={isDarkMode}
            className="flex w-full items-center justify-between gap-3 px-3 min-h-[42px] py-2 rounded-xl text-[13.5px] font-medium text-[var(--ink)]/85 hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-all duration-150 active:scale-[0.985] cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              {isDarkMode ? (
                <Moon className="h-5 w-5 shrink-0 text-[#00CFE8]" />
              ) : (
                <Sun className="h-5 w-5 shrink-0 text-amber-500" />
              )}
              <span className="truncate">{t('nav.appearance', 'Appearance')}: {isDarkMode ? 'Dark' : 'Light'}</span>
            </div>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
                isDarkMode
                  ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF]'
                  : 'bg-[var(--ink-faint)]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                  isDarkMode ? 'translate-x-[18px]' : 'translate-x-[3px]'
                }`}
              />
            </span>
          </button>
        )}

        {onOpenFilters && (
          <button
            onClick={() => {
              if (isMobileDrawer) onCloseMobile?.();
              onOpenFilters();
            }}
            className={navItemClass(false)}
          >
            <Sliders className="h-5 w-5 shrink-0" />
            <span>{t('nav.videoFilters', 'Video Filters')}</span>
          </button>
        )}

        {onOpenShortcuts && (
          <button
            onClick={() => {
              if (isMobileDrawer) onCloseMobile?.();
              onOpenShortcuts();
            }}
            className={navItemClass(false)}
          >
            <Keyboard className="h-5 w-5 shrink-0" />
            <span>{t('nav.shortcuts', 'Keyboard Shortcuts')}</span>
          </button>
        )}
      </div>

      {/* Footer */}
      <div className="px-3 pt-4 pb-2 text-[11px] text-[var(--ink-medium)]">
        Vio streaming · 2026
      </div>
    </>
  );

  return (
    <>
      {/* MOBILE / TABLET SLIDE-OUT GUIDE DRAWER */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
            onClick={onCloseMobile}
          />

          <aside className="fixed inset-y-0 left-0 z-50 w-[276px] max-w-[85vw] rounded-r-2xl border-r border-[var(--border-subtle)] bg-[var(--bg)] px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-elevated)] flex flex-col h-full overflow-y-auto animate-in slide-in-from-left duration-200">
            {/* Drawer Header matching top bar */}
            <div className="flex items-center gap-3 h-12 px-1 mb-2">
              <button
                onClick={onCloseMobile}
                aria-label="Close navigation guide"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
              <VioLogo size="sm" showWordmark={true} />
            </div>

            {/* Mobile Account Quick Card */}
            <div className="mb-3 px-1">
              {currentUser ? (
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={userProfile?.photoURL || currentUser.photoURL || DEFAULT_AVATAR_URL}
                      alt="Avatar"
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 rounded-full object-cover shrink-0 ring-1 ring-[var(--border-subtle)]"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-[var(--ink)] truncate">
                        {userProfile?.displayName || currentUser.displayName || 'Creator'}
                      </div>
                      <div className="text-[11px] text-[var(--ink-medium)] truncate">
                        {userProfile?.handle || currentUser.email}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {onOpenProfile && (
                      <button
                        onClick={() => {
                          onCloseMobile?.();
                          onOpenProfile();
                        }}
                        className="p-1.5 rounded-full text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)]"
                        title="Profile settings"
                      >
                        <User className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      onClick={() => {
                        signOutUser();
                        onCloseMobile?.();
                      }}
                      className="p-1.5 rounded-full text-[var(--ink-medium)] hover:text-rose-500 hover:bg-rose-500/10"
                      title="Sign out"
                    >
                      <LogOut className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)] space-y-2.5">
                  <p className="text-xs text-[var(--ink-medium)] leading-snug">
                    Sign in to like videos, comment, and follow channels.
                  </p>
                  <button
                    onClick={() => {
                      onCloseMobile?.();
                      onOpenAuth?.();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ink-faint)] px-3.5 py-2 text-xs font-medium text-[var(--link)] hover:bg-[var(--link)]/10 transition-colors cursor-pointer"
                  >
                    <UserCircle2 className="h-4 w-4" />
                    <span>Sign in</span>
                  </button>
                </div>
              )}
            </div>

            {renderFullGuideSections(true)}
          </aside>
        </div>
      )}

      {/* DESKTOP SIDEBAR */}
      {isCollapsed ? (
        /* 72px Mini Guide Rail */
        <aside className="sticky top-14 z-30 hidden md:flex flex-col items-center bg-[var(--bg)] border-r border-[var(--border-subtle)] py-2.5 w-[72px] shrink-0 h-[calc(100vh-56px)] overflow-y-auto px-1.5 gap-1">
          <button
            onClick={() => onNavigate('home')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'home'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Home className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">{t('nav.home', 'Home')}</span>
          </button>

          <button
            onClick={() => onNavigate('reels')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'reels'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Sparkles className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">{t('nav.reelsShort', 'Reels')}</span>
          </button>

          <button
            onClick={() => onNavigate('subscriptions')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'subscriptions'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Tv className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">{t('nav.following', 'Following')}</span>
          </button>

          <button
            onClick={() => onNavigate('messages')}
            className={`relative flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'messages'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <MessageCircle className="h-5 w-5" />
            {unreadDmCount > 0 && (
              <span className="absolute right-2.5 top-2 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-[9px] font-bold text-white leading-none">
                {unreadDmCount > 9 ? '9+' : unreadDmCount}
              </span>
            )}
            <span className="mt-1.5 truncate max-w-full">DMs</span>
          </button>

          <button
            onClick={() => onNavigate('history')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'history' || currentPage === 'liked' || currentPage === 'watchLater' || currentPage === 'playlists'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <UserCircle2 className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">{t('nav.you', 'You')}</span>
          </button>

          <button
            onClick={() => onNavigate('studio')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'studio'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <LayoutDashboard className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">{t('nav.studioShort', 'Studio')}</span>
          </button>

          <button
            onClick={() => onNavigate('gmail')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'gmail'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Mail className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">Gmail</span>
          </button>

          <button
            onClick={() => onNavigate('drive')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'drive'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <HardDrive className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">Drive</span>
          </button>

          <button
            onClick={() => onNavigate('meet')}
            className={`flex flex-col items-center justify-center rounded-xl py-3 px-1 w-full text-[10px] transition-colors cursor-pointer ${
              currentPage === 'meet'
                ? 'text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 dark:bg-[#155EEF]/20 font-semibold'
                : 'text-[var(--ink-medium)] font-medium hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Video className="h-5 w-5" />
            <span className="mt-1.5 truncate max-w-full">Meet</span>
          </button>
        </aside>
      ) : (
        /* 240px Expanded Guide */
        <aside className="sticky top-14 z-30 hidden md:flex flex-col bg-[var(--bg)] border-r border-[var(--border-subtle)] px-3 py-3 w-[240px] shrink-0 h-[calc(100vh-56px)] overflow-y-auto scrollbar-thin">
          {renderFullGuideSections(false)}
        </aside>
      )}
    </>
  );
};
