import { html, render, useEffect, useLayoutEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { Icon } from './icons.js';
import {
  clampScale,
  fingers,
  keepsZoom,
  percentText,
  pinchScale,
  pixelated,
  pointAt,
  scrollFor,
  snapToFit,
  stepScale,
  toggleTarget,
  wheelFactor,
  zoomLabel,
  zoomLimits,
} from '../zoomView.js';

// Room around the picture (px), and what counts as a tap and a double tap on a touch screen.
const PAD = 16;
const COMPACT_PAD = 8;
const TAP_MS = 300;
const TAP_MOVE = 10;
const TAP_NEAR = 30;
// Turns of the wheel this close together, the pointer still, are one zoom (aimed at one point).
const AIM_MS = 700;

/**
 * The picture at `src`, loaded before it shows, so a newer one that fails (an SVG while its text
 * is typed) leaves the last one on screen: { shown: { src, width, height } (its natural size, or
 * `size` when the caller knows it: an SVG's from its text), failed }.
 */
function useLoaded(src, size) {
  const [state, setState] = useState({ shown: null, failed: false });
  const w = size?.width;
  const h = size?.height;
  useEffect(() => {
    if (!src) return undefined;
    let live = true;
    const img = new Image();
    img.onload = () => {
      const done = () => live && setState({ shown: { src, width: w || img.naturalWidth || 300, height: h || img.naturalHeight || 150 }, failed: false });
      // Decoded first where it can be, so the shown <img> takes it at once.
      (img.decode ? img.decode() : Promise.resolve()).then(done, done);
    };
    img.onerror = () => live && setState((s) => ({ shown: s.shown, failed: true }));
    img.src = src;
    return () => {
      live = false;
      img.onload = img.onerror = null;
    };
  }, [src, w, h]);
  return state;
}

/**
 * A picture that zooms (the SVG preview, pictures in Folders' preview and the Space viewer):
 * laid out at its natural size × the scale inside a scroller (never a CSS transform, so an SVG is
 * drawn sharp at every zoom; pixels show crisp from 200%). It fits at first (never blown up past
 * 100%) and again as the view resizes while fitting. Ctrl/Cmd+wheel and a touchpad's pinch zoom
 * at the pointer, two fingers at their middle; the wheel scrolls; a mouse drags it; a
 * double-click or double tap goes Fit ↔ 100%. The toolbar (bottom right, on hover or focus,
 * always on touch screens): −, the scale (Fit), +, Fit, 1:1. Keys while it has the focus:
 * + / = in, − out, 0 fit, 1 100%, the arrows scroll.
 *
 * `size`: the natural size when the caller knows it better than the browser (an SVG with only a
 * viewBox has none of its own: zoomView.js `svgSize`). `kind` 'vector' or 'raster' (how far it
 * zooms, crisp pixels). A new `src` keeps the zoom and place unless its size changed a lot; a
 * different file is a new Zoomable (give it a `key`). `compact`: a small pane (less room around,
 * a smaller toolbar). `onSize(size)` says the natural size once it is known.
 */
export function Zoomable({ src, alt = '', size = null, kind = 'raster', compact = false, autoFocus = false, onSize, className = '' }) {
  const view = useRef(null);
  const stage = useRef(null);
  const { shown, failed } = useLoaded(src, size);
  const [zoom, setZoom] = useState('fit'); // 'fit', or a scale
  const [box, setBox] = useState(null); // the view's inner size
  const [panning, setPanning] = useState(false);
  const pad = compact ? COMPACT_PAD : PAD;
  const natural = shown ? { width: shown.width, height: shown.height } : null;
  const limits = natural && box ? zoomLimits(natural, box, { kind, pad }) : null;
  const fitted = zoom === 'fit';
  const scale = limits ? (fitted ? limits.fit : clampScale(zoom, limits)) : 1;
  const width = natural ? natural.width * scale : 0;
  const height = natural ? natural.height * scale : 0;
  const pannable = Boolean(limits) && (width + 2 * pad > box.width + 0.5 || height + 2 * pad > box.height + 0.5);
  // Where to scroll after the next render: the picture's `point` (natural px) under `at` (view px).
  const pending = useRef(null);
  // What handlers added once read now.
  const latest = useRef({});
  latest.current = { zoom, scale, limits, natural, pannable };

  // The view's size, now and as it changes (fitting follows it).
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    // Its scrollbars too (`barX` the vertical one's width, `barY` the horizontal one's height): the toolbar keeps clear of them.
    const measure = () =>
      setBox((b) => {
        const next = { width: el.clientWidth, height: el.clientHeight, barX: el.offsetWidth - el.clientWidth - el.clientLeft * 2, barY: el.offsetHeight - el.clientHeight - el.clientTop * 2 };
        return b && b.width === next.width && b.height === next.height && b.barX === next.barX && b.barY === next.barY ? b : next;
      });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (autoFocus) view.current?.focus({ preventScroll: true });
  }, []);

  // A picture of another size (an SVG whose text changed a lot) fits again; else zoom and place stay.
  const lastSize = useRef(null);
  useLayoutEffect(() => {
    if (!natural) return;
    const before = lastSize.current;
    lastSize.current = natural;
    if (before && !keepsZoom(before, natural)) {
      pending.current = null;
      setZoom('fit');
    }
    if (!before || before.width !== natural.width || before.height !== natural.height) onSize?.(natural);
  }, [natural?.width, natural?.height]);

  const viewSize = () => ({ width: view.current.clientWidth, height: view.current.clientHeight });
  // The scroll the view has, or will have once a zoom on its way is drawn.
  const scrollNow = () => {
    const el = view.current;
    const now = latest.current;
    return pending.current ? scrollFor({ ...pending.current, scale: now.scale, size: now.natural, view: viewSize(), pad }) : { left: el.scrollLeft, top: el.scrollTop };
  };
  const applyPending = () => {
    const el = view.current;
    const now = latest.current;
    if (stage.current) stage.current.style.transform = '';
    const p = pending.current;
    pending.current = null;
    if (!p || !el || !now.natural) return;
    const to = scrollFor({ point: p.point, at: p.at, scale: now.scale, size: now.natural, view: viewSize(), pad });
    el.scrollLeft = to.left;
    el.scrollTop = to.top;
  };
  useLayoutEffect(() => {
    if (pending.current) applyPending();
  });

  /**
   * To `next` (a scale or 'fit') keeping the picture's point under `at` (the middle of the view
   * when not given; `point` when the fingers moved it). `snap`: stop at the fit when passing it.
   */
  const zoomTo = (next, at = null, { snap = false, point = null } = {}) => {
    const el = view.current;
    const now = latest.current;
    if (!el || !now.limits || !now.natural) return;
    let target = next === 'fit' ? 'fit' : clampScale(next, now.limits);
    if (snap && target !== 'fit') target = snapToFit(now.scale, target, now.limits.fit);
    const where = at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    const kept = point ?? pointAt({ at: where, scroll: scrollNow(), scale: now.scale, size: now.natural, view: viewSize(), pad });
    pending.current = { point: kept, at: where };
    if (target === now.zoom) applyPending();
    else {
      now.scale = target === 'fit' ? now.limits.fit : target;
      now.zoom = target;
      setZoom(target);
    }
    return kept;
  };
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  const step = (dir) => {
    const now = latest.current;
    if (now.limits) zoomTo(stepScale(now.scale, dir, now.limits), null, { snap: true });
  };
  const toggleAt = (at) => {
    const now = latest.current;
    if (now.limits) zoomTo(toggleTarget({ fitted: now.zoom === 'fit', scale: now.scale, fit: now.limits.fit, max: now.limits.max }), at);
  };
  const toggleRef = useRef(toggleAt);
  toggleRef.current = toggleAt;
  const inView = (e) => {
    const r = view.current.getBoundingClientRect();
    return { x: e.clientX - r.left - view.current.clientLeft, y: e.clientY - r.top - view.current.clientTop };
  };

  // Ctrl/Cmd+wheel (a touchpad's pinch comes as one) and two fingers. The plain wheel scrolls.
  useEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    // The point a run of turns started on: while the picture is still centered (smaller than the
    // view one way) it cannot stay under the pointer, so each turn aims at that same point, which
    // comes under the pointer as soon as the picture is large enough, rather than at what the
    // last turn left there.
    let aim = null;
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const now = latest.current;
      const at = inView(e);
      const same = aim && e.timeStamp - aim.time < AIM_MS && Math.hypot(at.x - aim.at.x, at.y - aim.at.y) < 3;
      const point = zoomRef.current(now.scale * wheelFactor(e), at, { snap: true, point: same ? aim.point : null });
      aim = point ? { at, point, time: e.timeStamp } : null;
    };
    let pinch = null;
    const onStart = (e) => {
      const now = latest.current;
      if (e.touches.length !== 2 || !now.limits || !stage.current) {
        if (pinch && e.touches.length > 2) {
          pinch = null;
          stage.current.style.transform = '';
        }
        return;
      }
      const f = fingers(e.touches);
      const r = el.getBoundingClientRect();
      const at = { x: f.x - r.left, y: f.y - r.top };
      const s = stage.current.getBoundingClientRect();
      pinch = { r, apart: f.apart, from: now.scale, to: now.scale, x: f.x, y: f.y, at, point: pointAt({ at, scroll: { left: el.scrollLeft, top: el.scrollTop }, scale: now.scale, size: now.natural, view: viewSize(), pad }) };
      // Drawn moved and scaled while the fingers move (smooth), laid out sharp when they lift.
      stage.current.style.transformOrigin = `${f.x - s.left}px ${f.y - s.top}px`;
    };
    const onMove = (e) => {
      if (!pinch || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const f = fingers(e.touches);
      pinch.to = pinchScale(pinch.from, pinch.apart, f.apart, latest.current.limits);
      pinch.at = { x: f.x - pinch.r.left, y: f.y - pinch.r.top };
      stage.current.style.transform = `translate(${f.x - pinch.x}px, ${f.y - pinch.y}px) scale(${pinch.to / pinch.from})`;
    };
    const onEnd = (e) => {
      if (!pinch || e.touches.length >= 2) return;
      const p = pinch;
      pinch = null;
      // Laid out at the new scale (the layout effect drops the transform); else as it was.
      if (!zoomRef.current(p.to, p.at, { snap: Math.abs(p.to / p.from - 1) > 0.01, point: p.point }) && stage.current) stage.current.style.transform = '';
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  // A mouse (or pen) drags the picture when it is larger than the view; touch scrolls by itself.
  // Taps are counted for the double tap.
  const drag = useRef(null);
  const touch = useRef({ down: new Map(), multi: false, last: null, toggled: 0 });
  const onPointerDown = (e) => {
    const el = view.current;
    if (e.pointerType === 'touch') {
      const t = touch.current;
      t.down.set(e.pointerId, { x: e.clientX, y: e.clientY, at: Date.now() });
      if (t.down.size > 1) t.multi = true;
      return;
    }
    if (e.button !== 0) return;
    const at = inView(e);
    // Not on its scrollbars.
    if (at.x >= el.clientWidth || at.y >= el.clientHeight) return;
    el.focus({ preventScroll: true });
    if (!latest.current.pannable) return;
    el.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    setPanning(true);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    view.current.scrollLeft = d.left - (e.clientX - d.x);
    view.current.scrollTop = d.top - (e.clientY - d.y);
  };
  const onPointerUp = (e) => {
    if (drag.current?.id === e.pointerId) {
      drag.current = null;
      setPanning(false);
    }
    if (e.pointerType !== 'touch') return;
    const t = touch.current;
    const down = t.down.get(e.pointerId);
    t.down.delete(e.pointerId);
    const tap = e.type === 'pointerup' && down && !t.multi && Date.now() - down.at < TAP_MS && Math.hypot(e.clientX - down.x, e.clientY - down.y) < TAP_MOVE;
    if (!t.down.size) t.multi = false;
    if (!tap) return void (t.last = null);
    const now = Date.now();
    if (t.last && now - t.last.at < TAP_MS && Math.hypot(e.clientX - t.last.x, e.clientY - t.last.y) < TAP_NEAR) {
      t.last = null;
      t.toggled = now;
      toggleRef.current(inView(e));
    } else t.last = { x: e.clientX, y: e.clientY, at: now };
  };
  const onDblClick = (e) => {
    // A double tap was counted already (some screens also send a double-click).
    if (Date.now() - touch.current.toggled < 800) return;
    e.preventDefault();
    toggleAt(inView(e));
  };

  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const run = { '+': () => step(1), '=': () => step(1), '-': () => step(-1), _: () => step(-1), 0: () => zoomTo('fit'), 1: () => zoomTo(1) }[e.key];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };

  const label = zoomLabel(scale, fitted);
  const ready = Boolean(shown && limits);
  return html`<div class="zoomable ${compact ? 'compact' : ''} ${fitted ? 'fitted' : ''} ${pannable ? 'pannable' : ''} ${panning ? 'panning' : ''} ${className}" onKeyDown=${onKeyDown}>
    <div class="zoom-view" ref=${view} tabindex="0" role="img" aria-label=${alt ? `${alt}, ${label}` : label}
      onPointerDown=${onPointerDown} onPointerMove=${onPointerMove} onPointerUp=${onPointerUp} onPointerCancel=${onPointerUp} onDblClick=${onDblClick}>
      ${shown &&
      html`<div class="zoom-stage" ref=${stage} style=${{ padding: `${pad}px`, visibility: ready ? 'visible' : 'hidden' }}>
        <img src=${shown.src} alt=${alt} draggable=${false} class=${pixelated(kind, scale) ? 'pixelated' : ''} style=${{ width: `${width}px`, height: `${height}px` }} />
      </div>`}
      ${!shown && failed && html`<p class="zoom-empty muted small">This picture cannot be shown.</p>`}
    </div>
    ${shown && failed && html`<p class="zoom-note small">${kind === 'vector' ? 'Not drawn: the text has a mistake. This is the last picture that worked.' : 'Not drawn. This is the last picture that worked.'}</p>`}
    ${ready &&
    html`<div class="zoom-bar" role="toolbar" aria-label="Zoom" style=${{ marginRight: `${Math.max(0, box.barX)}px`, marginBottom: `${Math.max(0, box.barY)}px` }}>
      <button type="button" class="zoom-btn" aria-label="Zoom out" title="Zoom out (−, Ctrl+wheel)" disabled=${scale <= limits.min + 1e-6} onClick=${() => step(-1)}>−</button>
      <button type="button" class="zoom-btn zoom-value ${fitted ? 'on' : ''}" aria-label=${`${percentText(scale)}: fit it in the view`} title="Fit (0, or double-click)" onClick=${() => zoomTo('fit')}>${label}</button>
      <button type="button" class="zoom-btn" aria-label="Zoom in" title="Zoom in (+, Ctrl+wheel)" disabled=${scale >= limits.max - 1e-6} onClick=${() => step(1)}>+</button>
      ${!compact && html`<button type="button" class="zoom-btn zoom-word" aria-pressed=${fitted} title="Fit it in the view (0)" onClick=${() => zoomTo('fit')}>Fit</button>`}
      <button type="button" class="zoom-btn zoom-word" aria-label="Actual size, 100%" title="Actual size, 100% (1)" onClick=${() => zoomTo(1)}>1:1</button>
    </div>`}
  </div>`;
}

const nameOfSrc = (src) => {
  if (/^(data|blob):/i.test(src)) return '';
  try {
    return decodeURIComponent(new URL(src, location.href).pathname.split('/').pop() || '');
  } catch {
    return '';
  }
};

/** A picture over the window, zooming as above: Escape, × or a click beside it closes it. */
function PictureViewer({ src, alt, onClose }) {
  const name = alt || nameOfSrc(src) || 'Picture';
  const vector = /^data:image\/svg\+xml|\.svgz?(?:[?#]|$)/i.test(src);
  // A layout effect, so an Escape right after it opens closes it; on the window, ahead of the
  // document's listeners, so it closes nothing behind it (the Space viewer, full screen).
  useLayoutEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, []);
  return html`<div class="viewer-backdrop picture-viewer" role="dialog" aria-modal="true" aria-label=${`Viewing ${name}`} onPointerDown=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="viewer">
      <div class="viewer-head">
        <${Icon} name="image" size=${16} />
        <strong class="viewer-name" title=${name}>${name}</strong>
        <span class="spacer" />
        <button type="button" class="icon-btn sm" aria-label="Close (Esc)" title="Close (Esc)" onClick=${onClose}><${Icon} name="x" size=${17} /></button>
      </div>
      <div class="viewer-body"><${Zoomable} src=${src} alt=${name} kind=${vector ? 'vector' : 'raster'} autoFocus /></div>
    </div>
  </div>`;
}

/**
 * Shows the picture at `src` large over the window (a click on a picture in the Markdown preview),
 * zooming like the others. Returns what closes it; the focus goes back where it was.
 */
export function showPicture({ src, alt = '' }) {
  const host = document.createElement('div');
  document.body.append(host);
  const back = document.activeElement;
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    render(null, host);
    host.remove();
    if (back?.isConnected) back.focus?.({ preventScroll: true });
  };
  render(html`<${PictureViewer} src=${src} alt=${alt} onClose=${close} />`, host);
  return close;
}
