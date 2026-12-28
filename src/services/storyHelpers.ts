import {
  STORY_ALLOWED_IMAGE_TYPES,
  STORY_ALLOWED_VIDEO_TYPES,
  STORY_MAX_CAPTION_LENGTH,
  STORY_MAX_DURATION_SEC,
  STORY_MAX_IMAGE_BYTES,
  STORY_MAX_OVERLAYS,
  STORY_MAX_PRIVACY_LIST_SIZE,
  STORY_MAX_REPLY_LENGTH,
  STORY_MAX_STICKERS,
  STORY_MAX_VIDEO_BYTES,
  STORY_MIN_DURATION_SEC,
  STORY_TTL_MS,
  StoryItem,
  StoryMediaType,
  StoryPrivacySettings,
  StoryReplySetting,
  StorySticker,
  StoryTextOverlay,
  StoryVisibility,
} from '../types/stories';

const SAFE_STORY_ID_RE = /^[a-zA-Z0-9_-]{1,256}$/;

export function isValidStoryId(id: string): boolean {
  return typeof id === 'string' && SAFE_STORY_ID_RE.test(id);
}

export function isSafeStoryMediaUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 4096) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isOwnedStoryStoragePath(storagePath: string, ownerId: string): boolean {
  if (typeof storagePath !== 'string' || !ownerId) return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.length > 1024 || trimmed.includes('..')) return false;
  const parts = trimmed.split('/');
  return parts.length >= 3 && parts[0] === 'stories' && parts[1] === ownerId;
}

export function validateStoryMediaFile(
  file: Pick<File, 'name' | 'type' | 'size'>
): { ok: true; mediaType: StoryMediaType; contentType: string } | { ok: false; error: string } {
  const mime = (file.type || '').toLowerCase().trim();
  const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';

  let resolvedMime = mime;
  if (!resolvedMime) {
    if (ext === 'jpg' || ext === 'jpeg') resolvedMime = 'image/jpeg';
    else if (ext === 'png') resolvedMime = 'image/png';
    else if (ext === 'webp') resolvedMime = 'image/webp';
    else if (ext === 'gif') resolvedMime = 'image/gif';
    else if (ext === 'mp4') resolvedMime = 'video/mp4';
    else if (ext === 'mov') resolvedMime = 'video/quicktime';
    else if (ext === 'webm') resolvedMime = 'video/webm';
    else if (ext === 'm4v') resolvedMime = 'video/x-m4v';
  }

  // Normalize image/jpg -> image/jpeg for consistent Storage contentType
  const isImage = (STORY_ALLOWED_IMAGE_TYPES as readonly string[]).includes(resolvedMime);
  const isVideo = (STORY_ALLOWED_VIDEO_TYPES as readonly string[]).includes(resolvedMime);

  if (!isImage && !isVideo) {
    return {
      ok: false,
      error: 'Unsupported format. Please choose a JPG, PNG, WebP, GIF image or MP4, MOV, WebM video.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'Selected media file is empty.' };
  }
  if (isImage && file.size > STORY_MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Story image exceeds the 10 MB limit.' };
  }
  if (isVideo && file.size > STORY_MAX_VIDEO_BYTES) {
    return { ok: false, error: 'Story video exceeds the 50 MB limit.' };
  }

  return {
    ok: true,
    mediaType: isImage ? 'image' : 'video',
    contentType: resolvedMime === 'image/jpg' ? 'image/jpeg' : resolvedMime,
  };
}

export function sanitizeStoryText(text: string, maxLen = STORY_MAX_CAPTION_LENGTH): string {
  if (typeof text !== 'string') return '';
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function sanitizeStoryReply(text: string): string {
  return sanitizeStoryText(text, STORY_MAX_REPLY_LENGTH);
}

export function clampStoryDuration(seconds: number, mediaType: StoryMediaType): number {
  const fallback = mediaType === 'video' ? 15 : 5;
  if (!Number.isFinite(seconds)) return fallback;
  return Math.min(STORY_MAX_DURATION_SEC, Math.max(STORY_MIN_DURATION_SEC, Math.round(seconds)));
}

export function clampOverlays(overlays: StoryTextOverlay[]): StoryTextOverlay[] {
  return overlays
    .slice(0, STORY_MAX_OVERLAYS)
    .map((o) => ({
      id: String(o.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `txt_${Date.now()}`,
      text: sanitizeStoryText(o.text, 180),
      color: /^#[0-9a-fA-F]{3,8}$/.test(o.color) ? o.color : '#FFFFFF',
      bgStyle: ['none', 'solid', 'translucent', 'gradient'].includes(o.bgStyle) ? o.bgStyle : 'none',
      x: Math.min(95, Math.max(5, Number.isFinite(o.x) ? o.x : 50)),
      y: Math.min(92, Math.max(8, Number.isFinite(o.y) ? o.y : 50)),
      scale: Math.min(2.5, Math.max(0.5, Number.isFinite(o.scale) ? o.scale : 1)),
      rotation: Math.min(45, Math.max(-45, Number.isFinite(o.rotation) ? o.rotation : 0)),
      fontSize: Math.min(44, Math.max(14, Number.isFinite(o.fontSize) ? Math.round(o.fontSize) : 24)),
    }))
    .filter((o) => o.text.length > 0);
}

export function clampStickers(stickers: StorySticker[]): StorySticker[] {
  return stickers
    .slice(0, STORY_MAX_STICKERS)
    .map((s) => ({
      id: String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `stk_${Date.now()}`,
      content: sanitizeStoryText(s.content, 32),
      kind: s.kind === 'badge' ? ('badge' as const) : ('emoji' as const),
      x: Math.min(95, Math.max(5, Number.isFinite(s.x) ? s.x : 50)),
      y: Math.min(92, Math.max(8, Number.isFinite(s.y) ? s.y : 50)),
      scale: Math.min(2.5, Math.max(0.5, Number.isFinite(s.scale) ? s.scale : 1)),
      rotation: Math.min(45, Math.max(-45, Number.isFinite(s.rotation) ? s.rotation : 0)),
    }))
    .filter((s) => s.content.length > 0);
}

export function isStoryExpired(story: Pick<StoryItem, 'expiresAt'>, now = Date.now()): boolean {
  return !Number.isFinite(story.expiresAt) || story.expiresAt <= now;
}

export function computeStoryExpiresAt(createdAt: number): number {
  return createdAt + STORY_TTL_MS;
}

export function formatStoryRelativeTime(timestamp: number, now = Date.now()): string {
  const diffMs = Math.max(0, now - timestamp);
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return '1d';
}

export function formatStoryTimeRemaining(expiresAt: number, now = Date.now()): string {
  const remMs = expiresAt - now;
  if (remMs <= 0) return 'Expired';
  const remMin = Math.ceil(remMs / 60_000);
  if (remMin < 60) return `${remMin}m left`;
  const remHr = Math.floor(remMin / 60);
  return `${remHr}h left`;
}

export function createDefaultStoryPrivacy(uid: string): StoryPrivacySettings {
  return {
    uid,
    defaultVisibility: 'public',
    closeFriendsIds: [],
    hiddenFromIds: [],
    allowReplies: 'everyone',
    updatedAt: 0,
  };
}

export function sanitizePrivacyUidList(list: string[], selfUid: string): string[] {
  const out = new Set<string>();
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim();
    if (!clean || clean === selfUid || clean.length > 128 || !isValidStoryId(clean)) continue;
    out.add(clean);
    if (out.size >= STORY_MAX_PRIVACY_LIST_SIZE) break;
  }
  return Array.from(out);
}

/**
 * Pure authorization evaluator mirroring firestore.rules for testing & client pre-flight checks.
 * Never rely on this alone — Firestore Security Rules enforce the real backend gate.
 */
export function evaluateStoryAccess(params: {
  story: Pick<StoryItem, 'ownerId' | 'channelId' | 'visibility' | 'expiresAt' | 'allowReplies'>;
  viewerUid: string | null;
  isBlockedEitherWay?: boolean;
  isHiddenFromViewer?: boolean;
  isFollower?: boolean;
  isCloseFriend?: boolean;
  isAdmin?: boolean;
  now?: number;
}): { canView: boolean; canReply: boolean; reason?: string } {
  const {
    story,
    viewerUid,
    isBlockedEitherWay = false,
    isHiddenFromViewer = false,
    isFollower = false,
    isCloseFriend = false,
    isAdmin = false,
    now = Date.now(),
  } = params;

  if (isAdmin) {
    return { canView: true, canReply: Boolean(viewerUid) && story.allowReplies !== 'off' };
  }
  if (viewerUid && viewerUid === story.ownerId) {
    return { canView: true, canReply: false, reason: 'Cannot reply to your own story.' };
  }
  if (isStoryExpired(story, now)) {
    return { canView: false, canReply: false, reason: 'This story has expired.' };
  }
  if (story.visibility === 'private') {
    return { canView: false, canReply: false, reason: 'This story is private.' };
  }
  if (viewerUid && isBlockedEitherWay) {
    return { canView: false, canReply: false, reason: 'Story unavailable.' };
  }
  if (viewerUid && isHiddenFromViewer) {
    return { canView: false, canReply: false, reason: 'Story unavailable.' };
  }

  let canView = false;
  if (story.visibility === 'public') {
    canView = true;
  } else if (story.visibility === 'followers') {
    canView = Boolean(viewerUid && isFollower);
  } else if (story.visibility === 'close_friends') {
    canView = Boolean(viewerUid && isCloseFriend);
  }

  if (!canView) {
    return { canView: false, canReply: false, reason: 'You do not have permission to view this story.' };
  }

  let canReply = false;
  if (viewerUid && story.allowReplies === 'everyone') {
    canReply = true;
  } else if (viewerUid && story.allowReplies === 'followers') {
    canReply = isFollower;
  }

  return { canView: true, canReply };
}

export function getVisibilityLabel(visibility: StoryVisibility): string {
  switch (visibility) {
    case 'public':
      return 'Public';
    case 'followers':
      return 'Followers';
    case 'close_friends':
      return 'Close Friends';
    case 'private':
      return 'Only Me';
  }
}

export function getReplySettingLabel(setting: StoryReplySetting): string {
  switch (setting) {
    case 'everyone':
      return 'Everyone who can view';
    case 'followers':
      return 'Followers only';
    case 'off':
      return 'Off';
  }
}

/**
 * Sliding-window client-side rate limiter to curb spam uploads, reactions, and replies.
 * Firestore Rules also enforce cooldown timestamps via /storyRateLimits/{uid}.
 */
export class StoryRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(
    scope: 'upload' | 'reaction' | 'reply' | 'view',
    now = Date.now()
  ): { allowed: true } | { allowed: false; retryAfterMs: number; reason: string } {
    const limits: Record<typeof scope, { max: number; windowMs: number; minIntervalMs: number; msg: string }> = {
      upload: {
        max: 12,
        windowMs: 60 * 60 * 1000,
        minIntervalMs: 2_500,
        msg: 'Please wait a moment before uploading another story.',
      },
      reaction: {
        max: 25,
        windowMs: 60 * 1000,
        minIntervalMs: 300,
        msg: 'Slow down with reactions for a second.',
      },
      reply: {
        max: 12,
        windowMs: 60 * 1000,
        minIntervalMs: 800,
        msg: 'Please wait a moment before sending another reply.',
      },
      view: {
        max: 120,
        windowMs: 60 * 1000,
        minIntervalMs: 100,
        msg: 'Too many view requests.',
      },
    };

    const cfg = limits[scope];
    const prev = (this.buckets.get(scope) || []).filter((ts) => now - ts < cfg.windowMs);
    const last = prev[prev.length - 1];
    if (last !== undefined && now - last < cfg.minIntervalMs) {
      return { allowed: false, retryAfterMs: cfg.minIntervalMs - (now - last), reason: cfg.msg };
    }
    if (prev.length >= cfg.max) {
      return {
        allowed: false,
        retryAfterMs: Math.max(500, cfg.windowMs - (now - prev[0])),
        reason: cfg.msg,
      };
    }
    prev.push(now);
    this.buckets.set(scope, prev);
    return { allowed: true };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const defaultStoryRateLimiter = new StoryRateLimiter();
