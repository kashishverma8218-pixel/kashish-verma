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
  Phone,
  Video,
} from 'lucide-react';
import { CallMode } from '../../types/calls';
import { SmartZoomImage } from '../SmartZoomImage';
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
  const [showSharePicker, setShowSharePicker] = useState(false);
  const [sharePickerTab, setSharePickerTab] = useState<'videos' | 'reels'>('videos');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [callMenuOpen, setCallMenuOpen] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; kind: 'image' | 'video' } | null>(null);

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
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const callMenuRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);

  useEffect(() => {
    if (!callMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (callMenuRef.current && !callMenuRef.current.contains(e.target as Node)) {
        setCallMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [callMenuOpen]);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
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
  const isIncomingRequest = Boolean(
    selectedConv &&
      currentUser &&
      selectedConv.status === 'request' &&
      selectedConv.initiatorId !== currentUser.uid
  );
  const isMuted = Boolean(selectedConv && currentUser && selectedConv.mutedBy?.includes(currentUser.uid));
  const otherTyping = Boolean(currentUser && isOtherUserTyping(selectedConv, currentUser.uid));

  // Subscribe to active conversation messages
  useEffect(() => {
    if (!selectedConvId || !currentUser?.uid) {
      setMessages([]);
      setOptimisticMessages([]);
      return;
    }
    setLoadingMessages(true);
    setMessagesError(null);
    const unsub = subscribeMessages(
      selectedConvId,
      (items) => {
        setMessages(items);
        setLoadingMessages(false);
        // Clear optimistic messages once confirmed in Firestore snapshot
        const confirmedClientIds = new Set(items.map((m) => m.clientId).filter(Boolean));
        setOptimisticMessages((prev) =>
          prev.filter((m) => !m.clientId || !confirmedClientIds.has(m.clientId))
        );
      },
      (err) => {
        setMessagesError(err.message || 'Unable to load messages. Check permissions or connection.');
        setLoadingMessages(false);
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

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, optimisticMessages.length, selectedConvId]);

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
      const isReq = c.status === 'request' && c.initiatorId !== currentUser.uid;
      if (isReq) requests.push(c);
      else primary.push(c);
      if ((c.unreadCounts?.[currentUser.uid] || 0) > 0) unread.push(c);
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
  }, [conversations, currentUser, inboxTab, searchQuery, blockedUserIds]);

  const combinedMessages = useMemo(() => {
    if (!currentUser) return [];
    const visibleRemote = messages.filter((m) => !m.deletedFor?.includes(currentUser.uid));
    return [...visibleRemote, ...optimisticMessages];
  }, [messages, optimisticMessages, currentUser]);

  const handleDraftChange = (value: string) => {
    setDraft(value.slice(0, DM_MAX_TEXT_LENGTH));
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

    const clientId = params.retryClientId || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const recipientId = selectedConv.participantIds.find((id) => id !== currentUser.uid) || '';
    const optimistic: DmMessage = {
      id: `msg_${clientId}`,
      conversationId: selectedConv.id,
      senderId: currentUser.uid,
      recipientId,
      type: params.type,
      text: params.text,
      mediaUrl: params.mediaUrl,
      mediaMimeType: params.mediaMimeType,
      mediaName: params.mediaName,
      sharedContent: params.sharedContent,
      replyTo: replyTarget || undefined,
      reactions: {},
      deletedFor: [],
      unsent: false,
      clientId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      localStatus: 'sending',
    };

    setOptimisticMessages((prev) => [...prev.filter((m) => m.clientId !== clientId), optimistic]);
    const currentReply = replyTarget;
    setReplyTarget(null);

    try {
      await sendDmMessage({
        conversation: selectedConv,
        senderId: currentUser.uid,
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send';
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
    setShowEmojiPicker(false);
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

  return (
    <div className="mx-auto max-w-[1600px] h-[calc(100vh-56px)] md:h-[calc(100vh-56px)] flex flex-col bg-[var(--bg)] pb-[60px] md:pb-0">
      {/* Offline banner */}
      {!isOnline && (
        <div className="flex items-center justify-center gap-2 bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
          <WifiOff className="h-3.5 w-3.5" />
          <span>You are offline. Messages will reconnect automatically when internet returns.</span>
        </div>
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
                    <div className="relative shrink-0">
                      <img
                        src={other.avatar || DEFAULT_AVATAR_URL}
                        alt={other.name}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-full object-cover bg-[var(--thumb-bg)]"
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
              {/* Chat Header */}
              <div className="flex items-center justify-between gap-3 px-3 sm:px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedConvId(null)}
                    aria-label="Back to inbox"
                    className="md:hidden flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (otherParticipant.channelId) onOpenChannel(otherParticipant.channelId);
                    }}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <img
                        src={otherParticipant.avatar || DEFAULT_AVATAR_URL}
                        alt={otherParticipant.name}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full object-cover bg-[var(--thumb-bg)]"
                      />
                      {peerStatus.online && !otherTyping && !isOtherBlocked && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-[var(--surface-elevated)]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-sm font-bold text-[var(--ink)] truncate">
                          {otherParticipant.name}
                        </span>
                        {otherParticipant.verified && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00CFE8]" />
                        )}
                      </div>
                      <div
                        className={`text-[11px] truncate ${
                          otherTyping
                            ? 'font-semibold text-[#155EEF] dark:text-[#00CFE8]'
                            : 'text-[var(--ink-medium)]'
                        }`}
                      >
                        {isOtherBlocked ? 'Blocked' : peerStatus.text || otherParticipant.handle || 'Direct Message'}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Instagram-style Call Menu + Thread Menu */}
                <div className="flex items-center gap-1 shrink-0">
                  {onStartCall && !isOtherBlocked && !isIncomingRequest && (
                    <div ref={callMenuRef} className="relative">
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          setCallMenuOpen((v) => !v);
                        }}
                        aria-label={`Call ${otherParticipant.name}`}
                        aria-expanded={callMenuOpen}
                        title={isOnline ? 'Audio or Video Call' : 'Reconnect to place a call'}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] disabled:opacity-45 transition-colors cursor-pointer"
                      >
                        <Phone className="h-[19px] w-[19px]" />
                      </button>

                      {callMenuOpen && (
                        <div
                          role="menu"
                          aria-label="Call options"
                          className="absolute right-0 top-11 z-40 w-52 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl text-xs animate-in fade-in slide-in-from-top-1 duration-150"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setCallMenuOpen(false);
                              onStartCall({
                                conversationId: selectedConv.id,
                                callee: otherParticipant,
                                mode: 'video',
                              });
                            }}
                            className="flex w-full items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] text-left transition-colors cursor-pointer"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white">
                              <Video className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-[var(--ink)]">Video Call</div>
                              <div className="text-[10px] text-[var(--ink-medium)]">Start a video call</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setCallMenuOpen(false);
                              onStartCall({
                                conversationId: selectedConv.id,
                                callee: otherParticipant,
                                mode: 'audio',
                              });
                            }}
                            className="mt-0.5 flex w-full items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] text-left transition-colors cursor-pointer"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]">
                              <Phone className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-[var(--ink)]">Audio Call</div>
                              <div className="text-[10px] text-[var(--ink-medium)]">Start a voice call</div>
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setCallMenuOpen(false);
                        setHeaderMenuOpen((v) => !v);
                      }}
                      aria-label="Conversation options"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      <MoreVertical className="h-5 w-5" />
                    </button>
                  {headerMenuOpen && (
                    <div className="absolute right-0 top-11 z-40 w-52 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl text-xs">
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
                          if (isOtherBlocked) {
                            void unblockUserDm(currentUser.uid, otherParticipant.uid).then(() =>
                              showToast(`Unblocked ${otherParticipant.name}.`)
                            );
                          } else {
                            void blockUserDm(currentUser.uid, otherParticipant.uid).then(() =>
                              showToast(`Blocked ${otherParticipant.name}.`)
                            );
                          }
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
                        void blockUserDm(currentUser.uid, otherParticipant.uid).then(() => {
                          setSelectedConvId(null);
                          showToast(`Blocked ${otherParticipant.name}.`);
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
                ) : combinedMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center space-y-2">
                    <img
                      src={otherParticipant.avatar || DEFAULT_AVATAR_URL}
                      alt={otherParticipant.name}
                      referrerPolicy="no-referrer"
                      className="h-16 w-16 rounded-full object-cover bg-[var(--thumb-bg)]"
                    />
                    <div className="font-bold text-sm text-[var(--ink)]">{otherParticipant.name}</div>
                    <p className="text-xs text-[var(--ink-medium)] max-w-xs">
                      No messages yet. Say hi or share a VIO video or Reel!
                    </p>
                  </div>
                ) : (
                  combinedMessages.map((msg, idx) => {
                    const isMine = msg.senderId === currentUser.uid;
                    const isLastMine =
                      isMine &&
                      !combinedMessages.slice(idx + 1).some((later) => later.senderId === currentUser.uid);
                    const delivery = deriveMessageDeliveryState(msg, selectedConv, currentUser.uid);
                    const reactionsList = Object.entries(msg.reactions || {});
                    const myReaction = msg.reactions?.[currentUser.uid];
                    const showActions = activeActionMsgId === msg.id;

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div className={`group flex items-end gap-2 max-w-[85%] sm:max-w-[70%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                          {!isMine && (
                            <img
                              src={otherParticipant.avatar || DEFAULT_AVATAR_URL}
                              alt={otherParticipant.name}
                              referrerPolicy="no-referrer"
                              className="h-7 w-7 rounded-full object-cover shrink-0 bg-[var(--thumb-bg)]"
                            />
                          )}

                          <div className="relative space-y-1">
                            {/* Reply quote */}
                            {!msg.unsent && msg.replyTo && (
                              <div
                                className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-1.5 text-[11px] text-[var(--ink-medium)] ${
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
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!msg.unsent) setActiveActionMsgId(showActions ? null : msg.id);
                              }}
                              className={`rounded-2xl overflow-hidden transition-all cursor-pointer ${
                                msg.unsent
                                  ? 'border border-dashed border-[var(--ink-faint)] bg-transparent px-3.5 py-2 text-xs italic text-[var(--ink-medium)]'
                                  : isMine
                                  ? 'bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white shadow-sm'
                                  : 'bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--ink)]'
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
                                    <div className="px-3.5 py-2 text-sm whitespace-pre-wrap break-words leading-snug">
                                      {msg.text}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>

                            {/* Reaction pills */}
                            {reactionsList.length > 0 && !msg.unsent && (
                              <div className={`flex gap-1 ${isMine ? 'justify-end' : 'justify-start'}`}>
                                {reactionsList.map(([uid, emoji]) => (
                                  <span
                                    key={uid}
                                    className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-xs shadow-xs"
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
                                  title="Delete for me"
                                  onClick={() => {
                                    setActiveActionMsgId(null);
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

                        {/* Time + receipt indicator */}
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
                      </div>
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
                <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 sm:px-4 py-2.5 space-y-2 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
                  {/* Reply bar */}
                  {replyTarget && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-1.5 text-xs">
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

                  {/* Emoji picker */}
                  {showEmojiPicker && (
                    <div className="grid grid-cols-8 gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-2">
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
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,video/x-m4v"
                    onChange={(e) => void handleMediaSelected(e)}
                    className="hidden"
                  />

                  <div className="flex items-center gap-1.5 rounded-full border border-[var(--ink-faint)] bg-[var(--surface)] px-2 py-1">
                    <button
                      type="button"
                      onClick={() => setShowEmojiPicker((v) => !v)}
                      title="Emoji"
                      aria-label="Toggle emoji picker"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <Smile className="h-5 w-5" />
                    </button>

                    <input
                      type="text"
                      value={draft}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendText();
                        }
                      }}
                      placeholder="Message..."
                      className="flex-1 min-w-0 bg-transparent px-1.5 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach photo or video"
                      aria-label="Attach photo or video"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <ImageIcon className="h-5 w-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowSharePicker(true)}
                      title="Share VIO Video or Reel"
                      aria-label="Share VIO Video or Reel"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[#713BFF] cursor-pointer"
                    >
                      <Film className="h-5 w-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSendText()}
                      disabled={!draft.trim()}
                      aria-label="Send message"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white hover:brightness-110 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-default"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  </div>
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
