import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Globe,
  Heart,
  Lock,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Send,
  Shield,
  Star,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  STORY_QUICK_REACTIONS,
  StoryItem,
  StoryReactionRecord,
  StoryReplyRecord,
  StoryTrayGroup,
  StoryViewRecord,
} from '../../types/stories';
import {
  formatStoryRelativeTime,
  formatStoryTimeRemaining,
} from '../../services/storyHelpers';
import {
  deleteStory,
  fetchMyStoryReaction,
  fetchStoryOwnerInsights,
  markStorySeen,
  reactToStory,
  replyToStory,
} from '../../services/storyService';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';

interface StoryViewerModalProps {
  isOpen: boolean;
  groups: StoryTrayGroup[];
  initialGroupIndex: number;
  currentUser: {
    uid: string;
    displayName: string;
    handle?: string;
    photoURL?: string;
  } | null;
  onClose: () => void;
  onStorySeen: (storyId: string) => void;
  onStoryDeleted: (storyId: string) => void;
  onOpenAddStory: () => void;
  onOpenPrivacy: () => void;
  onOpenAuth: () => void;
  onSendReplyAsDm?: (story: StoryItem, text: string) => Promise<void>;
}

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  isOpen,
  groups,
  initialGroupIndex,
  currentUser,
  onClose,
  onStorySeen,
  onStoryDeleted,
  onOpenAddStory,
  onOpenPrivacy,
  onOpenAuth,
  onSendReplyAsDm,
}) => {
  const [groupIndex, setGroupIndex] = useState(initialGroupIndex);
  const [storyIndex, setStoryIndex] = useState(0);
  const [progress, setProgress] = useState(0); // 0..1
  const [isPaused, setIsPaused] = useState(false);
  const [isHeld, setIsHeld] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [myReaction, setMyReaction] = useState<string | null>(null);
  const [showInsights, setShowInsights] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsTab, setInsightsTab] = useState<'views' | 'reactions' | 'replies'>('views');
  const [views, setViews] = useState<StoryViewRecord[]>([]);
  const [reactions, setReactions] = useState<StoryReactionRecord[]>([]);
  const [replies, setReplies] = useState<StoryReplyRecord[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pointerDownAtRef = useRef<number>(0);
  const holdTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const progressRef = useRef<number>(0);

  useEffect(() => {
    if (!isOpen) return;
    setGroupIndex(Math.min(Math.max(0, initialGroupIndex), Math.max(0, groups.length - 1)));
    setStoryIndex(0);
    setProgress(0);
    progressRef.current = 0;
    setIsPaused(false);
    setShowInsights(false);
    setConfirmDelete(false);
    setReplyText('');
    setFeedback(null);
  }, [isOpen, initialGroupIndex, groups.length]);

  const activeGroup = groups[groupIndex] || null;
  const activeStory = activeGroup?.stories[storyIndex] || null;
  const isOwner = Boolean(currentUser?.uid && activeStory && currentUser.uid === activeStory.ownerId);

  const effectivelyPaused = isPaused || isHeld || showInsights || confirmDelete || replyText.length > 0;

  const showToast = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setFeedback({ text, tone });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 2400);
  }, []);

  const goNext = useCallback(() => {
    if (!activeGroup) {
      onClose();
      return;
    }
    if (storyIndex < activeGroup.stories.length - 1) {
      setStoryIndex((i) => i + 1);
      setProgress(0);
      progressRef.current = 0;
      setConfirmDelete(false);
      setShowInsights(false);
      return;
    }
    if (groupIndex < groups.length - 1) {
      setGroupIndex((g) => g + 1);
      setStoryIndex(0);
      setProgress(0);
      progressRef.current = 0;
      setConfirmDelete(false);
      setShowInsights(false);
      return;
    }
    onClose();
  }, [activeGroup, storyIndex, groupIndex, groups.length, onClose]);

  const goPrev = useCallback(() => {
    if (storyIndex > 0) {
      setStoryIndex((i) => i - 1);
      setProgress(0);
      progressRef.current = 0;
      setConfirmDelete(false);
      setShowInsights(false);
      return;
    }
    if (groupIndex > 0) {
      const prevGroup = groups[groupIndex - 1];
      setGroupIndex((g) => g - 1);
      setStoryIndex(Math.max(0, (prevGroup?.stories.length || 1) - 1));
      setProgress(0);
      progressRef.current = 0;
      setConfirmDelete(false);
      setShowInsights(false);
      return;
    }
    setProgress(0);
    progressRef.current = 0;
  }, [storyIndex, groupIndex, groups]);

  // Mark story seen & load own reaction or owner insights
  useEffect(() => {
    if (!isOpen || !activeStory) return;
    setProgress(0);
    progressRef.current = 0;
    setMyReaction(null);
    setViews([]);
    setReactions([]);
    setReplies([]);
    onStorySeen(activeStory.id);

    if (currentUser?.uid) {
      markStorySeen({
        story: { id: activeStory.id, ownerId: activeStory.ownerId },
        viewerUid: currentUser.uid,
        viewerName: currentUser.displayName,
        viewerHandle: currentUser.handle || '',
        viewerAvatar: currentUser.photoURL || '',
      }).catch(() => {});

      if (currentUser.uid === activeStory.ownerId) {
        setInsightsLoading(true);
        fetchStoryOwnerInsights(activeStory.id, currentUser.uid)
          .then((res) => {
            setViews(res.views);
            setReactions(res.reactions);
            setReplies(res.replies);
          })
          .finally(() => setInsightsLoading(false));
      } else {
        fetchMyStoryReaction(activeStory.id, currentUser.uid)
          .then((emoji) => setMyReaction(emoji))
          .catch(() => {});
      }
    }
  }, [isOpen, activeStory?.id, currentUser?.uid]);

  // Sync video playback with pause/mute state
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeStory || activeStory.mediaType !== 'video') return;
    vid.muted = isMuted;
    if (effectivelyPaused) {
      vid.pause();
    } else {
      vid.play().catch(() => {});
    }
  }, [effectivelyPaused, isMuted, activeStory?.id]);

  // Progress timer for images (and video fallback if video metadata hasn't fired)
  useEffect(() => {
    if (!isOpen || !activeStory || effectivelyPaused) return;

    const durationMs = Math.max(3000, (activeStory.durationSeconds || 5) * 1000);
    lastFrameRef.current = performance.now();

    const tick = (now: number) => {
      const dt = now - lastFrameRef.current;
      lastFrameRef.current = now;

      if (activeStory.mediaType === 'video' && videoRef.current && videoRef.current.duration > 0) {
        const ratio = Math.min(1, videoRef.current.currentTime / videoRef.current.duration);
        progressRef.current = ratio;
        setProgress(ratio);
        if (videoRef.current.ended) {
          goNext();
          return;
        }
      } else {
        const next = Math.min(1, progressRef.current + dt / durationMs);
        progressRef.current = next;
        setProgress(next);
        if (next >= 1) {
          goNext();
          return;
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [isOpen, activeStory?.id, activeStory?.mediaType, activeStory?.durationSeconds, effectivelyPaused, goNext]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      } else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((m) => !m);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, goNext, goPrev]);

  const handleStagePointerDown = () => {
    pointerDownAtRef.current = Date.now();
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      setIsHeld(true);
    }, 170);
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    const elapsed = Date.now() - pointerDownAtRef.current;
    const wasHeld = isHeld || elapsed >= 220;
    setIsHeld(false);
    if (wasHeld || showInsights || confirmDelete) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.3) goPrev();
    else goNext();
  };

  const handleReact = async (emoji: string) => {
    if (!activeStory) return;
    if (!currentUser?.uid) {
      onOpenAuth();
      return;
    }
    try {
      setMyReaction(emoji);
      await reactToStory({
        storyId: activeStory.id,
        reactorUid: currentUser.uid,
        reactorName: currentUser.displayName,
        reactorHandle: currentUser.handle || '',
        reactorAvatar: currentUser.photoURL || '',
        emoji,
      });
      showToast(`Reacted ${emoji}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send reaction.', 'err');
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStory || !replyText.trim()) return;
    if (!currentUser?.uid) {
      onOpenAuth();
      return;
    }
    const text = replyText.trim();
    setReplySending(true);
    try {
      await replyToStory({
        story: { id: activeStory.id, ownerId: activeStory.ownerId },
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        senderHandle: currentUser.handle || '',
        senderAvatar: currentUser.photoURL || '',
        text,
      });
      // Optionally mirror reply into Direct Messages (best-effort)
      if (onSendReplyAsDm) {
        onSendReplyAsDm(activeStory, text).catch(() => {});
      }
      setReplyText('');
      showToast('Reply sent');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send reply.', 'err');
    } finally {
      setReplySending(false);
    }
  };

  const handleDelete = async () => {
    if (!activeStory || !isOwner) return;
    setDeleting(true);
    try {
      await deleteStory({
        id: activeStory.id,
        ownerId: activeStory.ownerId,
        storagePath: activeStory.storagePath,
      });
      onStoryDeleted(activeStory.id);
      setConfirmDelete(false);
      showToast('Story deleted');
      if (activeGroup && activeGroup.stories.length <= 1) {
        onClose();
      } else {
        setStoryIndex((i) => Math.max(0, i - 1));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete story.', 'err');
    } finally {
      setDeleting(false);
    }
  };

  if (!isOpen || !activeGroup || !activeStory) return null;

  const canReply =
    !isOwner &&
    activeStory.allowReplies !== 'off';

  const visibilityBadge = (() => {
    switch (activeStory.visibility) {
      case 'close_friends':
        return { label: 'Close Friends', icon: Star, cls: 'bg-emerald-500 text-white' };
      case 'followers':
        return { label: 'Followers', icon: Users, cls: 'bg-[#155EEF]/85 text-white' };
      case 'private':
        return { label: 'Only Me', icon: Lock, cls: 'bg-slate-700/90 text-white' };
      default:
        return { label: 'Public', icon: Globe, cls: 'bg-black/45 text-white/90' };
    }
  })();
  const VisibilityIcon = visibilityBadge.icon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${activeStory.authorName}'s story`}
      className="fixed inset-0 z-[130] bg-black flex items-center justify-center select-none"
    >
      {/* Desktop prev/next group buttons */}
      {groupIndex > 0 && (
        <button
          type="button"
          onClick={goPrev}
          aria-label="Previous story"
          className="hidden md:flex absolute left-6 h-11 w-11 rounded-full bg-white/15 hover:bg-white/25 text-white items-center justify-center backdrop-blur-md cursor-pointer z-20"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
      )}
      {groupIndex < groups.length - 1 && (
        <button
          type="button"
          onClick={goNext}
          aria-label="Next story"
          className="hidden md:flex absolute right-6 h-11 w-11 rounded-full bg-white/15 hover:bg-white/25 text-white items-center justify-center backdrop-blur-md cursor-pointer z-20"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      )}

      {/* Main 9:16 Story Frame */}
      <div className="relative w-full h-full md:h-[92vh] md:max-w-[440px] md:rounded-3xl overflow-hidden bg-[#080D1C] shadow-2xl flex flex-col">
        {/* Progress Bars */}
        <div className="absolute top-0 left-0 right-0 z-30 px-2.5 pt-2.5 sm:pt-3 pt-safe bg-gradient-to-b from-black/75 via-black/35 to-transparent pb-6 pointer-events-none">
          <div className="flex gap-1 mb-2.5">
            {activeGroup.stories.map((s, idx) => {
              const fill =
                idx < storyIndex ? 100 : idx === storyIndex ? Math.round(progress * 1000) / 10 : 0;
              return (
                <div
                  key={s.id}
                  className="h-[2.5px] flex-1 rounded-full bg-white/30 overflow-hidden"
                >
                  <div
                    className="h-full bg-white rounded-full transition-none"
                    style={{ width: `${fill}%` }}
                  />
                </div>
              );
            })}
          </div>

          {/* Header */}
          <div className="flex items-center justify-between gap-2 pointer-events-auto">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={activeStory.authorAvatar || DEFAULT_AVATAR_URL}
                alt={activeStory.authorName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover ring-2 ring-white/40 shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold text-white truncate">
                    {activeStory.authorName}
                  </span>
                  {activeStory.authorVerified && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#00CFE8] shrink-0" />
                  )}
                  <span className="text-[11px] font-medium text-white/75 shrink-0">
                    {formatStoryRelativeTime(activeStory.createdAt)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${visibilityBadge.cls}`}
                  >
                    <VisibilityIcon className="h-2.5 w-2.5" />
                    {visibilityBadge.label}
                  </span>
                  <span className="text-[10px] text-white/65">
                    {formatStoryTimeRemaining(activeStory.expiresAt)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                aria-label={isPaused ? 'Play story' : 'Pause story'}
                className="h-9 w-9 rounded-full bg-black/35 hover:bg-black/55 text-white flex items-center justify-center cursor-pointer"
              >
                {effectivelyPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>

              {activeStory.mediaType === 'video' && (
                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  aria-label={isMuted ? 'Unmute story audio' : 'Mute story audio'}
                  className="h-9 w-9 rounded-full bg-black/35 hover:bg-black/55 text-white flex items-center justify-center cursor-pointer"
                >
                  {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label="Delete story"
                  className="h-9 w-9 rounded-full bg-black/35 hover:bg-rose-600/80 text-white flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Close story viewer"
                className="h-9 w-9 rounded-full bg-black/35 hover:bg-black/55 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Media Stage (Tap left/right to navigate, hold to pause) */}
        <div
          className="relative flex-1 w-full h-full flex items-center justify-center bg-black overflow-hidden touch-manipulation"
          onPointerDown={handleStagePointerDown}
          onPointerUp={handleStagePointerUp}
          onPointerLeave={() => {
            if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
            setIsHeld(false);
          }}
          onPointerCancel={() => {
            if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
            setIsHeld(false);
          }}
        >
          {activeStory.mediaType === 'video' ? (
            <video
              ref={videoRef}
              key={activeStory.id}
              src={activeStory.mediaUrl}
              poster={activeStory.thumbnailUrl}
              playsInline
              autoPlay
              muted={isMuted}
              onEnded={goNext}
              className="w-full h-full object-cover"
            />
          ) : (
            <img
              key={activeStory.id}
              src={activeStory.mediaUrl}
              alt={activeStory.caption || 'Story'}
              draggable={false}
              className="w-full h-full object-cover"
            />
          )}

          {/* Text Overlays (safe React text rendering) */}
          {activeStory.textOverlays?.map((overlay) => {
            const bgClass =
              overlay.bgStyle === 'solid'
                ? 'bg-black/80 px-3 py-1.5 rounded-xl'
                : overlay.bgStyle === 'translucent'
                ? 'bg-white/20 backdrop-blur-md px-3 py-1.5 rounded-xl'
                : overlay.bgStyle === 'gradient'
                ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-3 py-1.5 rounded-xl'
                : 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]';

            return (
              <div
                key={overlay.id}
                className={`absolute pointer-events-none max-w-[85%] text-center font-bold break-words leading-snug ${bgClass}`}
                style={{
                  left: `${overlay.x}%`,
                  top: `${overlay.y}%`,
                  color: overlay.color,
                  fontSize: `${overlay.fontSize}px`,
                  transform: `translate(-50%, -50%) scale(${overlay.scale}) rotate(${overlay.rotation}deg)`,
                }}
              >
                {overlay.text}
              </div>
            );
          })}

          {/* Stickers */}
          {activeStory.stickers?.map((sticker) => (
            <div
              key={sticker.id}
              className={`absolute pointer-events-none select-none ${
                sticker.kind === 'badge'
                  ? 'rounded-full bg-white/95 text-[#080D1C] px-3.5 py-1.5 text-sm font-extrabold shadow-xl'
                  : 'text-4xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]'
              }`}
              style={{
                left: `${sticker.x}%`,
                top: `${sticker.y}%`,
                transform: `translate(-50%, -50%) scale(${sticker.scale}) rotate(${sticker.rotation}deg)`,
              }}
            >
              {sticker.content}
            </div>
          ))}

          {/* Caption Gradient */}
          {activeStory.caption && (
            <div className="pointer-events-none absolute bottom-20 left-0 right-0 px-4">
              <p className="inline-block max-w-full rounded-2xl bg-black/55 backdrop-blur-sm px-3.5 py-2 text-sm text-white leading-snug break-words">
                {activeStory.caption}
              </p>
            </div>
          )}

          {/* Toast feedback */}
          {feedback && (
            <div
              className={`absolute top-24 left-1/2 -translate-x-1/2 z-40 rounded-full px-4 py-1.5 text-xs font-bold shadow-xl ${
                feedback.tone === 'err' ? 'bg-rose-600 text-white' : 'bg-white text-[#080D1C]'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>

        {/* Bottom Controls */}
        <div className="absolute bottom-0 left-0 right-0 z-30 px-3 pt-4 pb-3 pb-safe bg-gradient-to-t from-black/85 via-black/45 to-transparent">
          {isOwner ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowInsights(true)}
                className="flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white px-4 py-2.5 text-xs font-bold cursor-pointer"
              >
                <Eye className="h-4 w-4" />
                <span>{views.length} {views.length === 1 ? 'Viewer' : 'Viewers'}</span>
                {(reactions.length > 0 || replies.length > 0) && (
                  <span className="text-[#00CFE8]">
                    · {reactions.length + replies.length} activity
                  </span>
                )}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacy();
                  }}
                  aria-label="Story privacy"
                  className="h-10 w-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-md cursor-pointer"
                >
                  <Shield className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAddStory();
                  }}
                  aria-label="Add another story"
                  className="h-10 px-3.5 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white text-xs font-bold flex items-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Add
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Quick Emoji Reactions */}
              <div className="flex items-center justify-between px-1">
                {STORY_QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => void handleReact(emoji)}
                    aria-label={`React with ${emoji}`}
                    className={`h-10 w-10 rounded-full flex items-center justify-center text-xl transition-transform active:scale-125 cursor-pointer ${
                      myReaction === emoji
                        ? 'bg-white/30 ring-2 ring-[#00CFE8] scale-110'
                        : 'bg-white/10 hover:bg-white/20'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              {/* Reply Input */}
              {canReply && (
                <form onSubmit={handleSendReply} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value.slice(0, 500))}
                    placeholder={`Reply to ${activeStory.authorName}...`}
                    className="flex-1 h-11 rounded-full border border-white/30 bg-black/35 backdrop-blur-md px-4 text-sm text-white placeholder:text-white/65 focus:outline-none focus:border-[#00CFE8]"
                  />
                  <button
                    type="submit"
                    disabled={replySending || !replyText.trim()}
                    aria-label="Send story reply"
                    className="h-11 w-11 shrink-0 rounded-full bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white flex items-center justify-center disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Inline Delete Confirmation */}
        {confirmDelete && (
          <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="w-full max-w-xs rounded-2xl bg-[var(--surface-elevated)] text-[var(--ink)] p-5 shadow-2xl border border-[var(--border-subtle)] space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold">Delete this story?</h3>
                <p className="text-xs text-[var(--ink-medium)]">
                  This permanently removes the story along with its viewers, reactions, and replies.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-9 px-4 rounded-full text-xs font-semibold hover:bg-[var(--card-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="h-9 px-4 rounded-full text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                >
                  {deleting ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Owner-Only Private Insights Sheet */}
        {showInsights && isOwner && (
          <div
            className="absolute inset-0 z-50 bg-black/60 flex flex-col justify-end"
            onClick={() => setShowInsights(false)}
          >
            <div
              className="max-h-[68%] rounded-t-3xl bg-[var(--surface-elevated)] text-[var(--ink)] border-t border-[var(--border-subtle)] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 text-[#155EEF] dark:text-[#00CFE8]" />
                  Private Story Activity
                </h3>
                <button
                  type="button"
                  onClick={() => setShowInsights(false)}
                  aria-label="Close viewers sheet"
                  className="h-8 w-8 rounded-full flex items-center justify-center hover:bg-[var(--card-hover)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] px-2">
                {[
                  { id: 'views' as const, label: `Viewers (${views.length})`, icon: Eye },
                  { id: 'reactions' as const, label: `Reactions (${reactions.length})`, icon: Heart },
                  { id: 'replies' as const, label: `Replies (${replies.length})`, icon: MessageCircle },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInsightsTab(t.id)}
                      className={`py-2.5 flex items-center justify-center gap-1 text-[11px] font-semibold border-b-2 cursor-pointer ${
                        insightsTab === t.id
                          ? 'border-[#155EEF] text-[#155EEF] dark:border-[#00CFE8] dark:text-[#00CFE8]'
                          : 'border-transparent text-[var(--ink-medium)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {insightsLoading ? (
                  <p className="py-6 text-center text-xs text-[var(--ink-medium)]">Loading activity...</p>
                ) : insightsTab === 'views' ? (
                  views.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[var(--ink-medium)]">
                      No viewers yet. Only you can see this list.
                    </p>
                  ) : (
                    views.map((v) => (
                      <div key={v.viewerUid} className="flex items-center gap-3 p-2 rounded-xl bg-[var(--surface)]">
                        <img
                          src={v.viewerAvatar || DEFAULT_AVATAR_URL}
                          alt={v.viewerName}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 rounded-full object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold truncate">{v.viewerName}</div>
                          {v.viewerHandle && (
                            <div className="text-[11px] text-[var(--ink-medium)] truncate">{v.viewerHandle}</div>
                          )}
                        </div>
                        <span className="text-[10px] text-[var(--ink-medium)] shrink-0">
                          {formatStoryRelativeTime(v.viewedAt)}
                        </span>
                      </div>
                    ))
                  )
                ) : insightsTab === 'reactions' ? (
                  reactions.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[var(--ink-medium)]">No reactions yet.</p>
                  ) : (
                    reactions.map((r) => (
                      <div key={r.reactorUid} className="flex items-center gap-3 p-2 rounded-xl bg-[var(--surface)]">
                        <img
                          src={r.reactorAvatar || DEFAULT_AVATAR_URL}
                          alt={r.reactorName}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 rounded-full object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold truncate">{r.reactorName}</div>
                          <div className="text-[10px] text-[var(--ink-medium)]">
                            {formatStoryRelativeTime(r.updatedAt)}
                          </div>
                        </div>
                        <span className="text-2xl">{r.emoji}</span>
                      </div>
                    ))
                  )
                ) : replies.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--ink-medium)]">No replies yet.</p>
                ) : (
                  replies.map((rep) => (
                    <div key={rep.id} className="flex items-start gap-3 p-2.5 rounded-xl bg-[var(--surface)]">
                      <img
                        src={rep.senderAvatar || DEFAULT_AVATAR_URL}
                        alt={rep.senderName}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-full object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold truncate">{rep.senderName}</span>
                          <span className="text-[10px] text-[var(--ink-medium)] shrink-0">
                            {formatStoryRelativeTime(rep.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--ink)] mt-0.5 break-words">{rep.text}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
