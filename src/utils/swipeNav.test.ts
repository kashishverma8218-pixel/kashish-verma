import assert from 'node:assert/strict';
import {
  describeMediaPermissionError,
  resolveSwipePane,
  shouldLockHorizontalAxis,
} from './swipeNav';

// 1. Home -> RIGHT swipe -> Story Camera
assert.equal(
  resolveSwipePane({ dx: 120, dy: 5, durationMs: 260, viewportWidth: 390, currentPane: 'home' }),
  'camera',
  'Right swipe from Home must open Story Camera'
);

// 2. Home -> LEFT swipe -> DM Inbox
assert.equal(
  resolveSwipePane({ dx: -120, dy: 5, durationMs: 260, viewportWidth: 390, currentPane: 'home' }),
  'dm',
  'Left swipe from Home must open DM Inbox'
);

// 3. Camera -> LEFT swipe -> Home (single step, NEVER jumps straight to DM!)
assert.equal(
  resolveSwipePane({ dx: -900, dy: 0, durationMs: 120, viewportWidth: 390, currentPane: 'camera' }),
  'home',
  'Large left swipe from Camera must stop at Home (one navigation per swipe)'
);

// 4. DM -> RIGHT swipe -> Home (single step, NEVER jumps straight to Camera!)
assert.equal(
  resolveSwipePane({ dx: 900, dy: 0, durationMs: 120, viewportWidth: 390, currentPane: 'dm' }),
  'home',
  'Large right swipe from DM must stop at Home (one navigation per swipe)'
);

// 5. Edge clamp (no overscroll past camera or dm)
assert.equal(
  resolveSwipePane({ dx: 200, dy: 0, durationMs: 200, viewportWidth: 390, currentPane: 'camera' }),
  'camera'
);
assert.equal(
  resolveSwipePane({ dx: -200, dy: 0, durationMs: 200, viewportWidth: 390, currentPane: 'dm' }),
  'dm'
);

// 6. Vertical scroll must NOT trigger horizontal navigation (keeps Reels/Home scroll isolated)
assert.equal(
  resolveSwipePane({ dx: 80, dy: 140, durationMs: 200, viewportWidth: 390, currentPane: 'home' }),
  'home'
);
assert.equal(shouldLockHorizontalAxis(10, 45), 'vertical');
assert.equal(shouldLockHorizontalAxis(45, 10), 'horizontal');

// 7. Interactive controls and horizontal carousels ignored
assert.equal(
  resolveSwipePane({
    dx: -150,
    dy: 0,
    durationMs: 180,
    viewportWidth: 390,
    currentPane: 'home',
    startedOnInteractive: true,
  }),
  'home'
);
assert.equal(
  resolveSwipePane({
    dx: 150,
    dy: 0,
    durationMs: 180,
    viewportWidth: 390,
    currentPane: 'home',
    insideHorizontalScroller: true,
  }),
  'home'
);

// 8. Small jitter ignored; quick velocity flick commits
assert.equal(
  resolveSwipePane({ dx: 20, dy: 0, durationMs: 200, viewportWidth: 390, currentPane: 'home' }),
  'home'
);
assert.equal(
  resolveSwipePane({ dx: 50, dy: 2, durationMs: 90, viewportWidth: 390, currentPane: 'home' }),
  'camera'
);

// 9. Safe permission denied messages
const deniedErr = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
assert.match(describeMediaPermissionError(deniedErr, 'camera'), /camera permission was denied/i);
assert.match(describeMediaPermissionError(deniedErr, 'microphone'), /microphone permission was denied/i);
assert.match(describeMediaPermissionError(deniedErr, 'storage'), /storage \/ gallery permission was denied/i);
assert.match(describeMediaPermissionError(deniedErr, 'camera-mic'), /settings/i);

console.log('swipeNav.test.ts: ALL assertions passed');
