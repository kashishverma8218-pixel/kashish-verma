import assert from 'node:assert/strict';
import {
  buildDefaultIceServers,
  canStartCall,
  formatCallDuration,
  generateCallId,
  getCallErrorMessage,
  isCallStale,
  isTerminalCallStatus,
  isValidCallTransition,
  shouldSurfaceIncomingCall,
} from './callHelpers';
import { CallSessionDocument } from '../types/calls';

function makeCall(overrides: Partial<CallSessionDocument> = {}): CallSessionDocument {
  const now = 1_700_000_000_000;
  return {
    id: 'call_1',
    conversationId: 'dm_userA_userB',
    participantIds: ['userA', 'userB'],
    callerId: 'userA',
    calleeId: 'userB',
    callerProfile: { uid: 'userA', name: 'Alice', handle: '@alice', avatar: '' },
    calleeProfile: { uid: 'userB', name: 'Bob', handle: '@bob', avatar: '' },
    mode: 'video',
    status: 'ringing',
    offer: { type: 'offer', sdp: 'v=0' },
    answer: null,
    endReason: null,
    createdAt: now,
    updatedAt: now,
    answeredAt: null,
    endedAt: null,
    expiresAt: now + 60_000,
    ...overrides,
  };
}

// 1. Call state machine transitions
assert.equal(isValidCallTransition('ringing', 'accepted'), true);
assert.equal(isValidCallTransition('ringing', 'rejected'), true);
assert.equal(isValidCallTransition('ringing', 'missed'), true);
assert.equal(isValidCallTransition('ringing', 'ended'), true);
assert.equal(isValidCallTransition('ringing', 'failed'), true);
assert.equal(isValidCallTransition('accepted', 'ended'), true);
assert.equal(isValidCallTransition('accepted', 'failed'), true);
assert.equal(isValidCallTransition('accepted', 'ringing'), false);
assert.equal(isValidCallTransition('ended', 'accepted'), false);
assert.equal(isValidCallTransition('rejected', 'ended'), false);
assert.equal(isValidCallTransition('ringing', 'ringing'), false);
assert.equal(isTerminalCallStatus('ended'), true);
assert.equal(isTerminalCallStatus('missed'), true);
assert.equal(isTerminalCallStatus('ringing'), false);
assert.equal(isTerminalCallStatus('accepted'), false);

// 2. Stale ringing detection
const baseTime = 1_700_000_000_000;
assert.equal(isCallStale(makeCall({ createdAt: baseTime, expiresAt: baseTime + 60_000 }), baseTime + 10_000), false);
assert.equal(isCallStale(makeCall({ createdAt: baseTime, expiresAt: baseTime + 60_000 }), baseTime + 61_000), true);
assert.equal(isCallStale(makeCall({ status: 'accepted', createdAt: baseTime, expiresAt: baseTime + 1000 }), baseTime + 120_000), false);

// 3. Duration formatting
assert.equal(formatCallDuration(0), '00:00');
assert.equal(formatCallDuration(9), '00:09');
assert.equal(formatCallDuration(75), '01:15');
assert.equal(formatCallDuration(3661), '01:01:01');
assert.equal(formatCallDuration(-5), '00:00');

// 4. Call ID uniqueness, format, and newest-first ascending sort order
const id1 = generateCallId('dm_userA_userB', 1_798_000_000_000);
const id2 = generateCallId('dm_userA_userB', 1_798_000_005_000);
const legacyId = 'call_1798000000000_abcd_userB';
assert.match(id1, /^call_\d+_[a-z0-9]+_/);
assert.ok(id2 < id1, 'newer call ID must sort before older call ID');
assert.ok(id1 < legacyId, 'new inverted call IDs must sort before legacy call_17... IDs');

// 5. canStartCall guards
assert.equal(
  canStartCall({ callerId: 'userA', calleeId: 'userB', conversationId: 'dm_userA_userB', hasActiveCall: false, isBlocked: false, isOnline: true }).ok,
  true
);
assert.equal(
  canStartCall({ callerId: null, calleeId: 'userB', conversationId: 'dm_userA_userB', hasActiveCall: false, isBlocked: false, isOnline: true }).ok,
  false
);
assert.equal(
  canStartCall({ callerId: 'userA', calleeId: 'userA', conversationId: 'dm_userA_userA', hasActiveCall: false, isBlocked: false, isOnline: true }).ok,
  false
);
assert.equal(
  canStartCall({ callerId: 'userA', calleeId: 'userB', conversationId: 'dm_userA_userB', hasActiveCall: true, isBlocked: false, isOnline: true }).ok,
  false
);
assert.equal(
  canStartCall({ callerId: 'userA', calleeId: 'userB', conversationId: 'dm_userA_userB', hasActiveCall: false, isBlocked: true, isOnline: true }).ok,
  false
);
assert.equal(
  canStartCall({ callerId: 'userA', calleeId: 'userB', conversationId: 'dm_userA_userB', hasActiveCall: false, isBlocked: false, isOnline: false }).ok,
  false
);

// 6. Incoming call routing (ring / busy / ignore)
const incoming = makeCall({ createdAt: baseTime, expiresAt: baseTime + 60_000 });
assert.equal(
  shouldSurfaceIncomingCall({ call: incoming, currentUserId: 'userB', activeCallId: null, blockedUserIds: new Set(), now: baseTime + 1000 }),
  'ring'
);
assert.equal(
  shouldSurfaceIncomingCall({ call: incoming, currentUserId: 'userB', activeCallId: 'other_call', blockedUserIds: new Set(), now: baseTime + 1000 }),
  'busy'
);
assert.equal(
  shouldSurfaceIncomingCall({ call: incoming, currentUserId: 'userB', activeCallId: null, blockedUserIds: new Set(['userA']), now: baseTime + 1000 }),
  'ignore'
);
assert.equal(
  shouldSurfaceIncomingCall({ call: incoming, currentUserId: 'userA', activeCallId: null, blockedUserIds: new Set(), now: baseTime + 1000 }),
  'ignore'
);
assert.equal(
  shouldSurfaceIncomingCall({ call: incoming, currentUserId: 'userB', activeCallId: null, blockedUserIds: new Set(), now: baseTime + 65_000 }),
  'ignore'
);

// 7. Default ICE servers contain public STUN only (zero credentials in frontend)
const stunServers = buildDefaultIceServers();
assert.ok(stunServers.length >= 2);
for (const srv of stunServers) {
  assert.equal(srv.username, undefined);
  assert.equal(srv.credential, undefined);
  assert.ok(String(srv.urls).startsWith('stun:'));
}

// 8. Friendly error mapping
assert.match(getCallErrorMessage({ name: 'NotAllowedError' }, 'video'), /camera and microphone/i);
assert.match(getCallErrorMessage({ name: 'NotAllowedError' }, 'audio'), /microphone access/i);
assert.match(getCallErrorMessage({ code: 'permission-denied' }, 'audio'), /call signaling rules/i);
assert.match(getCallErrorMessage({ name: 'NotFoundError' }, 'audio'), /no microphone/i);

console.log('All callHelpers unit tests passed.');
