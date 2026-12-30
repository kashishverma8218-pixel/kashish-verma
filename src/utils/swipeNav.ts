export type HomeSwipePane = 'camera' | 'home' | 'dm';

export interface SwipeResolutionInput {
  dx: number;
  dy: number;
  durationMs: number;
  viewportWidth: number;
  currentPane: HomeSwipePane;
  startedOnInteractive?: boolean;
  insideHorizontalScroller?: boolean;
}

export const SWIPE_DEADZONE_PX = 12;
export const SWIPE_AXIS_LOCK_RATIO = 1.35;
export const SWIPE_MIN_DISTANCE_PX = 72;
export const SWIPE_DISTANCE_RATIO = 0.22;
export const SWIPE_FLICK_VELOCITY_PX_PER_MS = 0.45;
export const SWIPE_FLICK_MIN_DISTANCE_PX = 36;

export const PANE_ORDER: readonly HomeSwipePane[] = ['camera', 'home', 'dm'] as const;

export function getPaneIndex(pane: HomeSwipePane): number {
  return PANE_ORDER.indexOf(pane);
}

/**
 * Resolves at most ONE pane transition per horizontal swipe gesture.
 * - Swipe RIGHT (dx > 0): moves toward 'camera' (dm -> home -> camera)
 * - Swipe LEFT  (dx < 0): moves toward 'dm'     (camera -> home -> dm)
 * Vertical scrolling, small jitter, interactive targets, and horizontal carousels
 * are strictly ignored so they never conflict with Reels or Home scrolling.
 */
export function resolveSwipePane(input: SwipeResolutionInput): HomeSwipePane {
  const {
    dx,
    dy,
    durationMs,
    viewportWidth,
    currentPane,
    startedOnInteractive = false,
    insideHorizontalScroller = false,
  } = input;

  if (startedOnInteractive || insideHorizontalScroller) {
    return currentPane;
  }

  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (absX < SWIPE_DEADZONE_PX) {
    return currentPane;
  }

  // Require clearly horizontal intent so vertical scrolling never triggers navigation
  if (absX <= absY * SWIPE_AXIS_LOCK_RATIO) {
    return currentPane;
  }

  const safeWidth = viewportWidth > 0 ? viewportWidth : 390;
  const distanceThreshold = Math.max(SWIPE_MIN_DISTANCE_PX, safeWidth * SWIPE_DISTANCE_RATIO);
  const safeDuration = durationMs > 0 ? durationMs : 1;
  const velocity = absX / safeDuration;

  const isDistanceCommit = absX >= distanceThreshold;
  const isVelocityFlick =
    absX >= SWIPE_FLICK_MIN_DISTANCE_PX && velocity >= SWIPE_FLICK_VELOCITY_PX_PER_MS;

  if (!isDistanceCommit && !isVelocityFlick) {
    return currentPane;
  }

  const currentIdx = getPaneIndex(currentPane);
  // Single-step clamp: never jump 2 panes (e.g. camera -> dm) in one swipe
  const step = dx > 0 ? -1 : 1;
  const nextIdx = Math.max(0, Math.min(PANE_ORDER.length - 1, currentIdx + step));
  return PANE_ORDER[nextIdx];
}

export function shouldLockHorizontalAxis(dx: number, dy: number): 'horizontal' | 'vertical' | 'none' {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < SWIPE_DEADZONE_PX && absY < SWIPE_DEADZONE_PX) {
    return 'none';
  }
  if (absX > absY * SWIPE_AXIS_LOCK_RATIO) {
    return 'horizontal';
  }
  if (absY > absX * 1.1) {
    return 'vertical';
  }
  return 'none';
}

export type PermissionKind = 'camera' | 'microphone' | 'camera-mic' | 'storage';

export function describeMediaPermissionError(
  err: unknown,
  kind: PermissionKind = 'camera-mic'
): string {
  const rawName =
    err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name || '') : '';
  const rawMsg =
    err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const combined = `${rawName} ${rawMsg}`.toLowerCase();

  const label =
    kind === 'camera'
      ? 'Camera'
      : kind === 'microphone'
      ? 'Microphone'
      : kind === 'storage'
      ? 'Storage / Gallery'
      : 'Camera & Microphone';

  if (
    rawName === 'NotAllowedError' ||
    rawName === 'PermissionDeniedError' ||
    combined.includes('permission') ||
    combined.includes('denied')
  ) {
    return `${label} permission was denied. Enable ${label.toLowerCase()} access in your browser or Android app settings, then tap Retry.`;
  }

  if (rawName === 'NotFoundError' || rawName === 'DevicesNotFoundError') {
    return `No ${label.toLowerCase()} device was found on this phone. You can still choose a photo or video from Gallery.`;
  }

  if (rawName === 'NotReadableError' || rawName === 'TrackStartError') {
    return `${label} is currently in use by another app. Close the other app and tap Retry.`;
  }

  if (rawName === 'OverconstrainedError') {
    return `Requested ${label.toLowerCase()} mode is not supported on this device. Tap Retry or open Gallery.`;
  }

  if (kind === 'storage') {
    return 'Storage / Gallery access is unavailable. Please allow media access in your device settings and try again.';
  }

  return `${label} is unavailable right now. Please allow permission in settings or pick a file from Gallery.`;
}
