export interface ZoomPoint {
  x: number;
  y: number;
}

export interface ZoomTransform {
  scale: number;
  x: number;
  y: number;
}

export function getTouchDistance(a: ZoomPoint, b: ZoomPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function clampZoomScale(scale: number, minScale = 1, maxScale = 4): number {
  if (!Number.isFinite(scale)) return minScale;
  return Number(Math.max(minScale, Math.min(maxScale, scale)).toFixed(3));
}

export function clampPanOffset(
  offset: number,
  containerSize: number,
  scale: number
): number {
  if (!Number.isFinite(offset) || !Number.isFinite(containerSize) || scale <= 1) {
    return 0;
  }
  const maxPan = Math.max(0, ((scale - 1) * containerSize) / 2);
  return Number(Math.max(-maxPan, Math.min(maxPan, offset)).toFixed(2));
}

export function computePinchZoomScale(params: {
  initialScale: number;
  initialDistance: number;
  currentDistance: number;
  minScale?: number;
  maxScale?: number;
}): number {
  if (!Number.isFinite(params.initialDistance) || params.initialDistance <= 0) {
    return clampZoomScale(params.initialScale, params.minScale, params.maxScale);
  }
  const ratio = params.currentDistance / params.initialDistance;
  return clampZoomScale(params.initialScale * ratio, params.minScale, params.maxScale);
}

export function toggleDoubleTapZoom(
  currentScale: number,
  doubleTapScale = 2.25,
  minScale = 1
): ZoomTransform {
  if (currentScale > minScale + 0.08) {
    return { scale: minScale, x: 0, y: 0 };
  }
  return { scale: doubleTapScale, x: 0, y: 0 };
}
