// The tab bar while a tab is dragged (0.61; ui/tabs.js TabBar; pure, test/tab-strip.test.js): near
// either end of the strip it scrolls that way, faster nearer the edge, so a tab can be taken past
// the tabs that do not fit.

/** How far from each end of the strip (px) a dragged tab starts scrolling it. */
export const EDGE_ZONE = 56;
/** The fastest it scrolls (px a frame), at the edge and past it (over the hint buttons). */
export const MAX_SPEED = 18;

/**
 * How fast to scroll the strip for a drag at `x` (px a frame: below 0 to the left, above 0 to the
 * right, 0 not at all), from the strip's `left` and `right` on the screen. A narrow strip's zones
 * are a third of it each.
 */
export function edgeScrollSpeed(x, { left, right }, { zone = EDGE_ZONE, max = MAX_SPEED } = {}) {
  if (!Number.isFinite(x) || !(right > left)) return 0;
  const z = Math.max(1, Math.min(zone, (right - left) / 3));
  if (x < left + z) return -Math.max(1, Math.round(max * Math.min(1, (left + z - x) / z)));
  if (x > right - z) return Math.max(1, Math.round(max * Math.min(1, (x - (right - z)) / z)));
  return 0;
}

/** Whether the strip can still scroll that way (`speed` from edgeScrollSpeed). */
export function canScrollTowards(speed, { scrollLeft, scrollWidth, clientWidth }) {
  if (speed < 0) return scrollLeft > 0;
  if (speed > 0) return scrollLeft + clientWidth < scrollWidth - 1;
  return false;
}
