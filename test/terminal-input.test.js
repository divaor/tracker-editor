// Terminals on touch screens (0.60): app/js/terminalInput.js, what the keys row sends and the
// arithmetic of fingers on a terminal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampTerminalFont,
  cleanCommands,
  commandLabel,
  ctrlChar,
  flingStep,
  flingVelocity,
  keySequence,
  MAX_COMMANDS,
  pinchTerminalFont,
  selectionBetween,
  stepTerminalFont,
  takeLines,
  TERMINAL_FONT,
  TERMINAL_SYMBOLS,
  withModifiers,
  wordRange,
} from '../app/js/terminalInput.js';

test('keys as xterm sends them: arrows (application cursor too), pages, Home/End, F keys, modifiers', () => {
  assert.equal(keySequence('ArrowUp'), '\x1b[A');
  assert.equal(keySequence('ArrowUp', { appCursor: true }), '\x1bOA', 'vim and less ask for ESC O');
  assert.equal(keySequence('ArrowLeft', { ctrl: true }), '\x1b[1;5D', 'Ctrl+Left: a word back in a shell');
  assert.equal(keySequence('ArrowRight', { alt: true }), '\x1b[1;3C');
  assert.equal(keySequence('Home'), '\x1b[H');
  assert.equal(keySequence('End', { appCursor: true }), '\x1bOF');
  assert.equal(keySequence('PageUp'), '\x1b[5~');
  assert.equal(keySequence('PageDown', { shift: true }), '\x1b[6;2~');
  assert.equal(keySequence('Delete'), '\x1b[3~');
  assert.equal(keySequence('F1'), '\x1bOP');
  assert.equal(keySequence('F5'), '\x1b[15~');
  assert.equal(keySequence('F12', { ctrl: true }), '\x1b[24;5~');
  assert.equal(keySequence('Escape'), '\x1b');
  assert.equal(keySequence('Tab'), '\t');
  assert.equal(keySequence('Tab', { shift: true }), '\x1b[Z');
  assert.equal(keySequence('Enter'), '\r');
  assert.equal(keySequence('Backspace'), '\x7f');
  assert.equal(keySequence('Backspace', { alt: true }), '\x1b\x7f', 'Alt+Backspace: a word back');
  assert.equal(keySequence('c', { ctrl: true }), '\x03');
  assert.equal(keySequence('|'), '|');
  assert.equal(keySequence('Nope'), '');
});

test('Ctrl and Alt with a character: control characters, ESC before', () => {
  assert.equal(ctrlChar('c'), '\x03');
  assert.equal(ctrlChar('C'), '\x03');
  assert.equal(ctrlChar('d'), '\x04');
  assert.equal(ctrlChar('['), '\x1b');
  assert.equal(ctrlChar(' '), '\x00');
  assert.equal(ctrlChar('?'), '\x7f');
  assert.equal(ctrlChar('-'), '\x1f', 'Ctrl+-: undo in readline');
  assert.equal(ctrlChar('é'), null);
  assert.equal(ctrlChar('ab'), null);
  assert.equal(withModifiers('r', { ctrl: true }), '\x12', 'Ctrl+R: search the history');
  assert.equal(withModifiers('b', { alt: true }), '\x1bb', 'Alt+B: a word back');
  assert.equal(withModifiers('x', { ctrl: true, alt: true }), '\x1b\x18');
  assert.equal(withModifiers('é', { ctrl: true }), 'é', 'no control character: as typed');
  assert.equal(withModifiers('ls', { ctrl: true }), 'ls', 'more than one character: as typed');
  assert.ok(TERMINAL_SYMBOLS.includes('|') && TERMINAL_SYMBOLS.includes('~') && new Set(TERMINAL_SYMBOLS).size === TERMINAL_SYMBOLS.length);
});

test('text size: clamped, stepped, pinched', () => {
  assert.equal(clampTerminalFont(undefined), TERMINAL_FONT);
  assert.equal(clampTerminalFont('x'), TERMINAL_FONT);
  assert.equal(clampTerminalFont(3), 8);
  assert.equal(clampTerminalFont(80), 32);
  assert.equal(stepTerminalFont(13, 1), 14);
  assert.equal(stepTerminalFont(8, -1), 8);
  assert.equal(stepTerminalFont(20, 0), TERMINAL_FONT);
  assert.equal(pinchTerminalFont(13, 2), 26);
  assert.equal(pinchTerminalFont(13, 0.5), 8, 'not under the smallest');
  assert.equal(pinchTerminalFont(13, NaN), 13);
});

test('a finger: pixels as whole lines, the rest kept; its speed; a fling slowing to a stop', () => {
  assert.deepEqual(takeLines(0, 50, 20), { lines: 2, acc: 10 });
  assert.deepEqual(takeLines(10, 15, 20), { lines: 1, acc: 5 });
  const back = takeLines(5, -30, 20);
  assert.equal(back.lines, -1);
  assert.equal(back.acc, -5);
  assert.equal(takeLines(0, 10, 0).lines, 0, 'no row height yet: 16 px rows');
  // The last 100 ms only: from 260 to 320 ms, 80 px.
  assert.equal(flingVelocity([{ y: 0, at: 0 }, { y: 400, at: 200 }, { y: 440, at: 260 }, { y: 520, at: 320 }]), 80 / 60);
  assert.equal(flingVelocity([{ y: 10, at: 5 }]), 0);
  let v = 2;
  let frames = 0;
  while (v && frames < 1000) (v = flingStep(v, 16)), frames++;
  assert.ok(frames > 20 && frames < 200, `stops in ${frames} frames`);
  assert.ok(flingStep(-1, 16) < 0 && flingStep(-1, 16) > -1, 'either way');
});

test('a long press: the word under it (paths and options whole); a selection either way from it', () => {
  const line = '-rw-r--r-- 1 ana ana 4096 Dec  3 report-2026.txt  "my notes.md" /var/log/app.log';
  const at = (word) => line.indexOf(word) + 1;
  const of = (word) => {
    const r = wordRange(line, at(word));
    return line.slice(r.start, r.end);
  };
  assert.equal(of('report-2026.txt'), 'report-2026.txt');
  assert.equal(of('/var/log/app.log'), '/var/log/app.log');
  assert.equal(of('-rw-r--r--'), '-rw-r--r--');
  assert.equal(of('notes.md'), 'notes.md', 'quotes end it');
  assert.deepEqual(wordRange(line, line.indexOf('  ')), { start: line.indexOf('  '), end: line.indexOf('  ') }, 'on a space: nothing');
  assert.deepEqual(wordRange('', 5), { start: 0, end: 0 });
  // From a word (row 2, columns 4–8) forward to row 3 column 1, or back to row 1 column 6; 80 wide.
  assert.deepEqual(selectionBetween({ col: 4, row: 2, len: 5 }, { col: 1, row: 3 }, 80), { col: 4, row: 2, length: 78 });
  assert.deepEqual(selectionBetween({ col: 4, row: 2, len: 5 }, { col: 6, row: 1 }, 80), { col: 6, row: 1, length: 83 });
  assert.deepEqual(selectionBetween({ col: 4, row: 2, len: 5 }, { col: 5, row: 2 }, 80), { col: 4, row: 2, length: 5 }, 'inside the word: the word');
});

test('saved commands: cleaned, kept unique, labelled', () => {
  const list = cleanCommands([
    { id: 'logs1', name: 'Logs', text: 'docker compose logs -f\r\n', enter: true },
    { id: 'logs1', text: 'ls -la' },
    { text: '   ' },
    { text: 'echo\x07bell\x1b[31m' },
    null,
    { text: 'a'.repeat(5000) },
  ]);
  assert.equal(list.length, 4);
  assert.deepEqual(list[0], { id: 'logs1', name: 'Logs', text: 'docker compose logs -f\n', enter: true });
  assert.notEqual(list[1].id, 'logs1', 'ids stay unique');
  assert.equal(list[2].text, 'echobell[31m', 'no control characters');
  assert.equal(list[3].text.length, 4000);
  assert.equal(commandLabel(list[0]), 'Logs');
  assert.equal(commandLabel(list[1]), 'ls -la');
  assert.ok(commandLabel({ name: '', text: 'x'.repeat(60) }).endsWith('…'));
  assert.equal(cleanCommands(Array.from({ length: 100 }, (_, i) => ({ text: `c${i}` }))).length, MAX_COMMANDS);
  assert.deepEqual(cleanCommands('nope'), []);
});
