export type StoryMediaType = 'image' | 'video';

export type StoryVisibility = 'public' | 'followers' | 'close_friends' | 'private';

export type StoryReplySetting = 'everyone' | 'followers' | 'off';

export type StoryTextBgStyle = 'none' | 'solid' | 'translucent' | 'gradient';

export interface StoryTextOverlay {
  id: string;
  text: string;
  color: string;
  bgStyle: StoryTextBgStyle;
  x: number; // 0-100 percentage of stage width
  y: number; // 0-100 percentage of stage height
  scale: number; // 0.5 - 2.5
  rotation: number; // -45 to 45 degrees
  fontSize: number; // 14 - 44 px
}

export interface StorySticker {
  id: string;
  content: string; // Emoji or short sticker text
  kind: 'emoji' | 'badge';
  x: number; // 0-100 percentage
  y: number; // 0-100 percentage
  scale: number; // 0.5 - 2.5
  rotation: number; // -45 to 45 degrees
}

export interface StoryItem {
  id: string;
  ownerId: string;
  channelId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  authorVerified: boolean;
  mediaType: StoryMediaType;
  mediaUrl: string;
  storagePath: string;
  thumbnailUrl?: string;
  caption: string;
  textOverlays: StoryTextOverlay[];
  stickers: StorySticker[];
  durationSeconds: number; // 3..60 seconds
  hasAudio: boolean;
  visibility: StoryVisibility;
  allowReplies: StoryReplySetting;
  createdAt: number;
  expiresAt: number; // strictly createdAt + 86_400_000 (24h)
  expiresAtTimestamp?: unknown; // Firestore Timestamp for native TTL auto-deletion
  updatedAt: number;
}

export interface StoryAuthorSummary {
  ownerId: string;
  channelId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  authorVerified: boolean;
  latestStoryAt: number;
  latestExpiresAt: number;
  storyCount: number;
  hasPublicStory: boolean;
  hasFollowersStory: boolean;
  hasCloseFriendsStory: boolean;
  updatedAt: number;
}

export interface StoryPrivacySettings {
  uid: string;
  defaultVisibility: StoryVisibility;
  closeFriendsIds: string[];
  hiddenFromIds: string[];
  allowReplies: StoryReplySetting;
  updatedAt: number;
}

export interface StoryViewRecord {
  viewerUid: string;
  storyId: string;
  viewerName: string;
  viewerHandle: string;
  viewerAvatar: string;
  viewedAt: number;
}

export interface StoryReactionRecord {
  reactorUid: string;
  storyId: string;
  reactorName: string;
  reactorHandle: string;
  reactorAvatar: string;
  emoji: string;
  createdAt: number;
  updatedAt: number;
}

export interface StoryReplyRecord {
  id: string;
  storyId: string;
  storyOwnerId: string;
  senderId: string;
  senderName: string;
  senderHandle: string;
  senderAvatar: string;
  text: string;
  createdAt: number;
}

export interface StoryTrayGroup {
  author: StoryAuthorSummary;
  stories: StoryItem[];
  hasUnseen: boolean;
  isOwn: boolean;
}

// Shared validation constants synchronized verbatim with firestore.rules & storage.rules
export const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const STORY_DEFAULT_IMAGE_DURATION_SEC = 5;
export const STORY_MIN_DURATION_SEC = 3;
export const STORY_MAX_DURATION_SEC = 60;
export const STORY_MAX_CAPTION_LENGTH = 500;
export const STORY_MAX_REPLY_LENGTH = 500;
export const STORY_MAX_OVERLAYS = 15;
export const STORY_MAX_STICKERS = 20;
export const STORY_MAX_PRIVACY_LIST_SIZE = 500;
export const STORY_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const STORY_MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

export const STORY_ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const STORY_ALLOWED_VIDEO_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
] as const;

export const STORY_QUICK_REACTIONS = ['❤️', '🔥', '😂', '😮', '😢', '👏'] as const;

export const STORY_STICKER_BADGES = [
  '✨ New',
  '🔥 Vibe',
  '📍 Live Now',
  '🎵 Sound On',
  '💯 Mood',
  '🎬 BTS',
  '⭐ Featured',
  '💜 VIO',
] as const;
