/**
 * Client-side offline-first cache and outbox queue for VIO Direct Messages.
 * Scoped strictly per authenticated user ID so accounts never share cached chats.
 * Enables instant offline viewing of cached threads and automatic sequential delivery
 * when internet connectivity returns.
 */

import {
  DmConversation,
  DmMessage,
  DmMessageType,
  DmReplyPreview,
  DmSharedContent,
} from '../types/messages';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  length?: number;
  key?: (index: number) => string | null;
}

interface CacheEnvelope<T> {
  v: 1;
  savedAt: number;
  ttlMs: number;
  data: T;
}

export interface QueuedDmMessage {
  clientId: string;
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
  createdAt: number;
  attempts: number;
  status: 'queued' | 'sending' | 'failed';
  lastError?: string;
}

const DEFAULT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_CACHED_CONVERSATIONS = 50;
const MAX_CACHED_MESSAGES_PER_CONV = 100;
const MAX_OUTBOX_ITEMS = 100;
const MAX_CACHE_BYTES = 450_000;

const CACHE_PREFIX = 'vio_dm_cache_v1_';
const OUTBOX_PREFIX = 'vio_dm_outbox_v1_';

function resolveStorage(custom?: StorageLike | null): StorageLike | null {
  if (custom !== undefined) return custom;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // storage may be unavailable in restricted WebViews
  }
  return null;
}

export function getDmConversationsCacheKey(uid: string): string {
  return `${CACHE_PREFIX}${uid}_convs`;
}

export function getDmMessagesCacheKey(uid: string, conversationId: string): string {
  return `${CACHE_PREFIX}${uid}_msgs_${conversationId}`;
}

export function getDmOutboxKey(uid: string): string {
  return `${OUTBOX_PREFIX}${uid}`;
}

function readEnvelope<T>(
  key: string,
  options?: { now?: number; storage?: StorageLike | null }
): T | null {
  const storage = resolveStorage(options?.storage);
  if (!storage || !key) return null;
  const now = options?.now ?? Date.now();
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.ttlMs !== 'number' ||
      !('data' in parsed)
    ) {
      storage.removeItem(key);
      return null;
    }
    if (now - parsed.savedAt > parsed.ttlMs) {
      storage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

function writeEnvelope<T>(
  key: string,
  data: T,
  options?: { ttlMs?: number; now?: number; storage?: StorageLike | null }
): boolean {
  const storage = resolveStorage(options?.storage);
  if (!storage || !key) return false;
  const envelope: CacheEnvelope<T> = {
    v: 1,
    savedAt: options?.now ?? Date.now(),
    ttlMs: Math.max(1_000, options?.ttlMs ?? DEFAULT_CACHE_TTL_MS),
    data,
  };
  try {
    const serialized = JSON.stringify(envelope);
    if (serialized.length > MAX_CACHE_BYTES) {
      return false;
    }
    storage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

export function saveDmConversationsCache(
  uid: string,
  conversations: DmConversation[],
  options?: { ttlMs?: number; now?: number; storage?: StorageLike | null }
): boolean {
  if (!uid) return false;
  const trimmed = conversations
    .slice()
    .sort((a, b) => (b.lastMessageAt || b.updatedAt || 0) - (a.lastMessageAt || a.updatedAt || 0))
    .slice(0, MAX_CACHED_CONVERSATIONS);
  return writeEnvelope(getDmConversationsCacheKey(uid), trimmed, options);
}

export function loadDmConversationsCache(
  uid: string,
  options?: { now?: number; storage?: StorageLike | null }
): DmConversation[] {
  if (!uid) return [];
  const data = readEnvelope<DmConversation[]>(getDmConversationsCacheKey(uid), options);
  return Array.isArray(data) ? data : [];
}

export function saveDmMessagesCache(
  uid: string,
  conversationId: string,
  messages: DmMessage[],
  options?: { ttlMs?: number; now?: number; storage?: StorageLike | null }
): boolean {
  if (!uid || !conversationId) return false;
  // Never persist transient optimistic/local-only states into the confirmed message cache
  const clean = messages
    .filter((m) => !m.localStatus)
    .slice(-MAX_CACHED_MESSAGES_PER_CONV);
  return writeEnvelope(getDmMessagesCacheKey(uid, conversationId), clean, options);
}

export function loadDmMessagesCache(
  uid: string,
  conversationId: string,
  options?: { now?: number; storage?: StorageLike | null }
): DmMessage[] {
  if (!uid || !conversationId) return [];
  const data = readEnvelope<DmMessage[]>(getDmMessagesCacheKey(uid, conversationId), options);
  return Array.isArray(data) ? data : [];
}

function writeOutboxList(
  uid: string,
  items: QueuedDmMessage[],
  options?: { storage?: StorageLike | null }
): boolean {
  const storage = resolveStorage(options?.storage);
  if (!storage || !uid) return false;
  try {
    const capped = items.slice(-MAX_OUTBOX_ITEMS);
    storage.setItem(getDmOutboxKey(uid), JSON.stringify({ v: 1, items: capped }));
    return true;
  } catch {
    return false;
  }
}

export function loadDmOutbox(
  uid: string,
  options?: { storage?: StorageLike | null }
): QueuedDmMessage[] {
  const storage = resolveStorage(options?.storage);
  if (!storage || !uid) return [];
  try {
    const raw = storage.getItem(getDmOutboxKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { v?: number; items?: QueuedDmMessage[] };
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.items)) {
      storage.removeItem(getDmOutboxKey(uid));
      return [];
    }
    return parsed.items.filter(
      (item) =>
        Boolean(item) &&
        typeof item.clientId === 'string' &&
        typeof item.conversationId === 'string' &&
        typeof item.senderId === 'string'
    );
  } catch {
    try {
      storage.removeItem(getDmOutboxKey(uid));
    } catch {
      // ignore
    }
    return [];
  }
}

export function enqueueDmOutbox(
  uid: string,
  item: QueuedDmMessage,
  options?: { storage?: StorageLike | null }
): QueuedDmMessage[] {
  if (!uid || !item.clientId) return [];
  const existing = loadDmOutbox(uid, options).filter((i) => i.clientId !== item.clientId);
  const next = [...existing, item].sort((a, b) => a.createdAt - b.createdAt).slice(-MAX_OUTBOX_ITEMS);
  writeOutboxList(uid, next, options);
  return next;
}

export function updateDmOutboxStatus(
  uid: string,
  clientId: string,
  status: QueuedDmMessage['status'],
  opts?: { incrementAttempt?: boolean; lastError?: string; storage?: StorageLike | null }
): QueuedDmMessage[] {
  if (!uid || !clientId) return [];
  const current = loadDmOutbox(uid, { storage: opts?.storage });
  const next = current.map((item) => {
    if (item.clientId !== clientId) return item;
    return {
      ...item,
      status,
      attempts: opts?.incrementAttempt ? (item.attempts || 0) + 1 : item.attempts,
      lastError: opts?.lastError,
    };
  });
  writeOutboxList(uid, next, { storage: opts?.storage });
  return next;
}

export function removeDmOutboxItem(
  uid: string,
  clientId: string,
  options?: { storage?: StorageLike | null }
): QueuedDmMessage[] {
  if (!uid || !clientId) return [];
  const next = loadDmOutbox(uid, options).filter((item) => item.clientId !== clientId);
  writeOutboxList(uid, next, options);
  return next;
}

export function clearDmOfflineData(
  uid: string,
  options?: { storage?: StorageLike | null }
): void {
  const storage = resolveStorage(options?.storage);
  if (!storage || !uid) return;
  try {
    storage.removeItem(getDmConversationsCacheKey(uid));
    storage.removeItem(getDmOutboxKey(uid));
    const msgPrefix = `${CACHE_PREFIX}${uid}_msgs_`;
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.startsWith(msgPrefix)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        storage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function queuedItemToOptimisticMessage(item: QueuedDmMessage): DmMessage {
  return {
    id: `msg_${item.clientId}`,
    conversationId: item.conversationId,
    senderId: item.senderId,
    recipientId: item.recipientId,
    type: item.type,
    text: item.text,
    mediaUrl: item.mediaUrl,
    mediaStoragePath: item.mediaStoragePath,
    mediaMimeType: item.mediaMimeType,
    mediaName: item.mediaName,
    mediaSize: item.mediaSize,
    sharedContent: item.sharedContent,
    replyTo: item.replyTo,
    reactions: {},
    deletedFor: [],
    unsent: false,
    clientId: item.clientId,
    createdAt: item.createdAt,
    updatedAt: item.createdAt,
    localStatus: item.status === 'failed' ? 'failed' : item.status === 'sending' ? 'sending' : 'queued',
    localError: item.lastError,
  };
}

export function mergeCachedAndQueuedMessages(
  remoteMessages: DmMessage[],
  cachedMessages: DmMessage[],
  queuedForConversation: QueuedDmMessage[]
): DmMessage[] {
  const base = remoteMessages.length > 0 ? remoteMessages : cachedMessages;
  const confirmedClientIds = new Set(base.map((m) => m.clientId).filter(Boolean));
  const pending = queuedForConversation
    .filter((q) => !confirmedClientIds.has(q.clientId))
    .map(queuedItemToOptimisticMessage);
  return [...base, ...pending].sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Classifies connectivity/transient errors so messages stay safely queued for auto-retry
 * rather than failing permanently.
 */
export function isTransientNetworkError(error: unknown, isNavigatorOnline?: boolean): boolean {
  if (isNavigatorOnline === false) return true;
  if (
    isNavigatorOnline === undefined &&
    typeof navigator !== 'undefined' &&
    navigator.onLine === false
  ) {
    return true;
  }
  if (!error) return false;
  const code = typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code.toLowerCase() : '';
  if (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    code.includes('network-request-failed') ||
    code.includes('resource-exhausted')
  ) {
    return true;
  }
  const message =
    error instanceof Error
      ? error.message.toLowerCase()
      : typeof error === 'string'
      ? error.toLowerCase()
      : '';
  return (
    message.includes('offline') ||
    message.includes('client is offline') ||
    message.includes('network') ||
    message.includes('failed to fetch') ||
    message.includes('timed out') ||
    message.includes('timeout') ||
    message.includes('unavailable')
  );
}
