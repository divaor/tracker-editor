// Zooming pictures in previews (zoomView.js): the scale that fits, the limits, zooming at a point
// (it stays under the pointer), the steps, the wheel and a pinch, the toolbar's words, and an
// SVG's natural size from its text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PIXELS,
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEPS,
  clampScale,
  fingers,
  fitScale,
  keepsZoom,
  percentText,
  pinchScale,
  pixelated,
  placeOf,
  pointAt,
  scrollFor,
  scrollMax,
  snapToFit,
  stepScale,
  svgSize,
  toggleTarget,
  wheelFactor,
  zoomAt,
  zoomLabel,
  zoomLimits,
} from '../app/js/zoomView.js';

const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} ≈ ${b}`);

test('fit: a large picture shrinks to the view (less the pad), a small one stays at its size', () => {
  // A diagram of 1800 × 1600 in a pane of 600 × 500 with 16 px around it.
  near(fitScale({ width: 1800, height: 1600 }, { width: 600, height: 500 }, 16), Math.min(568 / 1800, 468 / 1600));
  assert.equal(fitScale({ width: 120, height: 80 }, { width: 600, height: 500 }, 16), 1);
  // Wide: the width decides; tall: the height.
  near(fitScale({ width: 4000, height: 100 }, { width: 400, height: 400 }), 0.1);
  near(fitScale({ width: 100, height: 4000 }, { width: 400, height: 400 }), 0.1);
  // Unknown sizes (a view not laid out yet, a picture not loaded): 1.
  assert.equal(fitScale(null, { width: 600, height: 500 }), 1);
  assert.equal(fitScale({ width: 100, height: 100 }, { width: 0, height: 0 }), 1);
});

test('limits: down to the fit or 10%, up to 32× for vectors and 16× for pixels, less for huge pictures', () => {
  const big = zoomLimits({ width: 10000, height: 8000 }, { width: 500, height: 400 }, { kind: 'raster' });
  near(big.fit, 0.05);
  near(big.min, 0.05);
  near(big.max, MAX_PIXELS / 10000);
  const small = zoomLimits({ width: 200, height: 100 }, { width: 500, height: 400 }, { kind: 'vector' });
  assert.equal(small.fit, 1);
  assert.equal(small.min, MIN_ZOOM);
  assert.equal(small.max, MAX_ZOOM.vector);
  assert.equal(zoomLimits({ width: 200, height: 100 }, { width: 500, height: 400 }).max, MAX_ZOOM.raster);
  // Never under 100%, however large.
  assert.equal(zoomLimits({ width: 500000, height: 10 }, { width: 500, height: 400 }).max, 1);
  assert.equal(clampScale(50, small), 32);
  assert.equal(clampScale(0.01, small), 0.1);
  assert.equal(clampScale(NaN, small), 1);
});

test('placing: centered while smaller than the view, after the pad when larger; how far it scrolls', () => {
  assert.equal(placeOf(100, 1, 500, 16), 200);
  assert.equal(placeOf(1000, 1, 500, 16), 16);
  assert.equal(scrollMax(100, 1, 500, 16), 0);
  assert.equal(scrollMax(1000, 1, 500, 16), 532);
  assert.equal(scrollMax(1000, 2, 500, 16), 1532);
});

test('zooming at a point keeps that point under the pointer', () => {
  const size = { width: 1800, height: 1600 };
  const view = { width: 600, height: 500 };
  const pad = 16;
  const fit = fitScale(size, view, pad);
  const at = { x: 420, y: 130 };
  const scroll = { left: 0, top: 0 };
  const before = pointAt({ at, scroll, scale: fit, size, view, pad });
  const z = zoomAt({ from: fit, to: 2, at, scroll, size, view, pad });
  assert.equal(z.scale, 2);
  const after = pointAt({ at, scroll: z, scale: 2, size, view, pad });
  near(after.x, before.x, 1e-9);
  near(after.y, before.y, 1e-9);
  // And again from there, at another point.
  const at2 = { x: 50, y: 400 };
  const p2 = pointAt({ at: at2, scroll: z, scale: 2, size, view, pad });
  const z2 = zoomAt({ from: 2, to: 6, at: at2, scroll: z, size, view, pad });
  const q2 = pointAt({ at: at2, scroll: z2, scale: 6, size, view, pad });
  near(q2.x, p2.x, 1e-9);
  near(q2.y, p2.y, 1e-9);
});

test('zooming near an edge stays within the scroll limits', () => {
  const size = { width: 1000, height: 1000 };
  const view = { width: 500, height: 500 };
  // The top left corner: nothing to scroll back past.
  const z = zoomAt({ from: 0.5, to: 2, at: { x: 0, y: 0 }, scroll: { left: 0, top: 0 }, size, view });
  assert.deepEqual([z.left, z.top], [0, 0]);
  // Zooming out past the fit: centered again, no scroll.
  const out = zoomAt({ from: 2, to: 0.25, at: { x: 250, y: 250 }, scroll: { left: 700, top: 300 }, size, view });
  assert.deepEqual([out.left, out.top], [0, 0]);
  // The far corner at 2×: the most it scrolls.
  const far = scrollFor({ point: { x: 1000, y: 1000 }, at: { x: 0, y: 0 }, scale: 2, size, view });
  assert.deepEqual([far.left, far.top], [1500, 1500]);
});

test('steps of + and −: the ladder, within the limits', () => {
  const limits = { fit: 0.23, min: 0.1, max: 16 };
  assert.ok(ZOOM_STEPS.includes(1) && ZOOM_STEPS.includes(0.75) && ZOOM_STEPS.includes(32));
  assert.equal(stepScale(0.23, 1, limits), 0.25);
  assert.equal(stepScale(0.25, 1, limits), 1 / 3);
  assert.equal(stepScale(1, 1, limits), 1.25);
  assert.equal(stepScale(1, -1, limits), 0.75);
  assert.equal(stepScale(0.23, -1, limits), 0.1);
  assert.equal(stepScale(0.1, -1, limits), 0.1);
  assert.equal(stepScale(16, 1, limits), 16);
  assert.equal(stepScale(12, 1, limits), 16);
  // Close to a step counts as on it.
  assert.equal(stepScale(0.9999, 1, limits), 1.25);
  // A huge picture's fit below 10%: − goes down to it.
  assert.equal(stepScale(0.1, -1, { fit: 0.04, min: 0.04, max: 10 }), 0.04);
});

test('zooming past the fit stops there once, then goes on', () => {
  assert.equal(snapToFit(0.5, 0.25, 0.3), 'fit');
  assert.equal(snapToFit(0.2, 0.4, 0.3), 'fit');
  assert.equal(snapToFit(0.3, 0.2, 0.3), 0.2);
  assert.equal(snapToFit(0.3, 0.45, 0.3), 0.45);
  assert.equal(snapToFit(2, 1.5, 0.3), 1.5);
});

test('the wheel: a notch is one step, a touchpad pinch follows the fingers, lines and pages count', () => {
  near(wheelFactor({ deltaY: -100 }), 1.4);
  near(wheelFactor({ deltaY: 100 }), 1 / 1.4);
  near(wheelFactor({ deltaY: -3, deltaMode: 1 }), 1.4 ** 0.99);
  assert.ok(wheelFactor({ deltaY: 1, deltaMode: 2 }) === 0.5);
  // A pinch: Chromium's -100 × ln(scale).
  near(wheelFactor({ deltaY: -100 * Math.log(1.05) }), 1.05);
  near(wheelFactor({ deltaY: -100 * Math.log(0.97) }), 0.97);
  // Fast spins are held to 2× / ½ per event.
  assert.equal(wheelFactor({ deltaY: -1000 }), 2);
  assert.equal(wheelFactor({ deltaY: 1000 }), 0.5);
  assert.equal(wheelFactor({}), 1);
});

test('a pinch: the scale follows the fingers, the middle is where it zooms', () => {
  const f = fingers([
    { clientX: 100, clientY: 200 },
    { clientX: 400, clientY: 600 },
  ]);
  assert.equal(f.apart, 500);
  assert.equal(f.x, 250);
  assert.equal(f.y, 400);
  const limits = { min: 0.1, max: 16 };
  assert.equal(pinchScale(0.5, 100, 300, limits), 1.5);
  assert.equal(pinchScale(0.5, 100, 10, limits), 0.1);
  assert.equal(pinchScale(8, 100, 1000, limits), 16);
  assert.equal(pinchScale(2, 0, 100, limits), 2);
});

test('double-click: Fit to 100% (200% when 100% is about the fit), anything else back to Fit', () => {
  assert.equal(toggleTarget({ fitted: true, scale: 0.3, fit: 0.3 }), 1);
  assert.equal(toggleTarget({ fitted: true, scale: 0.9, fit: 0.9 }), 2);
  assert.equal(toggleTarget({ fitted: true, scale: 1, fit: 1 }), 2);
  assert.equal(toggleTarget({ fitted: false, scale: 1, fit: 0.3 }), 'fit');
  // Zoomed back to the fitting scale by hand counts as fitted.
  assert.equal(toggleTarget({ fitted: false, scale: 0.301, fit: 0.3 }), 1);
  // Within the most it can zoom.
  assert.equal(toggleTarget({ fitted: true, scale: 1, fit: 1, max: 1 }), 1);
});

test('a picture that changed keeps its zoom unless its size changed a lot', () => {
  assert.ok(keepsZoom({ width: 1800, height: 1600 }, { width: 1820, height: 1600 }));
  assert.ok(keepsZoom({ width: 1800, height: 1600 }, { width: 2100, height: 1500 }));
  assert.ok(!keepsZoom({ width: 1800, height: 1600 }, { width: 900, height: 1600 }));
  assert.ok(!keepsZoom({ width: 1800, height: 1600 }, { width: 1800, height: 4000 }));
  assert.ok(!keepsZoom(null, { width: 10, height: 10 }));
});

test('pixels show crisp from 200%; vectors never need it', () => {
  assert.ok(!pixelated('raster', 1.5));
  assert.ok(pixelated('raster', 2));
  assert.ok(pixelated('raster', 8));
  assert.ok(!pixelated('vector', 8));
});

test('the toolbar’s words', () => {
  assert.equal(percentText(0.2345), '23%');
  assert.equal(percentText(1), '100%');
  assert.equal(percentText(16), '1600%');
  assert.equal(percentText(0.025), '2.5%');
  assert.equal(percentText(0.05), '5%');
  assert.equal(percentText(0.001), '<1%');
  assert.equal(zoomLabel(0.2345, true), 'Fit · 23%');
  assert.equal(zoomLabel(1.5, false), '150%');
});

test('an SVG’s natural size: width and height, else the viewBox', () => {
  assert.deepEqual(svgSize('<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1600"><rect/></svg>'), { width: 1800, height: 1600 });
  assert.deepEqual(svgSize('<?xml version="1.0"?>\n<!-- <svg width="1" height="1"> -->\n<svg width="1801px" height="1601px" viewBox="-0.5 -0.5 1801 1601">'), { width: 1801, height: 1601 });
  assert.deepEqual(svgSize('<svg viewBox="0 0 24 12"><path d="M0 0"/></svg>'), { width: 24, height: 12 });
  assert.deepEqual(svgSize("<svg viewbox='0,0,300,150' width='600'>"), { width: 600, height: 300 });
  assert.deepEqual(svgSize('<svg viewBox="0 0 300 150" height="50">'), { width: 100, height: 50 });
  // Physical units.
  assert.deepEqual(svgSize('<svg width="72pt" height="1in">'), { width: 96, height: 96 });
  near(svgSize('<svg width="210mm" height="297mm">').width, 793.7, 0.1);
  // Percentages and em say nothing: the viewBox decides.
  assert.deepEqual(svgSize('<svg width="100%" height="100%" viewBox="0 0 800 600">'), { width: 800, height: 600 });
  // stroke-width on the root is not its width.
  assert.deepEqual(svgSize('<svg stroke-width="2" viewBox="0 0 40 20">'), { width: 40, height: 20 });
  assert.equal(svgSize('<svg><circle r="4"/></svg>'), null);
  assert.equal(svgSize('<svg viewBox="0 0 0 10">'), null);
  assert.equal(svgSize('not an svg'), null);
  assert.equal(svgSize(null), null);
});
