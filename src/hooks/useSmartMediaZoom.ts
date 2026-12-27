import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampPanOffset,
  computePinchZoomScale,
  getTouchDistance,
  toggleDoubleTapZoom,
  ZoomTransform,
} from '../utils/zoomMath';

interface UseSmartMediaZoomOptions {
  minScale?: number;
  maxScale?: number;
  doubleTapScale?: number;
  enableDoubleTap?: boolean;
  resetKey?: string | number | null;
}

const IDENTITY_TRANSFORM: ZoomTransform = { scale: 1, x: 0, y: 0 };

/**
 * Isolated per-media smart zoom hook (pinch zoom, pan when zoomed, optional double-tap toggle, and reset).
 * Leaves normal page scrolling, Reels swiping, and controls untouched when scale === 1.
 */
export function useSmartMediaZoom({
  minScale = 1,
  maxScale = 3.5,
  doubleTapScale = 2.25,
  enableDoubleTap = true,
  resetKey = null,
}: UseSmartMediaZoomOptions = {}) {
  const [transform, setTransform] = useState<ZoomTransform>(IDENTITY_TRANSFORM);
  const [isGestureActive, setIsGestureActive] = useState(false);

  const transformRef = useRef<ZoomTransform>(IDENTITY_TRANSFORM);
  const pinchStartRef = useRef<{ distance: number; scale: number } | null>(null);
  const panStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);
  const lastTapAtRef = useRef<number>(0);

  transformRef.current = transform;

  const resetZoom = useCallback(() => {
    pinchStartRef.current = null;
    panStartRef.current = null;
    setIsGestureActive(false);
    setTransform(IDENTITY_TRANSFORM);
  }, []);

  useEffect(() => {
    resetZoom();
  }, [resetKey, resetZoom]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (e.touches.length === 2) {
        const dist = getTouchDistance(
          { x: e.touches[0].clientX, y: e.touches[0].clientY },
          { x: e.touches[1].clientX, y: e.touches[1].clientY }
        );
        pinchStartRef.current = { distance: dist, scale: transformRef.current.scale };
        panStartRef.current = null;
        setIsGestureActive(true);
        return;
      }

      if (e.touches.length === 1) {
        if (transformRef.current.scale > minScale + 0.02) {
          panStartRef.current = {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
            originX: transformRef.current.x,
            originY: transformRef.current.y,
          };
          setIsGestureActive(true);
        }

        if (enableDoubleTap) {
          const now = Date.now();
          if (now - lastTapAtRef.current < 280) {
            lastTapAtRef.current = 0;
            setTransform((prev) => toggleDoubleTapZoom(prev.scale, doubleTapScale, minScale));
          } else {
            lastTapAtRef.current = now;
          }
        }
      }
    },
    [doubleTapScale, enableDoubleTap, minScale]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();

      if (e.touches.length === 2 && pinchStartRef.current) {
        if (e.cancelable) e.preventDefault();
        const dist = getTouchDistance(
          { x: e.touches[0].clientX, y: e.touches[0].clientY },
          { x: e.touches[1].clientX, y: e.touches[1].clientY }
        );
        const nextScale = computePinchZoomScale({
          initialScale: pinchStartRef.current.scale,
          initialDistance: pinchStartRef.current.distance,
          currentDistance: dist,
          minScale,
          maxScale,
        });
        setTransform((prev) => ({
          scale: nextScale,
          x: nextScale <= minScale + 0.02 ? 0 : clampPanOffset(prev.x, rect.width, nextScale),
          y: nextScale <= minScale + 0.02 ? 0 : clampPanOffset(prev.y, rect.height, nextScale),
        }));
        return;
      }

      if (e.touches.length === 1 && panStartRef.current && transformRef.current.scale > minScale + 0.02) {
        if (e.cancelable) e.preventDefault();
        const dx = e.touches[0].clientX - panStartRef.current.x;
        const dy = e.touches[0].clientY - panStartRef.current.y;
        const currentScale = transformRef.current.scale;
        setTransform({
          scale: currentScale,
          x: clampPanOffset(panStartRef.current.originX + dx, rect.width, currentScale),
          y: clampPanOffset(panStartRef.current.originY + dy, rect.height, currentScale),
        });
      }
    },
    [maxScale, minScale]
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (e.touches.length < 2) {
        pinchStartRef.current = null;
      }
      if (e.touches.length === 0) {
        panStartRef.current = null;
        setIsGestureActive(false);
        if (transformRef.current.scale <= minScale + 0.04) {
          setTransform(IDENTITY_TRANSFORM);
        }
      }
    },
    [minScale]
  );

  const isZoomed = transform.scale > minScale + 0.04;

  const zoomStyle: React.CSSProperties = isZoomed
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
        transformOrigin: 'center center',
        transition: isGestureActive ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
      }
    : {
        transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
      };

  return {
    scale: transform.scale,
    isZoomed,
    isGestureActive,
    zoomStyle,
    resetZoom,
    zoomHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}
