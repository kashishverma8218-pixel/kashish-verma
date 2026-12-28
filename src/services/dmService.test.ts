import assert from 'node:assert/strict';
import {
  canUserSendMessageRequest,
  computeTotalUnreadDmCount,
  createDefaultPresence,
  deriveMessageDeliveryState,
  DmRateLimiter,
  formatMessagePreview,
  formatPresenceLabel,
  getDirectConversationId,
  getDmBlockDocId,
  isOtherUserTyping,
  isValidDmId,
  sanitizeDmText,
  validateDmMediaFile,
} from './dmHelpers';
import { DmConversation, DmMessage, DmPresenceSettings } from '../types/messages';
import {
  DM_MAX_IMAGE_BYTES,
  DM_MAX_TEXT_LENGTH,
  DM_MAX_VIDEO_BYTES,
  DM_ONLINE_WINDOW_MS,
  DM_TYPING_ACTIVE_WINDOW_MS,
} from '../types/messages';

function makeConversation(overrides: Partial<DmConversation> = {}): DmConversation {
  const now = 1_700_000_000_000;
  return {
    id: getDirectConversationId('userA', 'userB'),
    participantIds: ['userA', 'userB'],
    participantProfiles: {
      userA: { uid: 'userA', name: 'Alice', handle: '@alice', avatar: '' },
      userB: { uid: 'userB', name: 'Bob', handle: '@bob', avatar: '' },
    },
    status: 'active',
    initiatorId: 'userA',
    requestAcceptedBy: ['userA', 'userB'],
    lastMessageText: 'Hello',
    lastMessageType: 'text',
    lastMessageAt: now,
    unreadCounts: { userA: 0, userB: 1 },
    lastReadAt: { userA: now, userB: 0 },
    lastDeliveredAt: { userA: now, userB: 0 },
    typing: {},
    mutedBy: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<DmMessage> = {}): DmMessage {
  const now = 1_700_000_000_000;
  return {
    id: 'msg_1',
    conversationId: getDirectConversationId('userA', 'userB'),
    senderId: 'userA',
    recipientId: 'userB',
    type: 'text',
    text: 'Hey!',
    reactions: {},
    deletedFor: [],
    unsent: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

// 1. Deterministic conversation & block IDs
assert.equal(
  getDirectConversationId('uid_b', 'uid_a'),
  getDirectConversationId('uid_a', 'uid_b'),
  'Conversation ID must be order-independent'
);
assert.equal(getDirectConversationId('userA', 'userB'), 'dm_userA_userB');
assert.throws(() => getDirectConversationId('userA', 'userA'), /yourself/i);
assert.throws(() => getDirectConversationId('userA', '   '), /required/i);
assert.equal(getDmBlockDocId('blocker1', 'blocked2'), 'blocker1__blocked2');
assert.equal(isValidDmId('dm_userA_userB'), true);
assert.equal(isValidDmId('bad/id'), false);
assert.equal(isValidDmId(''), false);

// 2. Media validation
assert.deepEqual(
  validateDmMediaFile({ name: 'photo.jpg', type: 'image/jpeg', size: 1024 }),
  { ok: true, kind: 'image', contentType: 'image/jpeg' }
);
assert.deepEqual(
  validateDmMediaFile({ name: 'clip.mp4', type: '', size: 2048 }),
  { ok: true, kind: 'video', contentType: 'video/mp4' }
);
assert.equal(
  validateDmMediaFile({ name: 'script.exe', type: 'application/octet-stream', size: 512 }).ok,
  false
);
assert.equal(
  validateDmMediaFile({ name: 'empty.png', type: 'image/png', size: 0 }).ok,
  false
);
assert.equal(
  validateDmMediaFile({ name: 'huge.png', type: 'image/png', size: DM_MAX_IMAGE_BYTES + 1 }).ok,
  false
);
assert.equal(
  validateDmMediaFile({ name: 'huge.mp4', type: 'video/mp4', size: DM_MAX_VIDEO_BYTES + 1 }).ok,
  false
);

// 3. Rate limiter (min interval + sliding window + reset)
const limiter = new DmRateLimiter(3, 10_000, 350);
assert.equal(limiter.check(1000).allowed, true);
assert.equal(limiter.check(1100).allowed, false, 'Should block burst below min interval');
assert.equal(limiter.check(1500).allowed, true);
assert.equal(limiter.check(2000).allowed, true);
assert.equal(limiter.check(2500).allowed, false, 'Should block above window cap');
assert.equal(limiter.check(11_100).allowed, true, 'Should allow once window expires');
limiter.reset();
assert.equal(limiter.check(11_200).allowed, true, 'Should allow immediately after reset');

// 4. Delivery states
const baseConv = makeConversation();
const baseMsg = makeMessage({ createdAt: 5000 });
assert.equal(deriveMessageDeliveryState(makeMessage({ localStatus: 'sending' }), baseConv, 'userA'), 'sending');
assert.equal(deriveMessageDeliveryState(makeMessage({ localStatus: 'failed' }), baseConv, 'userA'), 'failed');
assert.equal(deriveMessageDeliveryState(baseMsg, makeConversation({ lastDeliveredAt: { userA: 5000, userB: 4000 }, lastReadAt: { userA: 5000, userB: 0 } }), 'userA'), 'sent');
assert.equal(deriveMessageDeliveryState(baseMsg, makeConversation({ lastDeliveredAt: { userA: 5000, userB: 5000 }, lastReadAt: { userA: 5000, userB: 4000 } }), 'userA'), 'delivered');
assert.equal(deriveMessageDeliveryState(baseMsg, makeConversation({ lastDeliveredAt: { userA: 5000, userB: 5000 }, lastReadAt: { userA: 5000, userB: 5001 } }), 'userA'), 'seen');

// 5. Typing indicator
assert.equal(isOtherUserTyping(makeConversation({ typing: { userB: 10_000 } }), 'userA', 10_000 + DM_TYPING_ACTIVE_WINDOW_MS - 100), true);
assert.equal(isOtherUserTyping(makeConversation({ typing: { userB: 10_000 } }), 'userA', 10_000 + DM_TYPING_ACTIVE_WINDOW_MS + 100), false);
assert.equal(isOtherUserTyping(makeConversation({ typing: { userA: 10_000 } }), 'userA', 10_100), false);

// 6. Presence formatting & privacy toggle
const now = 1_700_000_000_000;
const presenceBase: DmPresenceSettings = {
  uid: 'userB',
  online: true,
  lastSeen: now - 10_000,
  showActivityStatus: true,
  showReadReceipts: true,
  allowMessageRequests: 'everyone',
  dmNotificationsEnabled: true,
  updatedAt: now,
};
assert.deepEqual(formatPresenceLabel(presenceBase, now), { online: true, text: 'Active now' });
assert.deepEqual(formatPresenceLabel({ ...presenceBase, showActivityStatus: false }, now), { online: false, text: '' });
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: false, lastSeen: now - 5 * 60_000 }, now),
  { online: false, text: 'Active 5m ago' }
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: true, lastSeen: now - DM_ONLINE_WINDOW_MS - 1000 }, now),
  { online: false, text: 'Active 2m ago' }
);

// 7. Preview & sanitization
assert.equal(formatMessagePreview('unsent', 'secret'), 'Message unsent');
assert.equal(formatMessagePreview('image', ''), '📷 Photo');
assert.equal(formatMessagePreview('video', ''), '🎬 Video');
assert.equal(formatMessagePreview('video_share', 'My VIO Video'), '▶️ My VIO Video');
assert.equal(formatMessagePreview('reel_share', 'Cool Reel'), '✨ Cool Reel');
assert.equal(sanitizeDmText('  hello\u0000world  '), 'helloworld');
assert.equal(sanitizeDmText('a'.repeat(DM_MAX_TEXT_LENGTH + 50)).length, DM_MAX_TEXT_LENGTH);

// 8. Total unread count excluding muted & blocked conversations
const convs: DmConversation[] = [
  makeConversation({ id: 'dm_userA_userB', participantIds: ['userA', 'userB'], unreadCounts: { userA: 3, userB: 0 }, mutedBy: [] }),
  makeConversation({ id: 'dm_userA_userC', participantIds: ['userA', 'userC'], unreadCounts: { userA: 5, userB: 0 }, mutedBy: ['userA'] }),
  makeConversation({ id: 'dm_userA_userD', participantIds: ['userA', 'userD'], unreadCounts: { userA: 7, userB: 0 }, mutedBy: [] }),
  makeConversation({ id: 'dm_userA_userE', participantIds: ['userA', 'userE'], unreadCounts: { userA: 2, userB: 0 }, mutedBy: [] }),
];
assert.equal(computeTotalUnreadDmCount(convs, 'userA', new Set(['userD'])), 5);

// 9. Independent online & last active privacy toggles
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: true, showOnlineStatus: false, showLastActive: true }, now),
  { online: false, text: '' },
  'Hiding online status should hide Active now even when last active is enabled'
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: false, lastSeen: now - 5 * 60_000, showOnlineStatus: true, showLastActive: false }, now),
  { online: false, text: '' },
  'Hiding last active should hide Active Xm ago when offline'
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: true, showOnlineStatus: true, showLastActive: false }, now),
  { online: true, text: 'Active now' },
  'Online status should still show when only last active is hidden'
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: false, lastSeen: now - 5 * 60_000, showOnlineStatus: false, showLastActive: true }, now),
  { online: false, text: 'Active 5m ago' },
  'Last active should still show offline timestamp when only online status is hidden'
);

// 10. Message request privacy & unknown-user request blocking
assert.deepEqual(canUserSendMessageRequest(null, false, 'Alex'), { allowed: true });
assert.deepEqual(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'everyone', allowUnknownRequests: true }, false, 'Alex'), { allowed: true });
assert.equal(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'none' }, true, 'Alex').allowed, false);
assert.equal(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'following' }, false, 'Alex').allowed, false);
assert.deepEqual(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'following' }, true, 'Alex'), { allowed: true });
assert.equal(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'everyone', allowUnknownRequests: false }, false, 'Alex').allowed, false);
assert.deepEqual(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'everyone', allowUnknownRequests: false }, true, 'Alex'), { allowed: true });

// 11. Default privacy object & preview length cap under Firestore 200-char limit
const defaults = createDefaultPresence('userX');
assert.equal(defaults.showOnlineStatus, true);
assert.equal(defaults.showLastActive, true);
assert.equal(defaults.showTypingIndicators, true);
assert.equal(defaults.showReadReceipts, true);
assert.equal(defaults.allowMessageRequests, 'everyone');
assert.equal(defaults.allowUnknownRequests, true);
assert.equal(defaults.allowGroupInvites, 'everyone');
assert.equal('restrictedUserIds' in defaults, false, 'Restricted list must not live in public-to-signed-in presence doc');
assert.ok(formatMessagePreview('image', 'x'.repeat(500)).length <= 140, 'Preview must stay well below Firestore 200-char limit');
assert.ok(formatMessagePreview('video_share', 'y'.repeat(500)).length <= 140, 'Share preview must stay well below Firestore 200-char limit');

console.log('All dmService unit tests passed.');
