import assert from 'node:assert/strict';
import {
  buildDmTimelineItems,
  extractSharedLinksFromMessages,
  formatCallCardMeta,
  formatDateSeparator,
  formatRecordingSeconds,
  getDmChatTheme,
  isSingleEmojiMessage,
  shouldShowDateSeparator,
} from './dmUiHelpers';
import { DmMessage } from '../../types/messages';
import { CallSessionDocument } from '../../types/calls';

const baseMsg = (overrides: Partial<DmMessage>): DmMessage => ({
  id: 'm1',
  conversationId: 'dm_a_b',
  senderId: 'a',
  recipientId: 'b',
  type: 'text',
  text: '',
  reactions: {},
  deletedFor: [],
  unsent: false,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...overrides,
});

const baseCall = (overrides: Partial<CallSessionDocument>): CallSessionDocument => ({
  id: 'c1',
  conversationId: 'dm_a_b',
  participantIds: ['a', 'b'],
  callerId: 'a',
  calleeId: 'b',
  callerProfile: { uid: 'a', name: 'Alice', handle: '@alice', avatar: '' },
  calleeProfile: { uid: 'b', name: 'Bob', handle: '@bob', avatar: '' },
  mode: 'video',
  status: 'ended',
  offer: { type: 'offer', sdp: 'v=0' },
  answer: null,
  endReason: 'completed',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  answeredAt: null,
  endedAt: null,
  expiresAt: 1_700_000_120_000,
  ...overrides,
});

// 1. Themes fallback
assert.equal(getDmChatTheme('unknown').id, 'vio_classic');
assert.equal(getDmChatTheme('electric_cyan').id, 'electric_cyan');

// 2. Date separators
const now = new Date(2026, 11, 27, 15, 0, 0).getTime();
const sameDayEarlier = new Date(2026, 11, 27, 9, 0, 0).getTime();
const yesterday = new Date(2026, 11, 26, 22, 0, 0).getTime();
const older = new Date(2025, 0, 5, 12, 0, 0).getTime();

assert.equal(shouldShowDateSeparator(null, sameDayEarlier), true);
assert.equal(shouldShowDateSeparator(sameDayEarlier, now), false);
assert.equal(shouldShowDateSeparator(yesterday, sameDayEarlier), true);
assert.equal(formatDateSeparator(sameDayEarlier, now), 'Today');
assert.equal(formatDateSeparator(yesterday, now), 'Yesterday');
assert.match(formatDateSeparator(older, now), /2025/);

// 3. Safe link extraction (must ignore javascript: and unsent messages)
const links = extractSharedLinksFromMessages([
  baseMsg({ id: '1', text: 'Check https://www.viostreaming.app/watch?v=1, cool!', createdAt: 200 }),
  baseMsg({ id: '2', text: 'javascript:alert(1) and http://example.org/docs.', createdAt: 300 }),
  baseMsg({ id: '3', text: 'https://unsent.example.com', unsent: true, createdAt: 400 }),
]);
assert.equal(links.length, 2);
assert.equal(links[0].host, 'example.org');
assert.equal(links[0].url, 'http://example.org/docs');
assert.equal(links[1].host, 'viostreaming.app');
assert.equal(links[1].url, 'https://www.viostreaming.app/watch?v=1');

// 4. Call card metadata
const missedIncoming = formatCallCardMeta(
  baseCall({ callerId: 'b', calleeId: 'a', status: 'missed', endReason: 'missed', mode: 'audio' }),
  'a'
);
assert.equal(missedIncoming.isMissed, true);
assert.equal(missedIncoming.canCallBack, true);
assert.equal(missedIncoming.title, 'Missed audio call');

const connectedVideo = formatCallCardMeta(
  baseCall({ callerId: 'a', calleeId: 'b', status: 'ended', answeredAt: 1000, endedAt: 95_000, mode: 'video' }),
  'a'
);
assert.equal(connectedVideo.isMissed, false);
assert.equal(connectedVideo.subtitle, '1m 34s');

// 5. Timeline merge
const timeline = buildDmTimelineItems(
  [baseMsg({ id: 'm1', createdAt: 100 }), baseMsg({ id: 'm2', createdAt: 300 })],
  [baseCall({ id: 'c1', createdAt: 200 })]
);
assert.deepEqual(
  timeline.map((i) => i.id),
  ['m_m1', 'c_c1', 'm_m2']
);

// 6. Recording timer & single emoji detection
assert.equal(formatRecordingSeconds(0), '00:00');
assert.equal(formatRecordingSeconds(75), '01:15');
assert.equal(isSingleEmojiMessage('❤️'), true);
assert.equal(isSingleEmojiMessage('🔥🔥'), true);
assert.equal(isSingleEmojiMessage('hello'), false);

console.log('dmUiHelpers.test.ts: ALL PASSED');
