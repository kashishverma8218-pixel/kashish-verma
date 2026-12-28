import assert from 'node:assert/strict';
import {
  clampOverlays,
  clampStickers,
  clampStoryDuration,
  computeStoryExpiresAt,
  createDefaultStoryPrivacy,
  evaluateStoryAccess,
  formatStoryRelativeTime,
  formatStoryTimeRemaining,
  getReplySettingLabel,
  getVisibilityLabel,
  isOwnedStoryStoragePath,
  isSafeStoryMediaUrl,
  isStoryExpired,
  isValidStoryId,
  sanitizePrivacyUidList,
  sanitizeStoryReply,
  sanitizeStoryText,
  StoryRateLimiter,
  validateStoryMediaFile,
} from './storyHelpers';
import {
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
} from '../types/stories';

const NOW = 1_750_000_000_000;

function makeStory(overrides: Partial<StoryItem> = {}): StoryItem {
  return {
    id: 'story_1001',
    ownerId: 'ownerUid',
    channelId: 'channel-ownerUid',
    authorName: 'Owner',
    authorHandle: '@owner',
    authorAvatar: '',
    authorVerified: false,
    mediaType: 'image',
    mediaUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/stories%2FownerUid%2Fstory_1001%2Fimg.jpg?alt=media',
    storagePath: 'stories/ownerUid/story_1001/img.jpg',
    caption: '',
    textOverlays: [],
    stickers: [],
    durationSeconds: 5,
    hasAudio: false,
    visibility: 'public',
    allowReplies: 'everyone',
    createdAt: NOW - 60_000,
    expiresAt: NOW - 60_000 + STORY_TTL_MS,
    updatedAt: NOW - 60_000,
    ...overrides,
  };
}

// 1. ID validation
assert.equal(isValidStoryId('story_12345-abc'), true);
assert.equal(isValidStoryId('bad/path'), false);
assert.equal(isValidStoryId('has space'), false);
assert.equal(isValidStoryId(''), false);

// 2. HTTPS media URL guard
assert.equal(isSafeStoryMediaUrl('https://firebasestorage.googleapis.com/v0/b/app/o/x'), true);
assert.equal(isSafeStoryMediaUrl('http://insecure.example.com/a.jpg'), false);
assert.equal(isSafeStoryMediaUrl('javascript:alert(1)'), false);
assert.equal(isSafeStoryMediaUrl('data:image/png;base64,AAAA'), false);
assert.equal(isSafeStoryMediaUrl('not a url'), false);
assert.equal(isSafeStoryMediaUrl(''), false);

// 3. Storage path ownership & traversal guard
assert.equal(isOwnedStoryStoragePath('stories/ownerUid/story_1/photo.jpg', 'ownerUid'), true);
assert.equal(isOwnedStoryStoragePath('stories/otherUid/story_1/photo.jpg', 'ownerUid'), false);
assert.equal(isOwnedStoryStoragePath('stories/ownerUid/../otherUid/photo.jpg', 'ownerUid'), false);
assert.equal(isOwnedStoryStoragePath('videos/ownerUid/story_1/photo.jpg', 'ownerUid'), false);
assert.equal(isOwnedStoryStoragePath('stories/ownerUid', 'ownerUid'), false);
assert.equal(isOwnedStoryStoragePath('', 'ownerUid'), false);

// 4. Media file validation (type, extension fallback, empty, size caps)
assert.deepEqual(
  validateStoryMediaFile({ name: 'pic.jpg', type: 'image/jpeg', size: 2048 }),
  { ok: true, mediaType: 'image', contentType: 'image/jpeg' }
);
assert.deepEqual(
  validateStoryMediaFile({ name: 'pic.jpg', type: 'image/jpg', size: 2048 }),
  { ok: true, mediaType: 'image', contentType: 'image/jpeg' }
);
assert.deepEqual(
  validateStoryMediaFile({ name: 'pic.png', type: 'image/png', size: STORY_MAX_IMAGE_BYTES }),
  { ok: true, mediaType: 'image', contentType: 'image/png' }
);
assert.deepEqual(
  validateStoryMediaFile({ name: 'pic.webp', type: '', size: 1024 }),
  { ok: true, mediaType: 'image', contentType: 'image/webp' }
);
assert.deepEqual(
  validateStoryMediaFile({ name: 'anim.gif', type: '', size: 1024 }),
  { ok: true, mediaType: 'image', contentType: 'image/gif' }
);
assert.deepEqual(
  validateStoryMediaFile({ name: 'clip.mp4', type: 'video/mp4', size: STORY_MAX_VIDEO_BYTES }),
  { ok: true, mediaType: 'video', contentType: 'video/mp4' }
);
assert.deepEqual(
  validateStoryMediaFile({ name: 'clip.mov', type: '', size: 4096 }),
  { ok: true, mediaType: 'video', contentType: 'video/quicktime' }
);
assert.deepEqual(
  validateStoryMediaFile({ name: 'clip.webm', type: 'video/webm', size: 4096 }),
  { ok: true, mediaType: 'video', contentType: 'video/webm' }
);
assert.equal(
  validateStoryMediaFile({ name: 'shell.sh', type: 'application/x-sh', size: 100 }).ok,
  false
);
assert.equal(
  validateStoryMediaFile({ name: 'doc.pdf', type: 'application/pdf', size: 100 }).ok,
  false
);
assert.equal(
  validateStoryMediaFile({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }).ok,
  false
);
assert.equal(
  validateStoryMediaFile({ name: 'huge.png', type: 'image/png', size: STORY_MAX_IMAGE_BYTES + 1 }).ok,
  false
);
assert.equal(
  validateStoryMediaFile({ name: 'huge.mp4', type: 'video/mp4', size: STORY_MAX_VIDEO_BYTES + 1 }).ok,
  false
);

// 5. 24-hour expiration & relative time formatting
assert.equal(STORY_TTL_MS, 24 * 60 * 60 * 1000);
assert.equal(computeStoryExpiresAt(NOW), NOW + 86_400_000);
assert.equal(isStoryExpired({ expiresAt: NOW + 1 }, NOW), false);
assert.equal(isStoryExpired({ expiresAt: NOW }, NOW), true);
assert.equal(isStoryExpired({ expiresAt: NOW - 1 }, NOW), true);
assert.equal(isStoryExpired({ expiresAt: Number.NaN }, NOW), true);
assert.equal(formatStoryRelativeTime(NOW - 30_000, NOW), 'Just now');
assert.equal(formatStoryRelativeTime(NOW - 12 * 60_000, NOW), '12m');
assert.equal(formatStoryRelativeTime(NOW - 3 * 3_600_000, NOW), '3h');
assert.equal(formatStoryTimeRemaining(NOW - 1, NOW), 'Expired');
assert.equal(formatStoryTimeRemaining(NOW + 45 * 60_000, NOW), '45m left');
assert.equal(formatStoryTimeRemaining(NOW + 5 * 3_600_000, NOW), '5h left');

// 6. Access control matrix (mirrors firestore.rules)
const publicStory = makeStory({ visibility: 'public', allowReplies: 'everyone' });
const followersStory = makeStory({ visibility: 'followers', allowReplies: 'followers' });
const closeFriendsStory = makeStory({ visibility: 'close_friends', allowReplies: 'everyone' });
const privateStory = makeStory({ visibility: 'private', allowReplies: 'off' });
const expiredStory = makeStory({ visibility: 'public', expiresAt: NOW - 1000 });

// Owner & admin
assert.deepEqual(evaluateStoryAccess({ story: privateStory, viewerUid: 'ownerUid', now: NOW }), {
  canView: true,
  canReply: false,
  reason: 'Cannot reply to your own story.',
});
assert.equal(evaluateStoryAccess({ story: expiredStory, viewerUid: 'ownerUid', now: NOW }).canView, true);
assert.equal(evaluateStoryAccess({ story: privateStory, viewerUid: 'adminUid', isAdmin: true, now: NOW }).canView, true);

// Expired denied to non-owner
assert.equal(evaluateStoryAccess({ story: expiredStory, viewerUid: 'viewerUid', now: NOW }).canView, false);

// Public
assert.deepEqual(evaluateStoryAccess({ story: publicStory, viewerUid: 'viewerUid', now: NOW }), {
  canView: true,
  canReply: true,
});
assert.deepEqual(evaluateStoryAccess({ story: publicStory, viewerUid: null, now: NOW }), {
  canView: true,
  canReply: false,
});

// Followers only
assert.equal(evaluateStoryAccess({ story: followersStory, viewerUid: null, now: NOW }).canView, false);
assert.equal(evaluateStoryAccess({ story: followersStory, viewerUid: 'stranger', isFollower: false, now: NOW }).canView, false);
assert.deepEqual(evaluateStoryAccess({ story: followersStory, viewerUid: 'fan', isFollower: true, now: NOW }), {
  canView: true,
  canReply: true,
});

// Close Friends
assert.equal(evaluateStoryAccess({ story: closeFriendsStory, viewerUid: 'fan', isFollower: true, isCloseFriend: false, now: NOW }).canView, false);
assert.deepEqual(evaluateStoryAccess({ story: closeFriendsStory, viewerUid: 'bestie', isCloseFriend: true, now: NOW }), {
  canView: true,
  canReply: true,
});

// Private denied to everyone else (even followers & close friends)
assert.equal(
  evaluateStoryAccess({ story: privateStory, viewerUid: 'bestie', isFollower: true, isCloseFriend: true, now: NOW }).canView,
  false
);

// Hidden & blocked override Public / Followers / Close Friends
assert.equal(
  evaluateStoryAccess({ story: publicStory, viewerUid: 'hiddenUid', isHiddenFromViewer: true, isCloseFriend: true, now: NOW }).canView,
  false
);
assert.equal(
  evaluateStoryAccess({ story: closeFriendsStory, viewerUid: 'blockedUid', isBlockedEitherWay: true, isCloseFriend: true, now: NOW }).canView,
  false
);

// Reply permission settings
assert.equal(
  evaluateStoryAccess({ story: makeStory({ visibility: 'public', allowReplies: 'followers' }), viewerUid: 'stranger', isFollower: false, now: NOW }).canReply,
  false
);
assert.equal(
  evaluateStoryAccess({ story: makeStory({ visibility: 'public', allowReplies: 'followers' }), viewerUid: 'fan', isFollower: true, now: NOW }).canReply,
  true
);
assert.equal(
  evaluateStoryAccess({ story: makeStory({ visibility: 'public', allowReplies: 'off' }), viewerUid: 'fan', isFollower: true, now: NOW }).canReply,
  false
);

// 7. Rate limiter (min interval + window cap + reset)
const rl = new StoryRateLimiter();
assert.equal(rl.check('upload', 1000).allowed, true);
assert.equal(rl.check('upload', 2000).allowed, false, 'Upload within 2.5s cooldown must be blocked');
assert.equal(rl.check('upload', 4000).allowed, true);

assert.equal(rl.check('reaction', 1000).allowed, true);
assert.equal(rl.check('reaction', 1100).allowed, false, 'Reaction burst under 300ms must be blocked');
assert.equal(rl.check('reaction', 1400).allowed, true);

assert.equal(rl.check('reply', 1000).allowed, true);
assert.equal(rl.check('reply', 1500).allowed, false, 'Reply burst under 800ms must be blocked');
assert.equal(rl.check('reply', 2000).allowed, true);

// Window cap test for reply (max 12 per minute)
rl.reset();
for (let i = 0; i < 12; i++) {
  assert.equal(rl.check('reply', 1000 + i * 1000).allowed, true);
}
assert.equal(rl.check('reply', 13_500).allowed, false, '13th reply in 60s must be blocked');
assert.equal(rl.check('reply', 62_000).allowed, true, 'Reply allowed once sliding window rolls over');

// 8. Sanitization, clamping, privacy UID list, and labels
assert.equal(sanitizeStoryText('  hi\u0000\u0007there  '), 'hithere');
assert.equal(sanitizeStoryText('x'.repeat(STORY_MAX_CAPTION_LENGTH + 40)).length, STORY_MAX_CAPTION_LENGTH);
assert.equal(sanitizeStoryReply('r'.repeat(STORY_MAX_REPLY_LENGTH + 40)).length, STORY_MAX_REPLY_LENGTH);
assert.equal(clampStoryDuration(1, 'image'), STORY_MIN_DURATION_SEC);
assert.equal(clampStoryDuration(999, 'video'), STORY_MAX_DURATION_SEC);
assert.equal(clampStoryDuration(Number.NaN, 'image'), 5);
assert.equal(clampStoryDuration(Number.NaN, 'video'), 15);

const clampedOverlays = clampOverlays(
  Array.from({ length: STORY_MAX_OVERLAYS + 5 }, (_, i) => ({
    id: `t_${i}!@#`,
    text: i === 0 ? '   ' : `Overlay ${i}`,
    color: i === 1 ? 'red;background:url(x)' : '#155EEF',
    bgStyle: 'gradient' as const,
    x: -50,
    y: 250,
    scale: 99,
    rotation: 180,
    fontSize: 4,
  }))
);
assert.equal(clampedOverlays.length, STORY_MAX_OVERLAYS - 1); // blank filtered out after slicing
assert.equal(clampedOverlays[0].color, '#FFFFFF'); // invalid color sanitized
assert.equal(clampedOverlays[0].x, 5);
assert.equal(clampedOverlays[0].y, 92);
assert.equal(clampedOverlays[0].scale, 2.5);
assert.equal(clampedOverlays[0].rotation, 45);
assert.equal(clampedOverlays[0].fontSize, 14);

const clampedStickers = clampStickers(
  Array.from({ length: STORY_MAX_STICKERS + 4 }, (_, i) => ({
    id: `s_${i}`,
    content: i === 0 ? '' : '🔥',
    kind: 'emoji' as const,
    x: 150,
    y: -10,
    scale: 0.1,
    rotation: -90,
  }))
);
assert.equal(clampedStickers.length, STORY_MAX_STICKERS - 1);
assert.equal(clampedStickers[0].x, 95);
assert.equal(clampedStickers[0].y, 8);
assert.equal(clampedStickers[0].scale, 0.5);
assert.equal(clampedStickers[0].rotation, -45);

const manyUids = Array.from({ length: STORY_MAX_PRIVACY_LIST_SIZE + 20 }, (_, i) => `user_${i}`);
const sanitizedUids = sanitizePrivacyUidList(['selfUid', 'bad/uid', 'user_1', 'user_1', ...manyUids], 'selfUid');
assert.equal(sanitizedUids.includes('selfUid'), false);
assert.equal(sanitizedUids.includes('bad/uid'), false);
assert.equal(sanitizedUids.length, STORY_MAX_PRIVACY_LIST_SIZE);

const defaultPrivacy = createDefaultStoryPrivacy('user_abc');
assert.equal(defaultPrivacy.defaultVisibility, 'public');
assert.equal(defaultPrivacy.allowReplies, 'everyone');
assert.deepEqual(defaultPrivacy.closeFriendsIds, []);
assert.deepEqual(defaultPrivacy.hiddenFromIds, []);

assert.equal(getVisibilityLabel('close_friends'), 'Close Friends');
assert.equal(getVisibilityLabel('private'), 'Only Me');
assert.equal(getReplySettingLabel('followers'), 'Followers only');

console.log('All storyHelpers unit tests passed.');
