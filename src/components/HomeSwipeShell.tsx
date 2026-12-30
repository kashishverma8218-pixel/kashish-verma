import React, { useEffect, useRef, useState } from 'react';
import {
  getPaneIndex,
  HomeSwipePane,
  resolveSwipePane,
  shouldLockHorizontalAxis,
} from '../utils/swipeNav';

interface HomeSwipeShellProps {
  activePane: HomeSwipePane;
  onPaneChange: (pane: HomeSwipePane) => void;
  leftPane: React.ReactNode;
  centerPane: React.ReactNode;
  rightPane: React.ReactNode;
}

function isInteractiveTouchTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [role="slider"], [data-no-swipe="true"], .no-home-swipe'
    )
  );
}

function isInsideHorizontalScroller(target: EventTarget | null, boundary: HTMLElement | null): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  while (node && node !== boundary) {
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 4) {
      const style = window.getComputedStyle(node);
      const overflowX = style.overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Phone-first 3-pane horizontal swipe shell ONLY mounted on Home Feed:
 *   LEFT   (-1): Story Camera  (reached by swiping RIGHT from Home)
 *   CENTER ( 0): Home Feed
 *   RIGHT  (+1): DM Inbox      (reached by swiping LEFT from Home)
 *
 * Reels vertical swipe lives on a separate page ('reels'), guaranteeing zero gesture conflict.
 * Guarantees at most ONE pane transition per swipe gesture.
 */
export const HomeSwipeShell: React.FC<HomeSwipeShellProps> = ({
  activePane,
  onPaneChange,
  leftPane,
  centerPane,
  rightPane,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const gestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startTime: number;
    axis: 'none' | 'horizontal' | 'vertical';
    interactive: boolean;
    horizontalScroller: boolean;
    lastDx: number;
    lastDy: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    axis: 'none',
    interactive: false,
    horizontalScroller: false,
    lastDx: 0,
    lastDy: 0,
  });

  // Reset drag offset whenever pane switches programmatically
  useEffect(() => {
    setDragOffsetPx(0);
    setIsDragging(false);
    gestureRef.current.active = false;
  }, [activePane]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const interactive = isInteractiveTouchTarget(e.target);
    const horizontalScroller = isInsideHorizontalScroller(e.target, containerRef.current);
    gestureRef.current = {
      active: !interactive && !horizontalScroller,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: 'none',
      interactive,
      horizontalScroller,
      lastDx: 0,
      lastDy: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g.active || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - g.startX;
    const dy = touch.clientY - g.startY;
    g.lastDx = dx;
    g.lastDy = dy;

    if (g.axis === 'none') {
      const nextAxis = shouldLockHorizontalAxis(dx, dy);
      g.axis = nextAxis;
      if (nextAxis === 'vertical') {
        g.active = false;
        setIsDragging(false);
        setDragOffsetPx(0);
        return;
      }
      if (nextAxis === 'horizontal') {
        setIsDragging(true);
      }
    }

    if (g.axis === 'horizontal') {
      const width = containerRef.current?.clientWidth || window.innerWidth || 390;
      // Subtle edge resistance when already at outermost pane
      const atLeftEdge = activePane === 'camera' && dx > 0;
      const atRightEdge = activePane === 'dm' && dx < 0;
      const resisted = atLeftEdge || atRightEdge ? dx * 0.22 : dx;
      const clamped = Math.max(-width, Math.min(width, resisted));
      setDragOffsetPx(clamped);
    }
  };

  const finishGesture = () => {
    const g = gestureRef.current;
    if (!g.active) {
      setIsDragging(false);
      setDragOffsetPx(0);
      return;
    }
    const width = containerRef.current?.clientWidth || window.innerWidth || 390;
    const nextPane = resolveSwipePane({
      dx: g.lastDx,
      dy: g.lastDy,
      durationMs: Date.now() - g.startTime,
      viewportWidth: width,
      currentPane: activePane,
      startedOnInteractive: g.interactive,
      insideHorizontalScroller: g.horizontalScroller,
    });
    g.active = false;
    setIsDragging(false);
    setDragOffsetPx(0);
    if (nextPane !== activePane) {
      onPaneChange(nextPane);
    }
  };

  const paneIdx = getPaneIndex(activePane);
  const trackTransform = `translate3d(calc(${-paneIdx * 100}% + ${dragOffsetPx}px), 0, 0)`;

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishGesture}
      onTouchCancel={finishGesture}
      className="relative h-full w-full overflow-x-hidden md:overflow-visible"
    >
      {/* Mobile / Phone 3-Pane Horizontal Slider */}
      <div
        className={`flex h-full w-full md:block ${
          isDragging ? 'transition-none' : 'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
        } md:transform-none!`}
        style={{ transform: trackTransform }}
      >
        {/* LEFT PANE (-1): Story Camera */}
        <div
          aria-hidden={activePane !== 'camera'}
          className="h-full w-full shrink-0 md:hidden overflow-hidden"
        >
          {leftPane}
        </div>

        {/* CENTER PANE (0): Home Feed */}
        <div className="h-full w-full shrink-0 overflow-y-auto md:overflow-visible">
          {centerPane}
        </div>

        {/* RIGHT PANE (+1): Direct Messages Inbox */}
        <div
          aria-hidden={activePane !== 'dm'}
          className="h-full w-full shrink-0 md:hidden overflow-y-auto bg-[var(--bg)]"
        >
          {rightPane}
        </div>
      </div>

      {/* Subtle pane indicator dots on mobile Home only */}
      <div
        className={`pointer-events-none fixed bottom-[70px] left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 rounded-full bg-black/45 backdrop-blur-sm px-2 py-1 md:hidden transition-opacity duration-200 ${
          activePane === 'home' ? 'opacity-65' : 'opacity-0'
        }`}
        aria-hidden="true"
      >
        <span className="h-1 w-1 rounded-full bg-white/55" />
        <span className="h-1 w-3 rounded-full bg-[#00CFE8]" />
        <span className="h-1 w-1 rounded-full bg-white/55" />
      </div>
    </div>
  );
};
