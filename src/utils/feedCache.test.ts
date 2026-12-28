import assert from 'node:assert/strict';
import { clearFeedCache, readFeedCache, writeFeedCache } from './feedCache';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    size: () => map.size,
  };
}

const store = createMemoryStorage();

// Write & read within TTL
const wrote = writeFeedCache('vio_feed_home', [{ id: 'v1', title: 'Hello' }], {
  now: 1000,
  ttlMs: 5000,
  storage: store,
});
assert.equal(wrote, true);
assert.deepEqual(
  readFeedCache('vio_feed_home', { now: 4000, storage: store }),
  [{ id: 'v1', title: 'Hello' }]
);

// Expired entry returns null and self-cleans
assert.equal(readFeedCache('vio_feed_home', { now: 7000, storage: store }), null);
assert.equal(store.size(), 0);

// Oversized payload rejected safely
const huge = 'x'.repeat(300_000);
assert.equal(writeFeedCache('vio_huge', huge, { storage: store }), false);

// Corrupted JSON returns null and removes bad key
store.setItem('vio_corrupt', '{bad-json');
assert.equal(readFeedCache('vio_corrupt', { storage: store }), null);
assert.equal(store.getItem('vio_corrupt'), null);

// Explicit clear works
writeFeedCache('vio_clear', { ok: true }, { storage: store });
clearFeedCache('vio_clear', { storage: store });
assert.equal(readFeedCache('vio_clear', { storage: store }), null);

console.log('PASS: All feedCache TTL, corruption, size-cap, and clear tests passed.');
