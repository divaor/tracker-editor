// Comments in the editor (0.65; comments.js has the data). A field per tab holds the comments shown
// (setComments), moved with the text as it is typed; a change made by the program (a reload, a sync,
// a format) finds each comment again by its quote (placeComment) where it can. The commented text is
// marked (.cm-comment), and a mark in its own gutter (.cm-comment-gutter, the number of comments on
// the line) opens them: the commentClick facet (editor.js passes it to the app). Resolved comments
// are not marked.
import { Decoration, EditorView, Facet, GutterMarker, RangeSetBuilder, StateEffect, StateField, Transaction, gutter } from '../vendor/cm/codemirror.js';
import { liveComments, placeComment } from './comments.js';

/** The comments to show: { list, active } (active: the id of the one whose card is open). */
export const setComments = StateEffect.define();
/** A click on a line's comment mark: (view, { ids, line, x, y }). */
export const commentClick = Facet.define({ combine: (v) => v[0] ?? null });

const byProgram = (tr) => !tr.annotation(Transaction.userEvent);

export const commentField = StateField.define({
  create: () => ({ list: [], active: null }),
  update(value, tr) {
    let next = value;
    if (tr.docChanged && value.list.length) {
      const text = byProgram(tr) ? tr.state.doc.toString() : null;
      next = {
        ...value,
        list: value.list.map((c) => {
          const from = tr.changes.mapPos(c.from, 1);
          const to = Math.max(from, tr.changes.mapPos(c.to, -1));
          const mapped = { ...c, from, to, line: tr.state.doc.lineAt(from).number, ...(c.to > c.from && to === from ? { orphan: true } : {}) };
          if (!text) return mapped;
          // Changed by the program (reloaded, synced, formatted): its words where they are now, if found.
          const found = placeComment(text, c);
          return found && !found.orphan ? found : mapped;
        }),
      };
    }
    for (const e of tr.effects) {
      if (!e.is(setComments)) continue;
      const text = tr.state.doc.toString();
      // Where each one is now, by its quote; one whose words were just edited (its new quote not
      // kept yet) stays where the editor moved it.
      const had = new Map(next.list.map((c) => [c.id, c]));
      const list = liveComments(e.value.list ?? []).map((c) => {
        const placed = placeComment(text, c);
        const now = had.get(c.id);
        return placed.orphan && now && !now.orphan ? { ...placed, from: now.from, to: now.to, line: now.line, orphan: undefined } : placed;
      });
      next = { list, active: e.value.active ?? null };
    }
    return next;
  },
});

const markOf = (c, active) => Decoration.mark({ class: `cm-comment${c.id === active ? ' cm-comment-active' : ''}`, attributes: { 'data-comment': c.id } });

const commentMarks = EditorView.decorations.compute([commentField], (state) => {
  const { list, active } = state.field(commentField);
  const b = new RangeSetBuilder();
  const len = state.doc.length;
  const shown = list.filter((c) => !c.resolved && !c.orphan && c.to > c.from && c.to <= len).sort((x, y) => x.from - y.from || x.to - y.to);
  for (const c of shown) b.add(c.from, c.to, markOf(c, active));
  return b.finish();
});

class CommentMarker extends GutterMarker {
  constructor(count, active) {
    super();
    this.count = count;
    this.active = active;
  }
  eq(other) {
    return other.count === this.count && other.active === this.active;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = `cm-comment-mark${this.active ? ' active' : ''}`;
    el.title = this.count > 1 ? `${this.count} comments: click to read them` : 'A comment: click to read it';
    el.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/></svg>';
    if (this.count > 1) {
      const n = document.createElement('b');
      n.textContent = String(this.count);
      el.append(n);
    }
    return el;
  }
}

/** The open comments starting on each line: line number → [ids]. */
export function commentsByLine(state) {
  const lines = new Map();
  const len = state.doc.length;
  for (const c of state.field(commentField, false)?.list ?? []) {
    if (c.resolved) continue;
    const line = state.doc.lineAt(Math.min(c.from, len)).number;
    lines.set(line, [...(lines.get(line) ?? []), c.id]);
  }
  return lines;
}

const commentGutter = gutter({
  class: 'cm-comment-gutter',
  markers: (view) => {
    const b = new RangeSetBuilder();
    const { active } = view.state.field(commentField);
    for (const [line, ids] of [...commentsByLine(view.state)].sort((x, y) => x[0] - y[0])) {
      const at = view.state.doc.line(line).from;
      b.add(at, at, new CommentMarker(ids.length, ids.includes(active)));
    }
    return b.finish();
  },
  domEventHandlers: {
    mousedown(view, block, event) {
      const line = view.state.doc.lineAt(block.from).number;
      const ids = commentsByLine(view.state).get(line);
      if (!ids?.length) return false;
      const handler = view.state.facet(commentClick);
      handler?.(view, { ids, line, x: event.clientX, y: event.clientY });
      event.preventDefault();
      return true;
    },
  },
});

/** The comments' field, marks and gutter: in every tab's state (cheap while there are none). */
export const commentsView = () => [commentField, commentMarks, commentGutter];

/** The comments as the editor has them now (moved with the text): [{ id, from, to, line, orphan }]. */
export const commentsIn = (state) => state.field(commentField, false)?.list ?? [];
