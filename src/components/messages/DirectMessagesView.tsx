import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  MessageCircle,
  Search,
  SquarePen,
  Send,
  Image as ImageIcon,
  Film,
  Smile,
  Reply,
  Copy,
  Trash2,
  RotateCcw,
  Ban,
  Flag,
  BellOff,
  Bell,
  Shield,
  MoreVertical,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  X,
  Loader2,
  WifiOff,
  Sparkles,
  Play,
  AlertCircle,
  User as UserIcon,
  UserMinus,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Video,
  Camera,
  Mic,
  Plus,
  Heart,
  ChevronUp,
  ChevronDown,
  Info,
  Square,
  Clock,
} from 'lucide-react';
import {
  QueuedDmMessage,
  enqueueDmOutbox,
  isTransientNetworkError,
  loadDmMessagesCache,
  loadDmOutbox,
  queuedItemToOptimisticMessage,
  removeDmOutboxItem,
  saveDmMessagesCache,
  updateDmOutboxStatus,
} from '../../services/dmOfflineQueue';
import { CallMode, CallSessionDocument } from '../../types/calls';
import { subscribeConversationCallHistory } from '../../services/callService';
import { SmartZoomImage } from '../SmartZoomImage';
import { DmChatInfoDrawer } from './DmChatInfoDrawer';
import {
  DM_STICKER_LIST,
  DisappearingMode,
  DmChatThemeId,
  buildDmTimelineItems,
  formatCallCardMeta,
  formatDateSeparator,
  formatRecordingSeconds,
  getDmChatTheme,
  isSingleEmojiMessage,
  loadChatThemeId,
  loadDisappearingSetting,
  loadRestrictedUserIds,
  saveChatThemeId,
  saveDisappearingSetting,
  saveRestrictedUserIds,
  shouldShowDateSeparator,
} from './dmUiHelpers';
import {
  DM_EMOJI_PICKER_LIST,
  DM_MAX_TEXT_LENGTH,
  DM_QUICK_REACTIONS,
  DmConversation,
  DmDirectoryUser,
  DmMessage,
  DmMessageRequestSetting,
  DmParticipantProfile,
  DmPresenceSettings,
  DmReplyPreview,
  DmSharedContent,
} from '../../types/messages';
import {
  acceptMessageRequest,
  blockUserDm,
  createDefaultPresence,
  declineMessageRequest,
  deleteMessageForMe,
  deriveMessageDeliveryState,
  fetchMessageableUsers,
  formatPresenceLabel,
  formatRelativeMessageTime,
  getOrCreateConversation,
  getParticipantOtherThan,
  isOtherUserTyping,
  markConversationDelivered,
  markConversationRead,
  reportDmTarget,
  saveDmPresenceAndPrivacy,
  sendDmMessage,
  setTypingStatus,
  subscribeMessages,
  subscribeUserPresence,
  toggleMessageReaction,
  toggleMuteConversation,
  unblockUserDm,
  unsendDmMessage,
  uploadDmMedia,
  validateDmMediaFile,
} from '../../services/dmService';
import { Channel, ReelItem, VideoItem } from '../../types/video';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';

interface DirectMessagesViewProps {
  currentUser: DmParticipantProfile | null;
  conversations: DmConversation[];
  loadingConversations: boolean;
  conversationsError: string | null;
  blockedUserIds: Set<string>;
  myPresence: DmPresenceSettings | null;
  videos: VideoItem[];
  reels: ReelItem[];
  channels: Record<string, Channel>;
  initialConversationId?: string | null;
  onClearInitialConversation?: () => void;
  onOpenAuth: () => void;
  onOpenChannel: (channelId: string) => void;
  onPlayVideo: (videoId: string) => void;
  onPlayReel: (reelId: string) => void;
  onStartCall?: (params: {
    conversationId: string;
    callee: DmParticipantProfile;
    mode: CallMode;
  }) => void;
}

type InboxTab = 'primary' | 'requests' | 'unread';

function formatBubbleTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const DirectMessagesView: React.FC<DirectMessagesViewProps> = ({
  currentUser,
  conversations,
  loadingConversations,
  conversationsError,
  blockedUserIds,
  myPresence,
  videos,
  reels,
  channels,
  initialConversationId,
  onClearInitialConversation,
  onOpenAuth,
  onOpenChannel,
  onPlayVideo,
  onPlayReel,
  onStartCall,
}) => {
  const [inboxTab, setInboxTab] = useState<InboxTab>('primary');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<DmMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [otherPresence, setOtherPresence] = useState<DmPresenceSettings | null>(null);

  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<DmReplyPreview | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [emojiTab, setEmojiTab] = useState<'emoji' | 'stickers'>('emoji');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showSharePicker, setShowSharePicker] = useState(false);
  const [sharePickerTab, setSharePickerTab] = useState<'videos' | 'reels'>('videos');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [chatInfoOpen, setChatInfoOpen] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; kind: 'image' | 'video' } | null>(null);

  // Per-chat local visual customization & safety state
  const [chatThemeId, setChatThemeId] = useState<DmChatThemeId>('vio_classic');
  const [disappearingMode, setDisappearingMode] = useState<DisappearingMode>('off');
  const [restrictedUserIds, setRestrictedUserIds] = useState<Set<string>>(() => new Set());
  const [safetyConfirm, setSafetyConfirm] = useState<{
    action: 'restrict' | 'unrestrict' | 'block' | 'unblock';
    uid: string;
    name: string;
  } | null>(null);

  // Call history (read-only from existing calls collection)
  const [callHistory, setCallHistory] = useState<CallSessionDocument[]>([]);

  // In-chat search
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [inChatSearchIdx, setInChatSearchIdx] = useState(0);

  // Double-tap heart burst animation
  const [heartBurstMsgId, setHeartBurstMsgId] = useState<string | null>(null);

  // Voice recording preview (MediaRecorder — honest cloud upload notice)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedVoiceUrl, setRecordedVoiceUrl] = useState<string | null>(null);
  const [recordedVoiceDuration, setRecordedVoiceDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);

  // VisualViewport height for Android soft keyboard adaptation
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number | null;
    keyboardOpen: boolean;
  }>({ height: null, keyboardOpen: false });

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<DmDirectoryUser[]>([]);
  const [directorySearch, setDirectorySearch] = useState('');
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [privacyDraft, setPrivacyDraft] = useState<DmPresenceSettings | null>(null);
  const [savingPrivacy, setSavingPrivacy] = useState(false);

  const [reportTarget, setReportTarget] = useState<{ id: string; type: 'dm_message' | 'user'; label: string } | null>(null);
  const [reportReason, setReportReason] = useState('Harassment or bullying');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const [unsendConfirmMsg, setUnsendConfirmMsg] = useState<DmMessage | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [, setTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const headerMenuRef = useRef<HTMLDivElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const lastTapRef = useRef<{ msgId: string; ts: number }>({ msgId: '', ts: 0 });
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const msgRefsMap = useRef<Map<string, HTMLDivElement>>(new Map());
  const flushingOutboxRef = useRef(false);
  const [queuedTotalCount, setQueuedTotalCount] = useState(0);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);

  useEffect(() => {
    if (!headerMenuOpen && !showAttachMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (headerMenuOpen && headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setHeaderMenuOpen(false);
      }
      if (showAttachMenu && attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setShowAttachMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [headerMenuOpen, showAttachMenu]);

  // Adapt height to Android soft keyboard using VisualViewport API
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const update = () => {
      const keyboardOpen = vv.height < window.innerHeight - 120;
      setViewportMetrics({ height: Math.round(vv.height), keyboardOpen });
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  // Load restricted users locally per signed-in user
  useEffect(() => {
    if (!currentUser?.uid) {
      setRestrictedUserIds(new Set());
      return;
    }
    setRestrictedUserIds(loadRestrictedUserIds(currentUser.uid));
  }, [currentUser?.uid]);

  // Load per-conversation theme & disappearing preference
  useEffect(() => {
    if (!selectedConvId) return;
    setChatThemeId(loadChatThemeId(selectedConvId));
    setDisappearingMode(loadDisappearingSetting(selectedConvId));
    setInChatSearchOpen(false);
    setInChatSearchQuery('');
    setInChatSearchIdx(0);
    setChatInfoOpen(false);
    setShowAttachMenu(false);
    setShowEmojiPicker(false);
    setActiveActionMsgId(null);
  }, [selectedConvId]);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3400);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Re-evaluate typing / active-now labels periodically
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 3000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedConvId(initialConversationId);
      onClearInitialConversation?.();
    }
  }, [initialConversationId, onClearInitialConversation]);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) || null,
    [conversations, selectedConvId]
  );

  const otherParticipant = useMemo(
    () => (selectedConv && currentUser ? getParticipantOtherThan(selectedConv, currentUser.uid) : null),
    [selectedConv, currentUser]
  );

  const isOtherBlocked = Boolean(otherParticipant && blockedUserIds.has(otherParticipant.uid));
  const isOtherRestricted = Boolean(otherParticipant && restrictedUserIds.has(otherParticipant.uid));
  const isIncomingRequest = Boolean(
    selectedConv &&
      currentUser &&
      selectedConv.status === 'request' &&
      selectedConv.initiatorId !== currentUser.uid
  );
  const isMuted = Boolean(selectedConv && currentUser && selectedConv.mutedBy?.includes(currentUser.uid));
  const otherTyping = Boolean(currentUser && isOtherUserTyping(selectedConv, currentUser.uid));
  const activeTheme = useMemo(() => getDmChatTheme(chatThemeId), [chatThemeId]);

  // Subscribe to active conversation messages with instant offline cache + outbox hydration
  useEffect(() => {
    if (!selectedConvId || !currentUser?.uid) {
      setMessages([]);
      setOptimisticMessages([]);
      return;
    }
    const uid = currentUser.uid;
    const cachedMsgs = loadDmMessagesCache(uid, selectedConvId);
    const outboxForConv = loadDmOutbox(uid)
      .filter((item) => item.conversationId === selectedConvId)
      .map(queuedItemToOptimisticMessage);

    setMessages(cachedMsgs);
    setOptimisticMessages(outboxForConv);
    setLoadingMessages(cachedMsgs.length === 0);
    setMessagesError(null);

    const unsub = subscribeMessages(
      selectedConvId,
      (items) => {
        setMessages(items);
        saveDmMessagesCache(uid, selectedConvId, items);
        setLoadingMessages(false);
        setMessagesError(null);
        // Clear optimistic & queued outbox items once confirmed in Firestore snapshot
        const confirmedClientIds = new Set(items.map((m) => m.clientId).filter(Boolean));
        for (const cid of confirmedClientIds) {
          if (cid) removeDmOutboxItem(uid, cid);
        }
        setOptimisticMessages((prev) =>
          prev.filter((m) => !m.clientId || !confirmedClientIds.has(m.clientId))
        );
        setQueuedTotalCount(
          loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
        );
      },
      (err) => {
        setLoadingMessages(false);
        if (cachedMsgs.length === 0 && !isTransientNetworkError(err)) {
          setMessagesError(err.message || 'Unable to load messages. Check permissions or connection.');
        }
      }
    );
    return unsub;
  }, [selectedConvId, currentUser?.uid]);

  // Keep queued badge count synced and auto-flush pending outbox messages when online
  const flushOutboxQueue = useCallback(async () => {
    if (!currentUser?.uid || flushingOutboxRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const uid = currentUser.uid;
    const pending = loadDmOutbox(uid).filter((item) => item.status === 'queued');
    setQueuedTotalCount(pending.length);
    if (pending.length === 0) return;

    flushingOutboxRef.current = true;
    setIsFlushingQueue(true);
    try {
      for (let i = 0; i < pending.length; i++) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        const item = pending[i];
        const conv = conversations.find((c) => c.id === item.conversationId);
        if (!conv) continue;

        updateDmOutboxStatus(uid, item.clientId, 'sending', { incrementAttempt: true });
        if (selectedConvId === item.conversationId) {
          setOptimisticMessages((prev) =>
            prev.map((m) => (m.clientId === item.clientId ? { ...m, localStatus: 'sending', localError: undefined } : m))
          );
        }

        try {
          await sendDmMessage({
            conversation: conv,
            senderId: item.senderId,
            type: item.type,
            text: item.text,
            mediaUrl: item.mediaUrl,
            mediaStoragePath: item.mediaStoragePath,
            mediaMimeType: item.mediaMimeType,
            mediaName: item.mediaName,
            mediaSize: item.mediaSize,
            sharedContent: item.sharedContent,
            replyTo: item.replyTo,
            clientId: item.clientId,
          });
          removeDmOutboxItem(uid, item.clientId);
          // Respect client-side DM rate limiter interval between sequential sends
          if (i < pending.length - 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 450));
          }
        } catch (err) {
          if (isTransientNetworkError(err)) {
            updateDmOutboxStatus(uid, item.clientId, 'queued');
            if (selectedConvId === item.conversationId) {
              setOptimisticMessages((prev) =>
                prev.map((m) => (m.clientId === item.clientId ? { ...m, localStatus: 'queued' } : m))
              );
            }
            break;
          }
          const msg = err instanceof Error ? err.message : 'Failed to send';
          updateDmOutboxStatus(uid, item.clientId, 'failed', { lastError: msg });
          if (selectedConvId === item.conversationId) {
            setOptimisticMessages((prev) =>
              prev.map((m) =>
                m.clientId === item.clientId ? { ...m, localStatus: 'failed', localError: msg } : m
              )
            );
          }
        }
      }
    } finally {
      flushingOutboxRef.current = false;
      setIsFlushingQueue(false);
      setQueuedTotalCount(
        loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
      );
    }
  }, [currentUser?.uid, conversations, selectedConvId]);

  useEffect(() => {
    if (!currentUser?.uid) {
      setQueuedTotalCount(0);
      return;
    }
    setQueuedTotalCount(
      loadDmOutbox(currentUser.uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
    );
    if (isOnline && conversations.length > 0) {
      void flushOutboxQueue();
    }
  }, [isOnline, currentUser?.uid, conversations.length, flushOutboxQueue]);

  // Subscribe to real call history for active conversation (read-only, participant-scoped)
  useEffect(() => {
    if (!selectedConvId || !currentUser?.uid) {
      setCallHistory([]);
      return;
    }
    const unsub = subscribeConversationCallHistory(
      currentUser.uid,
      selectedConvId,
      setCallHistory,
      () => {
        // Silently degrade if calls rules aren't deployed yet
        setCallHistory([]);
      }
    );
    return unsub;
  }, [selectedConvId, currentUser?.uid]);

  // Mark conversation delivered & read when opened
  useEffect(() => {
    if (!selectedConv || !currentUser?.uid) return;
    const shareReceipt = myPresence?.showReadReceipts !== false;
    void markConversationDelivered(selectedConv.id, currentUser.uid);
    if ((selectedConv.unreadCounts?.[currentUser.uid] || 0) > 0) {
      void markConversationRead(selectedConv.id, currentUser.uid, shareReceipt);
    }
  }, [selectedConv?.id, selectedConv?.lastMessageId, currentUser?.uid, myPresence?.showReadReceipts]);

  // Subscribe to peer presence
  useEffect(() => {
    if (!otherParticipant?.uid) {
      setOtherPresence(null);
      return;
    }
    return subscribeUserPresence(otherParticipant.uid, setOtherPresence);
  }, [otherParticipant?.uid]);

  // Scroll to bottom when messages or calls change
  useEffect(() => {
    if (inChatSearchOpen && inChatSearchQuery.trim()) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, optimisticMessages.length, callHistory.length, selectedConvId, inChatSearchOpen, inChatSearchQuery]);

  // Cleanup any recorded audio object URL & microphone stream on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      recordingStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (recordedVoiceUrl) URL.revokeObjectURL(recordedVoiceUrl);
    };
  }, [recordedVoiceUrl]);

  // Load directory for New Message modal
  useEffect(() => {
    if (!newChatOpen || !currentUser?.uid) return;
    let active = true;
    setLoadingDirectory(true);
    fetchMessageableUsers(currentUser.uid, directorySearch)
      .then((list) => {
        if (active) setDirectoryUsers(list);
      })
      .finally(() => {
        if (active) setLoadingDirectory(false);
      });
    return () => {
      active = false;
    };
  }, [newChatOpen, directorySearch, currentUser?.uid]);

  // Filtered conversations
  const { primaryCount, requestsCount, unreadCount, filteredConversations } = useMemo(() => {
    if (!currentUser) {
      return { primaryCount: 0, requestsCount: 0, unreadCount: 0, filteredConversations: [] as DmConversation[] };
    }
    const primary: DmConversation[] = [];
    const requests: DmConversation[] = [];
    const unread: DmConversation[] = [];
    for (const c of conversations) {
      const other = getParticipantOtherThan(c, currentUser.uid);
      if (other && blockedUserIds.has(other.uid)) continue;
      const isReq =
        (c.status === 'request' && c.initiatorId !== currentUser.uid) ||
        Boolean(other && restrictedUserIds.has(other.uid));
      if (isReq) requests.push(c);
      else primary.push(c);
      if ((c.unreadCounts?.[currentUser.uid] || 0) > 0 && !(other && restrictedUserIds.has(other.uid))) {
        unread.push(c);
      }
    }

    const base = inboxTab === 'requests' ? requests : inboxTab === 'unread' ? unread : primary;
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? base.filter((c) => {
          const other = getParticipantOtherThan(c, currentUser.uid);
          return (
            other?.name.toLowerCase().includes(q) ||
            other?.handle.toLowerCase().includes(q) ||
            c.lastMessageText.toLowerCase().includes(q)
          );
        })
      : base;

    return {
      primaryCount: primary.length,
      requestsCount: requests.length,
      unreadCount: unread.length,
      filteredConversations: filtered,
    };
  }, [conversations, currentUser, inboxTab, searchQuery, blockedUserIds, restrictedUserIds]);

  const combinedMessages = useMemo(() => {
    if (!currentUser) return [];
    const visibleRemote = messages.filter((m) => !m.deletedFor?.includes(currentUser.uid));
    return [...visibleRemote, ...optimisticMessages];
  }, [messages, optimisticMessages, currentUser]);

  const timelineItems = useMemo(
    () => buildDmTimelineItems(combinedMessages, callHistory),
    [combinedMessages, callHistory]
  );

  const searchMatches = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    return combinedMessages
      .filter((m) => !m.unsent && (m.text?.toLowerCase().includes(q) || m.sharedContent?.title?.toLowerCase().includes(q)))
      .map((m) => m.id);
  }, [combinedMessages, inChatSearchQuery]);

  const jumpToMatch = useCallback(
    (index: number) => {
      if (searchMatches.length === 0) return;
      const wrapped = ((index % searchMatches.length) + searchMatches.length) % searchMatches.length;
      setInChatSearchIdx(wrapped);
      const targetId = searchMatches[wrapped];
      const node = msgRefsMap.current.get(targetId);
      node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    [searchMatches]
  );

  const handleSelectTheme = useCallback(
    (nextTheme: DmChatThemeId) => {
      if (!selectedConvId) return;
      setChatThemeId(nextTheme);
      saveChatThemeId(selectedConvId, nextTheme);
    },
    [selectedConvId]
  );

  const handleSelectDisappearing = useCallback(
    (nextMode: DisappearingMode) => {
      if (!selectedConvId) return;
      setDisappearingMode(nextMode);
      saveDisappearingSetting(selectedConvId, nextMode);
      showToast(
        nextMode === 'off'
          ? 'Disappearing message preview turned off.'
          : `Local preview set to ${nextMode} (server auto-expiry not enabled yet).`
      );
    },
    [selectedConvId, showToast]
  );

  const handleConfirmSafetyAction = useCallback(async () => {
    if (!safetyConfirm || !currentUser?.uid) return;
    const { action, uid, name } = safetyConfirm;
    setSafetyConfirm(null);
    if (action === 'restrict') {
      const next = new Set(restrictedUserIds);
      next.add(uid);
      setRestrictedUserIds(next);
      saveRestrictedUserIds(currentUser.uid, next);
      showToast(`${name} restricted on this device. Moved to Requests.`);
    } else if (action === 'unrestrict') {
      const next = new Set(restrictedUserIds);
      next.delete(uid);
      setRestrictedUserIds(next);
      saveRestrictedUserIds(currentUser.uid, next);
      showToast(`${name} unrestricted.`);
    } else if (action === 'block') {
      await blockUserDm(currentUser.uid, uid);
      setChatInfoOpen(false);
      showToast(`Blocked ${name}.`);
    } else if (action === 'unblock') {
      await unblockUserDm(currentUser.uid, uid);
      showToast(`Unblocked ${name}.`);
    }
  }, [safetyConfirm, currentUser?.uid, restrictedUserIds, showToast]);

  const handleTriggerHeartReact = useCallback(
    (msg: DmMessage) => {
      if (!selectedConv || !currentUser?.uid || msg.unsent || msg.localStatus) return;
      setHeartBurstMsgId(msg.id);
      window.setTimeout(() => {
        setHeartBurstMsgId((prev) => (prev === msg.id ? null : prev));
      }, 720);
      const myReaction = msg.reactions?.[currentUser.uid];
      if (myReaction !== '❤️') {
        void toggleMessageReaction(selectedConv.id, msg.id, currentUser.uid, '❤️', myReaction);
      }
    },
    [selectedConv, currentUser?.uid]
  );

  const handleBubbleTap = useCallback(
    (e: React.MouseEvent, msg: DmMessage) => {
      e.stopPropagation();
      if (longPressTriggeredRef.current) {
        longPressTriggeredRef.current = false;
        return;
      }
      if (msg.unsent) return;
      const now = Date.now();
      if (lastTapRef.current.msgId === msg.id && now - lastTapRef.current.ts < 310) {
        lastTapRef.current = { msgId: '', ts: 0 };
        handleTriggerHeartReact(msg);
        return;
      }
      lastTapRef.current = { msgId: msg.id, ts: now };
      setActiveActionMsgId((prev) => (prev === msg.id ? null : msg.id));
    },
    [handleTriggerHeartReact]
  );

  const handleBubbleTouchStart = useCallback((msg: DmMessage) => {
    if (msg.unsent) return;
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setActiveActionMsgId(msg.id);
    }, 450);
  }, []);

  const handleBubbleTouchEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const stopRecordingStream = useCallback(() => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    recordingStreamRef.current?.getTracks().forEach((t) => t.stop());
    recordingStreamRef.current = null;
  }, []);

  const handleStartVoiceRecording = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice recording is not supported on this device or browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) recordingChunksRef.current.push(evt.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordingChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          setRecordedVoiceUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return url;
          });
        }
        stopRecordingStream();
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      setRecordedVoiceDuration(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => {
          const next = s + 1;
          setRecordedVoiceDuration(next);
          if (next >= 120) {
            recorder.stop();
            setIsRecording(false);
          }
          return next;
        });
      }, 1000);
    } catch {
      stopRecordingStream();
      showToast('Microphone permission denied. Allow mic access to record a voice note.', 'error');
    }
  }, [showToast, stopRecordingStream]);

  const handleStopVoiceRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  const handleDiscardVoiceRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    stopRecordingStream();
    setIsRecording(false);
    setRecordingSeconds(0);
    setRecordedVoiceDuration(0);
    setRecordedVoiceUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [stopRecordingStream]);

  const handleDraftChange = (value: string) => {
    setDraft(value.slice(0, DM_MAX_TEXT_LENGTH));
    if (composerRef.current) {
      composerRef.current.style.height = 'auto';
      composerRef.current.style.height = `${Math.min(110, composerRef.current.scrollHeight)}px`;
    }
    if (!selectedConv || !currentUser?.uid || isOtherBlocked) return;
    const now = Date.now();
    if (value.trim() && now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      void setTypingStatus(selectedConv.id, currentUser.uid, true);
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      void setTypingStatus(selectedConv.id, currentUser.uid, false);
    }, 3500);
  };

  const handleStartChatWithUser = async (targetUser: DmDirectoryUser) => {
    if (!currentUser) return;
    try {
      const conv = await getOrCreateConversation({
        sender: currentUser,
        recipient: {
          uid: targetUser.uid,
          channelId: targetUser.channelId,
          name: targetUser.name,
          handle: targetUser.handle,
          avatar: targetUser.avatar,
          verified: targetUser.verified,
        },
      });
      setSelectedConvId(conv.id);
      setNewChatOpen(false);
      setDirectorySearch('');
      setInboxTab(conv.status === 'request' && conv.initiatorId !== currentUser.uid ? 'requests' : 'primary');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open conversation.', 'error');
    }
  };

  const executeSend = async (params: {
    type: DmMessage['type'];
    text: string;
    mediaUrl?: string;
    mediaStoragePath?: string;
    mediaMimeType?: string;
    mediaName?: string;
    mediaSize?: number;
    sharedContent?: DmSharedContent;
    retryClientId?: string;
  }) => {
    if (!selectedConv || !currentUser?.uid) return;
    if (isOtherBlocked) {
      showToast('Unblock this user to send messages.', 'error');
      return;
    }

    const uid = currentUser.uid;
    const clientId = params.retryClientId || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const recipientId = selectedConv.participantIds.find((id) => id !== uid) || '';
    const offlineNow = !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    const createdAt = Date.now();
    const currentReply = replyTarget;
    setReplyTarget(null);

    const queuePayload: QueuedDmMessage = {
      clientId,
      conversationId: selectedConv.id,
      senderId: uid,
      recipientId,
      type: params.type,
      text: params.text,
      mediaUrl: params.mediaUrl,
      mediaStoragePath: params.mediaStoragePath,
      mediaMimeType: params.mediaMimeType,
      mediaName: params.mediaName,
      mediaSize: params.mediaSize,
      sharedContent: params.sharedContent,
      replyTo: currentReply || undefined,
      createdAt,
      attempts: 0,
      status: offlineNow ? 'queued' : 'sending',
    };

    const optimistic: DmMessage = {
      id: `msg_${clientId}`,
      conversationId: selectedConv.id,
      senderId: uid,
      recipientId,
      type: params.type,
      text: params.text,
      mediaUrl: params.mediaUrl,
      mediaMimeType: params.mediaMimeType,
      mediaName: params.mediaName,
      sharedContent: params.sharedContent,
      replyTo: currentReply || undefined,
      reactions: {},
      deletedFor: [],
      unsent: false,
      clientId,
      createdAt,
      updatedAt: createdAt,
      localStatus: offlineNow ? 'queued' : 'sending',
    };

    setOptimisticMessages((prev) => [...prev.filter((m) => m.clientId !== clientId), optimistic]);

    if (offlineNow) {
      enqueueDmOutbox(uid, queuePayload);
      setQueuedTotalCount(
        loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
      );
      showToast('Saved offline — will auto-send when internet returns.');
      return;
    }

    try {
      await sendDmMessage({
        conversation: selectedConv,
        senderId: uid,
        type: params.type,
        text: params.text,
        mediaUrl: params.mediaUrl,
        mediaStoragePath: params.mediaStoragePath,
        mediaMimeType: params.mediaMimeType,
        mediaName: params.mediaName,
        mediaSize: params.mediaSize,
        sharedContent: params.sharedContent,
        replyTo: currentReply || undefined,
        clientId,
      });
      removeDmOutboxItem(uid, clientId);
      setQueuedTotalCount(
        loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
      );
    } catch (err) {
      if (isTransientNetworkError(err)) {
        enqueueDmOutbox(uid, { ...queuePayload, status: 'queued' });
        setOptimisticMessages((prev) =>
          prev.map((m) =>
            m.clientId === clientId ? { ...m, localStatus: 'queued', localError: undefined } : m
          )
        );
        setQueuedTotalCount(
          loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
        );
        showToast('Network weak — message queued & will auto-send online.');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Failed to send';
      enqueueDmOutbox(uid, { ...queuePayload, status: 'failed', attempts: 1, lastError: msg });
      setOptimisticMessages((prev) =>
        prev.map((m) =>
          m.clientId === clientId ? { ...m, localStatus: 'failed', localError: msg } : m
        )
      );
      showToast(msg, 'error');
    }
  };

  const handleSendText = async () => {
    const clean = draft.trim();
    if (!clean) return;
    setDraft('');
    if (composerRef.current) composerRef.current.style.height = 'auto';
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    await executeSend({ type: 'text', text: clean });
  };

  const handleMediaSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedConv || !currentUser?.uid) return;

    const validation = validateDmMediaFile(file);
    if (!validation.ok) {
      showToast(validation.error, 'error');
      return;
    }

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      showToast('Photos & videos need internet to upload. Text messages queue automatically offline.', 'error');
      return;
    }

    setUploadProgress(0);
    try {
      const uploaded = await uploadDmMedia({
        conversationId: selectedConv.id,
        file,
        onProgress: (pct) => setUploadProgress(pct),
      });
      await executeSend({
        type: uploaded.kind,
        text: draft.trim(),
        mediaUrl: uploaded.downloadUrl,
        mediaStoragePath: uploaded.storagePath,
        mediaMimeType: uploaded.contentType,
        mediaName: file.name,
        mediaSize: file.size,
      });
      setDraft('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not upload attachment.', 'error');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Message copied.');
    } catch {
      showToast('Could not copy message.', 'error');
    }
    setActiveActionMsgId(null);
  };

  const handleOpenPrivacyModal = () => {
    if (!currentUser) return;
    setPrivacyDraft(myPresence || createDefaultPresence(currentUser.uid));
    setPrivacyModalOpen(true);
    setHeaderMenuOpen(false);
  };

  const handleSavePrivacy = async () => {
    if (!currentUser || !privacyDraft) return;
    setSavingPrivacy(true);
    try {
      await saveDmPresenceAndPrivacy(currentUser.uid, {
        showActivityStatus: privacyDraft.showActivityStatus,
        showReadReceipts: privacyDraft.showReadReceipts,
        allowMessageRequests: privacyDraft.allowMessageRequests,
        dmNotificationsEnabled: privacyDraft.dmNotificationsEnabled,
      });
      setPrivacyModalOpen(false);
      showToast('Messaging privacy settings saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save settings.', 'error');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleSubmitReport = async () => {
    if (!reportTarget) return;
    setSubmittingReport(true);
    try {
      await reportDmTarget({
        targetId: reportTarget.id,
        targetType: reportTarget.type,
        reason: reportReason,
        details: reportDetails,
      });
      setReportTarget(null);
      setReportDetails('');
      showToast('Report submitted for moderation review.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not submit report.', 'error');
    } finally {
      setSubmittingReport(false);
    }
  };

  // Signed-out gate
  if (!currentUser) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface)] p-8 text-center space-y-5 shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-lg shadow-[#155EEF]/25">
            <MessageCircle className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-extrabold text-[var(--ink)]">
              VIO Direct Messages
            </h1>
            <p className="text-sm text-[var(--ink-medium)] max-w-sm mx-auto leading-relaxed">
              Sign in to chat privately with creators and friends, share VIO videos and Reels, react
              in real time, and control your messaging privacy.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#155EEF]/25 cursor-pointer"
          >
            Sign in to Message
          </button>
        </div>
      </div>
    );
  }

  const peerStatus = otherTyping
    ? { online: true, text: 'Typing...' }
    : formatPresenceLabel(otherPresence);

  const containerStyle: React.CSSProperties | undefined =
    viewportMetrics.keyboardOpen && viewportMetrics.height
      ? { height: `${Math.max(260, viewportMetrics.height - 56)}px` }
      : undefined;

  return (
    <div
      style={containerStyle}
      className={`mx-auto max-w-[1600px] ${
        containerStyle ? '' : 'h-[calc(100dvh-56px)]'
      } flex flex-col bg-[var(--bg)] ${
        viewportMetrics.keyboardOpen ? 'pb-0' : 'pb-[60px] md:pb-0'
      }`}
    >
      {/* Offline / outbox queue banner */}
      {!isOnline ? (
        <div className="flex items-center justify-center gap-2 bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 text-center">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            Offline mode — showing saved messages.
            {queuedTotalCount > 0
              ? ` ${queuedTotalCount} queued message${queuedTotalCount === 1 ? '' : 's'} will auto-send when internet returns.`
              : ' New messages will queue and auto-send when internet returns.'}
          </span>
        </div>
      ) : (
        isFlushingQueue &&
        queuedTotalCount > 0 && (
          <div className="flex items-center justify-center gap-2 bg-[#155EEF]/10 border-b border-[#155EEF]/25 px-4 py-1.5 text-xs font-semibold text-[#155EEF] dark:text-[#669EFF]">
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            <span>
              Sending {queuedTotalCount} queued message{queuedTotalCount === 1 ? '' : 's'}...
            </span>
          </div>
        )
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-[90] rounded-full px-4 py-2 text-xs font-semibold shadow-xl border ${
            toast.tone === 'error'
              ? 'bg-rose-600 text-white border-rose-400/40'
              : 'bg-[#080D1C] text-white border-white/10'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main split pane */}
      <div className="flex-1 min-h-0 flex overflow-hidden md:border-x border-[var(--border-subtle)]">
        {/* LEFT INBOX PANEL */}
        <aside
          className={`${
            selectedConv ? 'hidden md:flex' : 'flex'
          } w-full md:w-[340px] lg:w-[380px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg)]`}
        >
          {/* Inbox Header */}
          <div className="px-4 pt-4 pb-3 space-y-3 border-b border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="font-display text-xl font-extrabold text-[var(--ink)] tracking-tight truncate">
                  Messages
                </h1>
                {currentUser.handle && (
                  <p className="text-[11px] text-[var(--ink-medium)] truncate">{currentUser.handle}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleOpenPrivacyModal}
                  title="Messaging privacy"
                  aria-label="Messaging privacy"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Shield className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(true)}
                  title="New message"
                  aria-label="New message"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white hover:brightness-110 shadow-sm cursor-pointer"
                >
                  <SquarePen className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search conversations..."
                className="w-full rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)] py-2 pl-9 pr-8 text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-medium)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Tabs */}
            <div className="flex gap-1.5">
              {(
                [
                  { id: 'primary', label: 'Primary', count: primaryCount },
                  { id: 'unread', label: 'Unread', count: unreadCount },
                  { id: 'requests', label: 'Requests', count: requestsCount },
                ] as const
              ).map((tab) => {
                const active = inboxTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setInboxTab(tab.id)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8]'
                        : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                          tab.id === 'requests' || tab.id === 'unread'
                            ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white'
                            : 'bg-[var(--ink-faint)] text-[var(--ink)]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conversation list */}
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]/60">
            {conversationsError && (
              <div className="m-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{conversationsError}</span>
              </div>
            )}
            {loadingConversations ? (
              <div className="p-3 space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 p-2 animate-pulse">
                    <div className="h-12 w-12 rounded-full bg-[var(--ink-faint)]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-1/2 rounded bg-[var(--ink-faint)]" />
                      <div className="h-3 w-3/4 rounded bg-[var(--ink-faint)]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 px-6 text-center space-y-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
                  <MessageCircle className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[var(--ink)]">
                    {inboxTab === 'requests'
                      ? 'No message requests'
                      : inboxTab === 'unread'
                      ? 'No unread messages'
                      : 'No conversations yet'}
                  </p>
                  <p className="text-xs text-[var(--ink-medium)] mt-1">
                    {inboxTab === 'primary'
                      ? 'Start a private chat with any VIO creator.'
                      : 'You are all caught up.'}
                  </p>
                </div>
                {inboxTab === 'primary' && (
                  <button
                    type="button"
                    onClick={() => setNewChatOpen(true)}
                    className="rounded-full bg-[#155EEF] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    New message
                  </button>
                )}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const other = getParticipantOtherThan(conv, currentUser.uid);
                if (!other) return null;
                const unread = conv.unreadCounts?.[currentUser.uid] || 0;
                const isSelected = conv.id === selectedConvId;
                const typingNow = isOtherUserTyping(conv, currentUser.uid);
                const convMuted = conv.mutedBy?.includes(currentUser.uid);
                const convRestricted = restrictedUserIds.has(other.uid);

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#155EEF]/10 dark:bg-[#155EEF]/20'
                        : 'hover:bg-[var(--card-hover)]/70'
                    }`}
                  >
                    <div
                      className={`relative shrink-0 rounded-full p-[2px] ${
                        unread > 0
                          ? 'bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8]'
                          : 'bg-transparent'
                      }`}
                    >
                      <img
                        src={other.avatar || DEFAULT_AVATAR_URL}
                        alt={other.name}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-full object-cover bg-[var(--thumb-bg)] ring-2 ring-[var(--bg)]"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={`text-sm truncate ${
                              unread > 0 ? 'font-bold text-[var(--ink)]' : 'font-semibold text-[var(--ink)]'
                            }`}
                          >
                            {other.name}
                          </span>
                          {other.verified && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00CFE8]" />}
                          {convMuted && <BellOff className="h-3 w-3 shrink-0 text-[var(--ink-medium)]" />}
                          {convRestricted && (
                            <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-400 shrink-0">
                              Restricted
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[var(--ink-medium)] shrink-0">
                          {formatRelativeMessageTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p
                          className={`text-xs truncate ${
                            typingNow
                              ? 'font-semibold text-[#155EEF] dark:text-[#00CFE8]'
                              : unread > 0
                              ? 'font-semibold text-[var(--ink)]'
                              : 'text-[var(--ink-medium)]'
                          }`}
                        >
                          {typingNow
                            ? 'Typing...'
                            : conv.lastMessageSenderId === currentUser.uid && conv.lastMessageText
                            ? `You: ${conv.lastMessageText}`
                            : conv.lastMessageText || 'Say hello!'}
                        </p>
                        {unread > 0 && (
                          <span className="flex h-5 min-w-5 px-1.5 items-center justify-center rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-[10px] font-bold text-white shrink-0">
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT CHAT THREAD PANEL */}
        <section
          className={`${
            selectedConv ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 flex-col bg-[var(--bg)]`}
        >
          {!selectedConv || !otherParticipant ? (
            <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-4">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-[#155EEF]/15 via-[#713BFF]/15 to-[#00CFE8]/15 border border-[#155EEF]/20">
                <MessageCircle className="h-9 w-9 text-[#155EEF] dark:text-[#00CFE8]" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-xl font-bold text-[var(--ink)]">Your Messages</h2>
                <p className="text-sm text-[var(--ink-medium)] max-w-xs">
                  Send private photos, videos, VIO Reels, and messages to creators and friends.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#155EEF]/25 cursor-pointer"
              >
                Send message
              </button>
            </div>
          ) : (
            <>
              {/* Instagram-style Chat Header */}
              <div className={`flex items-center justify-between gap-2 px-2.5 sm:px-4 py-2.5 border-b border-[var(--border-subtle)] bg-gradient-to-r ${activeTheme.headerTintClass} bg-[var(--surface-elevated)] backdrop-blur-md shrink-0`}>
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedConvId(null)}
                    aria-label="Back to inbox"
                    className="md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatInfoOpen(true)}
                    className="flex items-center gap-2.5 min-w-0 text-left rounded-2xl py-1 pr-2 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <img
                        src={otherParticipant.avatar || DEFAULT_AVATAR_URL}
                        alt={otherParticipant.name}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full object-cover bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)]"
                      />
                      {peerStatus.online && !otherTyping && !isOtherBlocked && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-[var(--surface-elevated)]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-sm font-bold text-[var(--ink)] truncate leading-tight">
                          {otherParticipant.name}
                        </span>
                        {otherParticipant.verified && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00CFE8]" />
                        )}
                      </div>
                      <div
                        className={`text-[11px] truncate leading-tight mt-0.5 ${
                          otherTyping
                            ? 'font-semibold text-[#155EEF] dark:text-[#00CFE8]'
                            : peerStatus.online && !isOtherBlocked
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-[var(--ink-medium)]'
                        }`}
                      >
                        {isOtherBlocked
                          ? 'Blocked'
                          : isOtherRestricted
                          ? 'Restricted · Tap for details'
                          : otherTyping
                          ? 'Typing...'
                          : peerStatus.text || otherParticipant.handle || 'Tap for chat details'}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Dedicated Audio Call + Video Call + Options */}
                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                  {onStartCall && !isOtherBlocked && !isIncomingRequest && (
                    <>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() =>
                          onStartCall({
                            conversationId: selectedConv.id,
                            callee: otherParticipant,
                            mode: 'audio',
                          })
                        }
                        aria-label={`Audio call ${otherParticipant.name}`}
                        title={isOnline ? 'Audio Call' : 'Reconnect to place a call'}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <Phone className="h-[19px] w-[19px]" />
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() =>
                          onStartCall({
                            conversationId: selectedConv.id,
                            callee: otherParticipant,
                            mode: 'video',
                          })
                        }
                        aria-label={`Video call ${otherParticipant.name}`}
                        title={isOnline ? 'Video Call' : 'Reconnect to place a call'}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <Video className="h-[21px] w-[21px]" />
                      </button>
                    </>
                  )}

                  <div ref={headerMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setHeaderMenuOpen((v) => !v)}
                      aria-label="Conversation options"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      <MoreVertical className="h-5 w-5" />
                    </button>
                    {headerMenuOpen && (
                      <div className="absolute right-0 top-11 z-40 w-56 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setChatInfoOpen(true);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                        >
                          <Info className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                          <span className="font-semibold">Chat Details & Media</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setInChatSearchOpen(true);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                        >
                          <Search className="h-4 w-4 text-[var(--ink-medium)]" />
                          <span>Search in Conversation</span>
                        </button>
                        {otherParticipant.channelId && (
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              onOpenChannel(otherParticipant.channelId!);
                            }}
                            className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            <UserIcon className="h-4 w-4 text-[var(--ink-medium)]" />
                            <span>View Profile</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            void toggleMuteConversation(selectedConv.id, currentUser.uid, !isMuted).then(() =>
                              showToast(isMuted ? 'Notifications unmuted.' : 'Conversation muted.')
                            );
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                        >
                          {isMuted ? <Bell className="h-4 w-4 text-[var(--ink-medium)]" /> : <BellOff className="h-4 w-4 text-[var(--ink-medium)]" />}
                          <span>{isMuted ? 'Unmute Notifications' : 'Mute Notifications'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleOpenPrivacyModal}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                        >
                          <Shield className="h-4 w-4 text-[var(--ink-medium)]" />
                          <span>Privacy Controls</span>
                        </button>
                        <div className="my-1 border-t border-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setSafetyConfirm({
                              action: isOtherRestricted ? 'unrestrict' : 'restrict',
                              uid: otherParticipant.uid,
                              name: otherParticipant.name,
                            });
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer"
                        >
                          <UserMinus className="h-4 w-4 text-amber-500" />
                          <span>{isOtherRestricted ? 'Unrestrict User' : 'Restrict User'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setReportTarget({
                              id: otherParticipant.uid,
                              type: 'user',
                              label: otherParticipant.name,
                            });
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--card-hover)] text-amber-600 dark:text-amber-400 cursor-pointer"
                        >
                          <Flag className="h-4 w-4" />
                          <span>Report User</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setSafetyConfirm({
                              action: isOtherBlocked ? 'unblock' : 'block',
                              uid: otherParticipant.uid,
                              name: otherParticipant.name,
                            });
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                        >
                          <Ban className="h-4 w-4" />
                          <span>{isOtherBlocked ? 'Unblock User' : 'Block User'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Collapsible In-Chat Search Bar */}
              {inChatSearchOpen && (
                <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--surface)] shrink-0">
                  <Search className="h-4 w-4 text-[var(--ink-medium)] shrink-0" />
                  <input
                    type="text"
                    autoFocus
                    value={inChatSearchQuery}
                    onChange={(e) => {
                      setInChatSearchQuery(e.target.value);
                      setInChatSearchIdx(0);
                    }}
                    placeholder="Find in conversation..."
                    className="flex-1 min-w-0 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none"
                  />
                  {inChatSearchQuery.trim() && (
                    <span className="text-[11px] font-semibold text-[var(--ink-medium)] shrink-0">
                      {searchMatches.length === 0
                        ? '0/0'
                        : `${Math.min(inChatSearchIdx + 1, searchMatches.length)}/${searchMatches.length}`}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={searchMatches.length === 0}
                    onClick={() => jumpToMatch(inChatSearchIdx - 1)}
                    aria-label="Previous match"
                    className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--card-hover)] disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={searchMatches.length === 0}
                    onClick={() => jumpToMatch(inChatSearchIdx + 1)}
                    aria-label="Next match"
                    className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--card-hover)] disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInChatSearchOpen(false);
                      setInChatSearchQuery('');
                    }}
                    aria-label="Close search"
                    className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--card-hover)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Subtle Disappearing Preview Banner */}
              {disappearingMode !== 'off' && (
                <div className="flex items-center justify-center gap-1.5 px-3 py-1 bg-[#713BFF]/8 border-b border-[#713BFF]/15 text-[10px] font-semibold text-[#713BFF] dark:text-[#00CFE8]">
                  <span>Disappearing preview: {disappearingMode} (local preference only)</span>
                </div>
              )}

              {/* Message Request Banner */}
              {isIncomingRequest && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border-subtle)] bg-[#155EEF]/8">
                  <div className="text-xs text-[var(--ink)]">
                    <span className="font-bold">{otherParticipant.name}</span> wants to send you a message.
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void acceptMessageRequest(selectedConv.id, currentUser.uid).then(() => {
                          setInboxTab('primary');
                          showToast('Message request accepted.');
                        })
                      }
                      className="rounded-full bg-[#155EEF] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void declineMessageRequest(selectedConv.id).then(() => {
                          setSelectedConvId(null);
                          showToast('Message request deleted.');
                        })
                      }
                      className="rounded-full border border-[var(--ink-faint)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSafetyConfirm({
                          action: 'block',
                          uid: otherParticipant.uid,
                          name: otherParticipant.name,
                        })
                      }
                      className="rounded-full border border-rose-500/40 px-3.5 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      Block
                    </button>
                  </div>
                </div>
              )}

              {/* Messages scroll area */}
              <div
                onClick={() => setActiveActionMsgId(null)}
                className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-3"
              >
                {messagesError && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{messagesError}</span>
                  </div>
                )}

                {loadingMessages ? (
                  <div className="flex items-center justify-center py-12 text-xs text-[var(--ink-medium)] gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading conversation...
                  </div>
                ) : timelineItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
                    <div className="rounded-full p-[3px] bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8]">
                      <img
                        src={otherParticipant.avatar || DEFAULT_AVATAR_URL}
                        alt={otherParticipant.name}
                        referrerPolicy="no-referrer"
                        className="h-20 w-20 rounded-full object-cover bg-[var(--thumb-bg)] ring-2 ring-[var(--bg)]"
                      />
                    </div>
                    <div>
                      <div className="font-display font-extrabold text-base text-[var(--ink)]">
                        {otherParticipant.name}
                      </div>
                      {otherParticipant.handle && (
                        <div className="text-xs text-[var(--ink-medium)]">{otherParticipant.handle}</div>
                      )}
                    </div>
                    <p className="text-xs text-[var(--ink-medium)] max-w-xs">
                      Say hi, send a photo or voice note, or share a VIO video or Reel!
                    </p>
                    {otherParticipant.channelId && (
                      <button
                        type="button"
                        onClick={() => onOpenChannel(otherParticipant.channelId!)}
                        className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                      >
                        View Profile
                      </button>
                    )}
                  </div>
                ) : (
                  timelineItems.map((item, idx) => {
                    const prevItem = idx > 0 ? timelineItems[idx - 1] : null;
                    const nextItem = idx < timelineItems.length - 1 ? timelineItems[idx + 1] : null;
                    const showDate = shouldShowDateSeparator(prevItem?.createdAt, item.createdAt);

                    if (item.kind === 'call') {
                      const callMeta = formatCallCardMeta(item.call, currentUser.uid);
                      const isMineCall = item.call.callerId === currentUser.uid;
                      return (
                        <React.Fragment key={item.id}>
                          {showDate && (
                            <div className="flex justify-center my-3">
                              <span className="rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] px-3 py-1 text-[10px] font-semibold text-[var(--ink-medium)]">
                                {formatDateSeparator(item.createdAt)}
                              </span>
                            </div>
                          )}
                          <div className={`flex ${isMineCall ? 'justify-end' : 'justify-start'} my-1`}>
                            <div
                              className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 w-full max-w-[320px] shadow-xs ${
                                callMeta.isMissed
                                  ? 'border-rose-500/35 bg-rose-500/10'
                                  : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)]'
                              }`}
                            >
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                                  callMeta.isMissed
                                    ? 'bg-rose-500/20 text-rose-400'
                                    : 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                }`}
                              >
                                {callMeta.mode === 'video' ? (
                                  <Video className="h-4 w-4" />
                                ) : callMeta.isMissed ? (
                                  <PhoneMissed className="h-4 w-4" />
                                ) : isMineCall ? (
                                  <PhoneOutgoing className="h-4 w-4" />
                                ) : (
                                  <PhoneIncoming className="h-4 w-4" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-[var(--ink)] truncate">
                                  {callMeta.title}
                                </div>
                                <div className="mt-0.5 text-[11px] text-[var(--ink-medium)] flex items-center gap-1 min-w-0">
                                  <span className="truncate">{callMeta.subtitle}</span>
                                  <span className="shrink-0">·</span>
                                  <span className="shrink-0 whitespace-nowrap">{formatBubbleTime(item.createdAt)}</span>
                                </div>
                              </div>
                              {callMeta.canCallBack && onStartCall && !isOtherBlocked && !isIncomingRequest && (
                                <button
                                  type="button"
                                  disabled={!isOnline}
                                  onClick={() =>
                                    onStartCall({
                                      conversationId: selectedConv.id,
                                      callee: otherParticipant,
                                      mode: callMeta.mode,
                                    })
                                  }
                                  className="shrink-0 whitespace-nowrap rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm disabled:opacity-40 cursor-pointer"
                                >
                                  Call back
                                </button>
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    }

                    const msg = item.message;
                    const isMine = msg.senderId === currentUser.uid;
                    const isLastInGroup =
                      !nextItem ||
                      nextItem.kind !== 'message' ||
                      nextItem.message.senderId !== msg.senderId ||
                      nextItem.createdAt - msg.createdAt > 5 * 60_000;
                    const isFirstInGroup =
                      !prevItem ||
                      prevItem.kind !== 'message' ||
                      prevItem.message.senderId !== msg.senderId ||
                      msg.createdAt - prevItem.createdAt > 5 * 60_000 ||
                      showDate;
                    const isLastMine =
                      isMine &&
                      !combinedMessages
                        .slice(combinedMessages.findIndex((m) => m.id === msg.id) + 1)
                        .some((later) => later.senderId === currentUser.uid);
                    const delivery = deriveMessageDeliveryState(msg, selectedConv, currentUser.uid);
                    const reactionsList = Object.entries(msg.reactions || {});
                    const myReaction = msg.reactions?.[currentUser.uid];
                    const showActions = activeActionMsgId === msg.id;
                    const isSearchMatch = searchMatches.includes(msg.id);
                    const isCurrentSearchMatch = searchMatches[inChatSearchIdx] === msg.id;
                    const isBigEmoji =
                      !msg.unsent &&
                      msg.type === 'text' &&
                      !msg.replyTo &&
                      isSingleEmojiMessage(msg.text);
                    const bubbleRadius = isMine
                      ? `rounded-[22px] ${!isFirstInGroup ? 'rounded-tr-md' : ''} ${!isLastInGroup ? 'rounded-br-md' : ''}`
                      : `rounded-[22px] ${!isFirstInGroup ? 'rounded-tl-md' : ''} ${!isLastInGroup ? 'rounded-bl-md' : ''}`;

                    return (
                      <React.Fragment key={item.id}>
                        {showDate && (
                          <div className="flex justify-center my-3">
                            <span className="rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] px-3 py-1 text-[10px] font-semibold text-[var(--ink-medium)]">
                              {formatDateSeparator(msg.createdAt)}
                            </span>
                          </div>
                        )}
                        <div
                          ref={(el) => {
                            if (el) msgRefsMap.current.set(msg.id, el);
                            else msgRefsMap.current.delete(msg.id);
                          }}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} ${
                            isFirstInGroup ? 'mt-2.5' : 'mt-0.5'
                          }`}
                        >
                          <div className={`group flex items-end gap-2 max-w-[85%] sm:max-w-[70%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                            {!isMine && (
                              isLastInGroup ? (
                                <img
                                  src={otherParticipant.avatar || DEFAULT_AVATAR_URL}
                                  alt={otherParticipant.name}
                                  referrerPolicy="no-referrer"
                                  className="h-7 w-7 rounded-full object-cover shrink-0 bg-[var(--thumb-bg)]"
                                />
                              ) : (
                                <div className="h-7 w-7 shrink-0" />
                              )
                            )}

                            <div className="relative space-y-0.5">
                              {/* Reply quote */}
                              {!msg.unsent && msg.replyTo && (
                                <div
                                  className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-1.5 text-[11px] text-[var(--ink-medium)] ${
                                    isMine ? 'ml-auto' : ''
                                  }`}
                                >
                                  <div className="font-semibold text-[var(--ink)]">
                                    Replying to {msg.replyTo.senderName}
                                  </div>
                                  <div className="truncate max-w-[240px]">
                                    {msg.replyTo.text || msg.replyTo.type}
                                  </div>
                                </div>
                              )}

                              {/* Bubble */}
                              <div className="relative">
                                <div
                                  onClick={(e) => handleBubbleTap(e, msg)}
                                  onTouchStart={() => handleBubbleTouchStart(msg)}
                                  onTouchEnd={handleBubbleTouchEnd}
                                  onTouchMove={handleBubbleTouchEnd}
                                  className={`overflow-hidden transition-all select-none sm:select-text cursor-pointer ${
                                    isBigEmoji
                                      ? 'bg-transparent px-1 py-0.5'
                                      : msg.unsent
                                      ? `${bubbleRadius} border border-dashed border-[var(--ink-faint)] bg-transparent px-3.5 py-2 text-xs italic text-[var(--ink-medium)]`
                                      : isMine
                                      ? `${bubbleRadius} ${activeTheme.gradientClass} shadow-sm`
                                      : `${bubbleRadius} bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--ink)]`
                                  } ${
                                    isCurrentSearchMatch
                                      ? 'ring-2 ring-[#00CFE8]'
                                      : isSearchMatch
                                      ? 'ring-1 ring-[#155EEF]/60'
                                      : ''
                                  }`}
                                >
                                  {msg.unsent ? (
                                    <span>Message unsent</span>
                                  ) : (
                                    <>
                                      {msg.type === 'image' && msg.mediaUrl && (
                                        <img
                                          src={msg.mediaUrl}
                                          alt={msg.mediaName || 'Shared photo'}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setLightboxMedia({ url: msg.mediaUrl!, kind: 'image' });
                                          }}
                                          className="max-h-72 w-full object-cover"
                                        />
                                      )}

                                      {msg.type === 'video' && msg.mediaUrl && (
                                        <video
                                          src={msg.mediaUrl}
                                          controls
                                          playsInline
                                          onClick={(e) => e.stopPropagation()}
                                          className="max-h-72 w-full bg-black"
                                        />
                                      )}

                                      {(msg.type === 'video_share' || msg.type === 'reel_share') &&
                                        msg.sharedContent && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              if (msg.sharedContent!.kind === 'reel') {
                                                onPlayReel(msg.sharedContent!.id);
                                              } else {
                                                onPlayVideo(msg.sharedContent!.id);
                                              }
                                            }}
                                            className="block w-full min-w-[220px] max-w-[280px] text-left bg-black/15 hover:bg-black/25 transition-colors cursor-pointer"
                                          >
                                            <div className="relative aspect-video bg-black/40 overflow-hidden">
                                              {msg.sharedContent.poster && (
                                                <img
                                                  src={msg.sharedContent.poster}
                                                  alt={msg.sharedContent.title}
                                                  className="h-full w-full object-cover"
                                                />
                                              )}
                                              <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-[#080D1C] shadow-lg">
                                                  <Play className="h-4.5 w-4.5 fill-current ml-0.5" />
                                                </div>
                                              </div>
                                              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                                {msg.sharedContent.kind === 'reel' ? (
                                                  <>
                                                    <Sparkles className="h-2.5 w-2.5" /> Reel
                                                  </>
                                                ) : (
                                                  <>
                                                    <Film className="h-2.5 w-2.5" /> Video
                                                  </>
                                                )}
                                              </span>
                                            </div>
                                            <div className="px-3 py-2">
                                              <div className="text-xs font-bold line-clamp-2">
                                                {msg.sharedContent.title}
                                              </div>
                                              <div className="text-[11px] opacity-80 truncate mt-0.5">
                                                {msg.sharedContent.channelName}
                                              </div>
                                            </div>
                                          </button>
                                        )}

                                      {msg.text && (
                                        <div
                                          className={
                                            isBigEmoji
                                              ? 'text-4xl leading-none py-1'
                                              : 'px-3.5 py-2 text-sm whitespace-pre-wrap break-words leading-snug'
                                          }
                                        >
                                          {msg.text}
                                        </div>
                                      )}
                                    </>
                                  )}
                                </div>

                                {/* Double-tap floating heart burst */}
                                {heartBurstMsgId === msg.id && (
                                  <span className="pointer-events-none absolute left-1/2 top-1/2 z-20 vio-heart-pop">
                                    <Heart className="h-12 w-12 fill-rose-500 text-rose-500 drop-shadow-xl" />
                                  </span>
                                )}
                              </div>

                              {/* Reaction pills (overlapping bottom edge) */}
                              {reactionsList.length > 0 && !msg.unsent && (
                                <div className={`flex gap-1 -mt-2 relative z-10 px-2 ${isMine ? 'justify-end' : 'justify-start'}`}>
                                  {reactionsList.map(([uid, emoji]) => (
                                    <span
                                      key={uid}
                                      className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-xs shadow-sm"
                                    >
                                      {emoji}
                                    </span>
                                  ))}
                                </div>
                              )}

                            {/* Floating action bar */}
                            {showActions && !msg.unsent && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className={`mt-1 flex flex-wrap items-center gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-xl ${
                                  isMine ? 'justify-end' : 'justify-start'
                                }`}
                              >
                                {DM_QUICK_REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => {
                                      setActiveActionMsgId(null);
                                      void toggleMessageReaction(
                                        selectedConv.id,
                                        msg.id,
                                        currentUser.uid,
                                        emoji,
                                        myReaction
                                      );
                                    }}
                                    className={`h-7 w-7 rounded-full text-sm hover:bg-[var(--card-hover)] cursor-pointer ${
                                      myReaction === emoji ? 'bg-[#155EEF]/15 ring-1 ring-[#155EEF]' : ''
                                    }`}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <span className="h-4 w-px bg-[var(--border-subtle)] mx-0.5" />
                                <button
                                  type="button"
                                  title="Reply"
                                  onClick={() => {
                                    setReplyTarget({
                                      messageId: msg.id,
                                      senderId: msg.senderId,
                                      senderName: isMine ? 'yourself' : otherParticipant.name,
                                      type: msg.type,
                                      text: msg.text || msg.sharedContent?.title || msg.type,
                                    });
                                    setActiveActionMsgId(null);
                                  }}
                                  className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Reply className="h-3.5 w-3.5" />
                                </button>
                                {msg.text && (
                                  <button
                                    type="button"
                                    title="Copy"
                                    onClick={() => void handleCopyText(msg.text)}
                                    className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title={msg.localStatus ? 'Remove queued message' : 'Delete for me'}
                                  onClick={() => {
                                    setActiveActionMsgId(null);
                                    if (msg.localStatus && msg.clientId) {
                                      removeDmOutboxItem(currentUser.uid, msg.clientId);
                                      setOptimisticMessages((prev) =>
                                        prev.filter((m) => m.clientId !== msg.clientId)
                                      );
                                      setQueuedTotalCount(
                                        loadDmOutbox(currentUser.uid).filter(
                                          (i) => i.status === 'queued' || i.status === 'sending'
                                        ).length
                                      );
                                      showToast('Removed from queue.');
                                      return;
                                    }
                                    void deleteMessageForMe(selectedConv.id, msg.id, currentUser.uid).then(() =>
                                      showToast('Deleted for you.')
                                    );
                                  }}
                                  className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                                {isMine && !msg.localStatus && (
                                  <button
                                    type="button"
                                    title="Unsend"
                                    onClick={() => {
                                      setActiveActionMsgId(null);
                                      setUnsendConfirmMsg(msg);
                                    }}
                                    className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {!isMine && (
                                  <button
                                    type="button"
                                    title="Report message"
                                    onClick={() => {
                                      setActiveActionMsgId(null);
                                      setReportTarget({
                                        id: `${selectedConv.id}_${msg.id}`,
                                        type: 'dm_message',
                                        label: `Message from ${otherParticipant.name}`,
                                      });
                                    }}
                                    className="rounded-lg p-1.5 text-amber-500 hover:bg-amber-500/10 cursor-pointer"
                                  >
                                    <Flag className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Time + receipt indicator (only on last in group, failed, queued, sending, or latest mine) */}
                        {(isLastInGroup || isLastMine || delivery === 'failed' || delivery === 'queued' || delivery === 'sending') && (
                          <div
                            className={`mt-0.5 flex items-center gap-1 text-[10px] text-[var(--ink-medium)] px-1 ${
                              !isMine ? 'ml-9' : ''
                            }`}
                          >
                            <span>{formatBubbleTime(msg.createdAt)}</span>
                            {isMine && delivery === 'failed' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void executeSend({
                                    type: msg.type,
                                    text: msg.text,
                                    mediaUrl: msg.mediaUrl,
                                    mediaMimeType: msg.mediaMimeType,
                                    mediaName: msg.mediaName,
                                    sharedContent: msg.sharedContent,
                                    retryClientId: msg.clientId,
                                  })
                                }
                                className="font-bold text-rose-500 underline cursor-pointer"
                              >
                                Failed · Retry
                              </button>
                            )}
                            {isMine && delivery === 'queued' && (
                              <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-semibold">
                                <Clock className="h-3 w-3" /> Queued · waiting for net
                              </span>
                            )}
                            {isMine && delivery === 'sending' && <span>Sending...</span>}
                            {isLastMine && delivery === 'seen' && (
                              <span className="inline-flex items-center gap-0.5 text-[#00CFE8] font-semibold">
                                <CheckCheck className="h-3 w-3" /> Seen
                              </span>
                            )}
                            {isLastMine && delivery === 'delivered' && (
                              <span className="inline-flex items-center gap-0.5">
                                <CheckCheck className="h-3 w-3" /> Delivered
                              </span>
                            )}
                            {isLastMine && delivery === 'sent' && (
                              <span className="inline-flex items-center gap-0.5">
                                <Check className="h-3 w-3" /> Sent
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </React.Fragment>
                    );
                  })
                )}

                {otherTyping && (
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-medium)]">
                    <img
                      src={otherParticipant.avatar || DEFAULT_AVATAR_URL}
                      alt=""
                      className="h-6 w-6 rounded-full object-cover"
                    />
                    <div className="flex items-center gap-1 rounded-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] px-3 py-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-medium)] animate-bounce" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-medium)] animate-bounce [animation-delay:120ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-medium)] animate-bounce [animation-delay:240ms]" />
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Upload progress */}
              {uploadProgress !== null && (
                <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--surface)] flex items-center gap-3 text-xs">
                  <Loader2 className="h-4 w-4 animate-spin text-[#155EEF]" />
                  <span className="font-semibold">Uploading media ({uploadProgress}%)</span>
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--ink-faint)] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#155EEF] to-[#00CFE8]"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Blocked state OR Composer */}
              {isOtherBlocked ? (
                <div className="px-4 py-4 border-t border-[var(--border-subtle)] bg-[var(--surface)] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--ink-medium)]">
                    You blocked <strong>{otherParticipant.name}</strong>. Unblock to resume messaging.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void unblockUserDm(currentUser.uid, otherParticipant.uid).then(() =>
                        showToast(`Unblocked ${otherParticipant.name}.`)
                      )
                    }
                    className="rounded-full bg-[#155EEF] px-4 py-1.5 font-semibold text-white cursor-pointer"
                  >
                    Unblock
                  </button>
                </div>
              ) : (
                <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 sm:px-4 py-2 space-y-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shrink-0">
                  {/* Reply bar */}
                  {replyTarget && (
                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--surface)] px-3 py-1.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#155EEF] dark:text-[#00CFE8]">
                          Replying to {replyTarget.senderName}
                        </div>
                        <div className="text-[var(--ink-medium)] truncate">{replyTarget.text}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyTarget(null)}
                        className="text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {/* Emoji & Stickers picker */}
                  {showEmojiPicker && (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-2 space-y-2">
                      <div className="flex gap-1 border-b border-[var(--border-subtle)] pb-1.5">
                        <button
                          type="button"
                          onClick={() => setEmojiTab('emoji')}
                          className={`rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer ${
                            emojiTab === 'emoji'
                              ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                              : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
                          }`}
                        >
                          Emoji
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmojiTab('stickers')}
                          className={`rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer ${
                            emojiTab === 'stickers'
                              ? 'bg-[#713BFF]/15 text-[#713BFF] dark:text-[#00CFE8]'
                              : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
                          }`}
                        >
                          Stickers
                        </button>
                      </div>
                      {emojiTab === 'emoji' ? (
                        <div className="grid grid-cols-8 gap-1">
                          {DM_EMOJI_PICKER_LIST.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => setDraft((prev) => (prev + emoji).slice(0, DM_MAX_TEXT_LENGTH))}
                              className="h-8 rounded-lg text-lg hover:bg-[var(--card-hover)] cursor-pointer"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-8 gap-1">
                          {DM_STICKER_LIST.map((sticker) => (
                            <button
                              key={sticker}
                              type="button"
                              onClick={() => {
                                setShowEmojiPicker(false);
                                void executeSend({ type: 'text', text: sticker });
                              }}
                              className="h-10 rounded-xl text-2xl hover:bg-[var(--card-hover)] transition-transform hover:scale-110 cursor-pointer"
                            >
                              {sticker}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Recorded voice note preview */}
                  {recordedVoiceUrl && !isRecording && (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <audio src={recordedVoiceUrl} controls className="h-8 flex-1 min-w-0" />
                        <span className="text-[11px] font-mono text-[var(--ink-medium)] shrink-0">
                          {formatRecordingSeconds(recordedVoiceDuration)}
                        </span>
                        <button
                          type="button"
                          onClick={handleDiscardVoiceRecording}
                          aria-label="Discard voice recording"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            showToast(
                              'Voice note preview ready, but cloud audio upload requires enabling audio rules in Firebase Storage.',
                              'error'
                            );
                          }}
                          aria-label="Send voice note"
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${activeTheme.gradientClass} cursor-pointer`}
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-[10px] text-[var(--ink-medium)]">
                        Local preview only — voice message upload will activate once Firebase Storage allows audio files.
                      </p>
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,video/x-m4v"
                    onChange={(e) => void handleMediaSelected(e)}
                    className="hidden"
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*,video/*"
                    capture="environment"
                    onChange={(e) => void handleMediaSelected(e)}
                    className="hidden"
                  />

                  {/* Instagram-style Rounded Pill Composer */}
                  {isRecording ? (
                    <div className="flex items-center gap-2 rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                      <span className="text-xs font-bold text-rose-600 dark:text-rose-400 font-mono shrink-0">
                        {formatRecordingSeconds(recordingSeconds)}
                      </span>
                      <div className="flex-1 flex items-center gap-0.5 overflow-hidden px-1">
                        {Array.from({ length: 18 }).map((_, i) => (
                          <span
                            key={i}
                            className="flex-1 h-3 rounded-full bg-rose-500/50 animate-pulse"
                            style={{ animationDelay: `${(i % 6) * 110}ms` }}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleDiscardVoiceRecording}
                        aria-label="Cancel recording"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleStopVoiceRecording}
                        aria-label="Stop recording"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                      >
                        <Square className="h-3.5 w-3.5 fill-current" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-end gap-1 rounded-[26px] border border-[var(--ink-faint)] bg-[var(--surface)] px-1.5 py-1.5 focus-within:border-[#155EEF]/55 transition-colors">
                      {/* Camera shortcut */}
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        title="Camera"
                        aria-label="Open camera"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${activeTheme.gradientClass} hover:brightness-110 transition-all cursor-pointer`}
                      >
                        <Camera className="h-4.5 w-4.5" />
                      </button>

                      {/* Auto-growing Message Input */}
                      <textarea
                        ref={composerRef}
                        rows={1}
                        value={draft}
                        onChange={(e) => handleDraftChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendText();
                          }
                        }}
                        placeholder="Message..."
                        className="flex-1 min-w-0 max-h-[110px] resize-none bg-transparent px-2 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none leading-snug"
                      />

                      {draft.trim() ? (
                        <button
                          type="button"
                          onClick={() => void handleSendText()}
                          aria-label="Send message"
                          className={`flex h-9 px-3.5 shrink-0 items-center justify-center gap-1 rounded-full ${activeTheme.gradientClass} text-xs font-bold hover:brightness-110 transition-all cursor-pointer`}
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleStartVoiceRecording()}
                            title="Record voice note"
                            aria-label="Record voice note"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            <Mic className="h-5 w-5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            title="Gallery"
                            aria-label="Attach photo or video"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            <ImageIcon className="h-5 w-5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachMenu(false);
                              setShowEmojiPicker((v) => !v);
                            }}
                            title="Emoji and stickers"
                            aria-label="Toggle emoji and stickers"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            <Smile className="h-5 w-5" />
                          </button>

                          <div ref={attachMenuRef} className="relative">
                            <button
                              type="button"
                              onClick={() => {
                                setShowEmojiPicker(false);
                                setShowAttachMenu((v) => !v);
                              }}
                              title="More attachments"
                              aria-label="More attachment options"
                              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              <Plus className={`h-5 w-5 transition-transform ${showAttachMenu ? 'rotate-45' : ''}`} />
                            </button>

                            {showAttachMenu && (
                              <div className="absolute right-0 bottom-11 z-40 w-52 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAttachMenu(false);
                                    setShowSharePicker(true);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Film className="h-4 w-4 text-[#713BFF]" />
                                  <span className="font-semibold">Share VIO Video / Reel</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAttachMenu(false);
                                    fileInputRef.current?.click();
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <ImageIcon className="h-4 w-4 text-[#155EEF]" />
                                  <span className="font-semibold">Upload Photo or Video</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAttachMenu(false);
                                    cameraInputRef.current?.click();
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Camera className="h-4 w-4 text-[#00CFE8]" />
                                  <span className="font-semibold">Take Photo or Video</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* NEW MESSAGE MODAL */}
      {newChatOpen && (
        <div
          onClick={() => setNewChatOpen(false)}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h3 className="font-display text-base font-bold text-[var(--ink)]">New message</h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="rounded-full p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
                <input
                  type="text"
                  value={directorySearch}
                  onChange={(e) => setDirectorySearch(e.target.value)}
                  placeholder="Search VIO users by name or handle..."
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] py-2 pl-9 pr-3 text-sm focus:border-[#155EEF] focus:outline-none"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5 min-h-[200px]">
              {loadingDirectory ? (
                <div className="flex items-center justify-center py-10 text-xs text-[var(--ink-medium)] gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Searching creators...
                </div>
              ) : directoryUsers.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--ink-medium)]">
                  No other creators found yet.
                </div>
              ) : (
                directoryUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => void handleStartChatWithUser(u)}
                    className="w-full flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                  >
                    <img
                      src={u.avatar || DEFAULT_AVATAR_URL}
                      alt={u.name}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 rounded-full object-cover bg-[var(--thumb-bg)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-sm font-semibold text-[var(--ink)] truncate">
                        <span className="truncate">{u.name}</span>
                        {u.verified && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00CFE8]" />}
                      </div>
                      {u.handle && <div className="text-xs text-[var(--ink-medium)] truncate">{u.handle}</div>}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SHARE VIO VIDEO / REEL PICKER INSIDE CHAT */}
      {showSharePicker && (
        <div
          onClick={() => setShowSharePicker(false)}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h3 className="font-display text-base font-bold text-[var(--ink)]">Share VIO Content</h3>
              <button
                type="button"
                onClick={() => setShowSharePicker(false)}
                className="rounded-full p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex gap-2 px-5 pt-3">
              <button
                type="button"
                onClick={() => setSharePickerTab('videos')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                  sharePickerTab === 'videos'
                    ? 'bg-[#155EEF] text-white'
                    : 'bg-[var(--surface)] text-[var(--ink-medium)]'
                }`}
              >
                Videos ({videos.length})
              </button>
              <button
                type="button"
                onClick={() => setSharePickerTab('reels')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                  sharePickerTab === 'reels'
                    ? 'bg-[#713BFF] text-white'
                    : 'bg-[var(--surface)] text-[var(--ink-medium)]'
                }`}
              >
                Reels ({reels.length})
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {sharePickerTab === 'videos' ? (
                videos.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[var(--ink-medium)]">No videos available yet.</p>
                ) : (
                  videos.slice(0, 25).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setShowSharePicker(false);
                        void executeSend({
                          type: 'video_share',
                          text: draft.trim(),
                          sharedContent: {
                            kind: 'video',
                            id: v.id,
                            title: v.title,
                            poster: v.poster,
                            channelId: v.channelId,
                            channelName: channels[v.channelId]?.name || v.author || 'Creator',
                            channelAvatar: channels[v.channelId]?.avatar,
                            duration: v.duration,
                          },
                        });
                        setDraft('');
                      }}
                      className="w-full flex items-center gap-3 rounded-2xl p-2 hover:bg-[var(--card-hover)] text-left cursor-pointer"
                    >
                      <img src={v.poster} alt="" className="h-14 w-24 rounded-xl object-cover shrink-0 bg-[var(--thumb-bg)]" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink)] line-clamp-1">{v.title}</div>
                        <div className="text-xs text-[var(--ink-medium)] truncate">
                          {channels[v.channelId]?.name || v.author || 'Creator'}
                        </div>
                      </div>
                    </button>
                  ))
                )
              ) : reels.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--ink-medium)]">No Reels available yet.</p>
              ) : (
                reels.slice(0, 25).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setShowSharePicker(false);
                      void executeSend({
                        type: 'reel_share',
                        text: draft.trim(),
                        sharedContent: {
                          kind: 'reel',
                          id: r.id,
                          title: r.title,
                          poster: r.poster,
                          channelId: r.channelId,
                          channelName: channels[r.channelId]?.name || 'Creator',
                          channelAvatar: channels[r.channelId]?.avatar,
                          duration: r.duration,
                        },
                      });
                      setDraft('');
                    }}
                    className="w-full flex items-center gap-3 rounded-2xl p-2 hover:bg-[var(--card-hover)] text-left cursor-pointer"
                  >
                    <img src={r.poster} alt="" className="h-16 w-11 rounded-xl object-cover shrink-0 bg-[var(--thumb-bg)]" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--ink)] line-clamp-1">{r.title}</div>
                      <div className="text-xs text-[var(--ink-medium)] truncate">
                        {channels[r.channelId]?.name || 'Creator'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* PRIVACY SETTINGS MODAL */}
      {privacyModalOpen && privacyDraft && (
        <div
          onClick={() => setPrivacyModalOpen(false)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[var(--ink)]">Messaging Privacy</h3>
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                className="rounded-full p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 text-sm">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-[var(--ink)]">Show activity status</div>
                  <div className="text-xs text-[var(--ink-medium)]">Let others see when you are online or last seen</div>
                </div>
                <input
                  type="checkbox"
                  checked={privacyDraft.showActivityStatus}
                  onChange={(e) => setPrivacyDraft({ ...privacyDraft, showActivityStatus: e.target.checked })}
                  className="h-4 w-4 accent-[#155EEF]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-[var(--ink)]">Read receipts</div>
                  <div className="text-xs text-[var(--ink-medium)]">Show when you have seen incoming messages</div>
                </div>
                <input
                  type="checkbox"
                  checked={privacyDraft.showReadReceipts}
                  onChange={(e) => setPrivacyDraft({ ...privacyDraft, showReadReceipts: e.target.checked })}
                  className="h-4 w-4 accent-[#155EEF]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-[var(--ink)]">Message notifications</div>
                  <div className="text-xs text-[var(--ink-medium)]">Receive live in-app alerts for new DMs</div>
                </div>
                <input
                  type="checkbox"
                  checked={privacyDraft.dmNotificationsEnabled}
                  onChange={(e) => setPrivacyDraft({ ...privacyDraft, dmNotificationsEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[#155EEF]"
                />
              </label>

              <div className="space-y-1.5">
                <label className="block font-semibold text-[var(--ink)]">Who can send message requests</label>
                <select
                  value={privacyDraft.allowMessageRequests}
                  onChange={(e) =>
                    setPrivacyDraft({
                      ...privacyDraft,
                      allowMessageRequests: e.target.value as DmMessageRequestSetting,
                    })
                  }
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                >
                  <option value="everyone">Everyone on VIO Streaming</option>
                  <option value="following">Only people I follow</option>
                  <option value="none">Do not receive new requests</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingPrivacy}
                onClick={() => void handleSavePrivacy()}
                className="rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {savingPrivacy ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UNSEND CONFIRM MODAL */}
      {unsendConfirmMsg && selectedConv && (
        <div
          onClick={() => setUnsendConfirmMsg(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[var(--ink)]">Unsend message?</h3>
            <p className="text-xs text-[var(--ink-medium)] leading-relaxed">
              This removes the message content for both participants in the conversation.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnsendConfirmMsg(null)}
                className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = unsendConfirmMsg;
                  setUnsendConfirmMsg(null);
                  void unsendDmMessage(selectedConv, target, currentUser.uid).then(() =>
                    showToast('Message unsent.')
                  );
                }}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Unsend
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REPORT MODAL */}
      {reportTarget && (
        <div
          onClick={() => setReportTarget(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Report {reportTarget.label}
            </h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs"
            >
              <option>Harassment or bullying</option>
              <option>Spam or scam</option>
              <option>Hate speech</option>
              <option>Inappropriate content</option>
              <option>Impersonation</option>
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional context for reviewers..."
              className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] p-3 text-xs resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReport}
                onClick={() => void handleSubmitReport()}
                className="rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {submittingReport ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CHAT INFO & SETTINGS DRAWER */}
      {selectedConv && otherParticipant && (
        <DmChatInfoDrawer
          open={chatInfoOpen}
          onClose={() => setChatInfoOpen(false)}
          participant={otherParticipant}
          peerOnline={peerStatus.online}
          peerStatusText={peerStatus.text}
          isMuted={isMuted}
          isRestricted={isOtherRestricted}
          isBlocked={isOtherBlocked}
          canCall={Boolean(onStartCall && isOnline && !isOtherBlocked && !isIncomingRequest)}
          themeId={chatThemeId}
          disappearingMode={disappearingMode}
          messages={combinedMessages}
          onSelectTheme={handleSelectTheme}
          onSelectDisappearing={handleSelectDisappearing}
          onViewProfile={() => {
            if (otherParticipant.channelId) onOpenChannel(otherParticipant.channelId);
          }}
          onStartSearch={() => setInChatSearchOpen(true)}
          onToggleMute={() => {
            void toggleMuteConversation(selectedConv.id, currentUser.uid, !isMuted).then(() =>
              showToast(isMuted ? 'Notifications unmuted.' : 'Conversation muted.')
            );
          }}
          onOpenPrivacyControls={handleOpenPrivacyModal}
          onRequestRestrict={() =>
            setSafetyConfirm({
              action: isOtherRestricted ? 'unrestrict' : 'restrict',
              uid: otherParticipant.uid,
              name: otherParticipant.name,
            })
          }
          onRequestBlock={() =>
            setSafetyConfirm({
              action: isOtherBlocked ? 'unblock' : 'block',
              uid: otherParticipant.uid,
              name: otherParticipant.name,
            })
          }
          onRequestReport={() =>
            setReportTarget({
              id: otherParticipant.uid,
              type: 'user',
              label: otherParticipant.name,
            })
          }
          onStartCall={
            onStartCall
              ? (mode) =>
                  onStartCall({
                    conversationId: selectedConv.id,
                    callee: otherParticipant,
                    mode,
                  })
              : undefined
          }
          onOpenImage={(url) => setLightboxMedia({ url, kind: 'image' })}
          onPlayVideo={onPlayVideo}
          onPlayReel={onPlayReel}
        />
      )}

      {/* SAFETY CONFIRMATION DIALOG (Restrict / Block / Unblock / Unrestrict) */}
      {safetyConfirm && (
        <div
          onClick={() => setSafetyConfirm(null)}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              {safetyConfirm.action === 'restrict'
                ? `Restrict ${safetyConfirm.name}?`
                : safetyConfirm.action === 'unrestrict'
                ? `Unrestrict ${safetyConfirm.name}?`
                : safetyConfirm.action === 'block'
                ? `Block ${safetyConfirm.name}?`
                : `Unblock ${safetyConfirm.name}?`}
            </h3>
            <p className="text-xs text-[var(--ink-medium)] leading-relaxed">
              {safetyConfirm.action === 'restrict'
                ? 'This chat moves out of your Primary inbox into Requests and silences unread badge counts on this device. No messages are deleted.'
                : safetyConfirm.action === 'unrestrict'
                ? 'This chat will return to your Primary inbox with normal unread indicators.'
                : safetyConfirm.action === 'block'
                ? 'They will no longer be able to send you messages or start audio/video calls with you. You can unblock them anytime.'
                : 'They will be able to message and call you again.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSafetyConfirm(null)}
                className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSafetyAction()}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white cursor-pointer ${
                  safetyConfirm.action === 'block'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : safetyConfirm.action === 'restrict'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110'
                }`}
              >
                {safetyConfirm.action === 'restrict'
                  ? 'Restrict'
                  : safetyConfirm.action === 'unrestrict'
                  ? 'Unrestrict'
                  : safetyConfirm.action === 'block'
                  ? 'Block'
                  : 'Unblock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MEDIA LIGHTBOX (Smart Zoom: pinch, double-tap, pan & reset) */}
      {lightboxMedia && (
        <div
          onClick={() => setLightboxMedia(null)}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/95 p-3 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <button
            type="button"
            onClick={() => setLightboxMedia(null)}
            aria-label="Close media preview"
            className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-[96] flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          <SmartZoomImage
            src={lightboxMedia.url}
            alt="Full preview"
            className="max-h-[88dvh] max-w-[94vw]"
          />
        </div>
      )}
    </div>
  );
};
