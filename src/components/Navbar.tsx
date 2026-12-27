import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Menu,
  Search,
  Mic,
  Bell,
  X,
  User,
  LogOut,
  LayoutDashboard,
  ArrowLeft,
  Settings,
  Plus,
  UserCircle2,
  History as HistoryIcon,
  ArrowUpRight,
  Globe,
  Video,
  Clapperboard,
  CheckCircle2,
  Loader2,
  Play,
  Sun,
  Moon,
  Mail,
  HardDrive
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage, filterLanguages } from '../context/LanguageContext';
import { NotificationsPanel } from './NotificationsPanel';
import { NotificationItem, VideoItem, Channel } from '../types/video';
import { VioLogo } from './VioLogo';
import { formatViews, formatFollowers } from '../utils/formatters';
import {
  filterAndRankSearchSuggestions,
  querySearchCatalogFromFirestore,
  SearchSuggestionResults,
  MatchedVideoSuggestion,
} from '../services/firebaseDatabaseService';
import { DEFAULT_AVATAR_URL } from '../utils/defaultAssets';

interface NavbarProps {
  onToggleSidebar: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  onSearchSubmit: (overrideQuery?: string) => void;
  onNavigateHome: () => void;
  onOpenAuth: () => void;
  onOpenProfile: () => void;
  onOpenStudio: () => void;
  onOpenSettings?: () => void;
  onOpenCreate?: (target?: 'video' | 'reel') => void;
  notifications: NotificationItem[];
  onMarkAllNotificationsRead: () => void;
  onToggleNotificationRead: (id: string) => void;
  onDeleteNotification: (id: string) => void;
  onSelectVideo: (videoId: string, video?: VideoItem) => void;
  onSelectChannel: (channelId: string, channel?: Channel) => void;
  hideOnMobile?: boolean;
  searchHistory?: string[];
  onRemoveSearchHistoryItem?: (term: string) => void;
  videos?: VideoItem[];
  channels?: Channel[];
  restrictedMode?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onOpenWorkspace?: (tab: 'gmail' | 'drive' | 'meet') => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onToggleSidebar,
  searchQuery,
  setSearchQuery,
  onSearchSubmit,
  onNavigateHome,
  onOpenAuth,
  onOpenProfile,
  onOpenStudio,
  onOpenSettings,
  onOpenCreate,
  notifications,
  onMarkAllNotificationsRead,
  onToggleNotificationRead,
  onDeleteNotification,
  onSelectVideo,
  onSelectChannel,
  hideOnMobile = false,
  searchHistory = [],
  onRemoveSearchHistoryItem,
  videos = [],
  channels = [],
  restrictedMode = false,
  isDarkMode = false,
  onToggleDarkMode,
  onOpenWorkspace,
}) => {
  const { currentUser, userProfile, signOutUser } = useAuth();
  const { language, setLanguage, t, activeOption } = useLanguage();

  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [langSearch, setLangSearch] = useState('');
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const [voiceSearchActive, setVoiceSearchActive] = useState(false);
  const [voiceStatusText, setVoiceStatusText] = useState('Listening... Speak now');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [isSearchingCatalog, setIsSearchingCatalog] = useState(false);
  const [remoteSuggestionState, setRemoteSuggestionState] = useState<{
    query: string;
    results: SearchSuggestionResults;
  } | null>(null);
  const [brokenSuggestionIds, setBrokenSuggestionIds] = useState<Record<string, boolean>>({});

  const recognitionRef = useRef<any>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const createMenuRef = useRef<HTMLDivElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const mobileSearchBoxRef = useRef<HTMLDivElement>(null);
  const searchRequestIdRef = useRef<number>(0);
  const optionRefs = useRef<Array<HTMLElement | null>>([]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (!showUserMenu && !searchFocused && !showLangMenu && !showCreateMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setShowUserMenu(false);
      }
      if (langMenuRef.current && !langMenuRef.current.contains(target)) {
        setShowLangMenu(false);
      }
      if (createMenuRef.current && !createMenuRef.current.contains(target)) {
        setShowCreateMenu(false);
      }
      const insideDesktopSearch = searchBoxRef.current?.contains(target) ?? false;
      const insideMobileSearch = mobileSearchBoxRef.current?.contains(target) ?? false;
      if (!insideDesktopSearch && !insideMobileSearch) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showUserMenu, searchFocused, showLangMenu, showCreateMenu]);

  const trimmedQuery = searchQuery.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();

  // Instant synchronous matches from already-loaded state
  const instantSuggestions = useMemo(
    () =>
      filterAndRankSearchSuggestions({
        queryText: searchQuery,
        videos,
        channels,
        currentUid: currentUser?.uid,
        restrictedMode,
        maxChannels: 4,
        maxVideos: 6,
      }),
    [searchQuery, videos, channels, currentUser?.uid, restrictedMode]
  );

  // Debounced real-time Firestore catalog query as the user types
  useEffect(() => {
    if (!normalizedQuery || (!searchFocused && !mobileSearchOpen)) {
      setIsSearchingCatalog(false);
      return;
    }

    const requestId = ++searchRequestIdRef.current;
    setIsSearchingCatalog(true);

    const timer = window.setTimeout(async () => {
      try {
        const results = await querySearchCatalogFromFirestore({
          queryText: searchQuery,
          localVideos: videos,
          localChannels: channels,
          currentUid: currentUser?.uid,
          restrictedMode,
          maxChannels: 4,
          maxVideos: 6,
        });
        if (searchRequestIdRef.current === requestId) {
          setRemoteSuggestionState({ query: normalizedQuery, results });
          setIsSearchingCatalog(false);
        }
      } catch {
        if (searchRequestIdRef.current === requestId) {
          setIsSearchingCatalog(false);
        }
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [normalizedQuery, searchQuery, searchFocused, mobileSearchOpen, videos, channels, currentUser?.uid, restrictedMode]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [normalizedQuery, searchFocused, mobileSearchOpen]);

  const activeSuggestions: SearchSuggestionResults =
    remoteSuggestionState && remoteSuggestionState.query === normalizedQuery
      ? remoteSuggestionState.results
      : instantSuggestions;

  const matchedChannels = activeSuggestions.channels;
  const matchedVideos = activeSuggestions.videos;

  const filteredHistory = useMemo(
    () =>
      searchHistory
        .filter((item) => !normalizedQuery || item.toLowerCase().includes(normalizedQuery))
        .slice(0, normalizedQuery ? 3 : 5),
    [searchHistory, normalizedQuery]
  );

  type DropdownActionItem =
    | { kind: 'history'; term: string }
    | { kind: 'channel'; channel: Channel }
    | { kind: 'video'; suggestion: MatchedVideoSuggestion }
    | { kind: 'submit'; term: string };

  const selectableItems = useMemo<DropdownActionItem[]>(() => {
    const items: DropdownActionItem[] = [];
    filteredHistory.forEach((term) => items.push({ kind: 'history', term }));
    matchedChannels.forEach((channel) => items.push({ kind: 'channel', channel }));
    matchedVideos.forEach((suggestion) => items.push({ kind: 'video', suggestion }));
    if (normalizedQuery) {
      items.push({ kind: 'submit', term: trimmedQuery });
    }
    return items;
  }, [filteredHistory, matchedChannels, matchedVideos, normalizedQuery, trimmedQuery]);

  const showDropdown =
    (searchFocused || mobileSearchOpen) &&
    (filteredHistory.length > 0 || normalizedQuery.length > 0);

  useEffect(() => {
    if (highlightedIndex >= 0 && optionRefs.current[highlightedIndex]) {
      optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex]);

  const triggerSearch = (term?: string) => {
    const finalTerm = typeof term === 'string' ? term : searchQuery;
    if (typeof term === 'string') {
      setSearchQuery(term);
    }
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setHighlightedIndex(-1);
    onSearchSubmit(finalTerm);
  };

  const handleSelectChannelSuggestion = (ch: Channel) => {
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setHighlightedIndex(-1);
    onSelectChannel(ch.id, ch);
  };

  const handleSelectVideoSuggestion = (vid: VideoItem) => {
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setHighlightedIndex(-1);
    onSelectVideo(vid.id, vid);
  };

  const handleSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (!showDropdown || selectableItems.length === 0) return;
      e.preventDefault();
      setSearchFocused(true);
      setHighlightedIndex((prev) => (prev + 1 >= selectableItems.length ? 0 : prev + 1));
    } else if (e.key === 'ArrowUp') {
      if (!showDropdown || selectableItems.length === 0) return;
      e.preventDefault();
      setSearchFocused(true);
      setHighlightedIndex((prev) => (prev <= 0 ? selectableItems.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && selectableItems[highlightedIndex]) {
        const picked = selectableItems[highlightedIndex];
        if (picked.kind === 'history' || picked.kind === 'submit') {
          triggerSearch(picked.term);
        } else if (picked.kind === 'channel') {
          handleSelectChannelSuggestion(picked.channel);
        } else if (picked.kind === 'video') {
          handleSelectVideoSuggestion(picked.suggestion.video);
        }
      } else {
        triggerSearch();
      }
    } else if (e.key === 'Escape') {
      setSearchFocused(false);
      setMobileSearchOpen(false);
      setHighlightedIndex(-1);
    }
  };

  const renderHighlightedText = (text: string, queryText: string) => {
    const clean = queryText.trim();
    if (!clean) return text;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'ig');
    const parts = text.split(regex);
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark
          key={idx}
          className="bg-transparent font-bold text-[var(--ink)] underline decoration-[var(--accent)]/60 decoration-2 underline-offset-2"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  const renderSuggestionsDropdown = (variant: 'desktop' | 'mobile') => {
    if (!searchFocused) return null;
    if (variant === 'mobile' && !mobileSearchOpen) return null;
    if (filteredHistory.length === 0 && !normalizedQuery) return null;

    let optionCursor = 0;
    const listId = variant === 'desktop' ? 'navbar-search-listbox' : 'mobile-search-listbox';

    return (
      <div
        id={listId}
        role="listbox"
        aria-label="Search suggestions"
        className={`absolute left-0 right-0 z-50 rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] py-1.5 shadow-2xl overflow-y-auto animate-in fade-in duration-100 ${
          variant === 'desktop' ? 'top-11 max-h-[26rem]' : 'top-12 max-h-[70vh]'
        }`}
      >
        {/* Recent History */}
        {filteredHistory.length > 0 && (
          <div className="py-1">
            {filteredHistory.map((term) => {
              const itemIndex = optionCursor++;
              const isActive = highlightedIndex === itemIndex;
              return (
                <div
                  key={`${variant}-hist-${term}`}
                  id={`${listId}-opt-${itemIndex}`}
                  role="option"
                  aria-selected={isActive}
                  ref={(el) => {
                    optionRefs.current[itemIndex] = el;
                  }}
                  className={`flex items-center justify-between px-3.5 sm:px-4 py-2 transition-colors ${
                    isActive ? 'bg-[var(--card-hover)]' : 'hover:bg-[var(--card-hover)]'
                  }`}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => triggerSearch(term)}
                    className="flex flex-1 items-center gap-3 text-left text-xs font-medium text-[var(--ink)] min-w-0 cursor-pointer"
                  >
                    <HistoryIcon className="h-4 w-4 text-[var(--ink-medium)] shrink-0" />
                    <span className="truncate">{renderHighlightedText(term, trimmedQuery)}</span>
                  </button>
                  {onRemoveSearchHistoryItem && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveSearchHistoryItem(term);
                      }}
                      aria-label={`Remove ${term} from search history`}
                      className="p-1 text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Loading State when Firestore query is running and no local matches yet */}
        {isSearchingCatalog &&
          normalizedQuery &&
          matchedChannels.length === 0 &&
          matchedVideos.length === 0 && (
            <div className="flex items-center gap-2.5 px-4 py-3 text-xs text-[var(--ink-medium)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>Searching videos and channels...</span>
            </div>
          )}

        {/* Matched Channels */}
        {matchedChannels.length > 0 && (
          <div className="border-t border-[var(--border-subtle)] first:border-t-0 py-1">
            <div className="px-3.5 sm:px-4 pt-1.5 pb-1 text-[11px] font-semibold tracking-wider uppercase text-[var(--ink-medium)]">
              Channels
            </div>
            {matchedChannels.map((ch) => {
              const itemIndex = optionCursor++;
              const isActive = highlightedIndex === itemIndex;
              const imgBroken = brokenSuggestionIds[`ch-${ch.id}`];
              return (
                <button
                  key={`${variant}-ch-${ch.id}`}
                  id={`${listId}-opt-${itemIndex}`}
                  role="option"
                  aria-selected={isActive}
                  ref={(el) => {
                    optionRefs.current[itemIndex] = el;
                  }}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectChannelSuggestion(ch)}
                  className={`flex w-full items-center gap-3 px-3.5 sm:px-4 py-2 text-left transition-colors cursor-pointer ${
                    isActive ? 'bg-[var(--card-hover)]' : 'hover:bg-[var(--card-hover)]'
                  }`}
                >
                  {ch.avatar && !imgBroken ? (
                    <img
                      src={ch.avatar}
                      alt={ch.name}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenSuggestionIds((prev) => ({ ...prev, [`ch-${ch.id}`]: true }))
                      }
                      className="h-8 w-8 rounded-full object-cover bg-[var(--thumb-bg)] shrink-0"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--card-hover)] text-xs font-bold text-[var(--ink)] uppercase">
                      {ch.name.charAt(0)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                      <span className="truncate">{renderHighlightedText(ch.name, trimmedQuery)}</span>
                      {ch.verified && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ink-medium)] shrink-0" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-medium)] tabular-nums truncate">
                      <span className="truncate">{renderHighlightedText(ch.handle, trimmedQuery)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{formatFollowers(ch.subscribersCount || 0)}</span>
                    </div>
                  </div>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ink-medium)] shrink-0" />
                </button>
              );
            })}
          </div>
        )}

        {/* Matched Videos */}
        {matchedVideos.length > 0 && (
          <div className="border-t border-[var(--border-subtle)] first:border-t-0 py-1">
            <div className="px-3.5 sm:px-4 pt-1.5 pb-1 text-[11px] font-semibold tracking-wider uppercase text-[var(--ink-medium)]">
              Videos
            </div>
            {matchedVideos.map(({ video: vid, channelName }) => {
              const itemIndex = optionCursor++;
              const isActive = highlightedIndex === itemIndex;
              const imgBroken = brokenSuggestionIds[`vid-${vid.id}`];
              return (
                <button
                  key={`${variant}-vid-${vid.id}`}
                  id={`${listId}-opt-${itemIndex}`}
                  role="option"
                  aria-selected={isActive}
                  ref={(el) => {
                    optionRefs.current[itemIndex] = el;
                  }}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectVideoSuggestion(vid)}
                  className={`flex w-full items-center gap-3 px-3.5 sm:px-4 py-2 text-left transition-colors cursor-pointer ${
                    isActive ? 'bg-[var(--card-hover)]' : 'hover:bg-[var(--card-hover)]'
                  }`}
                >
                  {vid.poster && !imgBroken ? (
                    <img
                      src={vid.poster}
                      alt={vid.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenSuggestionIds((prev) => ({ ...prev, [`vid-${vid.id}`]: true }))
                      }
                      className="h-8 w-14 rounded-md object-cover bg-[var(--thumb-bg)] shrink-0"
                    />
                  ) : (
                    <div className="flex h-8 w-14 shrink-0 items-center justify-center rounded-md bg-[var(--thumb-bg)] text-[var(--ink-medium)]">
                      <Play className="h-3.5 w-3.5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-[var(--ink)]">
                      {renderHighlightedText(vid.title, trimmedQuery)}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-medium)] tabular-nums truncate">
                      <span className="truncate">{renderHighlightedText(channelName, trimmedQuery)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{formatViews(vid.views || 0)}</span>
                    </div>
                  </div>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ink-medium)] shrink-0" />
                </button>
              );
            })}
          </div>
        )}

        {/* Empty State */}
        {normalizedQuery &&
          !isSearchingCatalog &&
          matchedChannels.length === 0 &&
          matchedVideos.length === 0 &&
          filteredHistory.length === 0 && (
            <div className="px-4 py-3 text-xs text-[var(--ink-medium)]">
              No matching videos or channels for &ldquo;{trimmedQuery}&rdquo;
            </div>
          )}

        {/* Submit Full Search Action */}
        {normalizedQuery && (() => {
          const itemIndex = optionCursor++;
          const isActive = highlightedIndex === itemIndex;
          return (
            <div className="border-t border-[var(--border-subtle)] pt-1">
              <button
                id={`${listId}-opt-${itemIndex}`}
                role="option"
                aria-selected={isActive}
                ref={(el) => {
                  optionRefs.current[itemIndex] = el;
                }}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerSearch(trimmedQuery)}
                className={`flex w-full items-center gap-2.5 px-3.5 sm:px-4 py-2 text-left text-xs text-[var(--link)] font-medium transition-colors cursor-pointer ${
                  isActive ? 'bg-[var(--card-hover)]' : 'hover:bg-[var(--card-hover)]'
                }`}
              >
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Search all for &ldquo;{trimmedQuery}&rdquo;</span>
              </button>
            </div>
          );
        })()}
      </div>
    );
  };

  const handleVoiceSearch = () => {
    if (voiceSearchActive) {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setVoiceSearchActive(false);
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognitionRef.current = recognition;
        recognition.lang = 'en-US';
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        setVoiceStatusText('Listening... Speak now');
        setVoiceSearchActive(true);

        recognition.onresult = (event: any) => {
          const transcript = event.results[0][0]?.transcript || '';
          if (transcript) {
            setSearchQuery(transcript);
            setVoiceStatusText(`Heard: "${transcript}"`);
            if (event.results[0].isFinal) {
              setTimeout(() => {
                setVoiceSearchActive(false);
                triggerSearch(transcript);
              }, 400);
            }
          }
        };

        recognition.onerror = () => {
          fallbackVoiceSearch();
        };

        recognition.onend = () => {
          setVoiceSearchActive(false);
        };

        recognition.start();
        return;
      } catch {
        fallbackVoiceSearch();
      }
    } else {
      fallbackVoiceSearch();
    }
  };

  const fallbackVoiceSearch = () => {
    setVoiceSearchActive(true);
    setVoiceStatusText('Voice search is not supported in this browser.');
    setTimeout(() => {
      setVoiceSearchActive(false);
    }, 1800);
  };

  const avatarUrl =
    userProfile?.photoURL ||
    currentUser?.photoURL ||
    DEFAULT_AVATAR_URL;

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  return (
    <header
      className={`sticky top-0 z-40 w-full min-h-14 pt-[env(safe-area-inset-top)] vio-glass sm:border-b border-[var(--border-subtle)] px-2.5 sm:px-5 transition-colors items-center ${
        hideOnMobile ? 'hidden md:flex' : 'flex'
      }`}
    >
      {/* MOBILE SEARCH OVERLAY MODE */}
      {mobileSearchOpen ? (
        <div className="relative flex w-full items-center gap-2 animate-in fade-in duration-150">
          <button
            onClick={() => setMobileSearchOpen(false)}
            aria-label="Back"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors shrink-0"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div ref={mobileSearchBoxRef} className="relative flex flex-1 items-center">
            <input
              type="text"
              autoFocus
              role="combobox"
              aria-expanded={showDropdown}
              aria-autocomplete="list"
              aria-controls="mobile-search-listbox"
              aria-activedescendant={
                highlightedIndex >= 0 ? `mobile-search-listbox-opt-${highlightedIndex}` : undefined
              }
              placeholder={t('nav.searchVio', 'Search Vio streaming')}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              onFocus={() => setSearchFocused(true)}
              onKeyDown={handleSearchKey}
              className="w-full rounded-full border border-[var(--ink-faint)] bg-[var(--surface)] py-2 pl-4 pr-9 text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[var(--link)] focus:outline-none"
            />
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSearchFocused(true);
                }}
                aria-label="Clear search"
                className="absolute right-2.5 text-[var(--ink-medium)] hover:text-[var(--ink)] p-1"
              >
                <X className="h-4 w-4" />
              </button>
            )}

            {renderSuggestionsDropdown('mobile')}
          </div>

          <button
            onClick={() => triggerSearch()}
            title="Search"
            aria-label="Submit search"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--card-hover)] hover:bg-[var(--ink-faint)] text-[var(--ink)] transition-colors shrink-0"
          >
            <Search className="h-4 w-4" />
          </button>

          <button
            onClick={handleVoiceSearch}
            title="Voice search"
            aria-label="Voice search"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all ${
              voiceSearchActive
                ? 'bg-[#155EEF] text-white animate-pulse shadow-md shadow-[#155EEF]/35'
                : 'bg-[var(--card-hover)] text-[var(--ink)] hover:bg-[var(--ink-faint)]'
            }`}
          >
            <Mic className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="flex w-full items-center justify-between gap-2 sm:gap-4">
          {/* Left Section: YouTube-style Hamburger + Vio Logo */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              onClick={onToggleSidebar}
              aria-label="Toggle navigation guide"
              title="Toggle menu"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              onClick={onNavigateHome}
              aria-label="Vio streaming Home"
              className="flex items-center focus:outline-none group overflow-visible py-0.5 cursor-pointer"
            >
              <VioLogo size="md" showWordmark={true} />
            </button>
          </div>

          {/* Center Section: YouTube Connected Pill Search Bar + Circular Mic + Autocomplete Dropdown */}
          <div ref={searchBoxRef} className="hidden sm:flex flex-1 max-w-[620px] items-center justify-center px-2">
            <div className="relative flex w-full items-center">
              <div className="relative flex flex-1 items-center h-10">
                <div className="flex flex-1 items-center h-full rounded-l-full border border-[var(--ink-faint)] focus-within:border-[#155EEF] dark:focus-within:border-[#00CFE8] focus-within:ring-2 focus-within:ring-[#155EEF]/15 dark:focus-within:ring-[#00CFE8]/15 bg-[var(--surface)] pl-4 pr-2 transition-all">
                  <input
                    type="text"
                    role="combobox"
                    aria-expanded={showDropdown}
                    aria-autocomplete="list"
                    aria-controls="navbar-search-listbox"
                    aria-activedescendant={
                      highlightedIndex >= 0
                        ? `navbar-search-listbox-opt-${highlightedIndex}`
                        : undefined
                    }
                    placeholder={t('nav.searchPlaceholder', 'Search videos, creators, topics...')}
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSearchFocused(true);
                    }}
                    onKeyDown={handleSearchKey}
                    className="flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => {
                        setSearchQuery('');
                        setSearchFocused(true);
                      }}
                      aria-label="Clear search"
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <button
                  onClick={() => triggerSearch()}
                  title="Search"
                  aria-label="Search"
                  className="flex h-full w-14 items-center justify-center rounded-r-full border border-l-0 border-[var(--ink-faint)] bg-[var(--card-hover)] hover:bg-[#155EEF] hover:text-white hover:border-[#155EEF] text-[var(--ink)] transition-colors shrink-0 cursor-pointer"
                >
                  <Search className="h-4 w-4" />
                </button>

                {/* Desktop Real-Time Search Suggestions & Recent History */}
                {renderSuggestionsDropdown('desktop')}
              </div>

              <button
                onClick={handleVoiceSearch}
                title="Search with your voice"
                aria-label="Search with your voice"
                className={`ml-2.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all cursor-pointer ${
                  voiceSearchActive
                    ? 'bg-[#155EEF] text-white animate-pulse shadow-md shadow-[#155EEF]/35'
                    : 'bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)]'
                }`}
              >
                <Mic className="h-4 w-4" />
              </button>

              {/* Active Voice Search Tooltip */}
              {voiceSearchActive && (
                <div className="absolute top-12 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-[#0F172D] text-[#F8FAFF] px-4 py-2 rounded-full border border-[#00CFE8]/30 text-xs shadow-xl animate-in fade-in slide-in-from-top-1 whitespace-nowrap">
                  <span className="h-2 w-2 rounded-full bg-[#00CFE8] animate-ping" />
                  <span>{voiceStatusText}</span>
                  <button
                    onClick={() => setVoiceSearchActive(false)}
                    className="ml-1 text-white/60 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Section: Mobile Search, + Create Pill, Bell, Avatar / Sign In Pill */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Mobile Search Trigger */}
            <button
              onClick={() => {
                setMobileSearchOpen(true);
                setSearchFocused(true);
              }}
              aria-label="Search"
              className="flex sm:hidden h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors"
            >
              <Search className="h-5 w-5" />
            </button>

            {/* + Create Menu Button (Upload Long Video / Upload Reels) */}
            {onOpenCreate && (
              <div ref={createMenuRef} className="relative hidden sm:block">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateMenu((prev) => !prev);
                    setShowLangMenu(false);
                    setShowNotifications(false);
                    setShowUserMenu(false);
                  }}
                  title={t('nav.create', 'Create')}
                  aria-label={t('nav.create', 'Create')}
                  aria-expanded={showCreateMenu}
                  className="flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] hover:border-[#155EEF]/40 hover:bg-[var(--card-hover)] text-[var(--ink)] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer"
                >
                  <Plus className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                  <span>{t('nav.create', 'Create')}</span>
                </button>

                {showCreateMenu && (
                  <div className="absolute right-0 top-11 z-50 w-64 rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl animate-in fade-in slide-in-from-top-1 duration-150">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateMenu(false);
                        onOpenCreate('video');
                      }}
                      className="flex w-full items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-left hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#155EEF] text-white shadow-sm">
                        <Video className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--ink)]">{t('nav.uploadLong', 'Upload Long Video')}</div>
                        <div className="text-[11px] text-[var(--ink-medium)]">16:9 · MP4, MOV, WebM</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateMenu(false);
                        onOpenCreate('reel');
                      }}
                      className="flex w-full items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-left hover:bg-[var(--card-hover)] transition-colors cursor-pointer mt-0.5"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#713BFF] to-[#00CFE8] text-white shadow-sm">
                        <Clapperboard className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--ink)]">{t('nav.uploadReel', 'Upload Reels')}</div>
                        <div className="text-[11px] text-[var(--ink-medium)]">9:16 Vertical · Up to 3 min</div>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Quick Theme Toggle (Desktop) */}
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="hidden md:flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                {isDarkMode ? <Sun className="h-4 w-4 text-[#00CFE8]" /> : <Moon className="h-4 w-4" />}
              </button>
            )}

            {/* Quick Language Switcher (Desktop; mobile uses Sidebar/Settings) */}
            <div ref={langMenuRef} className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  setShowLangMenu((prev) => !prev);
                  setShowNotifications(false);
                  setShowUserMenu(false);
                }}
                title={t('nav.language', 'Language')}
                aria-label={t('nav.language', 'Language')}
                className="flex items-center gap-1 h-9 px-2.5 rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Globe className="h-4 w-4 text-[var(--ink-medium)]" />
                <span>{activeOption.shortCode}</span>
              </button>

              {showLangMenu && (
                <div className="absolute right-0 top-11 z-50 w-64 rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] p-2 shadow-2xl text-xs animate-in fade-in slide-in-from-top-1 duration-150">
                  <div className="px-1.5 pb-1.5 text-[11px] font-semibold text-[var(--ink-medium)] flex items-center justify-between">
                    <span>{t('nav.language', 'Language')}</span>
                    <span className="text-[10px] opacity-70">{filterLanguages('').length}</span>
                  </div>
                  <div className="relative mb-1.5">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-medium)]" />
                    <input
                      type="text"
                      value={langSearch}
                      onChange={(e) => setLangSearch(e.target.value)}
                      placeholder="Search country or language..."
                      className="w-full rounded-lg border border-[var(--ink-faint)] bg-[var(--surface)] py-1.5 pl-8 pr-2.5 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
                    />
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-0.5 pr-0.5">
                    {filterLanguages(langSearch).map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => {
                          setLanguage(opt.code);
                          setLangSearch('');
                          setShowLangMenu(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                          language === opt.code
                            ? 'bg-[#155EEF]/12 dark:bg-[#00CFE8]/15 text-[#155EEF] dark:text-[#00CFE8] font-bold'
                            : 'text-[var(--ink)] hover:bg-[var(--card-hover)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate leading-tight">{opt.nativeLabel}</div>
                          <div className="text-[10px] font-normal text-[var(--ink-medium)] truncate">
                            {opt.label} · {opt.country}
                          </div>
                        </div>
                        <span className="text-[10px] font-mono opacity-75 shrink-0">{opt.shortCode}</span>
                      </button>
                    ))}
                    {filterLanguages(langSearch).length === 0 && (
                      <div className="py-4 text-center text-[11px] text-[var(--ink-medium)]">
                        No language found
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Notifications Dropdown */}
            <div className="relative z-50">
              <button
                onClick={() => {
                  setShowNotifications(!showNotifications);
                  setShowUserMenu(false);
                }}
                title="Notifications"
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-[10px] font-bold text-white leading-none shadow-sm">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <NotificationsPanel
                isOpen={showNotifications}
                onClose={() => setShowNotifications(false)}
                notifications={notifications}
                onMarkAllAsRead={onMarkAllNotificationsRead}
                onToggleRead={onToggleNotificationRead}
                onDeleteNotification={onDeleteNotification}
                onSelectVideo={onSelectVideo}
                onSelectChannel={onSelectChannel}
                onOpenStudio={onOpenStudio}
              />
            </div>

            {/* User Profile or YouTube-style Sign In Pill */}
            {currentUser ? (
              <div ref={userMenuRef} className="relative">
                <button
                  onClick={() => {
                    setShowUserMenu(!showUserMenu);
                    setShowNotifications(false);
                  }}
                  aria-label="Account menu"
                  className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full ring-1 ring-[var(--ink-faint)] hover:ring-[var(--ink-medium)] transition-all focus:outline-none bg-[var(--surface-elevated)] ml-1"
                >
                  {!avatarFailed ? (
                    <img
                      src={avatarUrl}
                      alt="Avatar"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    <span className="text-xs font-bold text-[var(--accent-ink)] uppercase">
                      {(userProfile?.displayName || currentUser.displayName || 'V').charAt(0)}
                    </span>
                  )}
                </button>

                {showUserMenu && (
                  <div className="absolute right-0 top-11 z-50 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] p-2 shadow-2xl transition-all text-xs animate-in fade-in slide-in-from-top-2 duration-150">
                    <div className="flex items-center gap-3 p-2.5 border-b border-[var(--ink-faint)]">
                      {!avatarFailed ? (
                        <img
                          src={avatarUrl}
                          alt="Avatar"
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarFailed(true)}
                          className="h-10 w-10 rounded-full object-cover shrink-0 border border-[var(--ink-faint)]"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-sm font-bold text-white uppercase">
                          {(userProfile?.displayName || currentUser.displayName || 'V').charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-[var(--ink)] truncate">
                          {userProfile?.displayName || currentUser.displayName || 'Creator'}
                        </div>
                        {userProfile?.handle && (
                          <div className="text-xs text-[var(--ink-medium)] truncate">
                            {userProfile.handle}
                          </div>
                        )}
                        <div className="text-[11px] text-[var(--ink-medium)] truncate">{currentUser.email}</div>
                      </div>
                    </div>

                    <div className="mt-1 space-y-0.5 text-[var(--ink)]">
                      <button
                        onClick={() => {
                          setShowUserMenu(false);
                          onOpenStudio();
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--card-hover)] transition-colors font-medium text-[var(--accent-ink)]"
                      >
                        <LayoutDashboard className="h-4 w-4" />
                        <span>{t('nav.studio', 'Creator Studio')}</span>
                      </button>

                      <button
                        onClick={() => {
                          setShowUserMenu(false);
                          onOpenProfile();
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--card-hover)] transition-colors font-medium"
                      >
                        <User className="h-4 w-4 text-[var(--ink-medium)]" />
                        <span>Profile Management</span>
                      </button>

                      {onOpenSettings && (
                        <button
                          onClick={() => {
                            setShowUserMenu(false);
                            onOpenSettings();
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--card-hover)] transition-colors font-medium"
                        >
                          <Settings className="h-4 w-4 text-[var(--ink-medium)]" />
                          <span>{t('nav.settings', 'Settings')}</span>
                        </button>
                      )}

                      {onOpenWorkspace && (
                        <>
                          <div className="my-1 border-t border-[var(--ink-faint)]" />
                          <button
                            onClick={() => {
                              setShowUserMenu(false);
                              onOpenWorkspace('gmail');
                            }}
                            className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--card-hover)] transition-colors font-medium"
                          >
                            <Mail className="h-4 w-4 text-[var(--ink-medium)]" />
                            <span>Gmail</span>
                          </button>
                          <button
                            onClick={() => {
                              setShowUserMenu(false);
                              onOpenWorkspace('drive');
                            }}
                            className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--card-hover)] transition-colors font-medium"
                          >
                            <HardDrive className="h-4 w-4 text-[var(--ink-medium)]" />
                            <span>Google Drive</span>
                          </button>
                          <button
                            onClick={() => {
                              setShowUserMenu(false);
                              onOpenWorkspace('meet');
                            }}
                            className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--card-hover)] transition-colors font-medium"
                          >
                            <Video className="h-4 w-4 text-[var(--ink-medium)]" />
                            <span>Google Meet</span>
                          </button>
                        </>
                      )}

                      <div className="my-1 border-t border-[var(--ink-faint)]" />

                      <button
                        onClick={() => {
                          setShowUserMenu(false);
                          signOutUser();
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 rounded-lg text-rose-500 hover:bg-rose-500/10 transition-colors font-medium"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>{t('nav.signOut', 'Sign Out')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <button
                  onClick={onOpenAuth}
                  aria-label={t('nav.signIn', 'Sign in')}
                  title={t('nav.signIn', 'Sign in')}
                  className="flex sm:hidden h-8 w-8 items-center justify-center rounded-full bg-[var(--card-hover)] ring-1 ring-[var(--ink-faint)] text-[var(--ink)] hover:bg-[var(--ink-faint)] transition-colors ml-1 cursor-pointer"
                >
                  <User className="h-4 w-4" />
                </button>
                <button
                  onClick={onOpenAuth}
                  className="hidden sm:flex items-center gap-1.5 h-9 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 text-white px-4 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 shadow-sm shadow-[#155EEF]/25 transition-all active:scale-95 cursor-pointer"
                >
                  <UserCircle2 className="h-4 w-4" />
                  <span>{t('nav.signIn', 'Sign in')}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
