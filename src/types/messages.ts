export type DmMessageType = 'text' | 'image' | 'video' | 'video_share' | 'reel_share';

export type DmConversationStatus = 'active' | 'request';

export type DmDeliveryState = 'queued' | 'sending' | 'sent' | 'delivered' | 'seen' | 'failed';

export type DmMessageRequestSetting = 'everyone' | 'following' | 'none';

export interface DmParticipantProfile {
  uid: string;
  channelId?: string;
  name: string;
  handle: string;
  avatar: string;
  verified?: boolean;
}

export interface DmSharedContent {
  kind: 'video' | 'reel';
  id: string;
  title: string;
  poster: string;
  channelId?: string;
  channelName: string;
  channelAvatar?: string;
  duration?: number;
}

export interface DmReplyPreview {
  messageId: string;
  senderId: string;
  senderName: string;
  type: DmMessageType;
  text: string;
}

export interface DmMessage {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  type: DmMessageType;
  text: string;
  mediaUrl?: string;
  mediaStoragePath?: string;
  mediaMimeType?: string;
  mediaName?: string;
  mediaSize?: number;
  sharedContent?: DmSharedContent;
  replyTo?: DmReplyPreview;
  reactions: Record<string, string>; // uid -> emoji
  deletedFor: string[];
  unsent: boolean;
  clientId?: string;
  createdAt: number;
  updatedAt: number;
  // Client-only optimistic/offline/retry state
  localStatus?: 'queued' | 'sending' | 'failed';
  localError?: string;
}

export interface DmConversation {
  id: string;
  participantIds: string[]; // length 2 for 1-to-1 DM
  participantProfiles: Record<string, DmParticipantProfile>;
  status: DmConversationStatus;
  initiatorId: string;
  requestAcceptedBy: string[];
  lastMessageId?: string;
  lastMessageText: string;
  lastMessageType: DmMessageType | 'unsent' | 'none';
  lastMessageSenderId?: string;
  lastMessageAt: number;
  unreadCounts: Record<string, number>;
  lastReadAt: Record<string, number>;
  lastDeliveredAt: Record<string, number>;
  typing: Record<string, number>;
  mutedBy: string[];
  hiddenFor?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface DmPresenceSettings {
  uid: string;
  online: boolean;
  lastSeen: number;
  showActivityStatus: boolean;
  showOnlineStatus?: boolean;
  showLastActive?: boolean;
  showTypingIndicators?: boolean;
  showReadReceipts: boolean;
  allowMessageRequests: DmMessageRequestSetting;
  allowUnknownRequests?: boolean;
  allowGroupInvites?: DmMessageRequestSetting;
  dmNotificationsEnabled: boolean;
  updatedAt: number;
}

export interface DmBlockRecord {
  id: string;
  blockerId: string;
  blockedId: string;
  createdAt: number;
}

export interface DmDirectoryUser {
  uid: string;
  channelId: string;
  name: string;
  handle: string;
  avatar: string;
  verified: boolean;
}

export interface DmIncomingNotification {
  id: string;
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  preview: string;
  createdAt: number;
}

export const DM_MAX_TEXT_LENGTH = 2000;
export const DM_MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const DM_MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
export const DM_ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'] as const;
export const DM_ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'] as const;
export const DM_TYPING_ACTIVE_WINDOW_MS = 6000;
export const DM_ONLINE_WINDOW_MS = 2 * 60 * 1000;
export const DM_QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👍'] as const;
export const DM_EMOJI_PICKER_LIST = [
  '😀', '😂', '😍', '🥰', '😎', '🤩', '😊', '🙏',
  '🔥', '❤️', '💜', '💙', '💯', '👏', '🎉', '✨',
  '😮', '😢', '😅', '🤔', '🙌', '👀', '🎬', '🎥',
  '🎵', '⚡', '🚀', '💬', '👍', '👎', '🤝', '💪',
] as const;
