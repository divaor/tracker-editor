// What "Send to the terminal" types (0.65; pure, test/terminal-send.test.js): the selection, else the
// line the cursor is on. In Markdown notes, the commands of a ```bash block when the cursor is on
// one of its fence lines, and a line's one `code` span outside blocks ("Install: `pip install x`").
// A prompt written before a command in notes ("$ npm test") is left out. After a line the cursor
// goes to the next line with something on it, so pressing again sends the next command.
import { codeFences } from './fences.js';

const PROMPT = /^(\s*)\$ (?=\S)/;
const CODE_SPAN = /`([^`\n]+)`/g;

/** A line without the shell prompt written before it in notes ("$ npm test" → "npm test"). */
export const withoutPrompt = (line) => String(line ?? '').replace(PROMPT, '$1');

/**
 * The commands of `text` as typed into a shell: prompts left out, spaces at line ends and blank
 * lines at the start and end dropped, the indentation all lines share taken off (a block in a list).
 */
export function commandText(text) {
  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => withoutPrompt(l).replace(/[ \t]+$/, ''));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  const lead = (l) => l.match(/^[ \t]*/)[0].length;
  const shared = Math.min(...lines.filter((l) => l.trim()).map(lead), Infinity);
  const cut = Number.isFinite(shared) ? shared : 0;
  return lines.map((l) => l.slice(Math.min(cut, lead(l)))).join('\n');
}

const lineAround = (text, pos) => {
  const p = Math.max(0, Math.min(pos, text.length));
  const from = text.lastIndexOf('\n', p - 1) + 1;
  const nl = text.indexOf('\n', p);
  return { from, to: nl === -1 ? text.length : nl };
};

/** The start of the first line after `pos`'s line with something on it, or null. */
export function nextFilledLine(text, pos) {
  let at = text.indexOf('\n', Math.max(0, Math.min(pos, text.length)));
  while (at !== -1) {
    const from = at + 1;
    const nl = text.indexOf('\n', from);
    const to = nl === -1 ? text.length : nl;
    if (text.slice(from, to).trim()) return from;
    at = nl;
  }
  return null;
}

/**
 * What to send with the cursor at `pos` and nothing selected: { text, from, to, next, block }.
 * `from`/`to` is what was taken (a line, or a whole block); `next` where the cursor goes after
 * (the next line with something on it; null at the end); `text` '' when the line is blank.
 */
export function sendAt(text, pos, { markdown = false } = {}) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const line = lineAround(src, pos);
  if (markdown) {
    const blocks = codeFences(src);
    const inside = blocks.find((b) => line.from >= b.start && line.from <= b.end);
    if (inside) {
      // On a fence line (the opening one, or the closing one): the whole block.
      const closeFrom = inside.closed ? src.lastIndexOf('\n', inside.end - 1) + 1 : -1;
      if (line.from === inside.start || (closeFrom > inside.start && line.from === closeFrom)) {
        return { text: commandText(inside.body), from: inside.start, to: inside.end, next: nextFilledLine(src, inside.end), block: true };
      }
    } else {
      const spans = [...src.slice(line.from, line.to).matchAll(CODE_SPAN)];
      if (spans.length === 1) return { text: commandText(spans[0][1]), from: line.from, to: line.to, next: nextFilledLine(src, line.to), block: false };
    }
  }
  return { text: commandText(src.slice(line.from, line.to)), from: line.from, to: line.to, next: nextFilledLine(src, line.to), block: false };
}
