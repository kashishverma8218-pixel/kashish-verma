import assert from 'node:assert/strict';
import {
  StorageLike,
  clearDmOfflineData,
  enqueueDmOutbox,
  isTransientNetworkError,
  loadDmConversationsCache,
  loadDmMessagesCache,
  loadDmOutbox,
  mergeCachedAndQueuedMessages,
  removeDmOutboxItem,
  saveDmConversationsCache,
  saveDmMessagesCache,
  updateDmOutboxStatus,
  QueuedDmMessage,
} from './dmOfflineQueue';
import { deriveMessageDeliveryState } from './dmHelpers';
import { DmConversation, DmMessage } from '../types/messages';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    get length() {
      return map.size;
    },
    key: (i) => Array.from(map.keys())[i] ?? null,
  };
}

function makeConv(id: string, lastMessageAt: number): DmConversation {
  return {
    id,
    participantIds: ['u1', 'u2'],
    participantProfiles: {
      u1: { uid: 'u1', name: 'Alice', handle: '@alice', avatar: '' },
      u2: { uid: 'u2', name: 'Bob', handle: '@bob', avatar: '' },
    },
    status: 'active',
    initiatorId: 'u1',
    requestAcceptedBy: ['u1', 'u2'],
    lastMessageText: `hi ${id}`,
    lastMessageType: 'text',
    lastMessageAt,
    unreadCounts: { u1: 0, u2: 1 },
    lastReadAt: { u1: lastMessageAt, u2: 0 },
    lastDeliveredAt: { u1: lastMessageAt, u2: 0 },
    typing: {},
    mutedBy: [],
    createdAt: lastMessageAt,
    updatedAt: lastMessageAt,
  };
}

function makeMsg(id: string, createdAt: number, clientId?: string, localStatus?: DmMessage['localStatus']): DmMessage {
  return {
    id,
    conversationId: 'dm_u1_u2',
    senderId: 'u1',
    recipientId: 'u2',
    type: 'text',
    text: `text ${id}`,
    reactions: {},
    deletedFor: [],
    unsent: false,
    clientId,
    createdAt,
    updatedAt: createdAt,
    localStatus,
  };
}

const storage = createMemoryStorage();

// 1. Conversations cache round-trip, sorting, TTL expiry, and user isolation
saveDmConversationsCache('u1', [makeConv('c1', 100), makeConv('c2', 300)], { now: 1_000, storage });
const loadedConvs = loadDmConversationsCache('u1', { now: 2_000, storage });
assert.equal(loadedConvs.length, 2);
assert.equal(loadedConvs[0].id, 'c2', 'conversations should be sorted newest first');
assert.equal(loadDmConversationsCache('u2', { now: 2_000, storage }).length, 0, 'cache must be isolated per user');
assert.equal(
  loadDmConversationsCache('u1', { now: 1_000 + 8 * 24 * 60 * 60 * 1000, storage }).length,
  0,
  'expired conversations cache must return empty'
);

// 2. Messages cache filters out transient optimistic messages & caps length
const manyMsgs = Array.from({ length: 120 }, (_, i) => makeMsg(`m${i}`, i + 1));
manyMsgs.push(makeMsg('opt1', 999, 'c_opt', 'queued'));
saveDmMessagesCache('u1', 'dm_u1_u2', manyMsgs, { now: 1_000, storage });
const cachedMsgs = loadDmMessagesCache('u1', 'dm_u1_u2', { now: 2_000, storage });
assert.equal(cachedMsgs.length, 100, 'should cap cached messages to 100');
assert.ok(!cachedMsgs.some((m) => m.id === 'opt1'), 'must not store queued optimistic message in confirmed cache');
assert.equal(cachedMsgs[0].id, 'm20', 'should keep the most recent 100 confirmed messages');

// 3. Corrupt JSON handling
storage.setItem('vio_dm_cache_v1_u1_msgs_bad', '{not json');
assert.deepEqual(loadDmMessagesCache('u1', 'bad', { storage }), []);
assert.equal(storage.getItem('vio_dm_cache_v1_u1_msgs_bad'), null, 'corrupt cache entry should be removed');

// 4. Outbox enqueue, deduplication, status updates, and removal
const q1: QueuedDmMessage = {
  clientId: 'cid_1',
  conversationId: 'dm_u1_u2',
  senderId: 'u1',
  recipientId: 'u2',
  type: 'text',
  text: 'hello offline',
  createdAt: 500,
  attempts: 0,
  status: 'queued',
};
const q2: QueuedDmMessage = { ...q1, clientId: 'cid_2', text: 'second offline', createdAt: 600 };
enqueueDmOutbox('u1', q1, { storage });
enqueueDmOutbox('u1', q2, { storage });
enqueueDmOutbox('u1', { ...q1, text: 'hello offline updated' }, { storage });

let outbox = loadDmOutbox('u1', { storage });
assert.equal(outbox.length, 2, 'duplicate clientId must be deduped');
assert.equal(outbox[0].clientId, 'cid_1');
assert.equal(outbox[0].text, 'hello offline updated');
assert.equal(loadDmOutbox('u2', { storage }).length, 0, 'outbox must be isolated per user');

outbox = updateDmOutboxStatus('u1', 'cid_1', 'failed', {
  incrementAttempt: true,
  lastError: 'Permission denied',
  storage,
});
assert.equal(outbox[0].status, 'failed');
assert.equal(outbox[0].attempts, 1);
assert.equal(outbox[0].lastError, 'Permission denied');

outbox = removeDmOutboxItem('u1', 'cid_1', { storage });
assert.equal(outbox.length, 1);
assert.equal(outbox[0].clientId, 'cid_2');

// 5. Merge cached & queued messages with clientId deduplication
const merged = mergeCachedAndQueuedMessages(
  [],
  [makeMsg('m1', 100, 'cid_1')],
  [{ ...q1, clientId: 'cid_1' }, q2]
);
assert.equal(merged.length, 2, 'confirmed clientId should not be duplicated');
assert.equal(merged[0].id, 'm1');
assert.equal(merged[1].localStatus, 'queued');

// 6. Delivery state helper handles queued status
assert.equal(
  deriveMessageDeliveryState(makeMsg('q', 10, 'cid_x', 'queued'), makeConv('dm_u1_u2', 10), 'u1'),
  'queued'
);

// 7. Transient network error classification
assert.equal(isTransientNetworkError(new Error('anything'), false), true);
assert.equal(isTransientNetworkError({ code: 'unavailable', message: '' }, true), true);
assert.equal(isTransientNetworkError(new Error('Failed to fetch'), true), true);
assert.equal(isTransientNetworkError(new Error('Permission denied'), true), false);

// 8. Clear offline data only clears target user keys
saveDmConversationsCache('u2', [makeConv('u2c', 200)], { storage });
clearDmOfflineData('u1', { storage });
assert.equal(loadDmConversationsCache('u1', { storage }).length, 0);
assert.equal(loadDmMessagesCache('u1', 'dm_u1_u2', { storage }).length, 0);
assert.equal(loadDmOutbox('u1', { storage }).length, 0);
assert.equal(loadDmConversationsCache('u2', { storage }).length, 1, 'other user cache must remain intact');

console.log('dmOfflineQueue tests passed');
