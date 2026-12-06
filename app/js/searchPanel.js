// The editor's find and replace bar (CodeMirror's search panel, drawn our way):
// one line with the search field and its toggles (match case, whole word,
// regular expression) inside it, the match count, previous/next, select all
// and close; a second line for replacing, opened with the chevron or Ctrl+H.
// Typing goes to the first match from where the search began, in the middle of
// the screen (0.61); Enter and Shift+Enter bring a match there unless it already
// shows near the middle (scrollToMatch).
import {
  EditorSelection,
  EditorView,
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  runScopeHandlers,
  selectMatches,
  setSearchQuery,
} from '../vendor/cm/codemirror.js';

/** Matches counted at most (a larger count shows as "10000+"). */
export const COUNT_CAP = 10000;

/**
 * Counts the matches of `query` in `state` (up to `cap`) and finds which one the
 * main selection is on: { total, index (1-based, 0 = none), capped, valid }.
 */
export function countMatches(query, state, cap = COUNT_CAP) {
  if (!query.search) return { total: 0, index: 0, capped: false, valid: true };
  if (!query.valid) return { total: 0, index: 0, capped: false, valid: false };
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  let total = 0;
  let index = 0;
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total++;
    if (next.value.from === from && next.value.to === to) index = total;
    if (total >= cap) return { total, index, capped: true, valid: true };
  }
  return { total, index, capped: false, valid: true };
}

/**
 * The match typing goes to (0.61): the first one at or after `from` (where the search began), else
 * the first one before it (around the end); null when there is none or the pattern is not valid.
 */
export function firstMatch(state, query, from = 0) {
  if (!query?.valid || !query.search) return null;
  const start = Math.max(0, Math.min(from, state.doc.length));
  let next = query.getCursor(state, start).next();
  if (next.done && start > 0) next = query.getCursor(state, 0, start).next();
  return next.done ? null : { from: next.value.from, to: next.value.to };
}

/** Whether two queries look for the same thing (the replacement aside). */
export const sameSearch = (a, b) =>
  Boolean(a && b) && a.search === b.search && a.caseSensitive === b.caseSensitive && a.wholeWord === b.wholeWord && a.regexp === b.regexp;

/** How much of the view's height counts as its middle, on each side of the centre line. */
export const MIDDLE_BAND = 0.25;
/**
 * Whether a match already shows near the middle of the view (`top`/`bottom` of its line and the
 * view's `height`, in the same pixels): then Next/Previous leave the scroll as it is.
 */
export function nearMiddle({ top, bottom }, { height }, band = MIDDLE_BAND) {
  if (!(height > 0)) return false;
  return top >= height * (0.5 - band) && bottom <= height * (0.5 + band);
}

/** search()'s `scrollToMatch`: the match in the middle of the screen, unless it is near there already. */
export function scrollToMatch(range, view) {
  let middle = false;
  try {
    const block = view.lineBlockAt(range.head);
    const box = view.scrollDOM.getBoundingClientRect();
    const top = view.documentTop + block.top - box.top;
    middle = nearMiddle({ top, bottom: top + block.height }, { height: view.scrollDOM.clientHeight });
  } catch {
    middle = false;
  }
  return EditorView.scrollIntoView(range, { y: middle ? 'nearest' : 'center' });
}

/** The count's text: "3 of 12", "12 matches", "No results", "Invalid pattern". */
export function countLabel({ total, index, capped, valid }, search = '') {
  if (!valid) return 'Invalid pattern';
  if (!search) return '';
  if (!total) return 'No results';
  const all = capped ? `${total}+` : String(total);
  return index ? `${index} of ${all}` : `${all} ${total === 1 && !capped ? 'match' : 'matches'}`;
}

const SVG = {
  chevron: '<path d="m9 6 6 6-6 6" />',
  up: '<path d="M12 19V5M6 11l6-6 6 6" />',
  down: '<path d="M12 5v14M6 13l6 6 6-6" />',
  all: '<path d="M4 6h10M4 12h10M4 18h10" /><path d="m16 15 2 2 3-4" />',
  close: '<path d="M6 6l12 12M18 6 6 18" />',
};
const icon = (name) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[name]}</svg>`;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children);
  return node;
}

// The replace line stays open (or closed) from one search to the next, and so does the replacement.
let replaceShown = false;
let lastReplace = '';
const panels = new WeakMap(); // view → its panel

class SearchPanel {
  constructor(view) {
    this.view = view;
    this.query = getSearchQuery(view.state);
    this.counted = null;
    this.timer = 0;
    // Where typing looks from: the selection's start when the bar opened, then wherever the
    // selection goes by other means (a click, Enter); the matches typing selects leave it.
    this.origin = view.state.selection.main.from;
    this.typing = false;
    panels.set(view, this);
    const field = (name, label, extra = {}) =>
      el('input', { class: 'sp-input', name, placeholder: label, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', form: '', ...extra, oninput: () => this.commit() });
    const toggle = (name, text, title) => el('button', { type: 'button', class: 'sp-toggle', name, title, 'aria-label': title, 'aria-pressed': 'false', onmousedown: (e) => e.preventDefault(), onclick: () => this.flip(name) }, [text]);
    const button = (name, title, iconName, run) =>
      el('button', { type: 'button', class: 'sp-icon', name, title, 'aria-label': title, html: icon(iconName), onclick: () => this.ready() && (run(view), this.recount()) });

    this.searchField = field('search', 'Find', { 'main-field': 'true' });
    this.replaceField = field('replace', 'Replace');
    this.toggles = {
      case: toggle('case', 'Aa', 'Match case'),
      word: toggle('word', 'ab', 'Whole word'),
      re: toggle('re', '.*', 'Regular expression'),
    };
    this.toggles.word.classList.add('sp-word');
    this.count = el('span', { class: 'sp-count', 'aria-live': 'polite' });
    this.expand = el('button', {
      type: 'button',
      class: 'sp-expand',
      title: 'Replace (Ctrl+H)',
      'aria-label': 'Show replace',
      html: icon('chevron'),
      onclick: () => this.showReplace(!replaceShown, true),
    });
    this.replaceRow = el('div', { class: 'sp-row sp-replace-row' }, [
      el('div', { class: 'sp-field' }, [this.replaceField]),
      el('button', { type: 'button', class: 'sp-btn', name: 'replace', title: 'Replace the next match (Enter)', onclick: () => this.replaceOne() }, ['Replace']),
      el('button', { type: 'button', class: 'sp-btn', name: 'replaceAll', title: 'Replace every match (Ctrl+Enter)', onclick: () => this.ready() && (replaceAll(view), this.recount()) }, ['Replace all']),
    ]);
    this.dom = el('div', { class: 'find-bar', onkeydown: (e) => this.keydown(e) }, [
      this.expand,
      el('div', { class: 'sp-rows' }, [
        el('div', { class: 'sp-row' }, [
          el('div', { class: 'sp-field' }, [this.searchField, el('span', { class: 'sp-toggles' }, Object.values(this.toggles))]),
          this.count,
          el('span', { class: 'sp-nav' }, [
            button('prev', 'Previous match (Shift+Enter)', 'up', findPrevious),
            button('next', 'Next match (Enter)', 'down', findNext),
            button('select', 'Select all matches (Alt+Enter)', 'all', selectMatches),
          ]),
          el('button', { type: 'button', class: 'sp-icon sp-close', title: 'Close (Escape)', 'aria-label': 'Close', html: icon('close'), onclick: () => closeSearchPanel(view) }),
        ]),
        this.replaceRow,
      ]),
    ]);
    this.replaceField.value = lastReplace;
    this.setQuery(this.query);
    this.showReplace(replaceShown);
  }

  get top() {
    return true;
  }

  get pos() {
    return 80;
  }

  mount() {
    this.searchField.select();
    this.recount();
  }

  destroy() {
    clearTimeout(this.timer);
    panels.delete(this.view);
  }

  /** Shows or hides the replace line (never in a read-only tab); `focus` puts the caret in it. */
  showReplace(on, focus = false) {
    const can = !this.view.state.readOnly;
    replaceShown = on;
    const open = on && can;
    this.replaceRow.hidden = !open;
    this.expand.hidden = !can;
    this.expand.classList.toggle('open', open);
    this.expand.setAttribute('aria-expanded', String(open));
    this.expand.setAttribute('aria-label', open ? 'Hide replace' : 'Show replace');
    this.dom.classList.toggle('sp-replacing', open);
    if (focus) (open ? this.replaceField : this.searchField).focus();
  }

  flip(name) {
    const t = this.toggles[name];
    t.setAttribute('aria-pressed', String(t.getAttribute('aria-pressed') !== 'true'));
    this.commit();
  }

  pressed(name) {
    return this.toggles[name].getAttribute('aria-pressed') === 'true';
  }

  commit() {
    lastReplace = this.replaceField.value;
    const query = new SearchQuery({
      search: this.searchField.value,
      replace: this.replaceField.value,
      caseSensitive: this.pressed('case'),
      wholeWord: this.pressed('word'),
      regexp: this.pressed('re'),
    });
    if (!query.eq(this.query)) {
      // A new search (not only a new replacement): its first match from where the search began is
      // selected and put in the middle of the screen, as it is typed.
      const found = sameSearch(query, this.query) ? null : firstMatch(this.view.state, query, this.origin);
      this.query = query;
      this.typing = true;
      try {
        this.view.dispatch({
          effects: [setSearchQuery.of(query), ...(found ? [EditorView.scrollIntoView(EditorSelection.range(found.from, found.to), { y: 'center' })] : [])],
          ...(found ? { selection: EditorSelection.single(found.from, found.to), userEvent: 'select.search' } : {}),
        });
      } finally {
        this.typing = false;
      }
    }
  }

  setQuery(query) {
    // CodeMirror makes a new query from the selection when the bar is opened again, without the
    // replacement: the one typed stays (put back into the query right after this update).
    if (!query.replace && this.replaceField.value) {
      this.query = query;
      queueMicrotask(() => this.commit());
    } else this.replaceField.value = query.replace;
    this.query = query;
    this.searchField.value = query.search;
    this.toggles.case.setAttribute('aria-pressed', String(query.caseSensitive));
    this.toggles.word.setAttribute('aria-pressed', String(query.wholeWord));
    this.toggles.re.setAttribute('aria-pressed', String(query.regexp));
  }

  keydown(e) {
    if (runScopeHandlers(this.view, e, 'search-panel')) return e.preventDefault();
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter' && e.target === this.searchField) {
      e.preventDefault();
      // (CodeMirror's commands would make a new query from the selection, losing the replacement.)
      if (!this.ready()) return;
      if (e.altKey) selectMatches(this.view);
      else (e.shiftKey ? findPrevious : findNext)(this.view);
      this.recount();
    } else if (e.key === 'Enter' && e.target === this.replaceField) {
      e.preventDefault();
      if (mod) this.ready() && (replaceAll(this.view), this.recount());
      else this.replaceOne();
    } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      this.showReplace(true, true);
    }
  }

  /** Whether there is something to look for. */
  ready() {
    return this.query.valid && Boolean(this.query.search);
  }

  /** Replaces the match the selection is on, or else the next one (CodeMirror's command only selects it first). */
  replaceOne() {
    // Nothing to find (or a pattern still being typed): nothing is replaced.
    if (!this.ready()) return;
    const { state } = this.view;
    const { from, to } = state.selection.main;
    // The first match from the selection on (the text after it counts, for lookaheads).
    const at = this.query.getCursor(state, from).next();
    if (at.done || at.value.from !== from || at.value.to !== to) findNext(this.view);
    replaceNext(this.view);
    this.recount();
  }

  update(update) {
    let changed = update.docChanged || update.selectionSet;
    if (update.docChanged) this.origin = update.changes.mapPos(this.origin);
    if (update.selectionSet && !this.typing) this.origin = update.state.selection.main.from;
    for (const tr of update.transactions)
      for (const effect of tr.effects)
        if (effect.is(setSearchQuery)) {
          changed = true;
          if (!effect.value.eq(this.query)) this.setQuery(effect.value);
        }
    if (update.startState.readOnly !== update.state.readOnly) this.showReplace(replaceShown);
    if (changed) this.recount();
  }

  /** Counts again a moment later (later still in a big file, so typing there stays smooth). */
  recount() {
    clearTimeout(this.timer);
    const delay = this.view.state.doc.length > 1_000_000 ? 300 : 40;
    this.timer = setTimeout(() => {
      const counted = countMatches(this.query, this.view.state);
      this.count.textContent = countLabel(counted, this.query.search);
      this.count.classList.toggle('none', !!this.query.search && (!counted.valid || !counted.total));
      this.searchField.classList.toggle('invalid', !counted.valid);
    }, delay);
  }
}

/** The extension's `createPanel`. */
export const createSearchPanel = (view) => new SearchPanel(view);

/** Opens the bar with the replace line and puts the caret in it (Ctrl+H). */
export function openReplacePanel(view) {
  replaceShown = true;
  openSearchPanel(view);
  const panel = panels.get(view);
  if (panel) {
    panel.showReplace(true);
    // openSearchPanel focuses the search field; the replace field wins when there is something to find.
    if (panel.searchField.value) panel.replaceField.focus();
  }
  return true;
}
