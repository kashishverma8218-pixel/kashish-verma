import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Clapperboard, Play, Clock, Check, CheckCircle2, Flame } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { Navbar } from './components/Navbar';
import { Sidebar, NavigationPage } from './components/Sidebar';
import { CategoryChips } from './components/CategoryChips';
import { VideoCard } from './components/VideoCard';
import { WatchView } from './components/WatchView';
import { ChannelView } from './components/ChannelView';
import { SubscriptionsView } from './components/SubscriptionsView';
import { LibraryView } from './components/LibraryView';
import { CreateVideoModal } from './components/CreateVideoModal';
import { CreatorDashboard } from './components/CreatorDashboard';
import { AuthModal } from './components/AuthModal';
import { ProfileManagementModal } from './components/ProfileManagementModal';
import { FilterControls } from './components/FilterControls';
import { VideoInfoModal } from './components/VideoInfoModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ReelsView } from './components/ReelsView';
import { SplashScreen } from './components/SplashScreen';
import { CustomFeedView } from './components/CustomFeedView';
import { SettingsModal } from './components/SettingsModal';
import { MiniplayerDock } from './components/MiniplayerDock';
import { auth, testFirestoreConnection } from './firebase';
import {
  seedInitialFirestoreData,
  subscribeChannels,
  upsertChannelDoc,
  subscribeVideos,
  subscribeReels,
  subscribeComments,
  subscribeNotifications,
  subscribeUserPlaylists,
  fetchUserPlaylists,
  createPlaylist,
  renamePlaylistDoc,
  updatePlaylistVideosDoc,
  deletePlaylistDoc,
  toggleLike,
  toggleSubscription,
  addCommentDoc,
  toggleCommentLikeDoc,
  updateCommentContentDoc,
  pinCommentDoc,
  incrementCommentRepliesDoc,
  deleteCommentDoc,
  incrementVideoViews,
  recordWatchHistory,
  removeWatchHistoryDoc,
  clearWatchHistoryDocs,
  recordSearchQuery,
  recordStreamAnalytics,
  updateVideoDoc,
  deleteVideoDoc,
  updateReelDoc,
  deleteReelDoc,
  incrementReelViews,
  fetchUserSubscriptions,
  fetchUserReactions,
  markNotificationAsRead,
  deleteNotificationDoc,
} from './services/firebaseDatabaseService';
import { sanitizePlayableVideoUrl } from './services/streamingService';

import {
  CHANNELS,
  INITIAL_VIDEOS,
  INITIAL_COMMENTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_REELS,
  INITIAL_REEL_COMMENTS,
} from './data/mockData';
import {
  VideoItem,
  Channel,
  Comment,
  HistoryItem,
  PlaylistItem,
  VideoFilters,
  AspectRatioMode,
  Bookmark,
  NotificationItem,
  ReelItem,
  ReelComment
} from './types/video';

const DEFAULT_FILTERS: VideoFilters = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  grayscale: 0,
  sepia: 0,
  blur: 0,
  invert: 0,
};

function MainApp() {
  const { currentUser, userProfile, updateUserProfileData } = useAuth();
  const { t, formatViewsLocalized, formatRelativeTime } = useLanguage();

  // Theme State (Defaults to clean Light Mode canvas; honors explicit user toggle)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('vio_streaming_theme_v4') === 'dark';
  });

  // Navigation & Page State
  const [currentPage, setCurrentPage] = useState<NavigationPage | 'watch'>('home');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSearchTerm, setActiveSearchTerm] = useState<string>('');

  // App Splash Screen State (shown on opening)
  const [showSplash, setShowSplash] = useState<boolean>(true);

  // Reels State (with localStorage persistence for likes, saves, and comments)
  const [reels, setReels] = useState<ReelItem[]>(() => {
    try {
      const savedStates = localStorage.getItem('vio_streaming_reel_states');
      if (savedStates) {
        const stateMap = JSON.parse(savedStates) as Record<string, { userLiked?: boolean; userSaved?: boolean; likesDelta?: number }>;
        return INITIAL_REELS.map((r) => {
          const st = stateMap[r.id];
          if (!st) return r;
          return {
            ...r,
            userLiked: !!st.userLiked,
            userSaved: !!st.userSaved,
            likes: typeof st.likesDelta === 'number' ? Math.max(0, r.likes + st.likesDelta) : r.likes,
          };
        });
      }
    } catch {
      // ignore
    }
    return INITIAL_REELS;
  });
  const [reelComments, setReelComments] = useState<Record<string, ReelComment[]>>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_reel_comments');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return INITIAL_REEL_COMMENTS;
  });

  // Primary Data State
  const [channels, setChannels] = useState<Record<string, Channel>>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_channels') || localStorage.getItem('vio_channels');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return CHANNELS;
  });

  const [videos, setVideos] = useState<VideoItem[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_videos') || localStorage.getItem('vio_videos');
      if (saved) {
        const parsed = JSON.parse(saved) as VideoItem[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          const fallbackPoster = INITIAL_VIDEOS[0]?.poster || 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=1200&q=80';
          return parsed.map((v) => {
            const initialMatch = INITIAL_VIDEOS.find((iv) => iv.id === v.id);
            const sanitizedUrl = sanitizePlayableVideoUrl(v.url, v.id, 'video', true);
            const hasBrokenPoster = !v.poster || v.poster.startsWith('blob:');
            return {
              ...v,
              url: sanitizedUrl,
              poster: hasBrokenPoster ? (initialMatch?.poster || fallbackPoster) : v.poster,
            };
          });
        }
      }
    } catch {
      // ignore
    }
    return INITIAL_VIDEOS;
  });

  const [commentsMap, setCommentsMap] = useState<Record<string, Comment[]>>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_comments') || localStorage.getItem('vio_comments');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return INITIAL_COMMENTS;
  });

  // Sync user's channel if logged in
  useEffect(() => {
    if (userProfile) {
      const userChannelId = `channel-${userProfile.uid}`;
      const syncedChannel: Channel = {
        id: userChannelId,
        name: userProfile.displayName,
        handle: userProfile.handle,
        avatar: userProfile.photoURL,
        banner: userProfile.bannerURL,
        verified: true,
        subscribersCount: userProfile.subscribersCount || 150,
        isSubscribed: false,
        notificationBell: 'all',
        bio: userProfile.bio,
        joinedDate: 'Joined recently',
        videoCount: videos.filter((v) => v.channelId === userChannelId).length,
      };
      setChannels((prev) => ({
        ...prev,
        [userChannelId]: {
          ...syncedChannel,
          isSubscribed: prev[userChannelId]?.isSubscribed ?? false,
          isFollowing: prev[userChannelId]?.isFollowing ?? false,
          notificationBell: prev[userChannelId]?.notificationBell ?? 'all',
        },
      }));
      if (auth.currentUser?.uid && auth.currentUser.uid === userProfile.uid) {
        upsertChannelDoc(syncedChannel, userProfile.uid).catch(() => {});
      }
    }
  }, [userProfile]);

  // Active Context
  const [activeVideoId, setActiveVideoId] = useState<string>(INITIAL_VIDEOS[0].id);
  const [activeChannelId, setActiveChannelId] = useState<string>('channel-blender');

  // User Playlists & History
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_history') || localStorage.getItem('vio_history');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [
      { videoId: 'video-bbb', watchedAt: Date.now() - 3600000, progressSeconds: 240 },
      { videoId: 'video-tears-of-steel', watchedAt: Date.now() - 7200000, progressSeconds: 520 },
    ];
  });

  const [watchLaterIds, setWatchLaterIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_watch_later') || localStorage.getItem('vio_watch_later');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return ['video-sintel', 'video-escapes'];
  });

  const [likedVideoIds, setLikedVideoIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_liked_videos') || localStorage.getItem('vio_liked_videos');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return ['video-bbb'];
  });

  const [dislikedVideoIds, setDislikedVideoIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_disliked_videos');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  const [playlists, setPlaylists] = useState<PlaylistItem[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_playlists');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [activePlaylistState, setActivePlaylistState] = useState<{
    id?: string;
    title: string;
    videoIds: string[];
    shuffle: boolean;
    loop: boolean;
  } | null>(null);

  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_search_history');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [bookmarks, setBookmarks] = useState<Bookmark[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_bookmarks') || localStorage.getItem('vio_bookmarks');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [
      { id: 'b1', videoId: 'video-bbb', time: 32, label: 'Bunny Wakes Up', createdAt: Date.now() },
      { id: 'b2', videoId: 'video-bbb', time: 142, label: 'Forest Confrontation', createdAt: Date.now() },
    ];
  });

  // Notifications State with LocalStorage persistence
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_notifications') || localStorage.getItem('vio_notifications');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return INITIAL_NOTIFICATIONS;
  });

  // Player Adjustments & Modes
  const [filters, setFilters] = useState<VideoFilters>(DEFAULT_FILTERS);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('auto');
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [miniplayerVideo, setMiniplayerVideo] = useState<VideoItem | null>(null);
  const [miniplayerTime, setMiniplayerTime] = useState<number>(0);

  // Modals & Preferences
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createTarget, setCreateTarget] = useState<'video' | 'reel'>('video');
  const [initialReelId, setInitialReelId] = useState<string | undefined>(undefined);
  const [initialSeekTime, setInitialSeekTime] = useState<number | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [saveHistoryPref, setSaveHistoryPref] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_save_history') !== 'false';
  });
  const [restrictedModePref, setRestrictedModePref] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_restricted_mode') === 'true';
  });
  const [ambientModePref, setAmbientModePref] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_ambient') !== 'false';
  });

  const refreshPreferences = useCallback(() => {
    setSaveHistoryPref(localStorage.getItem('vio_pref_save_history') !== 'false');
    setRestrictedModePref(localStorage.getItem('vio_pref_restricted_mode') === 'true');
    setAmbientModePref(localStorage.getItem('vio_pref_ambient') !== 'false');
  }, []);

  const deepLinkResolvedRef = useRef(false);

  // Resolve shared deep links (?v=id&t=sec or ?reel=id)
  useEffect(() => {
    if (deepLinkResolvedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const vParam = params.get('v');
    const tParam = params.get('t');
    const reelParam = params.get('reel');

    if (!vParam && !reelParam) {
      deepLinkResolvedRef.current = true;
      return;
    }

    if (reelParam) {
      const matchedReel = reels.find((r) => r.id === reelParam);
      if (matchedReel) {
        setInitialReelId(matchedReel.id);
        setCurrentPage('reels');
        deepLinkResolvedRef.current = true;
      }
      return;
    }

    if (vParam) {
      const matchedVideo = videos.find((v) => v.id === vParam);
      if (matchedVideo) {
        const parsedTime = tParam ? parseInt(tParam, 10) : NaN;
        setActiveVideoId(matchedVideo.id);
        setInitialSeekTime(Number.isFinite(parsedTime) && parsedTime > 0 ? parsedTime : null);
        setCurrentPage('watch');
        deepLinkResolvedRef.current = true;
      }
    }
  }, [videos, reels]);

  // Sync Dark / Light Mode
  useEffect(() => {
    const root = document.documentElement;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (isDarkMode) {
      root.classList.add('dark');
      localStorage.setItem('vio_streaming_theme_v4', 'dark');
      if (themeColorMeta) themeColorMeta.setAttribute('content', '#080D1C');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('vio_streaming_theme_v4', 'light');
      if (themeColorMeta) themeColorMeta.setAttribute('content', '#FFFFFF');
    }
  }, [isDarkMode]);

  // Firestore Real-Time Subscriptions: Videos & Reels
  useEffect(() => {
    testFirestoreConnection().catch(() => {});
    // Seed initial database collections on first boot if empty
    seedInitialFirestoreData();

    // Live real-time sync for videos collection
    const unsubVideos = subscribeVideos((firestoreVideos) => {
      if (firestoreVideos && firestoreVideos.length > 0) {
        setVideos(firestoreVideos);
      }
    });

    // Live real-time sync for reels collection (preserving local userLiked/userSaved flags)
    const unsubReels = subscribeReels((firestoreReels) => {
      if (firestoreReels && firestoreReels.length > 0) {
        let stateMap: Record<string, { userLiked?: boolean; userSaved?: boolean }> = {};
        try {
          const savedStates = localStorage.getItem('vio_streaming_reel_states');
          if (savedStates) stateMap = JSON.parse(savedStates);
        } catch {
          // ignore
        }
        setReels(
          firestoreReels.map((r) => {
            const st = stateMap[r.id];
            return st
              ? { ...r, userLiked: !!st.userLiked, userSaved: !!st.userSaved }
              : r;
          })
        );
      }
    });

    // Live real-time sync for channels collection (preserving per-viewer subscription/follow/bell state)
    const unsubChannels = subscribeChannels((firestoreChannels) => {
      if (!firestoreChannels || Object.keys(firestoreChannels).length === 0) return;
      setChannels((prev) => {
        const next = { ...prev };
        for (const [chId, fsCh] of Object.entries(firestoreChannels)) {
          const existing = next[chId];
          next[chId] = {
            id: chId,
            name: fsCh.name || existing?.name || 'Creator',
            handle: fsCh.handle || existing?.handle || `@${chId}`,
            avatar:
              fsCh.avatar ||
              existing?.avatar ||
              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80',
            banner:
              fsCh.banner ||
              existing?.banner ||
              'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1200&q=80',
            verified: typeof fsCh.verified === 'boolean' ? fsCh.verified : Boolean(existing?.verified),
            subscribersCount:
              typeof fsCh.subscribersCount === 'number'
                ? fsCh.subscribersCount
                : (existing?.subscribersCount ?? 0),
            followersCount:
              typeof fsCh.followersCount === 'number' ? fsCh.followersCount : existing?.followersCount,
            bio: fsCh.bio !== undefined ? fsCh.bio : (existing?.bio || ''),
            joinedDate: fsCh.joinedDate || existing?.joinedDate || 'Joined recently',
            videoCount: typeof fsCh.videoCount === 'number' ? fsCh.videoCount : existing?.videoCount,
            isSubscribed: existing?.isSubscribed ?? false,
            isFollowing: existing?.isFollowing ?? false,
            notificationBell: existing?.notificationBell ?? 'none',
          };
        }
        return next;
      });
    });

    return () => {
      unsubVideos();
      unsubReels();
      unsubChannels();
    };
  }, []);

  // Firestore User Subscriptions, Likes/Dislikes, Playlists, and Notifications
  useEffect(() => {
    if (currentUser?.uid && auth.currentUser && auth.currentUser.uid === currentUser.uid) {
      const unsubNotifs = subscribeNotifications(currentUser.uid, (userNotifs) => {
        if (userNotifs && userNotifs.length > 0) {
          setNotifications(userNotifs);
        }
      });

      const unsubPlaylists = subscribeUserPlaylists(currentUser.uid, (userPlaylists) => {
        if (userPlaylists) {
          setPlaylists((prev) => {
            const fsIds = new Set(userPlaylists.map((p) => p.id));
            const localOnly = prev.filter((p) => !fsIds.has(p.id) && !p.userId);
            return [...userPlaylists, ...localOnly];
          });
        }
      });

      fetchUserSubscriptions(currentUser.uid)
        .then((subChannels) => {
          if (subChannels && subChannels.size > 0) {
            setChannels((prev) => {
              const next = { ...prev };
              for (const chId in next) {
                if (subChannels.has(chId)) {
                  next[chId] = { ...next[chId], isSubscribed: true };
                }
              }
              return next;
            });
          }
        })
        .catch(() => {});

      fetchUserReactions(currentUser.uid)
        .then(({ likes, dislikes }) => {
          if (likes.size > 0) {
            setLikedVideoIds(Array.from(likes));
          }
          if (dislikes.size > 0) {
            setDislikedVideoIds(Array.from(dislikes));
          }
          setVideos((prev) =>
            prev.map((v) => ({
              ...v,
              userLiked: likes.has(v.id) || v.userLiked,
              userDisliked: dislikes.has(v.id) || v.userDisliked,
            }))
          );
          setReels((prev) =>
            prev.map((r) => ({
              ...r,
              userLiked: likes.has(r.id) || r.userLiked,
            }))
          );
        })
        .catch(() => {});

      return () => {
        unsubNotifs();
        unsubPlaylists();
      };
    }
  }, [currentUser]);

  // Sync LocalStorage
  useEffect(() => {
    localStorage.setItem('vio_streaming_channels', JSON.stringify(channels));
  }, [channels]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_videos', JSON.stringify(videos));
  }, [videos]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_comments', JSON.stringify(commentsMap));
  }, [commentsMap]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_history', JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_watch_later', JSON.stringify(watchLaterIds));
  }, [watchLaterIds]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_liked_videos', JSON.stringify(likedVideoIds));
  }, [likedVideoIds]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_disliked_videos', JSON.stringify(dislikedVideoIds));
  }, [dislikedVideoIds]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_playlists', JSON.stringify(playlists));
  }, [playlists]);

  // Keep active playlist queue synchronized when the underlying saved playlist is edited or synced from Firestore
  useEffect(() => {
    setActivePlaylistState((prev) => {
      if (!prev?.id) return prev;
      const matched = playlists.find((pl) => pl.id === prev.id);
      if (!matched) return null;
      const sameTitle = matched.title === prev.title;
      const sameIds =
        matched.videoIds.length === prev.videoIds.length &&
        matched.videoIds.every((id, idx) => id === prev.videoIds[idx]);
      if (sameTitle && sameIds) return prev;
      return {
        ...prev,
        title: matched.title,
        videoIds: matched.videoIds,
      };
    });
  }, [playlists]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_search_history', JSON.stringify(searchHistory));
  }, [searchHistory]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_bookmarks', JSON.stringify(bookmarks));
  }, [bookmarks]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_notifications', JSON.stringify(notifications));
  }, [notifications]);

  useEffect(() => {
    localStorage.setItem('vio_streaming_reel_comments', JSON.stringify(reelComments));
  }, [reelComments]);

  useEffect(() => {
    const stateMap: Record<string, { userLiked: boolean; userSaved: boolean; likesDelta: number }> = {};
    reels.forEach((r) => {
      const baseLikes = INITIAL_REELS.find((ir) => ir.id === r.id)?.likes ?? r.likes;
      if (r.userLiked || r.userSaved || r.likes !== baseLikes) {
        stateMap[r.id] = {
          userLiked: !!r.userLiked,
          userSaved: !!r.userSaved,
          likesDelta: r.likes - baseLikes,
        };
      }
    });
    localStorage.setItem('vio_streaming_reel_states', JSON.stringify(stateMap));
  }, [reels]);

  // Live Firestore Comments Subscription when watching a video
  useEffect(() => {
    if (currentPage !== 'watch' || !activeVideoId) return;
    const unsubComments = subscribeComments(activeVideoId, (fsComments) => {
      if (!fsComments || fsComments.length === 0) return;
      setCommentsMap((prev) => {
        const existing = prev[activeVideoId] || [];
        const existingById = new Map(existing.map((c) => [c.id, c]));
        const fsIds = new Set(fsComments.map((c) => c.id));
        const mergedFs = fsComments.map((c) => {
          const prevMatch = existingById.get(c.id);
          return prevMatch
            ? {
                ...c,
                replies: prevMatch.replies || [],
                userLiked: prevMatch.userLiked,
                userDisliked: prevMatch.userDisliked,
              }
            : { ...c, replies: [] };
        });
        const localOnly = existing.filter((c) => !fsIds.has(c.id));
        return {
          ...prev,
          [activeVideoId]: [...mergedFs, ...localOnly],
        };
      });
    });
    return () => unsubComments();
  }, [currentPage, activeVideoId]);

  const lastProgressSyncRef = useRef<{ videoId: string; seconds: number }>({ videoId: '', seconds: 0 });

  // Handlers
  const handlePlayVideo = (video: VideoItem, seekSeconds?: number) => {
    setMiniplayerVideo(null);
    setInitialSeekTime(typeof seekSeconds === 'number' && seekSeconds > 0 ? seekSeconds : null);
    setActiveVideoId(video.id);
    setCurrentPage('watch');

    if (saveHistoryPref) {
      const existingProgress = history.find((h) => h.videoId === video.id)?.progressSeconds ?? 15;
      const startProgress = typeof seekSeconds === 'number' && seekSeconds > 0 ? Math.floor(seekSeconds) : existingProgress;
      setHistory((prev) => {
        const filtered = prev.filter((h) => h.videoId !== video.id);
        return [{ videoId: video.id, watchedAt: Date.now(), progressSeconds: startProgress }, ...filtered];
      });
      if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
        recordWatchHistory(currentUser.uid, video, startProgress);
      }
    }

    setVideos((prev) =>
      prev.map((v) => (v.id === video.id ? { ...v, views: v.views + 1 } : v))
    );

    // Sync views and analytics to Firestore
    incrementVideoViews(video.id);
    recordStreamAnalytics(video.id, { views: 1, watchTimeSeconds: 15 });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleWatchProgress = useCallback(
    (video: VideoItem, seconds: number) => {
      if (!saveHistoryPref || seconds < 2) return;
      setHistory((prev) => {
        const existing = prev.find((h) => h.videoId === video.id);
        const others = prev.filter((h) => h.videoId !== video.id);
        return [
          {
            videoId: video.id,
            watchedAt: existing?.watchedAt || Date.now(),
            progressSeconds: seconds,
          },
          ...others,
        ];
      });

      const prevSync = lastProgressSyncRef.current;
      if (
        currentUser?.uid &&
        auth.currentUser?.uid === currentUser.uid &&
        (prevSync.videoId !== video.id || Math.abs(seconds - prevSync.seconds) >= 15)
      ) {
        lastProgressSyncRef.current = { videoId: video.id, seconds };
        recordWatchHistory(currentUser.uid, video, seconds);
      }
    },
    [saveHistoryPref, currentUser]
  );

  const handlePlayQueue = (
    title: string,
    videoIds: string[],
    playlistId?: string,
    startVideoId?: string
  ) => {
    const validVideos = videoIds
      .map((id) => videos.find((v) => v.id === id))
      .filter(Boolean) as VideoItem[];
    if (validVideos.length === 0) {
      if (playlistId) {
        setActivePlaylistState({
          id: playlistId,
          title,
          videoIds: [],
          shuffle: false,
          loop: false,
        });
      }
      return;
    }
    const validIds = validVideos.map((v) => v.id);
    setActivePlaylistState({
      id: playlistId,
      title,
      videoIds: validIds,
      shuffle: false,
      loop: false,
    });
    const startVideo =
      (startVideoId ? validVideos.find((v) => v.id === startVideoId) : undefined) || validVideos[0];
    handlePlayVideo(startVideo);
  };

  const handleSaveQueueAsPlaylist = (
    title: string,
    videoIds?: string[]
  ): string | undefined => {
    const cleanTitle = title.trim().slice(0, 150);
    if (!cleanTitle) return undefined;
    const rawIds =
      videoIds && videoIds.length > 0
        ? videoIds
        : activePlaylistState?.videoIds ?? (activeVideoId ? [activeVideoId] : []);
    const cleanIds = Array.from(
      new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128))
    ).slice(0, 500);

    const playlistId = `playlist-${Date.now()}`;
    const newPlaylist: PlaylistItem = {
      id: playlistId,
      userId: currentUser?.uid,
      title: cleanTitle,
      description: '',
      videoIds: cleanIds,
      isPublic: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setPlaylists((prev) => [newPlaylist, ...prev]);

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      createPlaylist(currentUser.uid, cleanTitle, '', true, playlistId, cleanIds).catch(() => {});
    }

    setActivePlaylistState((prev) => ({
      id: playlistId,
      title: cleanTitle,
      videoIds: cleanIds,
      shuffle: prev?.shuffle ?? false,
      loop: prev?.loop ?? false,
    }));
    return playlistId;
  };

  const handleEnsureQueueAndAddVideo = (videoId: string, initialVideoId?: string) => {
    if (!videoId) return;
    if (activePlaylistState) {
      handleAddVideoToPlaylist(activePlaylistState.id || '__queue__', videoId);
      return;
    }
    const ids = Array.from(
      new Set([initialVideoId, videoId].filter((id): id is string => typeof id === 'string' && id.length > 0))
    ).slice(0, 500);
    if (ids.length === 0) return;
    setActivePlaylistState({
      title: 'Current Queue',
      videoIds: ids,
      shuffle: false,
      loop: false,
    });
  };

  const handleSyncPlaylistsFromCloud = async () => {
    if (!currentUser?.uid || auth.currentUser?.uid !== currentUser.uid) return;
    const cloudPlaylists = await fetchUserPlaylists(currentUser.uid);
    setPlaylists((prev) => {
      const cloudIds = new Set(cloudPlaylists.map((p) => p.id));
      const localOnly = prev.filter((p) => !p.userId && !cloudIds.has(p.id));
      return [...cloudPlaylists, ...localOnly];
    });
  };

  const handleCreatePlaylist = (
    title: string,
    initialVideoId?: string,
    options?: { autoPlay?: boolean }
  ): string | undefined => {
    const cleanTitle = title.trim().slice(0, 150);
    if (!cleanTitle) return undefined;
    const playlistId = `playlist-${Date.now()}`;
    const initialIds = initialVideoId ? [initialVideoId] : [];
    const newPlaylist: PlaylistItem = {
      id: playlistId,
      userId: currentUser?.uid,
      title: cleanTitle,
      description: '',
      videoIds: initialIds,
      isPublic: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setPlaylists((prev) => [newPlaylist, ...prev]);

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      createPlaylist(currentUser.uid, cleanTitle, '', true, playlistId, initialIds).catch(() => {});
    }

    if (options?.autoPlay && initialIds.length > 0) {
      handlePlayQueue(cleanTitle, initialIds, playlistId, initialIds[0]);
    }
    return playlistId;
  };

  const handleRenamePlaylist = (playlistId: string, newTitle: string) => {
    const cleanTitle = newTitle.trim().slice(0, 150);
    if (!cleanTitle) return;

    if (playlistId === '__queue__') {
      setActivePlaylistState((prev) => (prev ? { ...prev, title: cleanTitle } : prev));
      return;
    }

    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, title: cleanTitle, updatedAt: Date.now() } : pl
      )
    );
    setActivePlaylistState((prev) =>
      prev && prev.id === playlistId ? { ...prev, title: cleanTitle } : prev
    );

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      renamePlaylistDoc(playlistId, cleanTitle).catch(() => {});
    }
  };

  const handleDeletePlaylist = (playlistId: string) => {
    setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    if (activePlaylistState?.id === playlistId) {
      setActivePlaylistState(null);
    }
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      deletePlaylistDoc(playlistId).catch(() => {});
    }
  };

  const handleAddVideoToPlaylist = (playlistId: string, videoId: string) => {
    if (!videoId) return;

    if (playlistId === '__queue__') {
      setActivePlaylistState((prev) => {
        if (!prev || prev.videoIds.includes(videoId)) return prev;
        return { ...prev, videoIds: [...prev.videoIds, videoId] };
      });
      return;
    }

    const target = playlists.find((pl) => pl.id === playlistId);
    if (!target || target.videoIds.includes(videoId)) return;
    const nextIds = [...target.videoIds, videoId];

    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, videoIds: nextIds, updatedAt: Date.now() } : pl
      )
    );
    setActivePlaylistState((prev) =>
      prev && prev.id === playlistId ? { ...prev, videoIds: nextIds } : prev
    );

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      updatePlaylistVideosDoc(playlistId, nextIds).catch(() => {});
    }
  };

  const handleRemoveVideoFromPlaylist = (playlistId: string, videoId: string) => {
    if (playlistId === '__queue__') {
      setActivePlaylistState((prev) => {
        if (!prev) return prev;
        const nextIds = prev.videoIds.filter((id) => id !== videoId);
        return nextIds.length === 0 ? null : { ...prev, videoIds: nextIds };
      });
      return;
    }

    const target = playlists.find((pl) => pl.id === playlistId);
    if (!target || !target.videoIds.includes(videoId)) return;
    const nextIds = target.videoIds.filter((id) => id !== videoId);

    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, videoIds: nextIds, updatedAt: Date.now() } : pl
      )
    );
    setActivePlaylistState((prev) =>
      prev && prev.id === playlistId ? { ...prev, videoIds: nextIds } : prev
    );

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      updatePlaylistVideosDoc(playlistId, nextIds).catch(() => {});
    }
  };

  const handleReorderPlaylistVideos = (
    playlistId: string,
    fromIndex: number,
    toIndex: number
  ) => {
    if (fromIndex === toIndex) return;

    const reorderArray = (ids: string[]) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= ids.length ||
        toIndex >= ids.length
      ) {
        return null;
      }
      const copy = [...ids];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      return copy;
    };

    if (playlistId === '__queue__') {
      setActivePlaylistState((prev) => {
        if (!prev) return prev;
        const nextIds = reorderArray(prev.videoIds);
        return nextIds ? { ...prev, videoIds: nextIds } : prev;
      });
      return;
    }

    const target = playlists.find((pl) => pl.id === playlistId);
    if (!target) return;
    const nextIds = reorderArray(target.videoIds);
    if (!nextIds) return;

    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, videoIds: nextIds, updatedAt: Date.now() } : pl
      )
    );
    setActivePlaylistState((prev) =>
      prev && prev.id === playlistId ? { ...prev, videoIds: nextIds } : prev
    );

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      updatePlaylistVideosDoc(playlistId, nextIds).catch(() => {});
    }
  };

  const handleToggleVideoInPlaylist = (playlistId: string, videoId: string) => {
    const target = playlists.find((pl) => pl.id === playlistId);
    if (!target) return;
    const exists = target.videoIds.includes(videoId);
    const nextIds = exists
      ? target.videoIds.filter((id) => id !== videoId)
      : [...target.videoIds, videoId];

    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, videoIds: nextIds, updatedAt: Date.now() } : pl
      )
    );
    setActivePlaylistState((prev) =>
      prev && prev.id === playlistId ? { ...prev, videoIds: nextIds } : prev
    );

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      updatePlaylistVideosDoc(playlistId, nextIds).catch(() => {});
    }
  };

  const handleSelectChannel = (channelId: string) => {
    setActiveChannelId(channelId);
    setCurrentPage('channel');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleSubscribe = (channelId: string) => {
    setChannels((prev) => {
      const current = prev[channelId];
      if (!current) return prev;
      const nextSub = !current.isSubscribed;

      if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
        toggleSubscription(currentUser.uid, channelId, current.name, current.avatar).catch(() => {});
      }

      return {
        ...prev,
        [channelId]: {
          ...current,
          isSubscribed: nextSub,
          subscribersCount: nextSub
            ? current.subscribersCount + 1
            : Math.max(0, current.subscribersCount - 1),
          notificationBell: nextSub ? 'personalized' : 'none',
        },
      };
    });
  };

  const handleUpdateNotificationBell = (channelId: string, bell: 'all' | 'personalized' | 'none') => {
    setChannels((prev) => {
      const current = prev[channelId];
      if (!current) return prev;
      return {
        ...prev,
        [channelId]: {
          ...current,
          notificationBell: bell,
        },
      };
    });
  };

  const handleToggleLike = (videoId: string) => {
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleLike(currentUser.uid, videoId, 'video', 'like').catch(() => {});
    }

    setVideos((prev) =>
      prev.map((v) => {
        if (v.id === videoId) {
          const isLiked = !v.userLiked;
          return {
            ...v,
            userLiked: isLiked,
            userDisliked: false,
            likes: isLiked ? v.likes + 1 : Math.max(0, v.likes - 1),
          };
        }
        return v;
      })
    );

    setLikedVideoIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [videoId, ...prev]
    );
    setDislikedVideoIds((prev) => prev.filter((id) => id !== videoId));
  };

  const handleToggleDislike = (videoId: string) => {
    const existingVideo = videos.find((v) => v.id === videoId);
    const wasLiked = !!existingVideo?.userLiked;

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleLike(currentUser.uid, videoId, 'video', 'dislike').catch(() => {});
    }

    setVideos((prev) =>
      prev.map((v) => {
        if (v.id === videoId) {
          const isDisliked = !v.userDisliked;
          return {
            ...v,
            userDisliked: isDisliked,
            userLiked: false,
            likes: v.userLiked ? Math.max(0, v.likes - 1) : v.likes,
          };
        }
        return v;
      })
    );

    if (wasLiked) {
      setLikedVideoIds((prev) => prev.filter((id) => id !== videoId));
    }
    setDislikedVideoIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [videoId, ...prev]
    );
  };

  const handleToggleWatchLater = (videoId: string) => {
    setWatchLaterIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [videoId, ...prev]
    );
  };

  const handleAddComment = (videoId: string, content: string) => {
    const authorName = userProfile?.displayName || currentUser?.displayName || 'Creator';
    const authorHandle = userProfile?.handle || '@creative_viewer';
    const authorAvatar =
      userProfile?.photoURL ||
      currentUser?.photoURL ||
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80';

    const commentId = `c-${Date.now()}`;
    const newComment: Comment = {
      id: commentId,
      videoId,
      userId: currentUser?.uid,
      authorName,
      authorHandle,
      authorAvatar,
      content,
      timestamp: 'Just now',
      createdAt: Date.now(),
      likes: 0,
      userLiked: false,
      userDisliked: false,
      replies: [],
    };

    // Persist comment to Firestore with matching document ID and handle
    addCommentDoc(videoId, content, authorName, authorAvatar, commentId, authorHandle).catch((err) => {
      console.warn('Could not persist comment to Firestore:', err);
    });

    setCommentsMap((prev) => ({
      ...prev,
      [videoId]: [newComment, ...(prev[videoId] || [])],
    }));
  };

  const handleLikeComment = (commentId: string) => {
    let nextLikedForCloud: boolean | null = null;
    for (const vid in commentsMap) {
      const match = (commentsMap[vid] || []).find((c) => c.id === commentId);
      if (match) {
        nextLikedForCloud = !match.userLiked;
        break;
      }
    }

    if (nextLikedForCloud !== null && currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleCommentLikeDoc(commentId, nextLikedForCloud).catch(() => {});
    }

    setCommentsMap((prev) => {
      const updated = { ...prev };
      for (const vid in updated) {
        updated[vid] = updated[vid].map((c) => {
          if (c.id === commentId) {
            const nextLiked = !c.userLiked;
            return {
              ...c,
              userLiked: nextLiked,
              userDisliked: nextLiked ? false : c.userDisliked,
              likes: nextLiked ? c.likes + 1 : Math.max(0, c.likes - 1),
            };
          }
          return c;
        });
      }
      return updated;
    });
  };

  const handleDislikeComment = (commentId: string) => {
    setCommentsMap((prev) => {
      const updated = { ...prev };
      for (const vid in updated) {
        updated[vid] = updated[vid].map((c) => {
          if (c.id === commentId) {
            const nextDisliked = !c.userDisliked;
            return {
              ...c,
              userDisliked: nextDisliked,
              userLiked: nextDisliked ? false : c.userLiked,
              likes: nextDisliked && c.userLiked ? Math.max(0, c.likes - 1) : c.likes,
            };
          }
          return c;
        });
      }
      return updated;
    });
  };

  const handleEditComment = (commentId: string, content: string) => {
    const clean = content.trim();
    if (!clean) return;
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      updateCommentContentDoc(commentId, clean).catch(() => {});
    }
    setCommentsMap((prev) => {
      const updated = { ...prev };
      for (const vid in updated) {
        updated[vid] = updated[vid].map((c) =>
          c.id === commentId ? { ...c, content: clean, isEdited: true } : c
        );
      }
      return updated;
    });
  };

  const handlePinComment = (commentId: string) => {
    let targetPinState = true;
    for (const vid in commentsMap) {
      const match = (commentsMap[vid] || []).find((c) => c.id === commentId);
      if (match) {
        targetPinState = !match.isPinned;
        break;
      }
    }

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      pinCommentDoc(commentId, targetPinState).catch(() => {});
    }

    setCommentsMap((prev) => {
      const updated = { ...prev };
      for (const vid in updated) {
        const hasTarget = updated[vid].some((c) => c.id === commentId);
        if (hasTarget) {
          updated[vid] = updated[vid].map((c) =>
            c.id === commentId ? { ...c, isPinned: targetPinState } : { ...c, isPinned: false }
          );
        }
      }
      return updated;
    });
  };

  const handleAddReply = (commentId: string, content: string) => {
    const authorName = userProfile?.displayName || currentUser?.displayName || 'Creator';
    const authorHandle = userProfile?.handle || '@creator';
    const authorAvatar =
      userProfile?.photoURL ||
      currentUser?.photoURL ||
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80';

    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      incrementCommentRepliesDoc(commentId).catch(() => {});
    }

    setCommentsMap((prev) => {
      const updated = { ...prev };
      for (const vid in updated) {
        updated[vid] = updated[vid].map((c) => {
          if (c.id === commentId) {
            const newReply = {
              id: `rep-${Date.now()}`,
              commentId,
              authorName,
              authorHandle,
              authorAvatar,
              content,
              timestamp: 'Just now',
              likes: 0,
              userLiked: false,
            };
            return {
              ...c,
              replies: [...(c.replies || []), newReply],
            };
          }
          return c;
        });
      }
      return updated;
    });
  };

  const handlePublishVideo = (newVideo: VideoItem) => {
    if (!newVideo || !newVideo.id || !newVideo.url) {
      console.warn('handlePublishVideo: Skipped invalid video payload', newVideo);
      return;
    }

    // Deduplicate: filter out any existing item with the same ID, prepend new video to top
    setVideos((prev) => {
      const remaining = prev.filter((v) => v.id !== newVideo.id);
      const updated = [newVideo, ...remaining];
      try {
        localStorage.setItem('vio_streaming_videos', JSON.stringify(updated.slice(0, 50)));
      } catch {
        // ignore storage quota
      }
      return updated;
    });

    setActiveVideoId(newVideo.id);
    handlePlayVideo(newVideo);
  };

  const handleUpdateVideo = (updated: VideoItem) => {
    setVideos((prev) => {
      const next = prev.map((v) => (v.id === updated.id ? updated : v));
      try {
        localStorage.setItem('vio_streaming_videos', JSON.stringify(next.slice(0, 50)));
      } catch {
        // ignore storage quota
      }
      return next;
    });
    updateVideoDoc(updated.id, updated).catch(() => {});
  };

  const handleDeleteVideo = (videoId: string) => {
    deleteVideoDoc(videoId).catch(() => {});
    const remaining = videos.filter((v) => v.id !== videoId);
    setVideos(remaining);
    if (activeVideoId === videoId) {
      setActiveVideoId(remaining[0]?.id || INITIAL_VIDEOS[0].id);
    }
  };

  const handleUpdateChannel = (updatedChannel: Channel) => {
    setChannels((prev) => ({
      ...prev,
      [updatedChannel.id]: updatedChannel,
    }));
    if (userProfile && updatedChannel.id === `channel-${userProfile.uid}`) {
      updateUserProfileData({
        displayName: updatedChannel.name,
        handle: updatedChannel.handle,
        bio: updatedChannel.bio,
        photoURL: updatedChannel.avatar,
        bannerURL: updatedChannel.banner,
      }).catch(() => {});
      if (auth.currentUser?.uid && auth.currentUser.uid === userProfile.uid) {
        upsertChannelDoc(updatedChannel, userProfile.uid).catch(() => {});
      }
    }
  };

  const handlePublishReel = (newReel: ReelItem) => {
    if (!newReel || !newReel.id || !newReel.videoUrl) return;
    setReels((prev) => [newReel, ...prev.filter((r) => r.id !== newReel.id)]);
    setInitialReelId(newReel.id);
    setCurrentPage('reels');
  };

  const viewedReelsRef = useRef<Set<string>>(new Set());

  const handleReelView = useCallback((reelId: string) => {
    if (viewedReelsRef.current.has(reelId)) return;
    viewedReelsRef.current.add(reelId);
    incrementReelViews(reelId).catch(() => {});
  }, []);

  const handleUpdateReel = (updated: ReelItem) => {
    setReels((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    updateReelDoc(updated.id, updated).catch(() => {});
  };

  const handleDeleteReel = (reelId: string) => {
    deleteReelDoc(reelId).catch(() => {});
    setReels((prev) => prev.filter((r) => r.id !== reelId));
  };

  const handleDeleteComment = (videoId: string, commentId: string) => {
    deleteCommentDoc(commentId).catch(() => {});
    setCommentsMap((prev) => ({
      ...prev,
      [videoId]: (prev[videoId] || []).filter((c) => c.id !== commentId),
    }));
  };

  const handleClearHistory = () => {
    setHistory([]);
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      clearWatchHistoryDocs(currentUser.uid).catch(() => {});
    }
  };

  const handleRemoveFromHistory = (videoId: string) => {
    setHistory((prev) => prev.filter((h) => h.videoId !== videoId));
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      removeWatchHistoryDoc(currentUser.uid, videoId).catch(() => {});
    }
  };

  const handleAddBookmark = (time: number, thumbnailUrl?: string) => {
    const newBookmark: Bookmark = {
      id: `bm-${Date.now()}`,
      videoId: activeVideoId,
      time: Math.round(time),
      label: `Moment at ${Math.round(time)}s`,
      createdAt: Date.now(),
      thumbnailUrl,
    };
    setBookmarks((prev) => [newBookmark, ...prev]);
  };

  const handleDeleteBookmark = (bookmarkId: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
  };

  const handleUpdateBookmarkLabel = (bookmarkId: string, label: string) => {
    setBookmarks((prev) =>
      prev.map((b) => (b.id === bookmarkId ? { ...b, label } : b))
    );
  };

  const handleClearAllBookmarks = () => {
    setBookmarks((prev) => prev.filter((b) => b.videoId !== activeVideoId));
  };

  // Notification Handlers
  const handleMarkAllNotificationsRead = () => {
    const unreadIds = notifications.filter((n) => !n.read && !n.id.startsWith('n-')).map((n) => n.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      unreadIds.forEach((id) => markNotificationAsRead(id, true).catch(() => {}));
    }
  };

  const handleToggleNotificationRead = (id: string) => {
    const existing = notifications.find((n) => n.id === id);
    const nextRead = existing ? !existing.read : true;
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: !n.read } : n))
    );
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid && !id.startsWith('n-')) {
      markNotificationAsRead(id, nextRead).catch(() => {});
    }
  };

  const handleDeleteNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid && !id.startsWith('n-')) {
      deleteNotificationDoc(id).catch(() => {});
    }
  };

  const handleSimulateNotification = () => {
    const randomTypes: NotificationItem['type'][] = ['upload', 'reply', 'milestone', 'subscription'];
    const selectedType = randomTypes[Math.floor(Math.random() * randomTypes.length)];
    let newNotif: NotificationItem;

    if (selectedType === 'upload') {
      newNotif = {
        id: `notif-${Date.now()}`,
        type: 'upload',
        title: 'New Video Upload',
        message: 'OpenFilm Foundation uploaded a new 4K remaster.',
        timestamp: 'Just now',
        createdAt: Date.now(),
        read: false,
        avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80',
        thumbnailUrl: 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?auto=format&fit=crop&w=300&q=80',
        videoId: 'video-tears-of-steel',
        channelId: 'channel-openfilm',
      };
    } else if (selectedType === 'reply') {
      newNotif = {
        id: `notif-${Date.now()}`,
        type: 'reply',
        title: 'New Reply to Your Comment',
        message: 'Marcus Vance replied: "Totally agree with your breakdown!"',
        timestamp: 'Just now',
        createdAt: Date.now(),
        read: false,
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=120&q=80',
        thumbnailUrl: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=300&q=80',
        videoId: 'video-bbb',
      };
    } else if (selectedType === 'milestone') {
      newNotif = {
        id: `notif-${Date.now()}`,
        type: 'milestone',
        title: 'Studio Milestone Reached!',
        message: 'Your channel hit a new engagement peak with 1,000+ views!',
        timestamp: 'Just now',
        createdAt: Date.now(),
        read: false,
        avatar: userProfile?.photoURL || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80',
        linkText: 'Check Studio Analytics',
      };
    } else {
      newNotif = {
        id: `notif-${Date.now()}`,
        type: 'subscription',
        title: 'New Follower',
        message: 'FilmCrafter99 started following your channel.',
        timestamp: 'Just now',
        createdAt: Date.now(),
        read: false,
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80',
        channelId: 'channel-blender',
      };
    }

    setNotifications((prev) => [newNotif, ...prev]);
  };

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      setSidebarCollapsed((prev) => !prev);
    } else {
      setMobileMenuOpen((prev) => !prev);
    }
  };

  // Active Video & Channel Resolution (with dynamic fallback if video references an external/unlisted channel)
  const activeVideo = videos.find((v) => v.id === activeVideoId) || videos[0] || INITIAL_VIDEOS[0];
  const activeChannel =
    channels[activeVideo.channelId] || {
      id: activeVideo.channelId || 'channel-vio',
      name: activeVideo.author || 'Vio Creator',
      handle: `@${(activeVideo.author || 'viocreator').toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80',
      banner: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=1200&q=80',
      verified: true,
      subscribersCount: 1200,
      isSubscribed: false,
      notificationBell: 'personalized',
      bio: 'Creator on Vio streaming.',
      joinedDate: 'Joined recently',
      videoCount: 1,
    };
  const viewingChannel = channels[activeChannelId] || channels['channel-blender'] || Object.values(channels)[0];
  const channelVideos = videos.filter(
    (v) =>
      v.channelId === viewingChannel.id &&
      ((v.visibility || 'public') === 'public' ||
        (v.visibility !== 'unlisted' &&
          Boolean(
            currentUser?.uid &&
              (v.ownerId === currentUser.uid || v.uploaderId === currentUser.uid || v.userId === currentUser.uid)
          )))
  );

  // Reel Actions
  const handleToggleLikeReel = (reelId: string) => {
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleLike(currentUser.uid, reelId, 'reel', 'like').catch(() => {});
    }
    setReels((prev) =>
      prev.map((r) =>
        r.id === reelId
          ? {
              ...r,
              userLiked: !r.userLiked,
              likes: r.userLiked ? Math.max(0, r.likes - 1) : r.likes + 1,
            }
          : r
      )
    );
  };

  const handleToggleSaveReel = (reelId: string) => {
    setReels((prev) =>
      prev.map((r) =>
        r.id === reelId ? { ...r, userSaved: !r.userSaved } : r
      )
    );
  };

  const handleAddReelComment = (reelId: string, text: string) => {
    const author = userProfile?.displayName || currentUser?.displayName || 'You';
    const handle = userProfile?.handle || '@you';
    const avatar =
      userProfile?.photoURL ||
      currentUser?.photoURL ||
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80';

    const newComment: ReelComment = {
      id: `rc-${Date.now()}`,
      reelId,
      authorName: author,
      authorHandle: handle,
      authorAvatar: avatar,
      content: text,
      timestamp: 'Just now',
      likes: 0,
      userLiked: false,
    };

    setReelComments((prev) => ({
      ...prev,
      [reelId]: [newComment, ...(prev[reelId] || [])],
    }));

    setReels((prev) =>
      prev.map((r) =>
        r.id === reelId ? { ...r, commentsCount: r.commentsCount + 1 } : r
      )
    );
  };

  const handleLikeReelComment = (reelId: string, commentId: string) => {
    setReelComments((prev) => ({
      ...prev,
      [reelId]: (prev[reelId] || []).map((c) =>
        c.id === commentId
          ? {
              ...c,
              userLiked: !c.userLiked,
              likes: c.userLiked ? Math.max(0, c.likes - 1) : c.likes + 1,
            }
          : c
      ),
    }));
  };

  // Filtered Videos for Homepage / Trending (includes title, description, category names, tags, and channel names)
  const filteredVideos = videos.filter((v) => {
    const term = activeSearchTerm.toLowerCase().trim();
    const matchesSearch =
      !term ||
      v.title.toLowerCase().includes(term) ||
      v.description.toLowerCase().includes(term) ||
      v.category.toLowerCase().includes(term) ||
      v.tags.some((t) => t.toLowerCase().includes(term)) ||
      (channels[v.channelId]?.name?.toLowerCase().includes(term) ?? false);

    const matchesCategory =
      selectedCategory === 'All'
        ? true
        : selectedCategory === 'Trending'
        ? v.isTrending
        : selectedCategory === 'Gaming'
        ? v.category === 'Gaming' || v.category === 'Gaming & CGI'
        : selectedCategory === 'Recently Uploaded'
        ? v.isLocal || v.publishedAt.includes('day') || v.publishedAt.includes('week')
        : v.category === selectedCategory;

    const matchesVisibility =
      (v.visibility || 'public') === 'public' ||
      (v.visibility !== 'unlisted' &&
        Boolean(currentUser?.uid && (v.ownerId === currentUser.uid || v.uploaderId === currentUser.uid || v.userId === currentUser.uid)));
    const matchesSafeSearch = !restrictedModePref || !v.ageRestricted;

    return matchesSearch && matchesCategory && matchesVisibility && matchesSafeSearch;
  });

  const visibleReels = reels.filter(
    (r) =>
      (r.visibility || 'public') === 'public' ||
      (r.visibility !== 'unlisted' &&
        Boolean(currentUser?.uid && (r.ownerId === currentUser.uid || r.uploaderId === currentUser.uid)))
  );

  const trendingVideos = videos.filter(
    (v) => v.isTrending && (v.visibility || 'public') === 'public' && (!restrictedModePref || !v.ageRestricted)
  );

  // Creator studio channel (either current user channel or first channel)
  const creatorChannelId = userProfile ? `channel-${userProfile.uid}` : 'channel-blender';
  const creatorChannel = channels[creatorChannelId] || channels['channel-blender'] || Object.values(channels)[0];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col antialiased selection:bg-[#155EEF] selection:text-white transition-colors">
      {/* Vio App Splash Screen on Opening */}
      {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} />}

      {/* Streamlined Navbar */}
      <Navbar
        onToggleSidebar={handleToggleSidebar}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onSearchSubmit={(overrideQuery) => {
          const q = (overrideQuery ?? searchQuery).trim();
          setActiveSearchTerm(q);
          if (q) {
            setSearchHistory((prev) => [q, ...prev.filter((term) => term !== q)].slice(0, 10));
            if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
              recordSearchQuery(currentUser.uid, q);
            }
          }
          if (currentPage !== 'home') setCurrentPage('home');
        }}
        onNavigateHome={() => {
          setCurrentPage('home');
          setSelectedCategory('All');
          setActiveSearchTerm('');
          setSearchQuery('');
          setMobileMenuOpen(false);
        }}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenProfile={() => setIsProfileOpen(true)}
        onOpenStudio={() => {
          setCurrentPage('studio');
          setMobileMenuOpen(false);
        }}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenCreate={(target = 'video') => {
          setCreateTarget(target);
          setIsCreateOpen(true);
        }}
        notifications={notifications}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onToggleNotificationRead={handleToggleNotificationRead}
        onDeleteNotification={handleDeleteNotification}
        onSelectVideo={(videoId, selectedVideo) => {
          const existing = videos.find((v) => v.id === videoId);
          const resolved = existing || selectedVideo;
          if (resolved) {
            if (!existing) {
              setVideos((prev) => (prev.some((v) => v.id === resolved.id) ? prev : [resolved, ...prev]));
            }
            handlePlayVideo(resolved);
          }
        }}
        onSelectChannel={(channelId, selectedChannel) => {
          if (selectedChannel && !channels[channelId]) {
            setChannels((prev) => (prev[channelId] ? prev : { ...prev, [channelId]: selectedChannel }));
          }
          handleSelectChannel(channelId);
          setMobileMenuOpen(false);
        }}
        onSimulateNotification={handleSimulateNotification}
        hideOnMobile={currentPage === 'reels'}
        searchHistory={searchHistory}
        onRemoveSearchHistoryItem={(term) => {
          setSearchHistory((prev) => prev.filter((t) => t !== term));
        }}
        videos={videos}
        channels={Object.values(channels)}
        restrictedMode={restrictedModePref}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      />

      {/* Main Container with Sidebar + Content */}
      <div className="flex flex-1">
        {/* Sidebar: Desktop rail/expanded (hidden on mobile) + Mobile drawer */}
        <Sidebar
          currentPage={currentPage as NavigationPage}
          onNavigate={(page) => {
            setCurrentPage(page);
            setMobileMenuOpen(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          channels={Object.values(channels)}
          onSelectChannel={(channelId) => {
            handleSelectChannel(channelId);
            setMobileMenuOpen(false);
          }}
          isCollapsed={sidebarCollapsed}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          isDarkMode={isDarkMode}
          toggleDarkMode={() => setIsDarkMode(!isDarkMode)}
          onOpenFilters={() => setIsFiltersOpen(true)}
          onOpenShortcuts={() => setIsShortcutsOpen(true)}
          onOpenCreate={() => {
            setCreateTarget('video');
            setIsCreateOpen(true);
          }}
          onOpenAuth={() => setIsAuthOpen(true)}
          onOpenProfile={() => setIsProfileOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />

        {/* Content View Switcher (Reels sits flush above MobileBottomNav; other pages include safe bottom padding) */}
        <div
          className={
            currentPage === 'reels'
              ? 'flex-1 min-w-0 h-[calc(100dvh-3.5rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-3.5rem)] overflow-hidden'
              : 'flex-1 min-w-0 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0'
          }
        >
          {/* WATCH VIEW */}
          {currentPage === 'watch' && (
            <WatchView
              video={activeVideo}
              channel={activeChannel}
              recommendedVideos={videos.filter((v) => v.id !== activeVideo.id)}
              channels={channels}
              comments={commentsMap[activeVideo.id] || []}
              onPlayVideo={handlePlayVideo}
              onSelectChannel={handleSelectChannel}
              onToggleSubscribe={handleToggleSubscribe}
              onUpdateNotificationBell={handleUpdateNotificationBell}
              onToggleLike={handleToggleLike}
              onToggleDislike={handleToggleDislike}
              onToggleWatchLater={handleToggleWatchLater}
              isWatchLater={watchLaterIds.includes(activeVideo.id)}
              onAddComment={handleAddComment}
              onLikeComment={handleLikeComment}
              onDislikeComment={handleDislikeComment}
              onDeleteComment={(commentId) => handleDeleteComment(activeVideo.id, commentId)}
              onEditComment={handleEditComment}
              onPinComment={handlePinComment}
              canPinComments={Boolean(
                currentUser?.uid
                  ? (activeVideo.ownerId === currentUser.uid || activeVideo.uploaderId === currentUser.uid || activeVideo.channelId === `channel-${currentUser.uid}`)
                  : true
              )}
              onAddReply={handleAddReply}
              userAvatar={userProfile?.photoURL || currentUser?.photoURL || undefined}
              currentUserId={currentUser?.uid}
              currentUserHandle={userProfile?.handle || '@creative_viewer'}
              bookmarks={bookmarks}
              onAddBookmark={handleAddBookmark}
              onDeleteBookmark={handleDeleteBookmark}
              onUpdateBookmarkLabel={handleUpdateBookmarkLabel}
              onClearAllBookmarks={handleClearAllBookmarks}
              onOpenFilters={() => setIsFiltersOpen(true)}
              onOpenInfo={() => setIsInfoOpen(true)}
              filters={filters}
              aspectRatio={aspectRatio}
              setAspectRatio={setAspectRatio}
              initialSeekTime={initialSeekTime}
              savedProgressSeconds={history.find((h) => h.videoId === activeVideo.id)?.progressSeconds ?? 0}
              onWatchProgress={handleWatchProgress}
              playlists={playlists}
              allVideos={videos}
              onToggleVideoInPlaylist={handleToggleVideoInPlaylist}
              onCreatePlaylist={handleCreatePlaylist}
              onSaveQueueAsPlaylist={handleSaveQueueAsPlaylist}
              onRenamePlaylist={handleRenamePlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onAddVideoToPlaylist={handleAddVideoToPlaylist}
              onRemoveVideoFromPlaylist={handleRemoveVideoFromPlaylist}
              onReorderPlaylistVideos={handleReorderPlaylistVideos}
              onEnsureQueueAndAddVideo={handleEnsureQueueAndAddVideo}
              onSyncPlaylists={currentUser?.uid ? handleSyncPlaylistsFromCloud : undefined}
              onPlayQueue={handlePlayQueue}
              ambientMode={ambientModePref}
              isTheaterMode={isTheaterMode}
              onToggleTheaterMode={() => setIsTheaterMode((prev) => !prev)}
              onEnterMiniplayer={(timeSec) => {
                setMiniplayerVideo(activeVideo);
                setMiniplayerTime(Math.max(0, Math.floor(timeSec)));
                setIsTheaterMode(false);
                setCurrentPage('home');
              }}
              onOpenShortcuts={() => setIsShortcutsOpen(true)}
              activePlaylist={
                activePlaylistState
                  ? {
                      id: activePlaylistState.id,
                      title: activePlaylistState.title,
                      videos: activePlaylistState.videoIds
                        .map((id) => videos.find((v) => v.id === id))
                        .filter(Boolean) as VideoItem[],
                      shuffle: activePlaylistState.shuffle,
                      loop: activePlaylistState.loop,
                    }
                  : null
              }
              onToggleQueueShuffle={() =>
                setActivePlaylistState((prev) => (prev ? { ...prev, shuffle: !prev.shuffle } : prev))
              }
              onToggleQueueLoop={() =>
                setActivePlaylistState((prev) => (prev ? { ...prev, loop: !prev.loop } : prev))
              }
              onCloseQueue={() => setActivePlaylistState(null)}
            />
          )}

          {/* HOME VIEW (YouTube-style feed: Sticky Category Chips -> Top Video Row -> Shorts & Reels Shelf -> Video Grid) */}
          {currentPage === 'home' && (() => {
            const getWatchProgress = (video: VideoItem) => {
              const entry = history.find((h) => h.videoId === video.id);
              if (!entry || !video.duration) return 0;
              return Math.min(1, Math.max(0, entry.progressSeconds / video.duration));
            };

            const showFeaturedHero =
              !activeSearchTerm &&
              selectedCategory === 'All' &&
              filteredVideos.length > 0;
            const featuredVideo = showFeaturedHero
              ? filteredVideos.find((v) => v.isTrending) || filteredVideos[0]
              : null;
            const featuredChannel = featuredVideo ? channels[featuredVideo.channelId] : undefined;
            const feedVideos = featuredVideo
              ? filteredVideos.filter((v) => v.id !== featuredVideo.id)
              : filteredVideos;

            const showReelsShelf =
              !activeSearchTerm &&
              visibleReels.length > 0 &&
              (selectedCategory === 'All' || selectedCategory === 'Recently Uploaded');

            const topVideos = showReelsShelf ? feedVideos.slice(0, 4) : feedVideos;
            const remainingVideos = showReelsShelf ? feedVideos.slice(4) : [];
            const mobileDeferredTopVideos = showReelsShelf ? feedVideos.slice(1, 4) : [];

            return (
              <div className="min-h-full bg-[var(--bg)]">
                <CategoryChips
                  selectedCategory={selectedCategory}
                  onSelectCategory={(cat) => {
                    if (cat === 'Reels') {
                      setCurrentPage('reels');
                    } else if (cat === 'Custom Feed') {
                      setCurrentPage('customFeed');
                    } else {
                      setSelectedCategory(cat);
                    }
                  }}
                />

                <div className="px-3.5 sm:px-6 pt-3 pb-6 sm:py-6 space-y-6 sm:space-y-9 max-w-[1680px] mx-auto">
                  {activeSearchTerm && (
                    <div className="flex items-center justify-between pb-3.5 border-b border-[var(--border-subtle)]">
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        {t('home.resultsFor', 'Results for')}{' '}
                        <span className="text-[#155EEF] dark:text-[#00CFE8]">"{activeSearchTerm}"</span>
                      </p>
                      <button
                        onClick={() => {
                          setActiveSearchTerm('');
                          setSearchQuery('');
                        }}
                        className="text-xs font-semibold text-[var(--ink-medium)] hover:text-[var(--ink)] px-3.5 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                      >
                        {t('home.clearSearch', 'Clear search')}
                      </button>
                    </div>
                  )}

                  {filteredVideos.length === 0 ? (
                    <div className="py-24 text-center text-[var(--ink-medium)]">
                      <p className="text-base font-semibold text-[var(--ink)]">{t('home.noMatchingVideos', 'No matching videos found')}</p>
                      <p className="text-xs mt-1.5">{t('home.tryAnother', 'Try another search query or category.')}</p>
                    </div>
                  ) : (
                    <>
                      {/* Featured Cinematic Spotlight Hero (Single Focal Anchor on Home) */}
                      {featuredVideo && (
                        <section
                          aria-label={t('home.featured', 'Featured Premiere')}
                          className="group relative overflow-hidden rounded-3xl bg-[#080D1C] border border-[var(--border-subtle)] shadow-xl shadow-[#080D1C]/10 dark:shadow-black/40"
                        >
                          <div className="relative aspect-[16/10] sm:aspect-[21/9] lg:aspect-[24/9] w-full overflow-hidden">
                            <img
                              src={featuredVideo.poster}
                              alt={featuredVideo.title}
                              referrerPolicy="no-referrer"
                              onClick={() => handlePlayVideo(featuredVideo)}
                              className="h-full w-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.02] cursor-pointer"
                            />
                            {/* Measured multi-stop scrim for crisp WCAG AA legibility */}
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080D1C] via-[#080D1C]/55 to-[#080D1C]/15" />
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#080D1C]/90 via-[#080D1C]/45 to-transparent" />

                            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-7 lg:p-9 flex flex-col justify-end max-w-2xl">
                              <p className="text-xs font-semibold tracking-wide text-[#00CFE8] mb-1.5">
                                {t('home.featured', 'Featured Premiere')} · {featuredVideo.category}
                              </p>
                              <h1
                                onClick={() => handlePlayVideo(featuredVideo)}
                                className="font-display text-xl sm:text-3xl lg:text-4xl font-extrabold text-white tracking-tight leading-[1.12] line-clamp-2 [text-wrap:balance] cursor-pointer"
                              >
                                {featuredVideo.title}
                              </h1>
                              <p className="hidden sm:block mt-2 text-xs sm:text-sm text-white/75 line-clamp-2 max-w-xl leading-relaxed">
                                {featuredVideo.description}
                              </p>

                              {/* Creator + Localized Metadata (Unboxed) */}
                              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-white/80 tabular-nums">
                                <button
                                  type="button"
                                  onClick={() => handleSelectChannel(featuredVideo.channelId)}
                                  className="inline-flex items-center gap-2 font-semibold text-white hover:text-[#00CFE8] transition-colors cursor-pointer"
                                >
                                  {featuredChannel?.avatar && (
                                    <img
                                      src={featuredChannel.avatar}
                                      alt={featuredChannel.name}
                                      referrerPolicy="no-referrer"
                                      className="h-6 w-6 rounded-full object-cover ring-1 ring-white/30"
                                    />
                                  )}
                                  <span>{featuredChannel?.name || featuredVideo.author}</span>
                                  {featuredChannel?.verified && (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-[#00CFE8]" />
                                  )}
                                </button>
                                <span aria-hidden="true" className="text-white/40">·</span>
                                <span>{formatViewsLocalized(featuredVideo.views)}</span>
                                <span aria-hidden="true" className="text-white/40">·</span>
                                <span>
                                  {featuredVideo.createdAt
                                    ? formatRelativeTime(featuredVideo.createdAt)
                                    : featuredVideo.publishedAt}
                                </span>
                              </div>

                              {/* Primary Actions */}
                              <div className="mt-4 flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handlePlayVideo(featuredVideo)}
                                  className="inline-flex items-center gap-2 min-h-[40px] rounded-full bg-gradient-to-r from-[#155EEF] via-[#713BFF] to-[#155EEF] bg-[length:200%_100%] hover:bg-right px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-[#155EEF]/35 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                                >
                                  <Play className="h-4 w-4 fill-white" />
                                  <span>{t('home.watchNow', 'Watch now')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleWatchLater(featuredVideo.id)}
                                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-full bg-white/12 hover:bg-white/20 backdrop-blur-md border border-white/20 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors active:scale-95 whitespace-nowrap cursor-pointer"
                                >
                                  {watchLaterIds.includes(featuredVideo.id) ? (
                                    <>
                                      <Check className="h-4 w-4 text-[#00CFE8]" />
                                      <span>{t('home.saved', 'Saved')}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Clock className="h-4 w-4" />
                                      <span>{t('home.saveForLater', 'Save')}</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </section>
                      )}

                      {/* Primary Video Row / Grid */}
                      {topVideos.length > 0 && (
                        <section className="space-y-4">
                          {!activeSearchTerm && (
                            <div className="flex items-center justify-between">
                              <h2 className="text-[17px] sm:text-[19px] font-bold tracking-tight text-[var(--ink)]">
                                {selectedCategory === 'All'
                                  ? t('home.recommended', 'Recommended for you')
                                  : t(`cat.${selectedCategory}`, selectedCategory)}
                              </h2>
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 sm:gap-x-5 gap-y-7 sm:gap-y-8">
                            {topVideos.map((video, index) => (
                              <div
                                key={video.id}
                                className={showReelsShelf && index > 0 ? 'hidden sm:block' : ''}
                              >
                                <VideoCard
                                  video={video}
                                  channel={channels[video.channelId]}
                                  onPlay={handlePlayVideo}
                                  onSelectChannel={handleSelectChannel}
                                  onToggleWatchLater={handleToggleWatchLater}
                                  isWatchLater={watchLaterIds.includes(video.id)}
                                  watchProgress={getWatchProgress(video)}
                                  playlists={playlists}
                                  onAddToPlaylist={handleToggleVideoInPlaylist}
                                  onCreatePlaylist={handleCreatePlaylist}
                                />
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Shorts & Reels Horizontal Shelf */}
                      {showReelsShelf && (
                        <section className="pt-6 pb-2 border-t border-[var(--border-subtle)]">
                          <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-sm">
                                <Clapperboard className="h-4 w-4" />
                              </div>
                              <h2 className="text-[17px] sm:text-[19px] font-bold tracking-tight text-[var(--ink)]">
                                {t('home.shortsAndReels', 'Shorts & Reels')}
                              </h2>
                            </div>
                            <button
                              onClick={() => {
                                setInitialReelId(undefined);
                                setCurrentPage('reels');
                              }}
                              className="rounded-full px-3 py-1.5 text-xs sm:text-[13px] font-semibold text-[var(--link)] hover:bg-[#155EEF]/10 dark:hover:bg-[#00CFE8]/12 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {t('home.viewAll', 'View all')}
                            </button>
                          </div>

                          <div className="flex overflow-x-auto snap-x snap-mandatory gap-3 pb-2 -mx-3.5 px-3.5 sm:mx-0 sm:px-0 no-scrollbar sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                            {visibleReels.slice(0, 6).map((reel) => (
                              <button
                                key={reel.id}
                                onClick={() => {
                                  setInitialReelId(reel.id);
                                  setCurrentPage('reels');
                                }}
                                className="group text-left flex flex-col focus:outline-none w-[42.5vw] max-w-[180px] shrink-0 snap-start sm:w-auto sm:max-w-none cursor-pointer"
                              >
                                <div className="relative aspect-[9/16] w-full overflow-hidden rounded-2xl bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)] transition-all duration-200 group-hover:ring-[#713BFF]/50 group-hover:shadow-lg group-hover:shadow-[#713BFF]/15">
                                  <img
                                    src={reel.poster || ''}
                                    alt={reel.title}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      e.currentTarget.style.display = 'none';
                                    }}
                                    className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                                  />
                                  <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#080D1C]/85 via-[#080D1C]/30 to-transparent pointer-events-none" />
                                  <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between text-white">
                                    <span className="text-[11px] font-semibold tabular-nums drop-shadow-xs">
                                      {formatViewsLocalized(reel.views)}
                                    </span>
                                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity">
                                      <Play className="h-3 w-3 fill-white ml-0.5" />
                                    </span>
                                  </div>
                                </div>
                                <h3 className="mt-2.5 text-[13.5px] font-semibold text-[var(--ink)] line-clamp-2 leading-snug group-hover:text-[#155EEF] dark:group-hover:text-[#00CFE8] transition-colors">
                                  {reel.title}
                                </h3>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Remaining Videos Grid */}
                      {(mobileDeferredTopVideos.length > 0 || remainingVideos.length > 0) && (
                        <section className="space-y-4 pt-6 border-t border-[var(--border-subtle)]">
                          <h2 className="text-[17px] sm:text-[19px] font-bold tracking-tight text-[var(--ink)]">
                            {t('home.moreToExplore', 'More to explore')}
                          </h2>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 sm:gap-x-5 gap-y-7 sm:gap-y-8">
                            {mobileDeferredTopVideos.map((video) => (
                              <div key={`m-${video.id}`} className="sm:hidden">
                                <VideoCard
                                  video={video}
                                  channel={channels[video.channelId]}
                                  onPlay={handlePlayVideo}
                                  onSelectChannel={handleSelectChannel}
                                  onToggleWatchLater={handleToggleWatchLater}
                                  isWatchLater={watchLaterIds.includes(video.id)}
                                  watchProgress={getWatchProgress(video)}
                                  playlists={playlists}
                                  onAddToPlaylist={handleToggleVideoInPlaylist}
                                  onCreatePlaylist={handleCreatePlaylist}
                                />
                              </div>
                            ))}
                            {remainingVideos.map((video) => (
                              <VideoCard
                                key={video.id}
                                video={video}
                                channel={channels[video.channelId]}
                                onPlay={handlePlayVideo}
                                onSelectChannel={handleSelectChannel}
                                onToggleWatchLater={handleToggleWatchLater}
                                isWatchLater={watchLaterIds.includes(video.id)}
                                watchProgress={getWatchProgress(video)}
                                playlists={playlists}
                                onAddToPlaylist={handleToggleVideoInPlaylist}
                                onCreatePlaylist={handleCreatePlaylist}
                              />
                            ))}
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {/* CUSTOM FEED VIEW (Algorithm driven, 24dp icons, lazy loading enabled) */}
          {currentPage === 'customFeed' && (
            <CustomFeedView
              videos={videos}
              channels={channels}
              onPlayVideo={handlePlayVideo}
              onSelectChannel={handleSelectChannel}
              onToggleWatchLater={handleToggleWatchLater}
              watchLaterIds={watchLaterIds}
              playlists={playlists}
              onAddToPlaylist={handleToggleVideoInPlaylist}
            />
          )}

          {/* REELS VIEW */}
          {currentPage === 'reels' && (
            <ReelsView
              reels={visibleReels}
              channels={channels}
              commentsMap={reelComments}
              onToggleFollow={handleToggleSubscribe}
              onSelectChannel={handleSelectChannel}
              onAddComment={handleAddReelComment}
              onLikeComment={handleLikeReelComment}
              onToggleLikeReel={handleToggleLikeReel}
              onToggleSaveReel={handleToggleSaveReel}
              onReelView={handleReelView}
              onNavigateHome={() => setCurrentPage('home')}
              onOpenUpload={() => {
                setCreateTarget('reel');
                setIsCreateOpen(true);
              }}
              initialReelId={initialReelId}
            />
          )}

          {/* CREATOR STUDIO VIEW */}
          {currentPage === 'studio' && (
            <CreatorDashboard
              channel={creatorChannel}
              videos={videos}
              reels={reels}
              comments={commentsMap}
              onPlayVideo={handlePlayVideo}
              onPlayReel={(reelId) => {
                setInitialReelId(reelId);
                setCurrentPage('reels');
              }}
              onOpenUpload={(target = 'video') => {
                setCreateTarget(target);
                setIsCreateOpen(true);
              }}
              onUpdateVideo={handleUpdateVideo}
              onDeleteVideo={handleDeleteVideo}
              onUpdateReel={handleUpdateReel}
              onDeleteReel={handleDeleteReel}
              onUpdateChannel={handleUpdateChannel}
              onDeleteComment={handleDeleteComment}
            />
          )}

          {/* TRENDING VIEW */}
          {currentPage === 'trending' && (
            <div className="mx-auto max-w-[1680px] px-3.5 sm:px-6 py-5 sm:py-7 space-y-6">
              <div className="flex items-center gap-3.5 pb-4 border-b border-[var(--border-subtle)]">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-md shadow-[#155EEF]/20">
                  <Flame className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[var(--ink)] tracking-tight">
                    {t('home.trendingTitle', 'Trending on Vio streaming')}
                  </h1>
                  <p className="text-xs sm:text-sm text-[var(--ink-medium)] mt-0.5">
                    {t('home.trendingSubtitle', 'The most watched animations, gaming clips, and high-definition reels worldwide')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
                {trendingVideos.map((video) => (
                  <VideoCard
                    key={video.id}
                    video={video}
                    channel={channels[video.channelId]}
                    onPlay={handlePlayVideo}
                    onSelectChannel={handleSelectChannel}
                    onToggleWatchLater={handleToggleWatchLater}
                    isWatchLater={watchLaterIds.includes(video.id)}
                    playlists={playlists}
                    onAddToPlaylist={handleToggleVideoInPlaylist}
                    onCreatePlaylist={handleCreatePlaylist}
                  />
                ))}
              </div>
            </div>
          )}

          {/* SUBSCRIPTIONS VIEW */}
          {currentPage === 'subscriptions' && (
            <SubscriptionsView
              subscribedChannels={Object.values(channels).filter((c) => c.isSubscribed)}
              allChannels={Object.values(channels)}
              videos={videos}
              channelsMap={channels}
              onPlayVideo={handlePlayVideo}
              onSelectChannel={handleSelectChannel}
              onToggleSubscribe={handleToggleSubscribe}
              onToggleWatchLater={handleToggleWatchLater}
              watchLaterIds={watchLaterIds}
              playlists={playlists}
              onAddToPlaylist={handleToggleVideoInPlaylist}
            />
          )}

          {/* CHANNEL VIEW */}
          {currentPage === 'channel' && (
            <ChannelView
              channel={viewingChannel}
              channelVideos={channelVideos}
              channelReels={visibleReels.filter((r) => r.channelId === viewingChannel.id)}
              playlists={playlists}
              onPlayVideo={handlePlayVideo}
              onToggleSubscribe={handleToggleSubscribe}
              onUpdateNotificationBell={handleUpdateNotificationBell}
              onToggleWatchLater={handleToggleWatchLater}
              watchLaterIds={watchLaterIds}
              onAddToPlaylist={handleToggleVideoInPlaylist}
              onOpenReel={(reelId) => {
                setInitialReelId(reelId);
                setCurrentPage('reels');
              }}
              onPlayQueue={handlePlayQueue}
            />
          )}

          {/* LIBRARY / PLAYLIST VIEWS */}
          {(currentPage === 'history' ||
            currentPage === 'liked' ||
            currentPage === 'watchLater' ||
            currentPage === 'playlists') && (
            <LibraryView
              initialTab={currentPage as 'history' | 'liked' | 'watchLater' | 'playlists'}
              videos={videos}
              reels={visibleReels}
              channelsMap={channels}
              history={history}
              likedVideoIds={likedVideoIds}
              watchLaterIds={watchLaterIds}
              playlists={playlists}
              onPlayVideo={handlePlayVideo}
              onSelectChannel={handleSelectChannel}
              onClearHistory={handleClearHistory}
              onToggleWatchLater={handleToggleWatchLater}
              onRemoveFromHistory={handleRemoveFromHistory}
              onCreatePlaylist={(title) => handleCreatePlaylist(title)}
              onRenamePlaylist={handleRenamePlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onToggleVideoInPlaylist={handleToggleVideoInPlaylist}
              onAddVideoToPlaylist={handleAddVideoToPlaylist}
              onRemoveVideoFromPlaylist={handleRemoveVideoFromPlaylist}
              onReorderPlaylistVideos={handleReorderPlaylistVideos}
              onOpenReel={(reelId) => {
                setInitialReelId(reelId);
                setCurrentPage('reels');
              }}
              onToggleSaveReel={handleToggleSaveReel}
              onPlayQueue={handlePlayQueue}
            />
          )}
        </div>
      </div>

      {/* Floating Persistent Miniplayer Dock */}
      {miniplayerVideo && currentPage !== 'watch' && (
        <MiniplayerDock
          video={miniplayerVideo}
          channelName={channels[miniplayerVideo.channelId]?.name || miniplayerVideo.author || 'Vio Creator'}
          initialTime={miniplayerTime}
          hasNext={videos.length > 1}
          onNext={() => {
            const idx = videos.findIndex((v) => v.id === miniplayerVideo.id);
            const nextVid = videos[(idx + 1) % videos.length];
            if (nextVid) {
              setMiniplayerVideo(nextVid);
              setMiniplayerTime(0);
            }
          }}
          onExpand={(currentSec) => {
            const target = miniplayerVideo;
            setMiniplayerVideo(null);
            handlePlayVideo(target, currentSec);
          }}
          onClose={() => setMiniplayerVideo(null)}
        />
      )}

      {/* Mobile Bottom Navigation Bar (Hidden on desktop) */}
      <MobileBottomNav
        currentPage={currentPage}
        onNavigate={(page) => {
          setCurrentPage(page);
          setMobileMenuOpen(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenStudio={() => {
          setCurrentPage('studio');
          setMobileMenuOpen(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenCreate={(target = 'video') => {
          setCreateTarget(target);
          setIsCreateOpen(true);
        }}
      />

      {/* Modals & Dialogs */}
      <CreateVideoModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onPublishVideo={handlePublishVideo}
        onPublishReel={handlePublishReel}
        defaultTarget={createTarget}
        channels={Object.values(channels)}
        onOpenAuth={() => {
          setIsCreateOpen(false);
          setIsAuthOpen(true);
        }}
      />

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
      />

      <ProfileManagementModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
      />

      <FilterControls
        isOpen={isFiltersOpen}
        onClose={() => setIsFiltersOpen(false)}
        filters={filters}
        onChangeFilters={setFilters}
        onResetFilters={() => setFilters(DEFAULT_FILTERS)}
      />

      <VideoInfoModal
        isOpen={isInfoOpen}
        onClose={() => setIsInfoOpen(false)}
        video={activeVideo}
        aspectRatio={aspectRatio}
      />

      <ShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode(!isDarkMode)}
        onClearHistory={handleClearHistory}
        onOpenProfile={() => setIsProfileOpen(true)}
        onOpenAuth={() => setIsAuthOpen(true)}
        onPreferencesChange={refreshPreferences}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <MainApp />
      </LanguageProvider>
    </AuthProvider>
  );
}
