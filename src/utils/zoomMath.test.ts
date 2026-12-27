import assert from 'node:assert/strict';
import {
  clampPanOffset,
  clampZoomScale,
  computePinchZoomScale,
  getTouchDistance,
  toggleDoubleTapZoom,
} from './zoomMath';

assert.equal(getTouchDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
assert.equal(clampZoomScale(0.2, 1, 4), 1);
assert.equal(clampZoomScale(8, 1, 4), 4);
assert.equal(clampZoomScale(Number.NaN, 1, 4), 1);

assert.equal(
  computePinchZoomScale({
    initialScale: 1,
    initialDistance: 100,
    currentDistance: 200,
    minScale: 1,
    maxScale: 4,
  }),
  2
);
assert.equal(
  computePinchZoomScale({
    initialScale: 2,
    initialDistance: 0,
    currentDistance: 150,
    minScale: 1,
    maxScale: 4,
  }),
  2
);
assert.equal(
  computePinchZoomScale({
    initialScale: 3,
    initialDistance: 100,
    currentDistance: 300,
    minScale: 1,
    maxScale: 4,
  }),
  4
);

assert.equal(clampPanOffset(50, 400, 1), 0);
assert.equal(clampPanOffset(300, 400, 2), 200);
assert.equal(clampPanOffset(-300, 400, 2), -200);

assert.deepEqual(toggleDoubleTapZoom(1, 2.25, 1), { scale: 2.25, x: 0, y: 0 });
assert.deepEqual(toggleDoubleTapZoom(2.25, 2.25, 1), { scale: 1, x: 0, y: 0 });

console.log('ALL_ZOOM_MATH_TESTS_PASSED');
