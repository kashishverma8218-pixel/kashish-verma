import {
  DM_ALLOWED_IMAGE_TYPES,
  DM_ALLOWED_VIDEO_TYPES,
  DM_MAX_IMAGE_BYTES,
  DM_MAX_TEXT_LENGTH,
  DM_MAX_VIDEO_BYTES,
  DM_ONLINE_WINDOW_MS,
  DM_TYPING_ACTIVE_WINDOW_MS,
  DmConversation,
  DmDeliveryState,
  DmMessage,
  DmMessageType,
  DmParticipantProfile,
  DmPresenceSettings,
} from '../types/messages';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,200}$/;

/**
 * Deterministic 1-to-1 conversation ID so two users always share one unique thread.
 */
export function getDirectConversationId(uidA: string, uidB: string): string {
  const a = uidA.trim();
  const b = uidB.trim();
  if (!a || !b) throw new Error('Both participant user IDs are required.');
  if (a === b) throw new Error('You cannot start a direct message with yourself.');
  const [first, second] = [a, b].sort();
  return `dm_${first}_${second}`;
}

export function getDmBlockDocId(blockerId: string, blockedId: string): string {
  return `${blockerId.trim()}__${blockedId.trim()}`;
}

export function isValidDmId(id: string): boolean {
  return SAFE_ID_RE.test(id);
}

/**
 * Validates uploaded DM image or video file before hitting Storage.
 */
export function validateDmMediaFile(
  file: Pick<File, 'name' | 'type' | 'size'>
): { ok: true; kind: 'image' | 'video'; contentType: string } | { ok: false; error: string } {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  let resolvedMime = mime;
  if (!resolvedMime) {
    if (['jpg', 'jpeg'].includes(ext)) resolvedMime = 'image/jpeg';
    else if (ext === 'png') resolvedMime = 'image/png';
    else if (ext === 'webp') resolvedMime = 'image/webp';
    else if (ext === 'gif') resolvedMime = 'image/gif';
    else if (ext === 'mp4') resolvedMime = 'video/mp4';
    else if (ext === 'mov') resolvedMime = 'video/quicktime';
    else if (ext === 'webm') resolvedMime = 'video/webm';
    else if (ext === 'm4v') resolvedMime = 'video/x-m4v';
  }

  const isImage = (DM_ALLOWED_IMAGE_TYPES as readonly string[]).includes(resolvedMime);
  const isVideo = (DM_ALLOWED_VIDEO_TYPES as readonly string[]).includes(resolvedMime);

  if (!isImage && !isVideo) {
    return {
      ok: false,
      error: 'Unsupported file type. Share JPG, PNG, WebP, GIF images or MP4, MOV, WebM videos.',
    };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Selected file is empty.' };
  }
  if (isImage && file.size > DM_MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Image exceeds the 5 MB limit for Direct Messages.' };
  }
  if (isVideo && file.size > DM_MAX_VIDEO_BYTES) {
    return { ok: false, error: 'Video exceeds the 50 MB limit for Direct Messages.' };
  }

  return { ok: true, kind: isImage ? 'image' : 'video', contentType: resolvedMime };
}

/**
 * Sliding-window client-side rate limiter to curb DM spam / accidental double-bursts.
 * Server-side enforcement should also run in production rules / Cloud Functions.
 */
export class DmRateLimiter {
  private timestamps: number[] = [];
  private readonly maxPerWindow: number;
  private readonly windowMs: number;
  private readonly minIntervalMs: number;

  constructor(maxPerWindow = 12, windowMs = 10_000, minIntervalMs = 350) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
    this.minIntervalMs = minIntervalMs;
  }

  check(now = Date.now()): { allowed: true } | { allowed: false; retryAfterMs: number; reason: string } {
    this.timestamps = this.timestamps.filter((ts) => now - ts < this.windowMs);
    const last = this.timestamps[this.timestamps.length - 1];
    if (last !== undefined && now - last < this.minIntervalMs) {
      return {
        allowed: false,
        retryAfterMs: this.minIntervalMs - (now - last),
        reason: 'Please slow down a moment before sending another message.',
      };
    }
    if (this.timestamps.length >= this.maxPerWindow) {
      const oldest = this.timestamps[0];
      return {
        allowed: false,
        retryAfterMs: Math.max(500, this.windowMs - (now - oldest)),
        reason: 'Too many messages sent quickly. Please wait a few seconds.',
      };
    }
    this.timestamps.push(now);
    return { allowed: true };
  }

  reset(): void {
    this.timestamps = [];
  }
}

export const defaultDmRateLimiter = new DmRateLimiter();

export function deriveMessageDeliveryState(
  message: DmMessage,
  conversation: DmConversation | null,
  currentUserId: string
): DmDeliveryState {
  if (message.localStatus === 'failed') return 'failed';
  if (message.localStatus === 'queued') return 'queued';
  if (message.localStatus === 'sending') return 'sending';
  if (message.senderId !== currentUserId || !conversation) return 'sent';

  const otherId = conversation.participantIds.find((id) => id !== currentUserId);
  if (!otherId) return 'sent';

  const otherReadAt = conversation.lastReadAt?.[otherId] || 0;
  if (otherReadAt >= message.createdAt) return 'seen';

  const otherDeliveredAt = conversation.lastDeliveredAt?.[otherId] || 0;
  if (otherDeliveredAt >= message.createdAt) return 'delivered';

  return 'sent';
}

export function isOtherUserTyping(
  conversation: DmConversation | null,
  currentUserId: string,
  now = Date.now()
): boolean {
  if (!conversation) return false;
  const otherId = conversation.participantIds.find((id) => id !== currentUserId);
  if (!otherId) return false;
  const typedAt = conversation.typing?.[otherId] || 0;
  return typedAt > 0 && now - typedAt < DM_TYPING_ACTIVE_WINDOW_MS;
}

export function formatPresenceLabel(
  presence: DmPresenceSettings | null,
  now = Date.now()
): { online: boolean; text: string } {
  if (!presence || presence.showActivityStatus === false) {
    return { online: false, text: '' };
  }
  const allowOnline = presence.showOnlineStatus !== false;
  const allowLastActive = presence.showLastActive !== false;
  if (!allowOnline && !allowLastActive) {
    return { online: false, text: '' };
  }
  if (presence.online && now - presence.lastSeen < DM_ONLINE_WINDOW_MS) {
    if (!allowOnline) return { online: false, text: '' };
    return { online: true, text: 'Active now' };
  }
  if (!allowLastActive || !presence.lastSeen) return { online: false, text: '' };
  const diffMs = Math.max(0, now - presence.lastSeen);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return { online: false, text: 'Active just now' };
  if (diffMin < 60) return { online: false, text: `Active ${diffMin}m ago` };
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return { online: false, text: `Active ${diffHr}h ago` };
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return { online: false, text: `Active ${diffDay}d ago` };
  return { online: false, text: '' };
}

export function canUserSendMessageRequest(
  recipientPrivacy: DmPresenceSettings | null,
  isRecipientFollowingSender: boolean,
  recipientName = 'This user'
): { allowed: true } | { allowed: false; reason: string } {
  if (!recipientPrivacy) return { allowed: true };
  if (recipientPrivacy.allowMessageRequests === 'none') {
    return {
      allowed: false,
      reason: `${recipientName} is not accepting new message requests right now.`,
    };
  }
  if (recipientPrivacy.allowMessageRequests === 'following' && !isRecipientFollowingSender) {
    return {
      allowed: false,
      reason: `${recipientName} only accepts messages from people they follow.`,
    };
  }
  if (recipientPrivacy.allowUnknownRequests === false && !isRecipientFollowingSender) {
    return {
      allowed: false,
      reason: `${recipientName} has disabled message requests from unknown users.`,
    };
  }
  return { allowed: true };
}

export function formatMessagePreview(type: DmMessageType | 'unsent' | 'none', text: string): string {
  const snippet = text.trim().slice(0, 120);
  if (type === 'unsent') return 'Message unsent';
  if (type === 'image') return snippet ? `📷 ${snippet}` : '📷 Photo';
  if (type === 'video') return snippet ? `🎬 ${snippet}` : '🎬 Video';
  if (type === 'video_share') return snippet ? `▶️ ${snippet}` : '▶️ Shared a video';
  if (type === 'reel_share') return snippet ? `✨ ${snippet}` : '✨ Shared a Reel';
  return snippet;
}

export function formatRelativeMessageTime(ts?: number): string {
  if (!ts) return '';
  const diffMs = Date.now() - ts;
  if (diffMs < 45_000) return 'now';
  const min = Math.floor(diffMs / 60_000);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function sanitizeDmText(input: string): string {
  return input.replace(/\u0000/g, '').trim().slice(0, DM_MAX_TEXT_LENGTH);
}

export function computeTotalUnreadDmCount(
  conversations: DmConversation[],
  currentUserId: string,
  blockedUserIds: Set<string> = new Set()
): number {
  return conversations.reduce((total, conv) => {
    const otherId = conv.participantIds.find((id) => id !== currentUserId);
    if (otherId && blockedUserIds.has(otherId)) return total;
    if (conv.mutedBy?.includes(currentUserId)) return total;
    return total + Math.max(0, conv.unreadCounts?.[currentUserId] || 0);
  }, 0);
}

export function getParticipantOtherThan(
  conv: DmConversation,
  currentUserId: string
): DmParticipantProfile | null {
  const otherId = conv.participantIds.find((id) => id !== currentUserId);
  if (!otherId) return null;
  return (
    conv.participantProfiles?.[otherId] || {
      uid: otherId,
      name: 'VIO User',
      handle: '',
      avatar: '',
    }
  );
}

export function createDefaultPresence(uid: string): DmPresenceSettings {
  return {
    uid,
    online: true,
    lastSeen: Date.now(),
    showActivityStatus: true,
    showOnlineStatus: true,
    showLastActive: true,
    showTypingIndicators: true,
    showReadReceipts: true,
    allowMessageRequests: 'everyone',
    allowUnknownRequests: true,
    allowGroupInvites: 'everyone',
    dmNotificationsEnabled: true,
    updatedAt: Date.now(),
  };
}
