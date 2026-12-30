import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowLeft, Clapperboard, Play, Clock, Check, CheckCircle2, Flame, Film, Tv } from 'lucide-react';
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
import { EmptyState } from './components/EmptyState';
import { WorkspaceHubView } from './components/workspace/WorkspaceHubView';
import { DirectMessagesView } from './components/messages/DirectMessagesView';
import { ShareToDmModal } from './components/messages/ShareToDmModal';
import { CallOverlay } from './components/messages/CallOverlay';
import { useCallManager } from './hooks/useCallManager';
import {
  DmConversation,
  DmIncomingNotification,
  DmParticipantProfile,
  DmPresenceSettings,
  DmSharedContent,
} from './types/messages';
import {
  computeTotalUnreadDmCount,
  getOrCreateConversation,
  getParticipantOtherThan,
  saveDmPresenceAndPrivacy,
  sendDmMessage,
  subscribeBlockedUsers,
  subscribeConversations,
  subscribeUserPresence,
} from './services/dmService';
import { StoriesBar } from './components/stories/StoriesBar';
import { StoryViewerModal } from './components/stories/StoryViewerModal';
import { StoryCreatorModal } from './components/stories/StoryCreatorModal';
import { StoryPrivacyModal } from './components/stories/StoryPrivacyModal';
import { StoryCameraPane } from './components/stories/StoryCameraPane';
import { HomeSwipeShell } from './components/HomeSwipeShell';
import { HomeSwipePane } from './utils/swipeNav';
import { validateVideoDuration } from '../shared/videoDuration';
import {
  StoryAuthorSummary,
  StoryItem,
  StoryPrivacySettings,
  StoryTrayGroup,
} from './types/stories';
import {
  createDefaultStoryPrivacy,
  isStoryExpired,
} from './services/storyHelpers';
import {
  cleanupExpiredOwnStories,
  fetchAuthorizedStoriesForAuthor,
  fetchMySeenStoryIds,
  fetchStoryPrivacy,
  saveStoryPrivacy,
  subscribeActiveStoryAuthors,
} from './services/storyService';
import {
  loadDmConversationsCache,
  saveDmConversationsCache,
} from './services/dmOfflineQueue';
import { deleteUser } from 'firebase/auth';
import { auth, testFirestoreConnection } from './firebase';
import { playVioAppOpeningOnce, playVioSound } from './services/vioSoundService';
import {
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
  updateSubscriptionNotificationBell,
  toggleFollow,
  addCommentDoc,
  toggleCommentReactionDoc,
  addCommentReplyDoc,
  fetchRepliesForComments,
  updateCommentContentDoc,
  pinCommentDoc,
  deleteCommentDoc,
  incrementVideoViews,
  recordWatchHistory,
  fetchWatchHistory,
  removeWatchHistoryDoc,
  clearWatchHistoryDocs,
  fetchUserWatchLater,
  toggleWatchLaterDoc,
  fetchUserSavedReels,
  toggleSavedReelDoc,
  fetchUserBookmarks,
  addBookmarkDoc,
  updateBookmarkDoc,
  deleteBookmarkDoc,
  clearVideoBookmarksDocs,
  recordSearchQuery,
  recordStreamAnalytics,
  updateVideoDoc,
  deleteVideoDoc,
  updateReelDoc,
  deleteReelDoc,
  incrementReelViews,
  fetchUserSubscriptionPrefs,
  fetchUserFollowing,
  fetchUserReactions,
  fetchUserBlockedChannels,
  updateUserBlockedChannels,
  markNotificationAsRead,
  deleteNotificationDoc,
} from './services/firebaseDatabaseService';
import { deleteOwnAccountFromServer } from './services/managementService';
import { sanitizePlayableVideoUrl } from './services/streamingService';
import {
  hideHomeBanner,
  removeHomeBanner,
  showHomeBanner,
  subscribeBannerHeight,
} from './services/admobService';
import { DEFAULT_AVATAR_URL, DEFAULT_BANNER_URL } from './utils/defaultAssets';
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
  const { currentUser, userProfile, updateUserProfileData, signOutUser } = useAuth();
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

  // Firestore initial load flags (prevents flashing empty state before first snapshot)
  const [isLoadingVideos, setIsLoadingVideos] = useState<boolean>(true);

  // Reels State (populated strictly from Firestore real-time subscription)
  const [reels, setReels] = useState<ReelItem[]>([]);
  const [reelComments, setReelComments] = useState<Record<string, ReelComment[]>>({});
  const [activeReelIdForComments, setActiveReelIdForComments] = useState<string>('');

  // Primary Data State (populated strictly from Firestore real-time subscriptions)
  const [channels, setChannels] = useState<Record<string, Channel>>({});
  const [videos, setVideos] = useState<VideoItem[]>([]);

  const [commentsMap, setCommentsMap] = useState<Record<string, Comment[]>>({});

  // Instagram-style Direct Messaging State (Firestore real-time only, zero mock data)
  const [dmConversations, setDmConversations] = useState<DmConversation[]>([]);
  const [dmLoadingConvs, setDmLoadingConvs] = useState<boolean>(false);
  const [dmConvsError, setDmConvsError] = useState<string | null>(null);
  const [dmBlockedUserIds, setDmBlockedUserIds] = useState<Set<string>>(new Set());
  const [dmMyPresence, setDmMyPresence] = useState<DmPresenceSettings | null>(null);
  const [dmInitialConvId, setDmInitialConvId] = useState<string | null>(null);
  const [shareToDmContent, setShareToDmContent] = useState<DmSharedContent | null>(null);
  const [dmToast, setDmToast] = useState<DmIncomingNotification | null>(null);
  const seenDmMessageIdsRef = useRef<Set<string>>(new Set());
  const dmInitializedRef = useRef<boolean>(false);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notifInitializedRef = useRef<boolean>(false);
  const dmBlockedUserIdsRef = useRef<Set<string>>(new Set());
  const dmMyPresenceRef = useRef<DmPresenceSettings | null>(null);
  const currentPageRef = useRef(currentPage);

  // 24-Hour Stories State (Firestore real-time + rules-enforced privacy, zero mock data)
  const [storyAuthors, setStoryAuthors] = useState<StoryAuthorSummary[]>([]);
  const [storyItemsByAuthor, setStoryItemsByAuthor] = useState<Record<string, StoryItem[]>>({});
  const [storySeenIds, setStorySeenIds] = useState<Set<string>>(new Set());
  const [storyPrivacy, setStoryPrivacy] = useState<StoryPrivacySettings>(() =>
    createDefaultStoryPrivacy('')
  );
  const [isStoryCreatorOpen, setIsStoryCreatorOpen] = useState(false);
  const [isStoryPrivacyOpen, setIsStoryPrivacyOpen] = useState(false);
  const [storyViewerGroupIdx, setStoryViewerGroupIdx] = useState<number | null>(null);
  const [homeSwipePane, setHomeSwipePane] = useState<HomeSwipePane>('home');
  const [pendingStoryFile, setPendingStoryFile] = useState<File | null>(null);

  useEffect(() => {
    playVioAppOpeningOnce();
  }, []);

  useEffect(() => {
    dmBlockedUserIdsRef.current = dmBlockedUserIds;
  }, [dmBlockedUserIds]);

  useEffect(() => {
    dmMyPresenceRef.current = dmMyPresence;
  }, [dmMyPresence]);

  useEffect(() => {
    currentPageRef.current = currentPage;
    if (currentPage !== 'home') {
      setHomeSwipePane('home');
    }
  }, [currentPage]);

  const dmCurrentParticipant: DmParticipantProfile | null = currentUser?.uid
    ? {
        uid: currentUser.uid,
        channelId: `channel-${currentUser.uid}`,
        name: userProfile?.displayName || currentUser.displayName || 'Creator',
        handle: userProfile?.handle || '',
        avatar: userProfile?.photoURL || currentUser.photoURL || '',
        verified: Boolean(channels[`channel-${currentUser.uid}`]?.verified),
      }
    : null;

  // Real-time Stories ring directory + privacy + seen markers + expired-story cleanup
  useEffect(() => {
    const uid = currentUser?.uid || null;
    if (uid && auth.currentUser?.uid === uid) {
      fetchStoryPrivacy(uid)
        .then((prefs) => setStoryPrivacy(prefs))
        .catch(() => setStoryPrivacy(createDefaultStoryPrivacy(uid)));
      fetchMySeenStoryIds(uid)
        .then((ids) => setStorySeenIds(ids))
        .catch(() => {});
      cleanupExpiredOwnStories(uid).catch(() => {});
      // Also fetch current user's own active stories (including private/close-friends)
      fetchAuthorizedStoriesForAuthor(uid, uid)
        .then((ownStories) => {
          setStoryItemsByAuthor((prev) => ({ ...prev, [uid]: ownStories }));
        })
        .catch(() => {});
    } else {
      setStoryPrivacy(createDefaultStoryPrivacy(''));
      setStorySeenIds(new Set());
    }

    const unsubAuthors = subscribeActiveStoryAuthors(
      (authors) => {
        setStoryAuthors(authors);
      },
      () => {
        setStoryAuthors([]);
      }
    );

    return () => {
      unsubAuthors();
    };
  }, [currentUser?.uid]);

  // Fetch authorized stories per active author whenever authors, user, or block list updates
  useEffect(() => {
    let active = true;
    const uid = currentUser?.uid || null;
    const visibleAuthors = storyAuthors.filter(
      (a) => a.ownerId === uid || !dmBlockedUserIds.has(a.ownerId)
    );
    if (visibleAuthors.length === 0) return;

    Promise.all(
      visibleAuthors.slice(0, 20).map(async (author) => {
        const items = await fetchAuthorizedStoriesForAuthor(author.ownerId, uid);
        return [author.ownerId, items] as const;
      })
    ).then((entries) => {
      if (!active) return;
      setStoryItemsByAuthor((prev) => {
        const next = { ...prev };
        for (const [ownerId, items] of entries) {
          next[ownerId] = items;
        }
        return next;
      });
    });

    return () => {
      active = false;
    };
  }, [storyAuthors, currentUser?.uid, dmBlockedUserIds]);

  const { ownStoryGroup, otherStoryGroups, allStoryGroups } = React.useMemo(() => {
    const now = Date.now();
    const uid = currentUser?.uid || null;
    const ownItems = uid
      ? (storyItemsByAuthor[uid] || []).filter((s) => !isStoryExpired(s, now))
      : [];
    const ownSummaryFromDir = uid ? storyAuthors.find((a) => a.ownerId === uid) : undefined;
    const ownGroup: StoryTrayGroup | null =
      uid && ownItems.length > 0
        ? {
            author: ownSummaryFromDir || {
              ownerId: uid,
              channelId: `channel-${uid}`,
              authorName: userProfile?.displayName || currentUser?.displayName || 'Your Story',
              authorHandle: userProfile?.handle || '',
              authorAvatar: userProfile?.photoURL || currentUser?.photoURL || '',
              authorVerified: Boolean(channels[`channel-${uid}`]?.verified),
              latestStoryAt: ownItems[ownItems.length - 1]?.createdAt || now,
              latestExpiresAt: ownItems[ownItems.length - 1]?.expiresAt || now,
              storyCount: ownItems.length,
              hasPublicStory: ownItems.some((s) => s.visibility === 'public'),
              hasFollowersStory: ownItems.some((s) => s.visibility === 'followers'),
              hasCloseFriendsStory: ownItems.some((s) => s.visibility === 'close_friends'),
              updatedAt: now,
            },
            stories: ownItems,
            hasUnseen: ownItems.some((s) => !storySeenIds.has(s.id)),
            isOwn: true,
          }
        : null;

    const others: StoryTrayGroup[] = [];
    for (const author of storyAuthors) {
      if (uid && author.ownerId === uid) continue;
      if (dmBlockedUserIds.has(author.ownerId)) continue;
      const items = (storyItemsByAuthor[author.ownerId] || []).filter(
        (s) => !isStoryExpired(s, now)
      );
      if (items.length === 0) continue;
      others.push({
        author,
        stories: items,
        hasUnseen: items.some((s) => !storySeenIds.has(s.id)),
        isOwn: false,
      });
    }
    others.sort((a, b) => {
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      return b.author.latestStoryAt - a.author.latestStoryAt;
    });

    const all = ownGroup ? [ownGroup, ...others] : others;
    return { ownStoryGroup: ownGroup, otherStoryGroups: others, allStoryGroups: all };
  }, [
    currentUser?.uid,
    currentUser?.displayName,
    currentUser?.photoURL,
    userProfile?.displayName,
    userProfile?.handle,
    userProfile?.photoURL,
    channels,
    storyAuthors,
    storyItemsByAuthor,
    storySeenIds,
    dmBlockedUserIds,
  ]);

  const handleOpenStoryGroup = (group: StoryTrayGroup) => {
    const idx = allStoryGroups.findIndex((g) => g.author.ownerId === group.author.ownerId);
    if (idx >= 0) {
      setStoryViewerGroupIdx(idx);
    }
  };

  const handleSendStoryReplyAsDm = async (story: StoryItem, text: string) => {
    if (!currentUser?.uid || !dmCurrentParticipant) return;
    if (story.ownerId === currentUser.uid || dmBlockedUserIds.has(story.ownerId)) return;
    try {
      const conv = await getOrCreateConversation({
        sender: dmCurrentParticipant,
        recipient: {
          uid: story.ownerId,
          channelId: story.channelId,
          name: story.authorName,
          handle: story.authorHandle,
          avatar: story.authorAvatar,
          verified: story.authorVerified,
        },
        isRecipientFollowingSender: false,
      });
      await sendDmMessage({
        conversation: conv,
        senderId: currentUser.uid,
        type: 'text',
        text: `Replied to your story: ${text}`,
      });
    } catch {
      // Story reply is already saved privately in stories/{id}/replies
    }
  };

  const unreadDmCount = currentUser?.uid
    ? computeTotalUnreadDmCount(dmConversations, currentUser.uid, dmBlockedUserIds)
    : 0;

  const callManager = useCallManager({
    currentUser: dmCurrentParticipant,
    blockedUserIds: dmBlockedUserIds,
  });

  // Real-time DM subscriptions (conversations, blocks, presence)
  useEffect(() => {
    const uid = currentUser?.uid;
    if (!uid) {
      setDmConversations([]);
      setDmBlockedUserIds(new Set());
      dmBlockedUserIdsRef.current = new Set();
      setDmMyPresence(null);
      dmMyPresenceRef.current = null;
      seenDmMessageIdsRef.current.clear();
      dmInitializedRef.current = false;
      return;
    }

    const cachedConvs = loadDmConversationsCache(uid);
    if (cachedConvs.length > 0) {
      setDmConversations(cachedConvs);
      setDmLoadingConvs(false);
    } else {
      setDmLoadingConvs(true);
    }
    setDmConvsError(null);
    const unsubConvs = subscribeConversations(
      uid,
      (items) => {
        setDmConversations(items);
        saveDmConversationsCache(uid, items);
        setDmLoadingConvs(false);
        setDmConvsError(null);
        // Seed seen message IDs on first snapshot to avoid spammy toast on load
        if (!dmInitializedRef.current) {
          for (const conv of items) {
            if (conv.lastMessageId) seenDmMessageIdsRef.current.add(conv.lastMessageId);
          }
          dmInitializedRef.current = true;
          return;
        }
        // Trigger deduplicated incoming message notification toast using fresh refs
        for (const conv of items) {
          const msgId = conv.lastMessageId;
          if (!msgId || seenDmMessageIdsRef.current.has(msgId)) continue;
          seenDmMessageIdsRef.current.add(msgId);
          if (conv.lastMessageSenderId === uid) continue;
          if (conv.mutedBy?.includes(uid)) continue;
          const other = getParticipantOtherThan(conv, uid);
          if (other && dmBlockedUserIdsRef.current.has(other.uid)) continue;
          if (dmMyPresenceRef.current?.dmNotificationsEnabled === false) continue;
          if (currentPageRef.current === 'messages') continue;
          playVioSound('new-message');
          setDmToast({
            id: msgId,
            conversationId: conv.id,
            messageId: msgId,
            senderId: other?.uid || '',
            senderName: other?.name || 'New message',
            senderAvatar: other?.avatar || '',
            preview: conv.lastMessageText || 'Sent a message',
            createdAt: conv.lastMessageAt || Date.now(),
          });
          window.setTimeout(() => {
            setDmToast((prev) => (prev?.messageId === msgId ? null : prev));
          }, 5000);
          break;
        }
      },
      (err) => {
        setDmLoadingConvs(false);
        if (cachedConvs.length === 0) {
          setDmConvsError(err.message || 'Unable to load Direct Messages.');
        }
      }
    );

    const unsubBlocks = subscribeBlockedUsers(uid, (ids) => {
      dmBlockedUserIdsRef.current = ids;
      setDmBlockedUserIds(ids);
    });
    const unsubPresence = subscribeUserPresence(uid, (pres) => {
      dmMyPresenceRef.current = pres;
      setDmMyPresence(pres);
    });

    // Online / last-seen presence heartbeat
    void saveDmPresenceAndPrivacy(uid, { online: true, lastSeen: Date.now() }).catch(() => {});
    const onVisibility = () => {
      void saveDmPresenceAndPrivacy(uid, {
        online: document.visibilityState === 'visible',
        lastSeen: Date.now(),
      }).catch(() => {});
    };
    const onUnload = () => {
      void saveDmPresenceAndPrivacy(uid, { online: false, lastSeen: Date.now() }).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      unsubConvs();
      unsubBlocks();
      unsubPresence();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [currentUser?.uid]);

  const handleMessageChannel = useCallback(
    async (targetChannel: Channel) => {
      if (!currentUser?.uid || !dmCurrentParticipant) {
        setIsAuthOpen(true);
        return;
      }
      const recipientUid =
        (targetChannel as Channel & { ownerId?: string }).ownerId ||
        (targetChannel.id.startsWith('channel-') ? targetChannel.id.slice('channel-'.length) : '');
      if (!recipientUid || recipientUid === currentUser.uid) {
        setCurrentPage('messages');
        return;
      }
      try {
        const conv = await getOrCreateConversation({
          sender: dmCurrentParticipant,
          recipient: {
            uid: recipientUid,
            channelId: targetChannel.id,
            name: targetChannel.name,
            handle: targetChannel.handle,
            avatar: targetChannel.avatar,
            verified: Boolean(targetChannel.verified),
          },
        });
        setDmInitialConvId(conv.id);
        setCurrentPage('messages');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        setDmConvsError(err instanceof Error ? err.message : 'Unable to start conversation.');
        setCurrentPage('messages');
      }
    },
    [currentUser?.uid, dmCurrentParticipant]
  );

  const handleShareVideoToDm = useCallback(
    (video: VideoItem) => {
      setShareToDmContent({
        kind: 'video',
        id: video.id,
        title: video.title,
        poster: video.poster,
        channelId: video.channelId,
        channelName: channels[video.channelId]?.name || video.author || 'Creator',
        channelAvatar: channels[video.channelId]?.avatar,
        duration: video.duration,
      });
    },
    [channels]
  );

  const handleShareReelToDm = useCallback(
    (reel: ReelItem) => {
      setShareToDmContent({
        kind: 'reel',
        id: reel.id,
        title: reel.title,
        poster: reel.poster,
        channelId: reel.channelId,
        channelName: channels[reel.channelId]?.name || 'Creator',
        channelAvatar: channels[reel.channelId]?.avatar,
        duration: reel.duration,
      });
    },
    [channels]
  );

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
        verified: false,
        subscribersCount: userProfile.subscribersCount ?? 0,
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
          verified: prev[userChannelId]?.verified ?? false,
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
  const [activeVideoId, setActiveVideoId] = useState<string>('');
  const [activeChannelId, setActiveChannelId] = useState<string>('');

  // User Playlists & History
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_history') || localStorage.getItem('vio_history');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  const [watchLaterIds, setWatchLaterIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_watch_later') || localStorage.getItem('vio_watch_later');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  const [likedVideoIds, setLikedVideoIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_liked_videos') || localStorage.getItem('vio_liked_videos');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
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
    return [];
  });

  // Notifications State (populated strictly from Firestore for authenticated users)
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Blocked channels State (persisted locally + synced to users/{uid}.blockedChannelIds when signed in)
  const [blockedChannelIds, setBlockedChannelIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vio_streaming_blocked_channels');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string');
      }
    } catch {
      // ignore
    }
    return [];
  });

  const inFlightActionsRef = useRef<Set<string>>(new Set());
  const tryAcquireActionLock = useCallback((actionKey: string, cooldownMs: number = 350): boolean => {
    if (inFlightActionsRef.current.has(actionKey)) {
      return false;
    }
    inFlightActionsRef.current.add(actionKey);
    window.setTimeout(() => {
      inFlightActionsRef.current.delete(actionKey);
    }, cooldownMs);
    return true;
  }, []);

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
  const [mobileCreateSheetOpen, setMobileCreateSheetOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'account' | 'playback' | 'notifications' | 'privacy' | 'appearance'>('account');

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

  // Sync native AdMob Home Banner height into a CSS variable so feed content never overlaps ads or navigation
  useEffect(() => {
    const unsubscribe = subscribeBannerHeight((heightDp) => {
      document.documentElement.style.setProperty('--vio-ad-banner-height', `${heightDp}px`);
    });
    return () => {
      unsubscribe();
      document.documentElement.style.setProperty('--vio-ad-banner-height', '0px');
      void removeHomeBanner();
    };
  }, []);

  // Show adaptive AdMob banner strictly on Home screen when no player, call, sheet, or modal is obstructing
  const shouldShowHomeAdBanner =
    currentPage === 'home' &&
    !showSplash &&
    !miniplayerVideo &&
    !callManager.activeCall &&
    !mobileMenuOpen &&
    !mobileCreateSheetOpen &&
    !isCreateOpen &&
    !isAuthOpen &&
    !isProfileOpen &&
    !isFiltersOpen &&
    !isInfoOpen &&
    !isShortcutsOpen &&
    !isSettingsOpen;

  useEffect(() => {
    if (!shouldShowHomeAdBanner) {
      void hideHomeBanner();
      return;
    }

    const measureAndShow = () => {
      const mobileNav = document.querySelector<HTMLElement>('nav[aria-label="Mobile Navigation"]');
      const navStyle = mobileNav ? window.getComputedStyle(mobileNav) : null;
      const bottomNavHeight =
        mobileNav && navStyle && navStyle.display !== 'none' && navStyle.visibility !== 'hidden'
          ? Math.ceil(mobileNav.getBoundingClientRect().height)
          : 0;
      void showHomeBanner(bottomNavHeight);
    };

    measureAndShow();
    window.addEventListener('resize', measureAndShow);
    window.addEventListener('orientationchange', measureAndShow);
    return () => {
      window.removeEventListener('resize', measureAndShow);
      window.removeEventListener('orientationchange', measureAndShow);
    };
  }, [shouldShowHomeAdBanner]);
  const [pendingDeepLink, setPendingDeepLink] = useState<{
    videoId?: string;
    reelId?: string;
    seekSeconds?: number | null;
  } | null>(null);

  // Open Settings account-deletion panel if user visits /delete-account
  useEffect(() => {
    const cleanPath = window.location.pathname.replace(/\/+$/, '');
    if (cleanPath === '/delete-account') {
      setSettingsInitialTab('privacy');
      setIsSettingsOpen(true);
    }
  }, []);

  // Register Android hardware Back button & deep link bridge handlers
  useEffect(() => {
    const win = window as Window & {
      __vioHandleAndroidBack?: () => boolean;
      __vioHandleDeepLink?: (rawUrl: string) => void;
      __vioPendingDeepLink?: string | null;
    };

    win.__vioHandleAndroidBack = () => {
      if (isSettingsOpen) {
        setIsSettingsOpen(false);
        return true;
      }
      if (isShortcutsOpen) {
        setIsShortcutsOpen(false);
        return true;
      }
      if (isInfoOpen) {
        setIsInfoOpen(false);
        return true;
      }
      if (isFiltersOpen) {
        setIsFiltersOpen(false);
        return true;
      }
      if (isProfileOpen) {
        setIsProfileOpen(false);
        return true;
      }
      if (isAuthOpen) {
        setIsAuthOpen(false);
        return true;
      }
      if (isCreateOpen) {
        setIsCreateOpen(false);
        return true;
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        return true;
      }
      if (currentPage !== 'home') {
        setCurrentPage('home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return true;
      }
      return false;
    };

    win.__vioHandleDeepLink = (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl, window.location.origin);
        if (parsed.pathname.replace(/\/+$/, '') === '/delete-account') {
          setSettingsInitialTab('privacy');
          setIsSettingsOpen(true);
          return;
        }
        const vParam = parsed.searchParams.get('v') || undefined;
        const reelParam = parsed.searchParams.get('reel') || undefined;
        const tParam = parsed.searchParams.get('t');
        const parsedTime = tParam ? parseInt(tParam, 10) : NaN;
        if (vParam || reelParam) {
          setPendingDeepLink({
            videoId: vParam,
            reelId: reelParam,
            seekSeconds: Number.isFinite(parsedTime) && parsedTime > 0 ? parsedTime : null,
          });
        }
      } catch {
        // ignore malformed external URL
      }
    };

    if (win.__vioPendingDeepLink) {
      const queuedUrl = win.__vioPendingDeepLink;
      win.__vioPendingDeepLink = null;
      win.__vioHandleDeepLink(queuedUrl);
    }

    return () => {
      delete win.__vioHandleAndroidBack;
      delete win.__vioHandleDeepLink;
    };
  }, [
    isSettingsOpen,
    isShortcutsOpen,
    isInfoOpen,
    isFiltersOpen,
    isProfileOpen,
    isAuthOpen,
    isCreateOpen,
    mobileMenuOpen,
    currentPage,
  ]);

  // Resolve shared deep links (?v=id&t=sec or ?reel=id)
  useEffect(() => {
    if (pendingDeepLink) {
      if (pendingDeepLink.reelId) {
        const matchedReel = reels.find((r) => r.id === pendingDeepLink.reelId);
        if (matchedReel) {
          setInitialReelId(matchedReel.id);
          setCurrentPage('reels');
          setPendingDeepLink(null);
          return;
        }
      }
      if (pendingDeepLink.videoId) {
        const matchedVideo = videos.find((v) => v.id === pendingDeepLink.videoId);
        if (matchedVideo) {
          setActiveVideoId(matchedVideo.id);
          setInitialSeekTime(pendingDeepLink.seekSeconds ?? null);
          setCurrentPage('watch');
          setPendingDeepLink(null);
          return;
        }
      }
    }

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
  }, [videos, reels, pendingDeepLink]);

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
    let active = true;
    testFirestoreConnection().catch(() => {});

    const loadingFallbackTimer = window.setTimeout(() => {
      if (active) {
        setIsLoadingVideos(false);
      }
    }, 8000);

    // Live real-time sync for videos collection (honors empty Firestore results)
    const unsubVideos = subscribeVideos(
      (firestoreVideos) => {
        window.clearTimeout(loadingFallbackTimer);
        if (!active) return;
        setVideos(
          Array.isArray(firestoreVideos)
            ? firestoreVideos.map((v) => ({
                ...v,
                url: sanitizePlayableVideoUrl(v.url, v.id, 'video', true),
              }))
            : []
        );
        setIsLoadingVideos(false);
      },
      undefined,
      50,
      () => {
        window.clearTimeout(loadingFallbackTimer);
        if (active) {
          setIsLoadingVideos(false);
        }
      }
    );

    // Live real-time sync for reels collection (honors empty Firestore results)
    const unsubReels = subscribeReels((firestoreReels) => {
      const list = Array.isArray(firestoreReels) ? firestoreReels : [];
      let stateMap: Record<string, { userLiked?: boolean; userSaved?: boolean }> = {};
      try {
        const savedStates = localStorage.getItem('vio_streaming_reel_states');
        if (savedStates) stateMap = JSON.parse(savedStates);
      } catch {
        // ignore
      }
      setReels(
        list.map((r) => {
          const st = stateMap[r.id];
          return st
            ? { ...r, userLiked: !!st.userLiked, userSaved: !!st.userSaved }
            : r;
        })
      );
    });

    // Live real-time sync for channels collection (preserving per-viewer subscription/follow/bell state)
    const unsubChannels = subscribeChannels((firestoreChannels) => {
      if (!firestoreChannels) return;
      if (Object.keys(firestoreChannels).length === 0) {
        setChannels((prev) => {
          const ownId = auth.currentUser?.uid ? `channel-${auth.currentUser.uid}` : '';
          return ownId && prev[ownId] ? { [ownId]: prev[ownId] } : {};
        });
        return;
      }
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
              DEFAULT_AVATAR_URL,
            banner:
              fsCh.banner ||
              existing?.banner ||
              DEFAULT_BANNER_URL,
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
      active = false;
      window.clearTimeout(loadingFallbackTimer);
      unsubVideos();
      unsubReels();
      unsubChannels();
    };
  }, []);

  // Firestore User Subscriptions, Likes/Dislikes, Playlists, and Notifications
  useEffect(() => {
    if (currentUser?.uid && auth.currentUser && auth.currentUser.uid === currentUser.uid) {
      seenNotificationIdsRef.current.clear();
      notifInitializedRef.current = false;
      const unsubNotifs = subscribeNotifications(currentUser.uid, (userNotifs) => {
        const list = Array.isArray(userNotifs) ? userNotifs : [];
        setNotifications(list);
        if (!notifInitializedRef.current) {
          for (const n of list) {
            if (n.id) seenNotificationIdsRef.current.add(n.id);
          }
          notifInitializedRef.current = true;
          return;
        }
        for (const n of list) {
          if (!n.id || seenNotificationIdsRef.current.has(n.id)) continue;
          seenNotificationIdsRef.current.add(n.id);
          if (n.read) continue;
          if (n.type === 'subscription') {
            playVioSound('new-subscriber');
          } else if (n.type === 'upload') {
            playVioSound('new-video');
          } else if (n.type === 'reply') {
            playVioSound('new-message');
          }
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

      fetchUserSubscriptionPrefs(currentUser.uid)
        .then((subPrefs) => {
          if (subPrefs && subPrefs.size > 0) {
            setChannels((prev) => {
              const next = { ...prev };
              for (const chId in next) {
                const bell = subPrefs.get(chId);
                if (bell) {
                  next[chId] = {
                    ...next[chId],
                    isSubscribed: true,
                    notificationBell: bell,
                  };
                }
              }
              return next;
            });
          }
        })
        .catch(() => {});

      fetchUserFollowing(currentUser.uid)
        .then((followingSet) => {
          if (followingSet && followingSet.size > 0) {
            setChannels((prev) => {
              const next = { ...prev };
              for (const chId in next) {
                if (followingSet.has(chId)) {
                  next[chId] = { ...next[chId], isFollowing: true };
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

      fetchUserWatchLater(currentUser.uid)
        .then((cloudWatchLater) => {
          if (cloudWatchLater.length > 0) {
            setWatchLaterIds((prev) => Array.from(new Set([...cloudWatchLater, ...prev])));
          }
        })
        .catch(() => {});

      fetchUserSavedReels(currentUser.uid)
        .then((savedReels) => {
          if (savedReels.size > 0) {
            setReels((prev) =>
              prev.map((r) => (savedReels.has(r.id) ? { ...r, userSaved: true } : r))
            );
          }
        })
        .catch(() => {});

      fetchUserBookmarks(currentUser.uid)
        .then((cloudBookmarks) => {
          if (cloudBookmarks.length > 0) {
            setBookmarks((prev) => {
              const byId = new Map<string, Bookmark>();
              cloudBookmarks.forEach((b) => byId.set(b.id, b));
              prev.forEach((b) => {
                if (!byId.has(b.id)) byId.set(b.id, b);
              });
              return Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
            });
          }
        })
        .catch(() => {});

      fetchUserBlockedChannels(currentUser.uid)
        .then((blocked) => {
          if (Array.isArray(blocked)) {
            setBlockedChannelIds(blocked);
          }
        })
        .catch(() => {});

      fetchWatchHistory(currentUser.uid)
        .then((cloudHistory) => {
          if (!Array.isArray(cloudHistory) || cloudHistory.length === 0) return;
          setHistory((prev) => {
            const mergedMap = new Map<string, HistoryItem>();
            for (const item of prev) {
              mergedMap.set(item.videoId, item);
            }
            for (const docItem of cloudHistory) {
              if (!docItem?.videoId) continue;
              const cloudEntry: HistoryItem = {
                videoId: String(docItem.videoId),
                watchedAt: typeof docItem.watchedAt === 'number' ? docItem.watchedAt : Date.now(),
                progressSeconds: typeof docItem.progressSeconds === 'number' ? docItem.progressSeconds : 0,
              };
              const existing = mergedMap.get(cloudEntry.videoId);
              if (!existing || cloudEntry.watchedAt >= existing.watchedAt) {
                mergedMap.set(cloudEntry.videoId, cloudEntry);
              }
            }
            return Array.from(mergedMap.values())
              .sort((a, b) => b.watchedAt - a.watchedAt)
              .slice(0, 100);
          });
        })
        .catch(() => {});

      return () => {
        unsubNotifs();
        unsubPlaylists();
      };
    } else {
      setBlockedChannelIds([]);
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
    localStorage.setItem('vio_streaming_blocked_channels', JSON.stringify(blockedChannelIds));
  }, [blockedChannelIds]);

  useEffect(() => {
    const stateMap: Record<string, { userLiked: boolean; userSaved: boolean }> = {};
    reels.forEach((r) => {
      if (r.userLiked || r.userSaved) {
        stateMap[r.id] = {
          userLiked: !!r.userLiked,
          userSaved: !!r.userSaved,
        };
      }
    });
    localStorage.setItem('vio_streaming_reel_states', JSON.stringify(stateMap));
  }, [reels]);

  const likedReactionSetRef = useRef<Set<string>>(new Set());
  const dislikedReactionSetRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    likedReactionSetRef.current = new Set(likedVideoIds);
  }, [likedVideoIds]);

  useEffect(() => {
    dislikedReactionSetRef.current = new Set(dislikedVideoIds);
  }, [dislikedVideoIds]);

  // Live Firestore Comments & Replies Subscription when watching a video
  useEffect(() => {
    if (currentPage !== 'watch' || !activeVideoId) return;
    let active = true;
    const unsubComments = subscribeComments(activeVideoId, (fsComments) => {
      if (!active || !fsComments || fsComments.length === 0) return;
      setCommentsMap((prev) => {
        const existing = prev[activeVideoId] || [];
        const existingById = new Map(existing.map((c) => [c.id, c]));
        const fsIds = new Set(fsComments.map((c) => c.id));
        const mergedFs = fsComments.map((c) => {
          const prevMatch = existingById.get(c.id);
          return {
            ...c,
            replies: prevMatch?.replies || [],
            userLiked: prevMatch?.userLiked ?? likedReactionSetRef.current.has(c.id),
            userDisliked: prevMatch?.userDisliked ?? dislikedReactionSetRef.current.has(c.id),
          };
        });
        const localOnly = existing.filter((c) => !fsIds.has(c.id));
        return {
          ...prev,
          [activeVideoId]: [...mergedFs, ...localOnly],
        };
      });

      fetchRepliesForComments(fsComments.map((c) => c.id))
        .then((repliesByComment) => {
          if (!active) return;
          setCommentsMap((prev) => {
            const list = prev[activeVideoId] || [];
            return {
              ...prev,
              [activeVideoId]: list.map((c) => {
                const fetchedReplies = repliesByComment[c.id];
                if (!fetchedReplies || fetchedReplies.length === 0) return c;
                const existingIds = new Set(fetchedReplies.map((r) => r.id));
                const localReplies = (c.replies || []).filter((r) => !existingIds.has(r.id));
                return {
                  ...c,
                  replies: [...fetchedReplies, ...localReplies],
                };
              }),
            };
          });
        })
        .catch(() => {});
    });
    return () => {
      active = false;
      unsubComments();
    };
  }, [currentPage, activeVideoId]);

  // Live Firestore Comments Subscription when viewing a Reel
  useEffect(() => {
    if (currentPage !== 'reels' || !activeReelIdForComments) return;
    const unsubReelComments = subscribeComments(activeReelIdForComments, (fsComments) => {
      if (!fsComments || fsComments.length === 0) return;
      setReelComments((prev) => {
        const existing = prev[activeReelIdForComments] || [];
        const existingById = new Map(existing.map((c) => [c.id, c]));
        const fsIds = new Set(fsComments.map((c) => c.id));
        const mappedFs: ReelComment[] = fsComments.map((c) => ({
          id: c.id,
          reelId: activeReelIdForComments,
          authorName: c.authorName,
          authorHandle: c.authorHandle,
          authorAvatar: c.authorAvatar,
          content: c.content,
          timestamp: c.timestamp,
          likes: c.likes,
          userLiked: existingById.get(c.id)?.userLiked ?? likedReactionSetRef.current.has(c.id),
        }));
        const localOnly = existing.filter((c) => !fsIds.has(c.id));
        return {
          ...prev,
          [activeReelIdForComments]: [...mappedFs, ...localOnly],
        };
      });
    });
    return () => unsubReelComments();
  }, [currentPage, activeReelIdForComments]);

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

  const handleToggleBlockChannel = (channelId: string) => {
    if (!channelId || !tryAcquireActionLock(`block:${channelId}`, 350)) return;
    setBlockedChannelIds((prev) => {
      const exists = prev.includes(channelId);
      const next = exists ? prev.filter((id) => id !== channelId) : [channelId, ...prev];
      if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
        updateUserBlockedChannels(currentUser.uid, next).catch(() => {});
      }
      return next;
    });
  };

  const handleDeleteOwnAccount = async () => {
    if (!auth.currentUser) {
      throw new Error('Please sign in again before deleting your account.');
    }
    const res = await deleteOwnAccountFromServer();
    if (res.requiresClientAuthDelete && auth.currentUser) {
      await deleteUser(auth.currentUser);
    }
    setBlockedChannelIds([]);
    setNotifications([]);
    setPlaylists([]);
    localStorage.removeItem('vio_streaming_blocked_channels');
    await signOutUser().catch(() => {});
    setCurrentPage('home');
  };

  const handleToggleSubscribe = (channelId: string) => {
    if (!tryAcquireActionLock(`sub:${channelId}`, 350)) return;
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

  const handleToggleFollow = (channelId: string) => {
    if (!tryAcquireActionLock(`follow:${channelId}`, 350)) return;
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleFollow(currentUser.uid, channelId).catch(() => {});
    }
    setChannels((prev) => {
      const current = prev[channelId];
      if (!current) return prev;
      const nextFollow = !(current.isFollowing ?? false);
      const currCount = current.followersCount ?? 0;
      return {
        ...prev,
        [channelId]: {
          ...current,
          isFollowing: nextFollow,
          followersCount: nextFollow ? currCount + 1 : Math.max(0, currCount - 1),
        },
      };
    });
  };

  const handleUpdateNotificationBell = (channelId: string, bell: 'all' | 'personalized' | 'none') => {
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      updateSubscriptionNotificationBell(currentUser.uid, channelId, bell).catch(() => {});
    }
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
    if (!tryAcquireActionLock(`like:video:${videoId}`, 350)) return;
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
    if (!tryAcquireActionLock(`dislike:video:${videoId}`, 350)) return;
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
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleWatchLaterDoc(currentUser.uid, videoId).catch(() => {});
    }
    setWatchLaterIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [videoId, ...prev]
    );
  };

  const handleAddComment = (videoId: string, content: string) => {
    if (!currentUser?.uid || auth.currentUser?.uid !== currentUser.uid) {
      setIsAuthOpen(true);
      return;
    }
    const authorName = userProfile?.displayName || currentUser.displayName || 'User';
    const authorHandle = userProfile?.handle || '';
    const authorAvatar =
      userProfile?.photoURL ||
      currentUser.photoURL ||
      DEFAULT_AVATAR_URL;

    const commentId = `c-${Date.now()}`;
    const newComment: Comment = {
      id: commentId,
      videoId,
      userId: currentUser.uid,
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
    if (!tryAcquireActionLock(`like:comment:${commentId}`, 300)) return;
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleCommentReactionDoc(currentUser.uid, commentId, 'like').catch(() => {});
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
    if (!tryAcquireActionLock(`dislike:comment:${commentId}`, 300)) return;
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleCommentReactionDoc(currentUser.uid, commentId, 'dislike').catch(() => {});
    }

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
    if (!currentUser?.uid || auth.currentUser?.uid !== currentUser.uid) {
      setIsAuthOpen(true);
      return;
    }
    const authorName = userProfile?.displayName || currentUser.displayName || 'User';
    const authorHandle = userProfile?.handle || '';
    const authorAvatar =
      userProfile?.photoURL ||
      currentUser.photoURL ||
      DEFAULT_AVATAR_URL;
    const replyId = `rep-${Date.now()}`;

    addCommentReplyDoc({
      commentId,
      content,
      authorName,
      authorHandle,
      authorAvatar,
      replyId,
    }).catch(() => {});

    setCommentsMap((prev) => {
      const updated = { ...prev };
      for (const vid in updated) {
        updated[vid] = updated[vid].map((c) => {
          if (c.id === commentId) {
            const newReply = {
              id: replyId,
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
      setActiveVideoId(remaining[0]?.id || '');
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
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      addBookmarkDoc(currentUser.uid, newBookmark).catch(() => {});
    }
  };

  const handleDeleteBookmark = (bookmarkId: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      deleteBookmarkDoc(bookmarkId).catch(() => {});
    }
  };

  const handleUpdateBookmarkLabel = (bookmarkId: string, label: string) => {
    setBookmarks((prev) =>
      prev.map((b) => (b.id === bookmarkId ? { ...b, label } : b))
    );
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      updateBookmarkDoc(currentUser.uid, bookmarkId, label).catch(() => {});
    }
  };

  const handleClearAllBookmarks = () => {
    setBookmarks((prev) => prev.filter((b) => b.videoId !== activeVideoId));
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid && activeVideoId) {
      clearVideoBookmarksDocs(currentUser.uid, activeVideoId).catch(() => {});
    }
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

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      setSidebarCollapsed((prev) => !prev);
    } else {
      setMobileMenuOpen((prev) => !prev);
    }
  };

  // Active Video & Channel Resolution (nullable when Firestore has no videos yet)
  const activeVideo: VideoItem | null =
    videos.find((v) => v.id === activeVideoId) || videos[0] || null;
  const activeChannel: Channel | null = activeVideo
    ? channels[activeVideo.channelId] || {
        id: activeVideo.channelId,
        name: activeVideo.author || 'Creator',
        handle: activeVideo.author
          ? `@${activeVideo.author.toLowerCase().replace(/[^a-z0-9]/g, '')}`
          : '',
        avatar: '',
        banner: '',
        verified: false,
        subscribersCount: 0,
        isSubscribed: false,
        notificationBell: 'none',
        bio: '',
        joinedDate: '',
        videoCount: videos.filter((v) => v.channelId === activeVideo.channelId).length,
      }
    : null;
  const rawViewingChannel: Channel | null =
    (activeChannelId ? channels[activeChannelId] : undefined) || Object.values(channels)[0] || null;
  const viewingChannel: Channel | null =
    rawViewingChannel &&
    (!rawViewingChannel.suspended || rawViewingChannel.id === `channel-${currentUser?.uid}`)
      ? rawViewingChannel
      : null;
  const channelVideos = viewingChannel
    ? videos.filter(
        (v) =>
          v.channelId === viewingChannel.id &&
          ((v.visibility || 'public') === 'public' ||
            (v.visibility !== 'unlisted' &&
              Boolean(
                currentUser?.uid &&
                  (v.ownerId === currentUser.uid || v.uploaderId === currentUser.uid || v.userId === currentUser.uid)
              )))
      )
    : [];

  // Reel Actions
  const handleToggleLikeReel = (reelId: string) => {
    if (!tryAcquireActionLock(`like:reel:${reelId}`, 350)) return;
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
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleSavedReelDoc(currentUser.uid, reelId).catch(() => {});
    }
    setReels((prev) =>
      prev.map((r) =>
        r.id === reelId ? { ...r, userSaved: !r.userSaved } : r
      )
    );
  };

  const handleAddReelComment = (reelId: string, text: string) => {
    if (!currentUser?.uid || auth.currentUser?.uid !== currentUser.uid) {
      setIsAuthOpen(true);
      return;
    }
    const author = userProfile?.displayName || currentUser.displayName || 'User';
    const handle = userProfile?.handle || '';
    const avatar =
      userProfile?.photoURL ||
      currentUser.photoURL ||
      DEFAULT_AVATAR_URL;
    const commentId = `rc-${Date.now()}`;

    const newComment: ReelComment = {
      id: commentId,
      reelId,
      authorName: author,
      authorHandle: handle,
      authorAvatar: avatar,
      content: text,
      timestamp: 'Just now',
      likes: 0,
      userLiked: false,
    };

    addCommentDoc(reelId, text, author, avatar, commentId, handle, 'reel').catch(() => {});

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
    if (currentUser?.uid && auth.currentUser?.uid === currentUser.uid) {
      toggleCommentReactionDoc(currentUser.uid, commentId, 'like').catch(() => {});
    }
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

  const blockedChannelsSet = new Set(blockedChannelIds);
  const suspendedChannelsSet = new Set(
    Object.values(channels)
      .filter((ch) => Boolean(ch.suspended))
      .map((ch) => ch.id)
  );

  const isWithinPublicVideoLimit = (v: VideoItem): boolean =>
    validateVideoDuration(v.duration, 'video').valid;
  const isWithinPublicReelLimit = (r: ReelItem): boolean =>
    r.duration === undefined ? true : validateVideoDuration(r.duration, 'reel').valid;

  // Filtered Videos for Homepage / Trending (includes title, description, category names, tags, and channel names)
  const filteredVideos = videos.filter((v) => {
    if (blockedChannelsSet.has(v.channelId) || suspendedChannelsSet.has(v.channelId)) return false;
    if (!isWithinPublicVideoLimit(v)) return false;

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
      !blockedChannelsSet.has(r.channelId) &&
      !suspendedChannelsSet.has(r.channelId) &&
      isWithinPublicReelLimit(r) &&
      ((r.visibility || 'public') === 'public' ||
        (r.visibility !== 'unlisted' &&
          Boolean(currentUser?.uid && (r.ownerId === currentUser.uid || r.uploaderId === currentUser.uid))))
  );

  const trendingVideos = videos.filter(
    (v) =>
      !blockedChannelsSet.has(v.channelId) &&
      !suspendedChannelsSet.has(v.channelId) &&
      isWithinPublicVideoLimit(v) &&
      v.isTrending &&
      (v.visibility || 'public') === 'public' &&
      (!restrictedModePref || !v.ageRestricted)
  );

  // Creator studio channel (current user's real channel or safe empty fallback)
  const creatorChannelId = userProfile ? `channel-${userProfile.uid}` : '';
  const creatorChannel: Channel =
    (creatorChannelId ? channels[creatorChannelId] : undefined) || {
      id: creatorChannelId,
      name: userProfile?.displayName || currentUser?.displayName || 'Your Channel',
      handle: userProfile?.handle || '',
      avatar: userProfile?.photoURL || currentUser?.photoURL || '',
      banner: userProfile?.bannerURL || '',
      verified: false,
      subscribersCount: userProfile?.subscribersCount ?? 0,
      isSubscribed: false,
      notificationBell: 'none',
      bio: userProfile?.bio || '',
      joinedDate: '',
      videoCount: 0,
    };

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
        onOpenSettings={() => {
          setSettingsInitialTab('account');
          setIsSettingsOpen(true);
        }}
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
        onOpenWorkspace={(tab) => {
          setCurrentPage(tab);
          setMobileMenuOpen(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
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
          onOpenSettings={() => {
            setSettingsInitialTab('account');
            setIsSettingsOpen(true);
          }}
          unreadDmCount={unreadDmCount}
        />

        {/* Content View Switcher (Reels sits flush above MobileBottomNav; other pages include safe bottom padding) */}
        <div
          className={
            currentPage === 'reels'
              ? 'flex-1 min-w-0 h-[calc(100dvh-3.5rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-3.5rem)] overflow-hidden'
              : currentPage === 'home'
              ? 'flex-1 min-w-0 pb-[calc(4.5rem+var(--vio-ad-banner-height,0px)+env(safe-area-inset-bottom))] md:pb-[var(--vio-ad-banner-height,0px)]'
              : 'flex-1 min-w-0 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0'
          }
        >
          {/* WATCH VIEW */}
          {currentPage === 'watch' && !activeVideo && (
            <EmptyState
              icon={Film}
              title={t('home.noVideosYet', 'No video selected')}
              description={t('home.tryAnother', 'This video may have been removed or is unavailable.')}
              actionLabel={t('nav.home', 'Home')}
              onAction={() => setCurrentPage('home')}
            />
          )}
          {currentPage === 'watch' && activeVideo && activeChannel && (
            <WatchView
              video={activeVideo}
              channel={activeChannel}
              recommendedVideos={videos.filter(
                (v) => v.id !== activeVideo.id && !blockedChannelsSet.has(v.channelId)
              )}
              channels={channels}
              comments={commentsMap[activeVideo.id] || []}
              onPlayVideo={handlePlayVideo}
              onSelectChannel={handleSelectChannel}
              onToggleSubscribe={handleToggleSubscribe}
              onUpdateNotificationBell={handleUpdateNotificationBell}
              onShareVideoToDm={handleShareVideoToDm}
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
                currentUser?.uid &&
                  (activeVideo.ownerId === currentUser.uid ||
                    activeVideo.uploaderId === currentUser.uid ||
                    activeVideo.channelId === `channel-${currentUser.uid}`)
              )}
              onAddReply={handleAddReply}
              userAvatar={userProfile?.photoURL || currentUser?.photoURL || undefined}
              currentUserId={currentUser?.uid}
              currentUserHandle={userProfile?.handle || ''}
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

          {/* HOME VIEW (YouTube-style feed: Sticky Category Chips -> Top Video Row -> Reels Shelf -> Video Grid) */}
          {currentPage === 'home' && (() => {
            const getWatchProgress = (video: VideoItem) => {
              const entry = history.find((h) => h.videoId === video.id);
              if (!entry || !video.duration) return 0;
              return Math.min(1, Math.max(0, entry.progressSeconds / video.duration));
            };

            const showReelsShelf =
              !activeSearchTerm &&
              visibleReels.length > 0 &&
              (selectedCategory === 'All' || selectedCategory === 'Recently Uploaded');

            const topVideos = showReelsShelf ? filteredVideos.slice(0, 4) : filteredVideos;
            const remainingVideos = showReelsShelf ? filteredVideos.slice(4) : [];
            const mobileDeferredTopVideos = showReelsShelf ? filteredVideos.slice(1, 4) : [];

            return (
              <HomeSwipeShell
                activePane={homeSwipePane}
                onPaneChange={setHomeSwipePane}
                leftPane={
                  <StoryCameraPane
                    isActive={homeSwipePane === 'camera'}
                    isSignedIn={Boolean(currentUser?.uid)}
                    onBackToHome={() => setHomeSwipePane('home')}
                    onOpenAuth={() => setIsAuthOpen(true)}
                    onCaptureFile={(capturedFile) => {
                      setPendingStoryFile(capturedFile);
                      setHomeSwipePane('home');
                      setIsStoryCreatorOpen(true);
                    }}
                  />
                }
                rightPane={
                  <div className="flex h-full flex-col bg-[var(--bg)]">
                    <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--surface)] shrink-0">
                      <button
                        type="button"
                        data-no-swipe="true"
                        onClick={() => setHomeSwipePane('home')}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        <span>Home</span>
                      </button>
                      <span className="text-xs font-bold text-[var(--ink)]">Messages</span>
                      <span className="w-14" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-h-0 overflow-y-auto">
                      <DirectMessagesView
                        currentUser={dmCurrentParticipant}
                        conversations={dmConversations}
                        loadingConversations={dmLoadingConvs}
                        conversationsError={dmConvsError}
                        blockedUserIds={dmBlockedUserIds}
                        myPresence={dmMyPresence}
                        videos={videos}
                        reels={visibleReels}
                        channels={channels}
                        initialConversationId={dmInitialConvId}
                        onClearInitialConversation={() => setDmInitialConvId(null)}
                        onOpenAuth={() => setIsAuthOpen(true)}
                        onOpenChannel={(channelId) => handleSelectChannel(channelId)}
                        onPlayVideo={(videoId) => {
                          const target = videos.find((v) => v.id === videoId);
                          if (target) handlePlayVideo(target);
                        }}
                        onPlayReel={(reelId) => {
                          setInitialReelId(reelId);
                          setCurrentPage('reels');
                        }}
                        onStartCall={callManager.startCall}
                      />
                    </div>
                  </div>
                }
                centerPane={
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

                <div className="px-0 sm:px-6 pt-2 sm:pt-4 pb-6 space-y-5 sm:space-y-8 max-w-[1680px] mx-auto">
                  {/* 24-Hour Instagram & Snapchat Style Stories Bar */}
                  {!activeSearchTerm && (
                    <StoriesBar
                      currentUser={
                        currentUser?.uid
                          ? {
                              uid: currentUser.uid,
                              displayName: userProfile?.displayName || currentUser.displayName || 'Your Story',
                              photoURL: userProfile?.photoURL || currentUser.photoURL || undefined,
                            }
                          : null
                      }
                      ownGroup={ownStoryGroup}
                      groups={otherStoryGroups}
                      onAddStory={() => {
                        if (!currentUser?.uid) {
                          setIsAuthOpen(true);
                          return;
                        }
                        setIsStoryCreatorOpen(true);
                      }}
                      onOpenGroup={handleOpenStoryGroup}
                      onOpenPrivacy={() => {
                        if (!currentUser?.uid) {
                          setIsAuthOpen(true);
                          return;
                        }
                        setIsStoryPrivacyOpen(true);
                      }}
                    />
                  )}

                  {activeSearchTerm && (
                    <div className="flex items-center justify-between px-3 sm:px-0 pb-3 border-b border-[var(--border-subtle)]">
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

                  {isLoadingVideos && videos.length === 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-0 sm:gap-x-5 gap-y-5 sm:gap-y-8 px-4 sm:px-0 py-4">
                      {Array.from({ length: 8 }).map((_, idx) => (
                        <div key={idx} className="animate-pulse space-y-2.5">
                          <div className="aspect-video w-full rounded-none sm:rounded-xl bg-[var(--ink-faint)]/60" />
                          <div className="flex gap-3 px-2 sm:px-0">
                            <div className="h-9 w-9 shrink-0 rounded-full bg-[var(--ink-faint)]/60" />
                            <div className="flex-1 space-y-2 py-0.5">
                              <div className="h-3.5 w-5/6 rounded bg-[var(--ink-faint)]/60" />
                              <div className="h-3 w-1/2 rounded bg-[var(--ink-faint)]/40" />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : filteredVideos.length === 0 ? (
                    <EmptyState
                      icon={Film}
                      title={
                        videos.length === 0
                          ? t('home.noVideosYet', 'No videos uploaded yet')
                          : t('home.noMatchingVideos', 'No matching videos found')
                      }
                      description={
                        videos.length === 0
                          ? t('home.uploadFirstVideo', 'Upload your first video or Reel to get started.')
                          : t('home.tryAnother', 'Try another search query or category.')
                      }
                      actionLabel={
                        videos.length === 0
                          ? currentUser
                            ? t('nav.upload', 'Upload')
                            : t('auth.signIn', 'Sign in')
                          : activeSearchTerm
                          ? t('home.clearSearch', 'Clear search')
                          : undefined
                      }
                      onAction={
                        videos.length === 0
                          ? () => {
                              if (!currentUser) {
                                setIsAuthOpen(true);
                              } else {
                                setCreateTarget('video');
                                setIsCreateOpen(true);
                              }
                            }
                          : activeSearchTerm
                          ? () => {
                              setActiveSearchTerm('');
                              setSearchQuery('');
                            }
                          : undefined
                      }
                    />
                  ) : (
                    <>
                      {/* YouTube-style Top Video Feed (1 full card above Reels on mobile, 4-col grid on desktop) */}
                      {topVideos.length > 0 && (
                        <section>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-0 sm:gap-x-5 gap-y-5 sm:gap-y-8">
                            {topVideos.map((video, index) => (
                              <div
                                key={video.id}
                                className={showReelsShelf && index > 0 ? 'hidden sm:block' : ''}
                              >
                                <VideoCard
                                  video={video}
                                  edgeToEdgeMobile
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

                      {/* YouTube-style Reels Horizontal Shelf (poster cards with crisp overlaid titles) */}
                      {showReelsShelf && (
                        <section className="pt-4 sm:pt-5 pb-1 border-t border-[var(--border-subtle)]">
                          <div className="flex items-center justify-between mb-3 px-3 sm:px-0">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-sm">
                                <Clapperboard className="h-4 w-4" />
                              </div>
                              <h2 className="text-[16px] sm:text-[18px] font-bold tracking-tight text-[var(--ink)]">
                                {t('home.shortsAndReels', 'Reels')}
                              </h2>
                            </div>
                            <button
                              onClick={() => {
                                setInitialReelId(undefined);
                                setCurrentPage('reels');
                              }}
                              className="rounded-full px-3 py-1 text-xs sm:text-[13px] font-semibold text-[var(--link)] hover:bg-[#155EEF]/10 dark:hover:bg-[#00CFE8]/12 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {t('home.viewAll', 'View all')}
                            </button>
                          </div>

                          <div className="flex overflow-x-auto snap-x snap-mandatory gap-2.5 sm:gap-4 pb-1 px-3 sm:px-0 no-scrollbar sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                            {visibleReels.slice(0, 6).map((reel) => (
                              <button
                                key={reel.id}
                                onClick={() => {
                                  setInitialReelId(reel.id);
                                  setCurrentPage('reels');
                                }}
                                className="group text-left flex flex-col focus:outline-none w-[44vw] max-w-[184px] shrink-0 snap-start sm:w-auto sm:max-w-none cursor-pointer"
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
                                  <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#080D1C]/95 via-[#080D1C]/50 to-transparent pointer-events-none" />
                                  <div className="absolute top-2.5 right-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#080D1C]/55 backdrop-blur-sm text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                    <Play className="h-3.5 w-3.5 fill-white ml-0.5" />
                                  </div>
                                  <div className="absolute bottom-2.5 inset-x-2.5 text-white space-y-0.5">
                                    <h3 className="text-[12.5px] sm:text-[13px] font-semibold leading-[1.28] line-clamp-2 drop-shadow-sm">
                                      {reel.title}
                                    </h3>
                                    <span className="block text-[11px] font-medium text-white/80 tabular-nums drop-shadow-xs">
                                      {formatViewsLocalized(reel.views)}
                                    </span>
                                  </div>
                                </div>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Remaining YouTube-style Videos Grid */}
                      {(mobileDeferredTopVideos.length > 0 || remainingVideos.length > 0) && (
                        <section className="pt-4 sm:pt-5 border-t border-[var(--border-subtle)]">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-0 sm:gap-x-5 gap-y-5 sm:gap-y-8">
                            {mobileDeferredTopVideos.map((video) => (
                              <div key={`m-${video.id}`} className="sm:hidden">
                                <VideoCard
                                  video={video}
                                  edgeToEdgeMobile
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
                                edgeToEdgeMobile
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
                }
              />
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
              onToggleFollow={handleToggleFollow}
              onSelectChannel={handleSelectChannel}
              onAddComment={handleAddReelComment}
              onLikeComment={handleLikeReelComment}
              onToggleLikeReel={handleToggleLikeReel}
              onToggleSaveReel={handleToggleSaveReel}
              onReelView={handleReelView}
              onActiveReelChange={setActiveReelIdForComments}
              onNavigateHome={() => setCurrentPage('home')}
              onOpenUpload={() => {
                setCreateTarget('reel');
                setIsCreateOpen(true);
              }}
              initialReelId={initialReelId}
              onShareReelToDm={handleShareReelToDm}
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

          {/* GOOGLE WORKSPACE VIEW (GMAIL + GOOGLE DRIVE + GOOGLE MEET) */}
          {(currentPage === 'gmail' || currentPage === 'drive' || currentPage === 'meet') && (
            <WorkspaceHubView
              initialTab={currentPage}
              onTabChange={(tab) => setCurrentPage(tab)}
            />
          )}

          {/* INSTAGRAM-STYLE DIRECT MESSAGES VIEW */}
          {currentPage === 'messages' && (
            <DirectMessagesView
              currentUser={dmCurrentParticipant}
              conversations={dmConversations}
              loadingConversations={dmLoadingConvs}
              conversationsError={dmConvsError}
              blockedUserIds={dmBlockedUserIds}
              myPresence={dmMyPresence}
              videos={videos}
              reels={visibleReels}
              channels={channels}
              initialConversationId={dmInitialConvId}
              onClearInitialConversation={() => setDmInitialConvId(null)}
              onOpenAuth={() => setIsAuthOpen(true)}
              onOpenChannel={(channelId) => handleSelectChannel(channelId)}
              onPlayVideo={(videoId) => {
                const target = videos.find((v) => v.id === videoId);
                if (target) handlePlayVideo(target);
              }}
              onPlayReel={(reelId) => {
                setInitialReelId(reelId);
                setCurrentPage('reels');
              }}
              onStartCall={callManager.startCall}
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

              {trendingVideos.length === 0 ? (
                <EmptyState
                  icon={Flame}
                  title={t('empty.noTrendingTitle', 'No trending videos yet')}
                  description={t(
                    'empty.noTrendingDesc',
                    'Popular streams and trending uploads will appear here as viewers watch.'
                  )}
                />
              ) : (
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
              )}
            </div>
          )}

          {/* SUBSCRIPTIONS VIEW */}
          {currentPage === 'subscriptions' && (
            <SubscriptionsView
              subscribedChannels={Object.values(channels).filter((c) => c.isSubscribed && !blockedChannelsSet.has(c.id))}
              allChannels={Object.values(channels).filter((c) => !blockedChannelsSet.has(c.id))}
              videos={videos.filter((v) => !blockedChannelsSet.has(v.channelId))}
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
          {currentPage === 'channel' && !viewingChannel && (
            <EmptyState
              icon={Tv}
              title={t('empty.noChannelTitle', 'Channel not found')}
              description={t(
                'empty.noChannelDesc',
                'This channel may have been removed or is no longer public.'
              )}
              actionLabel={t('nav.home', 'Home')}
              onAction={() => setCurrentPage('home')}
            />
          )}
          {currentPage === 'channel' && viewingChannel && (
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
              isBlocked={blockedChannelsSet.has(viewingChannel.id)}
              isOwnChannel={Boolean(
                currentUser?.uid &&
                  ((viewingChannel as Channel & { ownerId?: string }).ownerId === currentUser.uid ||
                    viewingChannel.id === `channel-${currentUser.uid}`)
              )}
              onToggleBlock={
                currentUser?.uid && viewingChannel.id !== `channel-${currentUser.uid}`
                  ? handleToggleBlockChannel
                  : undefined
              }
              onMessageChannel={
                currentUser?.uid &&
                ((viewingChannel as Channel & { ownerId?: string }).ownerId === currentUser.uid ||
                  viewingChannel.id === `channel-${currentUser.uid}`)
                  ? undefined
                  : handleMessageChannel
              }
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

      {/* Mobile 5-Tab Bottom Navigation Bar (Hidden on desktop) */}
      <MobileBottomNav
        currentPage={currentPage}
        unreadDmCount={unreadDmCount}
        userAvatar={currentUser?.photoURL || userProfile?.photoURL || null}
        userName={userProfile?.displayName || currentUser?.displayName || null}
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
        onOpenProfile={() => setIsProfileOpen(true)}
        onOpenSettings={() => {
          setSettingsInitialTab('account');
          setIsSettingsOpen(true);
        }}
        onOpenOwnChannel={
          currentUser?.uid
            ? () => handleSelectChannel(`channel-${currentUser.uid}`)
            : () => setIsAuthOpen(true)
        }
        onCreateSheetOpenChange={setMobileCreateSheetOpen}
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

      {activeVideo && (
        <VideoInfoModal
          isOpen={isInfoOpen}
          onClose={() => setIsInfoOpen(false)}
          video={activeVideo}
          aspectRatio={aspectRatio}
        />
      )}

      <ShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        initialTab={settingsInitialTab}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode(!isDarkMode)}
        onClearHistory={handleClearHistory}
        onOpenProfile={() => setIsProfileOpen(true)}
        onOpenAuth={() => setIsAuthOpen(true)}
        onPreferencesChange={refreshPreferences}
        isChannelVerified={Boolean(creatorChannel.verified)}
        blockedChannelIds={blockedChannelIds}
        channelsMap={channels}
        onUnblockChannel={handleToggleBlockChannel}
        onDeleteAccount={currentUser?.uid ? handleDeleteOwnAccount : undefined}
      />

      <ShareToDmModal
        isOpen={Boolean(shareToDmContent)}
        onClose={() => setShareToDmContent(null)}
        content={shareToDmContent}
        currentUser={dmCurrentParticipant}
        conversations={dmConversations}
        blockedUserIds={dmBlockedUserIds}
        onOpenAuth={() => setIsAuthOpen(true)}
        onShared={(convId) => {
          setDmInitialConvId(convId);
        }}
      />

      {/* Deduplicated live incoming DM notification toast */}
      {dmToast && (
        <button
          type="button"
          onClick={() => {
            const targetConv = dmToast.conversationId;
            setDmToast(null);
            setDmInitialConvId(targetConv);
            setCurrentPage('messages');
          }}
          className="fixed top-16 right-4 z-[85] max-w-xs flex items-center gap-3 rounded-2xl border border-[#155EEF]/35 bg-[#080D1C]/95 text-white px-3.5 py-2.5 shadow-2xl text-left backdrop-blur-md cursor-pointer hover:brightness-110 transition-all"
        >
          <div className="h-9 w-9 shrink-0 rounded-full overflow-hidden bg-gradient-to-br from-[#155EEF] to-[#713BFF] flex items-center justify-center text-xs font-bold">
            {dmToast.senderAvatar ? (
              <img src={dmToast.senderAvatar} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            ) : (
              dmToast.senderName.charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold truncate">{dmToast.senderName}</div>
            <div className="text-[11px] text-white/80 truncate">{dmToast.preview}</div>
          </div>
        </button>
      )}

      {/* Global WebRTC Call Overlay (incoming rings on any screen) */}
      <CallOverlay
        call={callManager.activeCall}
        remoteEffectEvent={callManager.remoteEffectEvent}
        localUserId={callManager.localUserId}
        onAccept={() => void callManager.acceptIncomingCall()}
        onReject={() => void callManager.rejectIncomingCall()}
        onEnd={() => void callManager.endActiveCall()}
        onToggleMute={callManager.toggleMute}
        onToggleVideo={callManager.toggleVideo}
        onToggleSpeaker={callManager.toggleSpeaker}
        onSwitchCamera={() => void callManager.switchCamera()}
        onToggleScreenShare={() => void callManager.toggleScreenShare()}
        onSendEffectEvent={callManager.sendEffectEvent}
        onReplaceAudioTrack={callManager.replaceAudioTrack}
        onReplaceVideoTrack={callManager.replaceVideoTrack}
        onDismiss={callManager.dismissCallOverlay}
      />

      {callManager.callNotice && !callManager.activeCall?.errorText && (
        <div
          role="status"
          className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-[130] w-[calc(100%-2rem)] max-w-sm rounded-2xl px-4 py-2.5 text-center text-xs font-semibold leading-snug shadow-2xl border backdrop-blur-md ${
            callManager.callNotice.tone === 'error'
              ? 'bg-rose-600/95 text-white border-rose-300/40'
              : 'bg-[#080D1C]/95 text-white border-[#00CFE8]/30'
          }`}
        >
          {callManager.callNotice.text}
        </div>
      )}

      {/* 24-Hour Stories Viewer, Creator & Privacy Modals */}
      <StoryViewerModal
        isOpen={storyViewerGroupIdx !== null}
        groups={allStoryGroups}
        initialGroupIndex={storyViewerGroupIdx ?? 0}
        currentUser={
          currentUser?.uid
            ? {
                uid: currentUser.uid,
                displayName: userProfile?.displayName || currentUser.displayName || 'Creator',
                handle: userProfile?.handle || '',
                photoURL: userProfile?.photoURL || currentUser.photoURL || '',
              }
            : null
        }
        onClose={() => setStoryViewerGroupIdx(null)}
        onStorySeen={(storyId) => {
          setStorySeenIds((prev) => {
            if (prev.has(storyId)) return prev;
            const next = new Set(prev);
            next.add(storyId);
            return next;
          });
        }}
        onStoryDeleted={(storyId) => {
          if (!currentUser?.uid) return;
          setStoryItemsByAuthor((prev) => ({
            ...prev,
            [currentUser.uid]: (prev[currentUser.uid] || []).filter((s) => s.id !== storyId),
          }));
        }}
        onOpenAddStory={() => {
          if (!currentUser?.uid) {
            setIsAuthOpen(true);
            return;
          }
          setIsStoryCreatorOpen(true);
        }}
        onOpenPrivacy={() => {
          if (!currentUser?.uid) {
            setIsAuthOpen(true);
            return;
          }
          setIsStoryPrivacyOpen(true);
        }}
        onOpenAuth={() => {
          setStoryViewerGroupIdx(null);
          setIsAuthOpen(true);
        }}
        onSendReplyAsDm={handleSendStoryReplyAsDm}
      />

      {currentUser?.uid && (
        <>
          <StoryCreatorModal
            isOpen={isStoryCreatorOpen}
            onClose={() => setIsStoryCreatorOpen(false)}
            currentUser={{
              uid: currentUser.uid,
              displayName: userProfile?.displayName || currentUser.displayName || 'Creator',
              handle: userProfile?.handle || '',
              photoURL: userProfile?.photoURL || currentUser.photoURL || '',
              verified: Boolean(channels[`channel-${currentUser.uid}`]?.verified),
              channelId: `channel-${currentUser.uid}`,
            }}
            privacySettings={storyPrivacy}
            onOpenPrivacy={() => setIsStoryPrivacyOpen(true)}
            onPublished={(created) => {
              setStoryItemsByAuthor((prev) => ({
                ...prev,
                [currentUser.uid]: [...(prev[currentUser.uid] || []), ...created],
              }));
            }}
            initialFile={pendingStoryFile}
            onInitialFileConsumed={() => setPendingStoryFile(null)}
          />

          <StoryPrivacyModal
            isOpen={isStoryPrivacyOpen}
            onClose={() => setIsStoryPrivacyOpen(false)}
            currentUserId={currentUser.uid}
            settings={storyPrivacy}
            channels={channels}
            onSave={async (next) => {
              const saved = await saveStoryPrivacy(currentUser.uid, next);
              setStoryPrivacy(saved);
            }}
          />
        </>
      )}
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
