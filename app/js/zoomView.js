// Zooming a picture in a preview (ui/zoomable.js draws it): the scale that fits it, the limits,
// zooming at a point so that point stays under the pointer (or between the fingers), the steps of
// + and −, the wheel and a pinch turned into a factor, and what the toolbar says. A picture is
// laid out at its natural size × the scale inside a scroller, centered while smaller than the
// view, with `pad` px around it. Pure, so the Node tests can import it.

/** The steps of + and − (the scale: 1 = 100%). */
export const ZOOM_STEPS = [0.1, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];
/** The smallest scale, unless fitting a large picture needs less. */
export const MIN_ZOOM = 0.1;
/** The largest: vectors (SVG) are drawn sharp at any size, pixels only grow. */
export const MAX_ZOOM = { vector: 32, raster: 16 };
/** The longest side zoomed, in CSS px: past it the browser lays out a picture it can hardly draw. */
export const MAX_PIXELS = 100_000;
/** Pictures made of pixels show them crisp (`image-rendering: pixelated`) from this scale on. */
export const PIXELATED_FROM = 2;
/** A mouse wheel's notch (about 100 px) zooms by this much; a touchpad's pinch follows the fingers. */
export const WHEEL_STEP = 1.4;
/** Deltas this large (px) come from a mouse wheel's notches; a touchpad's pinch sends small ones. */
export const NOTCH_PX = 40;
const LINE_PX = 33;
const PAGE_PX = 400;
/** A natural size that changed by more than this (each side) fits again instead of keeping the zoom. */
export const KEEP_RATIO = 1.25;

const sized = (s) => s && s.width > 0 && s.height > 0;

/**
 * The scale that shows the whole picture (`size`: its natural { width, height }) in the view
 * (`view`: { width, height }) with `pad` px around it. Never above 1: a small picture shows at
 * its own size, not blown up. 1 while either size is unknown.
 */
export function fitScale(size, view, pad = 0) {
  if (!sized(size) || !sized(view)) return 1;
  const width = Math.max(1, view.width - 2 * pad);
  const height = Math.max(1, view.height - 2 * pad);
  return Math.min(1, width / size.width, height / size.height);
}

/**
 * The scales a picture can take: { fit, min, max }. `min` is the fitting scale or 10%, whichever
 * is smaller; `max` 32× for vectors, 16× for pixels, less for a picture so large that it would
 * pass MAX_PIXELS, but never under 100%.
 */
export function zoomLimits(size, view, { kind = 'raster', pad = 0 } = {}) {
  const fit = fitScale(size, view, pad);
  const longest = sized(size) ? Math.max(size.width, size.height) : 1;
  const max = Math.max(1, Math.min(MAX_ZOOM[kind] ?? MAX_ZOOM.raster, MAX_PIXELS / longest));
  return { fit, min: Math.min(fit, MIN_ZOOM), max };
}

export const clampScale = (scale, { min, max }) => Math.min(max, Math.max(min, Number.isFinite(scale) ? scale : 1));

/** One side: where the picture starts in the scrolled content (centered while it is smaller than the view, else after the pad). */
export const placeOf = (length, scale, view, pad = 0) => Math.max(pad, (view - length * scale) / 2);
/** One side: how far it scrolls (0 while it fits). */
export const scrollMax = (length, scale, view, pad = 0) => Math.max(0, length * scale + 2 * pad - view);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The point of the picture (in its natural px) under `at` ({ x, y } from the view's top left),
 * with the view scrolled to `scroll` ({ left, top }) at `scale`.
 */
export function pointAt({ at, scroll, scale, size, view, pad = 0 }) {
  return {
    x: (scroll.left + at.x - placeOf(size.width, scale, view.width, pad)) / scale,
    y: (scroll.top + at.y - placeOf(size.height, scale, view.height, pad)) / scale,
  };
}

/** The scroll ({ left, top }, within its limits) that puts the picture's `point` under `at` at `scale`. */
export function scrollFor({ point, at, scale, size, view, pad = 0 }) {
  return {
    left: clamp(point.x * scale + placeOf(size.width, scale, view.width, pad) - at.x, 0, scrollMax(size.width, scale, view.width, pad)),
    top: clamp(point.y * scale + placeOf(size.height, scale, view.height, pad) - at.y, 0, scrollMax(size.height, scale, view.height, pad)),
  };
}

/**
 * Zooming from `from` to `to` at `at` (the pointer, or the middle of the view): the point under
 * it stays there, as far as the scroll's limits allow. Returns { scale, left, top }.
 */
export function zoomAt({ from, to, at, scroll, size, view, pad = 0 }) {
  const point = pointAt({ at, scroll, scale: from, size, view, pad });
  return { scale: to, ...scrollFor({ point, at, scale: to, size, view, pad }) };
}

/** The next step of + (`dir` 1) or − (-1) from `scale`, within `limits`. */
export function stepScale(scale, dir, limits) {
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > scale * 1.001) : [...ZOOM_STEPS].reverse().find((s) => s < scale * 0.999);
  return clampScale(next ?? (dir > 0 ? limits.max : limits.min), limits);
}

/**
 * Zooming by the wheel, fingers or + / − past the scale that fits stops there once ('fit'), so
 * the whole picture is easy to get back to; the next turn goes on past it.
 */
export function snapToFit(from, to, fit) {
  const crossed = (from > fit * 1.001 && to < fit * 0.999) || (from < fit * 0.999 && to > fit * 1.001);
  return crossed ? 'fit' : to;
}

/**
 * The factor a wheel event zooms by (Ctrl/Cmd+wheel, and a touchpad's pinch, which Chromium
 * sends as a wheel with ctrlKey): wheel up (a negative delta) zooms in. A mouse's notches
 * (lines, pages, or NOTCH_PX and more) zoom by WHEEL_STEP each; a pinch's small deltas follow the
 * fingers (Chromium's delta is -100 × ln of the pinch's scale). Kept between ½ and 2 per event.
 */
export function wheelFactor({ deltaY = 0, deltaMode = 0 } = {}) {
  const px = deltaMode === 1 ? deltaY * LINE_PX : deltaMode === 2 ? deltaY * PAGE_PX : deltaY;
  const factor = deltaMode || Math.abs(px) >= NOTCH_PX ? WHEEL_STEP ** (-px / 100) : Math.exp(-px / 100);
  return clamp(factor, 0.5, 2);
}

/** Two fingers ([{ clientX, clientY }, …]): how far apart they are and their middle. */
export function fingers(points) {
  const [a, b] = points;
  return { apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
}

/** The scale while pinching: the one at the start × how much further apart the fingers are. */
export function pinchScale(from, startApart, apart, limits) {
  if (!(startApart > 0) || !(apart > 0)) return clampScale(from, limits);
  return clampScale((from * apart) / startApart, limits);
}

/**
 * A double-click or double-tap: from Fit to 100% (200% when 100% is about the size that fits,
 * so it shows more), from any other scale back to Fit. Returns a scale or 'fit'.
 */
export function toggleTarget({ fitted, scale, fit, max = MAX_ZOOM.raster }) {
  const atFit = fitted || Math.abs(scale - fit) <= fit * 0.02;
  if (!atFit) return 'fit';
  return Math.min(max, fit >= 0.85 ? 2 : 1);
}

/** Whether a picture that changed (an SVG as its text is typed) keeps its zoom: its size changed little. */
export function keepsZoom(before, after) {
  if (!sized(before) || !sized(after)) return false;
  const near = (a, b) => Math.max(a / b, b / a) <= KEEP_RATIO;
  return near(before.width, after.width) && near(before.height, after.height);
}

/** Whether a picture made of pixels shows them crisp at `scale` (vectors are drawn sharp anyway). */
export const pixelated = (kind, scale) => kind !== 'vector' && scale >= PIXELATED_FROM;

/** The scale in percent: "23%", "1600%", "2.5%" under 10%, "<1%". */
export function percentText(scale) {
  const p = scale * 100;
  if (!(p >= 1)) return '<1%';
  return p >= 10 ? `${Math.round(p)}%` : `${Number(p.toFixed(1))}%`;
}

/** What the toolbar says: "Fit · 23%" while fitting, else "150%". */
export const zoomLabel = (scale, fitted) => (fitted ? `Fit · ${percentText(scale)}` : percentText(scale));

// SVG lengths in CSS px (em and % have no size of their own here).
const UNITS = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };

function attrOf(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[1] ?? m[2]).trim() : null;
}

function lengthOf(value) {
  const m = /^([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)$/i.exec(value ?? '');
  if (!m) return null;
  const unit = UNITS[m[2].toLowerCase()];
  const n = Number(m[1]) * (unit ?? NaN);
  return n > 0 && Number.isFinite(n) ? n : null;
}

/**
 * An SVG's natural size from its text: its root element's width and height (px, pt, mm…), the
 * one missing from the viewBox's proportions, else the viewBox's own size. null when it says
 * none (a browser then draws it 300 × 150). An `<img>` of an SVG with only a viewBox has no
 * natural size of its own, so the preview asks its text.
 */
export function svgSize(text) {
  if (typeof text !== 'string') return null;
  const tag = /<svg\b[^>]*>/i.exec(text.replace(/<!--[\s\S]*?-->/g, ''))?.[0];
  if (!tag) return null;
  const width = lengthOf(attrOf(tag, 'width'));
  const height = lengthOf(attrOf(tag, 'height'));
  const box = (attrOf(tag, 'viewBox') ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  const vb = box.length === 4 && box[2] > 0 && box[3] > 0 && box.every(Number.isFinite) ? { width: box[2], height: box[3] } : null;
  if (width && height) return { width, height };
  if (width && vb) return { width, height: (width * vb.height) / vb.width };
  if (height && vb) return { width: (height * vb.width) / vb.height, height };
  return vb;
}
