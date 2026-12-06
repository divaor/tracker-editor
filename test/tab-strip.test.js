// The tab bar while a tab is dragged (app/js/tabStrip.js): near either end it scrolls that way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EDGE_ZONE, MAX_SPEED, canScrollTowards, edgeScrollSpeed } from '../app/js/tabStrip.js';

const strip = { left: 100, right: 900 };

test('a dragged tab near an end scrolls that way, faster nearer the edge', () => {
  assert.equal(edgeScrollSpeed(500, strip), 0, 'the middle: no scrolling');
  assert.equal(edgeScrollSpeed(100 + EDGE_ZONE + 1, strip), 0, 'just outside the zone');
  const slow = edgeScrollSpeed(100 + EDGE_ZONE - 5, strip);
  const fast = edgeScrollSpeed(102, strip);
  assert.ok(slow < 0 && fast < 0 && fast < slow, `left: ${slow} then ${fast}`);
  assert.equal(edgeScrollSpeed(100, strip), -MAX_SPEED);
  assert.equal(edgeScrollSpeed(40, strip), -MAX_SPEED, 'past the edge (over the hint): the fastest');
  assert.ok(edgeScrollSpeed(900 - EDGE_ZONE + 5, strip) > 0);
  assert.equal(edgeScrollSpeed(950, strip), MAX_SPEED);
  assert.equal(edgeScrollSpeed(900 - EDGE_ZONE + 1, strip), 1, 'the zone’s inner edge: slowly, never 0');
});

test('a narrow strip: zones of a third each; nothing laid out: no scrolling', () => {
  const narrow = { left: 0, right: 90 };
  assert.equal(edgeScrollSpeed(45, narrow), 0, 'the middle third');
  assert.ok(edgeScrollSpeed(10, narrow) < 0);
  assert.ok(edgeScrollSpeed(85, narrow) > 0);
  assert.equal(edgeScrollSpeed(10, { left: 0, right: 0 }), 0);
  assert.equal(edgeScrollSpeed(NaN, strip), 0);
});

test('it stops at the ends', () => {
  const at = (scrollLeft) => ({ scrollLeft, scrollWidth: 2000, clientWidth: 800 });
  assert.equal(canScrollTowards(-5, at(0)), false);
  assert.equal(canScrollTowards(-5, at(10)), true);
  assert.equal(canScrollTowards(5, at(1200)), false);
  assert.equal(canScrollTowards(5, at(1199.5)), false, 'within a pixel of the end');
  assert.equal(canScrollTowards(5, at(600)), true);
  assert.equal(canScrollTowards(0, at(600)), false);
});
