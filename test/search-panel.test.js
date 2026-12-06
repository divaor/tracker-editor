import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState, SearchQuery } from '../app/vendor/cm/codemirror.js';
import { MIDDLE_BAND, countLabel, countMatches, firstMatch, nearMiddle, sameSearch } from '../app/js/searchPanel.js';

const state = (doc, anchor = 0, head = anchor) => EditorState.create({ doc, selection: EditorSelection.single(anchor, head) });

test('countMatches counts and finds the match the selection is on', () => {
  const doc = 'foo bar Foo foo';
  assert.deepEqual(countMatches(new SearchQuery({ search: 'foo' }), state(doc)), { total: 3, index: 0, capped: false, valid: true });
  assert.equal(countMatches(new SearchQuery({ search: 'foo' }), state(doc, 8, 11)).index, 2);
  assert.equal(countMatches(new SearchQuery({ search: 'foo', caseSensitive: true }), state(doc)).total, 2);
  assert.equal(countMatches(new SearchQuery({ search: 'fo', wholeWord: true }), state(doc)).total, 0);
  assert.equal(countMatches(new SearchQuery({ search: 'b.r', regexp: true }), state(doc)).total, 1);
});

test('countMatches stops at the cap and reports bad patterns', () => {
  assert.deepEqual(countMatches(new SearchQuery({ search: 'a' }), state('a'.repeat(50)), 10), { total: 10, index: 0, capped: true, valid: true });
  assert.equal(countMatches(new SearchQuery({ search: '(', regexp: true }), state('x')).valid, false);
  assert.equal(countMatches(new SearchQuery({ search: '' }), state('x')).total, 0);
});

test('countLabel', () => {
  assert.equal(countLabel({ total: 12, index: 3, capped: false, valid: true }, 'x'), '3 of 12');
  assert.equal(countLabel({ total: 12, index: 0, capped: false, valid: true }, 'x'), '12 matches');
  assert.equal(countLabel({ total: 1, index: 0, capped: false, valid: true }, 'x'), '1 match');
  assert.equal(countLabel({ total: 10000, index: 0, capped: true, valid: true }, 'x'), '10000+ matches');
  assert.equal(countLabel({ total: 0, index: 0, capped: false, valid: true }, 'x'), 'No results');
  assert.equal(countLabel({ total: 0, index: 0, capped: false, valid: true }, ''), '');
  assert.equal(countLabel({ total: 0, index: 0, capped: false, valid: false }, '('), 'Invalid pattern');
});

test('as you type: the first match from where the search began, around the end, none', () => {
  const doc = 'alpha beta\ngamma beta\ndelta';
  const q = (search, more = {}) => new SearchQuery({ search, ...more });
  assert.deepEqual(firstMatch(state(doc), q('beta'), 0), { from: 6, to: 10 });
  assert.deepEqual(firstMatch(state(doc), q('beta'), 7), { from: 17, to: 21 }, 'the next one from the place');
  assert.deepEqual(firstMatch(state(doc), q('alpha'), 12), { from: 0, to: 5 }, 'none after it: around the end');
  assert.deepEqual(firstMatch(state(doc), q('beta'), 6), { from: 6, to: 10 }, 'one starting there is the first');
  assert.equal(firstMatch(state(doc), q('omega'), 3), null);
  assert.equal(firstMatch(state(doc), q(''), 0), null);
  assert.equal(firstMatch(state(doc), q('(', { regexp: true }), 0), null, 'a pattern still being typed');
  assert.deepEqual(firstMatch(state(doc), q('D.LTA', { regexp: true }), 0), { from: 22, to: 27 });
  assert.equal(firstMatch(state(doc), q('Beta', { caseSensitive: true }), 0), null);
  assert.deepEqual(firstMatch(state(doc), q('beta'), 999), { from: 6, to: 10 }, 'a place past the end');
});

test('a new search or only a new replacement', () => {
  const a = new SearchQuery({ search: 'x', replace: '1' });
  assert.equal(sameSearch(a, new SearchQuery({ search: 'x', replace: '2' })), true);
  assert.equal(sameSearch(a, new SearchQuery({ search: 'xy' })), false);
  assert.equal(sameSearch(a, new SearchQuery({ search: 'x', wholeWord: true })), false);
  assert.equal(sameSearch(a, null), false);
});

test('Next and Previous leave a match near the middle where it is', () => {
  const view = { height: 800 };
  assert.equal(nearMiddle({ top: 380, bottom: 400 }, view), true);
  assert.equal(nearMiddle({ top: 800 * (0.5 - MIDDLE_BAND), bottom: 800 * (0.5 + MIDDLE_BAND) }, view), true, 'the edges of the band count');
  assert.equal(nearMiddle({ top: 100, bottom: 120 }, view), false, 'near the top: brought to the middle');
  assert.equal(nearMiddle({ top: 700, bottom: 720 }, view), false, 'near the bottom');
  assert.equal(nearMiddle({ top: -40, bottom: -20 }, view), false, 'above the screen');
  assert.equal(nearMiddle({ top: 380, bottom: 400 }, { height: 0 }), false, 'not laid out');
});
