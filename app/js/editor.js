// CodeMirror: one EditorView and one EditorState per open tab, so every tab
// keeps its own undo history, selection and scroll position. Languages load
// on demand (by file name, or as chosen); theme, wrapping, whitespace, font
// size and tab size apply live to all tabs.
import {
  Annotation,
  Compartment,
  Decoration,
  EditorSelection,
  EditorState,
  EditorView,
  HighlightStyle,
  LanguageDescription,
  MatchDecorator,
  Prec,
  StateEffect,
  StateField,
  autocompletion,
  bracketMatching,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  completionKeymap,
  copyLineDown,
  crosshairCursor,
  defaultHighlightStyle,
  defaultKeymap,
  deleteLine,
  drawSelection,
  dropCursor,
  foldGutter,
  foldKeymap,
  foldable,
  foldAll,
  foldCode,
  foldedRanges,
  foldEffect,
  foldService,
  unfoldAll,
  unfoldCode,
  unfoldEffect,
  ensureSyntaxTree,
  syntaxTree,
  getIndentUnit,
  linter,
  lintGutter,
  nextDiagnostic,
  previousDiagnostic,
  RangeSetBuilder,
  cursorMatchingBracket,
  Facet,
  forceLinting,
  StreamLanguage,
  getChunks,
  getOriginalDoc,
  acceptChunk,
  rejectChunk,
  goToNextChunk,
  goToPreviousChunk,
  gotoLine,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSelectionMatches,
  highlightSpecialChars,
  highlightTrailingWhitespace,
  highlightWhitespace,
  history,
  historyKeymap,
  indentOnInput,
  indentUnit,
  indentWithTab,
  keymap,
  languages,
  lineNumbers,
  oneDarkHighlightStyle,
  openSearchPanel,
  placeholder,
  rectangularSelection,
  redo,
  search,
  searchKeymap,
  selectNextOccurrence,
  syntaxHighlighting,
  tags,
  toggleComment,
  Transaction,
  undo,
  runScopeHandlers,
  selectAll,
  moveLineUp,
  moveLineDown,
  indentMore,
  indentLess,
  ViewPlugin,
  WidgetType,
} from '../vendor/cm/codemirror.js';
import { compileFilter, hiddenRuns, isBigText } from './logtools.js';
import { currentEntry, outline, parseLinks } from './outline.js';
import { isOwnDrop } from './dragOut.js';
import { createSearchPanel, openReplacePanel, scrollToMatch } from './searchPanel.js';
import { commentClick, commentsIn, commentsView, setComments as setCommentsEffect } from './commentView.js';
import { SYNTAX_LANGUAGES, problemsFor, treeErrors } from './problems.js';
import { convertIndent, detectIndent } from './indent.js';
import { changeAt, gitChangeAction, gitGutter, gitInfo, gitMarkClick, gotoChange, peekChange, peekLineOf, revertChange, setGitBase, showChange } from './gitGutter.js';
import { blameAt, blameColumn, blameOf, blameState, inlineBlame, refreshBlame, setBlame } from './gitBlame.js';
import { hasTestGutter, setTestInfo, testGutter, testMarkClick, testProblems } from './testGutter.js';
import { breakpointClick, breakpointsIn, breakpointsMoved, debugGutter, hasDebugGutter, pausedLineOf, setBreakpointMarks, setPausedLine } from './debugGutter.js';
import { emmetOnTab, linkedTags } from './htmlTools.js';
import { inlineSuggestions } from './inlineSuggest.js';
import { nextEdits } from './nextEditView.js';
import { breadcrumbsBar, refreshCrumbs } from './breadcrumbs.js';
import { kindOfType, minimap } from './minimap.js';
import { findFileRefs, pastedPath } from './fileRefs.js';
import { addCursorAbove, addCursorBelow, columnBox, columnKeymap } from './columnSelect.js';
import { EDITOR_COMMANDS, builtInClashes, cmKey, keysChanged } from './keybindings.js';
import { currentKeys, isKeyFor, isMacKeys } from './keys.js';
import { clipRanges, codeOfKey, lineTapSelection, selectLineRanges } from './editKeys.js';
import { DASHED_LANGUAGES, wordAt } from './codeNav.js';
import { definesNames } from './codeMenu.js';
import { createDiffView, unifiedDiff } from './diffView.js';
import { conflictAction, conflictAt as conflictAtPos, conflictInfoOf, conflictLintActions, conflictProblems, conflictResolution, conflictsIn, conflictTexts, conflictView, gotoConflict as gotoConflictIn, hasConflictBlocks, setConflictInfo } from './conflictView.js';
import { isDiagramName } from './drawio.js';

export { languages };

const remote = Annotation.define();
const imageIn = (data) => [...(data?.files ?? [])].find((f) => f.type.startsWith('image/')) ?? null;

// Markdown headings in bold and the accent color (the default style underlines them, spaces included).
const withHeadings = (style) => HighlightStyle.define([...style.specs.filter((s) => s.tag !== tags.heading), { tag: tags.heading, fontWeight: 'bold', color: 'var(--accent)' }]);
const LIGHT_STYLE = withHeadings(defaultHighlightStyle);
const DARK_STYLE = withHeadings(oneDarkHighlightStyle);

// The passage being read aloud.
const setReading = StateEffect.define();
const readingMark = Decoration.mark({ class: 'cm-reading' });
const readingField = StateField.define({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const e of tr.effects) if (e.is(setReading)) marks = e.value ? Decoration.set([readingMark.range(e.value.from, e.value.to)]) : Decoration.none;
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const PLAIN_TEXT = 'Plain text';
export const languageNames = () => [PLAIN_TEXT, ...languages.map((l) => l.name).sort((a, b) => a.localeCompare(b))];

/** The language for a file: the one chosen for it, else by its name (extension). */
export function findLanguage(name, chosen = '') {
  if (chosen === PLAIN_TEXT) return null;
  if (chosen) return LanguageDescription.matchLanguageName(languages, chosen, false);
  // A draw.io diagram (name.drawio, name.dio) is XML.
  return LanguageDescription.matchFilename(languages, name) ?? (isDiagramName(name) ? LanguageDescription.matchLanguageName(languages, 'XML', false) : null) ?? null;
}

/** A guess for untitled tabs from what was pasted. */
export function guessLanguage(text) {
  const t = text.trimStart();
  if (!t) return '';
  if (/^[[{]/.test(t)) {
    try {
      JSON.parse(text);
      return 'JSON';
    } catch {
      // not JSON
    }
  }
  if (/^<!doctype html|^<html[\s>]/i.test(t)) return 'HTML';
  if (/^<\?xml/.test(t)) return 'XML';
  if (/^#!.*\b(bash|sh|zsh)\b/.test(t)) return 'Shell';
  if (/^#!.*\bpython/.test(t) || /^(def|class|import|from) \w+.*:?\s*$/m.test(t.slice(0, 400)) && /:\s*$/m.test(t.slice(0, 400))) return 'Python';
  if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE|WITH)\b/i.test(t)) return 'SQL';
  if (/^#{1,6} \S|^\s*[-*] \[[ x]\]/m.test(t.slice(0, 600))) return 'Markdown';
  return '';
}

function baseTheme(dark) {
  return EditorView.theme(
    {
      '&': { height: '100%', backgroundColor: 'var(--surface)', color: 'var(--text)', fontSize: 'var(--editor-font-size, 14px)' },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' },
      '.cm-content': { caretColor: 'var(--accent)', padding: '6px 0' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: dark ? 'rgba(139,133,245,.32) !important' : 'rgba(79,70,229,.2) !important' },
      '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--text-3)', borderRight: '1px solid var(--border)' },
      '.cm-activeLine': { backgroundColor: dark ? 'rgba(255,255,255,.035)' : 'rgba(25,23,18,.035)' },
      '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
      '.cm-selectionMatch': { backgroundColor: dark ? 'rgba(224,169,74,.22)' : 'rgba(183,121,31,.18)' },
      '.cm-searchMatch': { backgroundColor: dark ? 'rgba(224,169,74,.3)' : 'rgba(183,121,31,.25)', outline: '1px solid var(--warn)' },
      '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: dark ? 'rgba(139,133,245,.45)' : 'rgba(79,70,229,.3)' },
      // CodeMirror's own layers (panels 300, tooltips 500) would be over the app's menus, dialogs
      // and the phone's sidebar: panels just above the sticky scroll lines (the frame, after them,
      // still shows), tooltips above the editor's area and under what opens over it.
      '.cm-panels': { backgroundColor: 'var(--surface-2)', color: 'var(--text)', borderColor: 'var(--border)', zIndex: 4 },
      '.cm-panel input, .cm-panel button': { fontFamily: 'var(--font)', fontSize: '13px' },
      '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '8px', zIndex: 30 },
      '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text-2)' },
      '.cm-highlightSpace': { backgroundImage: `radial-gradient(circle at 50% 55%, ${dark ? '#6d6a63' : '#b8b4aa'} 11%, transparent 5%)` },
      '.cm-trailingSpace': { backgroundColor: dark ? 'rgba(239,107,107,.18)' : 'rgba(194,59,59,.12)' },
      '.cm-reading': { backgroundColor: dark ? 'rgba(52,211,153,.2)' : 'rgba(16,185,129,.18)', borderRadius: '2px' },
    },
    { dark },
  );
}

const transform = (fn) => (view) => {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    if (range.empty) return { range };
    const text = fn(state.sliceDoc(range.from, range.to));
    return { changes: { from: range.from, to: range.to, insert: text }, range: EditorSelection.range(range.from, range.from + text.length) };
  });
  view.dispatch(state.update(changes, { userEvent: 'input' }));
  return true;
};

const withLines = (fn) => (view) => {
  const { state } = view;
  const sel = state.selection.main;
  const fromLine = state.doc.lineAt(sel.empty ? 0 : sel.from);
  const toLine = state.doc.lineAt(sel.empty ? state.doc.length : sel.to);
  const text = state.sliceDoc(fromLine.from, toLine.to);
  const next = fn(text.split('\n')).join('\n');
  if (next !== text) view.dispatch({ changes: { from: fromLine.from, to: toLine.to, insert: next }, userEvent: 'input' });
  return true;
};

// ---- Folding ----

// The language shown in a state (by name), for the outline and the status bar.
const languageName = Facet.define({ combine: (values) => values[0] ?? '' });

const indentOf = (text, tab) => {
  let n = 0;
  for (const ch of text) {
    if (ch === ' ') n++;
    else if (ch === '\t') n += tab - (n % tab);
    else break;
  }
  return n;
};
/**
 * Folding by indentation, for languages without their own (plain text, older modes):
 * a line folds when the lines after it are indented further.
 */
const indentFolding = foldService.of((state, from) => {
  const line = state.doc.lineAt(from);
  if (!line.text.trim()) return null;
  const base = indentOf(line.text, state.tabSize);
  let end = null;
  for (let n = line.number + 1, seen = 0; n <= state.doc.lines && seen < 50000; n++, seen++) {
    const next = state.doc.line(n);
    if (!next.text.trim()) continue;
    if (indentOf(next.text, state.tabSize) <= base) break;
    end = next;
  }
  return end ? { from: line.to, to: end.to } : null;
});

// The foldable blocks with how deep each is (1: not inside another): [{ from, to, depth }].
function foldableBlocks(state) {
  ensureSyntaxTree(state, state.doc.length, 300);
  const out = [];
  const open = []; // ends of the blocks the line is inside
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    while (open.length && line.from > open[open.length - 1]) open.pop();
    const range = foldable(state, line.from, line.to);
    if (range && range.to > range.from) {
      out.push({ ...range, depth: open.length + 1 });
      open.push(range.to);
    }
  }
  return out;
}
// Folds every block (`level` 0), or only the blocks that deep, after unfolding the rest.
const foldLevel = (level) => (view) => {
  const { state } = view;
  const effects = [];
  foldedRanges(state).between(0, state.doc.length, (from, to) => void effects.push(unfoldEffect.of({ from, to })));
  for (const b of foldableBlocks(state)) if (!level || b.depth === level) effects.push(foldEffect.of({ from: b.from, to: b.to }));
  if (effects.length) view.dispatch({ effects });
  return true;
};

// The outline of a text, once per version of it (and its language: it loads after the text).
const outlines = new WeakMap();
const outlineOf = (state) => {
  const name = state.facet(languageName);
  let known = outlines.get(state.doc);
  if (known?.name !== name) {
    known = { name, entries: state.doc.length > 3_000_000 ? [] : outline(state.doc.toString(), name || '') };
    outlines.set(state.doc, known);
  }
  return known.entries;
};
/**
 * Where `pos` is: the names of the class, function or section around it, outermost
 * first ("Store › load"). Code uses the blocks the names start (their folds); text, the
 * last heading above.
 */
function scopeAt(state, pos) {
  const name = state.facet(languageName);
  const path = scopeEntries(state, pos);
  // Text: the last heading above (the status bar has little room).
  if (name === 'Markdown' || name === '') return path.length ? path[path.length - 1].title : '';
  return path.map((e) => e.title).join(' › ');
}
/** The outline entries around `pos`, outermost first ([{ title, line, level }]): headings in text. */
function scopeEntries(state, pos) {
  const entries = outlineOf(state);
  if (!entries.length) return [];
  const lineNo = state.doc.lineAt(pos).number;
  const name = state.facet(languageName);
  const path = [];
  let level = Infinity;
  for (let i = currentEntry(entries, lineNo), looked = 0; i >= 0 && looked < 400; i--, looked++) {
    const e = entries[i];
    if (e.level >= level) continue;
    if (name !== 'Markdown' && name !== '') {
      const line = state.doc.line(e.line);
      const block = line.number === lineNo ? { to: line.to } : foldable(state, line.from, line.to);
      if (!block || block.to < pos) continue;
    }
    path.unshift(e);
    level = e.level;
    if (level <= 1) break;
  }
  return path;
}

// ---- Problems as you type ----

// The file's name, for checks that depend on it (JSON with comments).
const fileName = Facet.define({ combine: (values) => values[0] ?? '' });
// The tab's key, in its state: plugins of a view (the breadcrumbs) know which file they show, in any pane.
const tabKey = Facet.define({ combine: (values) => values[0] ?? '' });

// The parser's syntax errors (problems.js treeErrors), and how far it read.
function parserErrors(state) {
  const tree = ensureSyntaxTree(state, state.doc.length, 400) ?? syntaxTree(state);
  return { errors: treeErrors(tree, (from, to) => state.sliceDoc(from, to)), parsed: tree.length };
}

/**
 * The linter for one tab: problemsFor (problems.js) with the parser's errors; `onProblems(key,
 * list, language)` hears each result ([{ from, to, line, column, severity, message }]).
 */
/**
 * A language server's problems for a tab (lsp.js): `(state) => [{ from, to, severity, message,
 * source }]`. With one, they replace the parser's.
 */
export const serverProblems = Facet.define({ combine: (values) => values[0] ?? null });
// The server reported: the linter runs again (forceLinting alone only hurries a run already due).
const problemsChanged = StateEffect.define();

const problemsLinter = (key, onProblems, onProblemAction) =>
  linter(
    (view) => {
      const { state } = view;
      const language = state.facet(languageName);
      const fromServer = state.facet(serverProblems);
      let list = [];
      if (fromServer) list = fromServer(state);
      // Git's conflict markers make the parser's errors (an "unexpected return" lines below them):
      // left out while blocks are there, the blocks are the problems then.
      else if ((language === 'JSON' || SYNTAX_LANGUAGES.has(language)) && !hasConflictBlocks(state)) {
        const { errors, parsed } = language === 'JSON' ? { errors: [], parsed: state.doc.length } : parserErrors(state);
        list = problemsFor(state.doc.toString(), { language, name: state.facet(fileName), errors }).filter((p) => p.from <= parsed);
      }
      // A test run's failures, at their lines (testGutter.js), with the rest.
      list = [...list, ...testProblems(state)];
      // Git's conflict blocks (conflictView.js): warnings, whatever the language.
      list = [...list, ...conflictProblems(state)];
      const end = state.doc.length;
      const found = list.map((p) => {
        const from = Math.min(p.from, end);
        const line = state.doc.lineAt(from);
        return { from, to: Math.min(Math.max(p.to, from), end), severity: p.severity, message: p.message, source: p.source ?? '', line: line.number, column: from - line.from + 1 };
      });
      onProblems?.(key, found, language, { server: Boolean(fromServer) });
      // In the tooltip: the language server's quick fixes (when it reported it), the model
      // explains this one, or fixes them all (the model panel).
      const actions = (p) =>
        onProblemAction
          ? [
              ...(fromServer ? [{ name: 'Quick fix…', apply: () => onProblemAction('quickfix', key, p) }] : []),
              { name: 'Explain', apply: () => onProblemAction('explain', key, p) },
              { name: 'Fix with the model', apply: () => onProblemAction('fix', key, p) },
            ]
          : undefined;
      return found.map((p) => ({ from: p.from, to: p.to, severity: p.severity, message: p.message, actions: (p.source === 'Git' && conflictLintActions(state, p.from)) || actions(p), ...(p.source === 'Git' ? { source: 'Git' } : {}) }));
    },
    // Again when the language has loaded (the first look was before), a server came or went, or it reported.
    {
      delay: 600,
      // A conflict block's bar is right above it: its warning shows no tooltip over the bar.
      tooltipFilter: (diagnostics) => diagnostics.filter((d) => d.source !== 'Git'),
      needsRefresh: (update) =>
        update.startState.facet(languageName) !== update.state.facet(languageName) ||
        update.startState.facet(serverProblems) !== update.state.facet(serverProblems) ||
        update.transactions.some((tr) => tr.effects.some((e) => e.is(problemsChanged) || e.is(setTestInfo))),
    },
  );

// ---- Indentation guides, bracket colors, the enclosing lines on top ----

// A guide at each indentation level of a line; empty lines take the smaller of their neighbors'.
const guideLine = (count, unit) => Decoration.line({ attributes: { class: 'cm-indent-guides', style: `--guides: ${count}; --unit: ${unit}` } });
function guideDecorations(view) {
  const { state } = view;
  const unit = Math.max(1, getIndentUnit(state));
  const builder = new RangeSetBuilder();
  const indentAt = (n) => {
    const text = state.doc.line(n).text;
    return text.trim() ? indentOf(text, state.tabSize) : null;
  };
  const near = (n, step) => {
    for (let k = n + step, seen = 0; k >= 1 && k <= state.doc.lines && seen < 200; k += step, seen++) {
      const i = indentAt(k);
      if (i !== null) return i;
    }
    return 0;
  };
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      let cols = indentAt(line.number);
      if (cols === null) cols = Math.min(near(line.number, -1), near(line.number, 1));
      const count = Math.ceil(cols / unit);
      if (count > 0) builder.add(line.from, line.from, guideLine(count, unit));
      pos = line.to + 1;
    }
  }
  return builder.finish();
}
const indentGuides = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = guideDecorations(view);
    }
    update(u) {
      if (u.docChanged || u.viewportChanged || getIndentUnit(u.startState) !== getIndentUnit(u.state) || u.startState.tabSize !== u.state.tabSize) this.decorations = guideDecorations(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

// Brackets colored by how deep they are (three colors in turn), from the syntax tree, so
// those in strings and comments do not count; plain text counts characters.
const BRACKET_MARKS = [0, 1, 2].map((n) => Decoration.mark({ class: `cm-bracket-${n}` }));
const OPENERS = '([{';
const bracketDepths = new WeakMap(); // tree (or doc) → [[pos, depth]] in order
function bracketsOf(state) {
  const tree = syntaxTree(state);
  const plain = !state.facet(languageName) || tree.length === 0;
  const keyOf = plain ? state.doc : tree;
  if (bracketDepths.has(keyOf)) return bracketDepths.get(keyOf);
  const out = [];
  const stack = [];
  const visit = (pos, ch) => {
    if (OPENERS.includes(ch)) {
      out.push([pos, stack.length % 3]);
      stack.push(ch);
    } else if (stack.length) {
      stack.pop();
      out.push([pos, stack.length % 3]);
    }
  };
  if (state.doc.length <= 400_000) {
    if (plain) {
      const text = state.doc.toString();
      for (let i = 0; i < text.length; i++) if ('()[]{}'.includes(text[i])) visit(i, text[i]);
    } else {
      tree.iterate({
        enter(n) {
          if (n.to - n.from === 1 && '()[]{}'.includes(n.name)) visit(n.from, n.name);
        },
      });
    }
  }
  bracketDepths.set(keyOf, out);
  return out;
}
function bracketDecorations(view) {
  const list = bracketsOf(view.state);
  const builder = new RangeSetBuilder();
  for (const { from, to } of view.visibleRanges) {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid][0] < from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < list.length && list[i][0] < to; i++) builder.add(list[i][0], list[i][0] + 1, BRACKET_MARKS[list[i][1]]);
  }
  return builder.finish();
}
const bracketColors = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = bracketDecorations(view);
    }
    update(u) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = bracketDecorations(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

// Sticky scroll: the lines that start the class, function or sections around the top of
// the view stay over it (up to three); click one to go there.
const STICKY_MAX = 3;
const stickyScroll = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
      this.dom = document.createElement('div');
      this.dom.className = 'cm-sticky';
      this.dom.hidden = true;
      this.dom.addEventListener('mousedown', (e) => {
        const row = e.target.closest('[data-line]');
        if (!row) return;
        e.preventDefault();
        const line = view.state.doc.line(Number(row.dataset.line));
        view.dispatch({ selection: { anchor: line.from + (line.text.length - line.text.trimStart().length) }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 4 }) });
        view.focus();
      });
      view.dom.appendChild(this.dom);
      this.shown = '';
      this.onScroll = () => this.schedule();
      view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
      this.schedule();
    }
    update(u) {
      if (u.docChanged || u.geometryChanged || u.viewportChanged) this.schedule();
    }
    schedule() {
      this.view.requestMeasure({ key: this, read: () => this.read(), write: (m) => this.write(m) });
    }
    read() {
      const { view } = this;
      const scroller = view.scrollDOM.getBoundingClientRect();
      const box = view.dom.getBoundingClientRect();
      const lineHeight = view.defaultLineHeight;
      const top = scroller.top - view.documentTop;
      if (top <= 1) return { lines: [] };
      // The scopes at the line just under the sticky lines themselves.
      let lines = [];
      for (let rows = 0; rows <= STICKY_MAX; rows++) {
        const block = view.lineBlockAtHeight(top + rows * lineHeight + 1);
        const firstShown = view.state.doc.lineAt(block.from).number;
        const scopes = scopeEntries(view.state, block.from).filter((e) => e.line < firstShown).slice(-STICKY_MAX);
        lines = scopes;
        if (scopes.length <= rows) break;
      }
      const gutters = view.dom.querySelector('.cm-gutters');
      const content = view.contentDOM.getBoundingClientRect();
      return { lines, top: scroller.top - box.top, width: view.scrollDOM.clientWidth, gutter: gutters ? gutters.getBoundingClientRect().width : 0, textLeft: content.left - scroller.left, lineHeight };
    }
    write({ lines, top, width, gutter, textLeft, lineHeight }) {
      const key = lines.map((e) => e.line).join(',');
      if (!lines.length) {
        this.dom.hidden = true;
        this.shown = '';
        return;
      }
      this.dom.hidden = false;
      Object.assign(this.dom.style, { top: `${top}px`, width: `${width}px` });
      this.dom.style.setProperty('--sticky-gutter', `${gutter}px`);
      this.dom.style.setProperty('--sticky-text', `${textLeft}px`);
      this.dom.style.setProperty('--sticky-line', `${lineHeight}px`);
      const doc = this.view.state.doc;
      const signature = `${key}|${lines.map((e) => doc.line(e.line).text).join('\n')}`;
      if (signature === this.shown) return;
      this.shown = signature;
      this.dom.replaceChildren(
        ...lines.map((e) => {
          const row = document.createElement('div');
          row.className = 'cm-sticky-line';
          row.dataset.line = String(e.line);
          row.title = `Line ${e.line}: go there`;
          const num = document.createElement('span');
          num.className = 'cm-sticky-num';
          num.textContent = String(e.line);
          const text = document.createElement('span');
          text.className = 'cm-sticky-text';
          text.textContent = doc.line(e.line).text.slice(0, 300);
          row.append(num, text);
          return row;
        }),
      );
    }
    destroy() {
      this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
      this.dom.remove();
    }
  },
);

/** Editing commands beyond CodeMirror's keymaps (menus and the command list). */
export const COMMANDS = {
  undo,
  redo,
  find: openSearchPanel,
  replace: openReplacePanel,
  gotoLine,
  selectNext: selectNextOccurrence,
  toggleComment,
  duplicateLine: copyLineDown,
  deleteLine,
  addCursorAbove,
  addCursorBelow,
  upperCase: transform((s) => s.toUpperCase()),
  lowerCase: transform((s) => s.toLowerCase()),
  sortLines: withLines((lines) => [...lines].sort((a, b) => a.localeCompare(b))),
  removeDuplicateLines: withLines((lines) => [...new Set(lines)]),
  trimTrailing: withLines((lines) => lines.map((l) => l.replace(/[ \t]+$/, ''))),
  fold: foldCode,
  unfold: unfoldCode,
  foldAll: foldLevel(0),
  foldTop: foldLevel(1),
  foldLevel2: foldLevel(2),
  foldLevel3: foldLevel(3),
  unfoldAll,
  matchingBracket: cursorMatchingBracket,
  nextProblem: nextDiagnostic,
  previousProblem: previousDiagnostic,
  // The edit bar on touch screens and the line-number menu.
  selectAll,
  selectLine: (v) => {
    v.dispatch({ selection: EditorSelection.create(selectLineRanges(v.state).map((r) => EditorSelection.range(r.anchor, r.head)), v.state.selection.mainIndex), scrollIntoView: true, userEvent: 'select' });
    return true;
  },
  moveLineUp,
  moveLineDown,
  indentMore,
  indentLess,
  // (Format document is actions.formatDocument: formatter.js, which loads its parts when needed.)
};

// The smallest single change that turns `old` into `text` (keeps the cursor and undo history useful).
function minimalChange(old, text) {
  if (old === text) return null;
  let start = 0;
  while (start < old.length && start < text.length && old[start] === text[start]) start++;
  let endOld = old.length;
  let endNew = text.length;
  while (endOld > start && endNew > start && old[endOld - 1] === text[endNew - 1]) {
    endOld--;
    endNew--;
  }
  return { from: start, to: endOld, insert: text.slice(start, endNew) };
}

/** The editor's look for other views of text (the merge view's columns): its theme and highlighting. */
export const textLook = (dark) => [baseTheme(dark), syntaxHighlighting(dark ? DARK_STYLE : LIGHT_STYLE, { fallback: true })];

/**
 * A read-only comparison of two texts in `parent`: side by side (diffView.js: ribbons between
 * the sides, each scrolling and the other following), or (unified, for phones) one text with
 * the removed lines shown in place. `options`: { whitespace, highlight, collapse } (lineDiff.js:
 * unchanged stretches fold away unless `collapse` is false). Returns { destroy, next, previous,
 * changes }.
 */
export function createCompareView(parent, { left, right, name = '', language = '', dark = false, unified = false, wrap = false, options = {} }) {
  const lang = new Compartment();
  const extensions = () => [
    lineNumbers(),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    baseTheme(dark),
    syntaxHighlighting(dark ? DARK_STYLE : LIGHT_STYLE, { fallback: true }),
    wrap ? EditorView.lineWrapping : [],
    lang.of([]),
  ];
  const collapseUnchanged = { margin: 3, minSize: 4 };
  let pair = null;
  let single = null;
  if (unified) {
    single = new EditorView({
      parent,
      state: EditorState.create({ doc: right, extensions: [...extensions(), unifiedDiff({ original: left, mergeControls: false, gutter: true, collapseUnchanged }, options)] }),
    });
  } else {
    pair = createDiffView(parent, { left, right, options, extensions, readOnly: { a: true, b: true } });
  }
  const views = pair ? [pair.a, pair.b] : [single];
  const desc = findLanguage(name, language);
  desc?.load().then((support) => views.forEach((v) => v.dispatch({ effects: lang.reconfigure(support) })), () => {});
  return {
    destroy: () => (pair ?? single).destroy(),
    next: () => (pair ? pair.go(1, 'b') : goToNextChunk(single)),
    previous: () => (pair ? pair.go(-1, 'b') : goToPreviousChunk(single)),
    changes: () => (pair ? pair.chunks().length : (getChunks(single.state)?.chunks.length ?? 0)),
  };
}

/**
 * A file shown in a floating window (0.65, ui/floatFile.js): read-only, kept up to date with
 * `setText` (only what changed is replaced, so where it is scrolled to stays), its lines numbered
 * and colored, Ctrl+F finds, Ctrl+C with nothing selected copies the line. `parent` may be in
 * another window's document: CodeMirror puts its styles there.
 */
export function createFloatView(parent, { text = '', name = '', language = '', dark = false, wrap = true }) {
  const lang = new Compartment();
  const look = new Compartment();
  const wrapping = new Compartment();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        highlightSpecialChars(),
        drawSelection(),
        EditorState.readOnly.of(true),
        EditorState.allowMultipleSelections.of(true),
        highlightSelectionMatches({ minSelectionLength: 2 }),
        search({ top: true, createPanel: createSearchPanel, scrollToMatch }),
        keymap.of([...searchKeymap, ...defaultKeymap]),
        look.of(textLook(dark)),
        wrapping.of(wrap ? EditorView.lineWrapping : []),
        lang.of([]),
        EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', 'aria-label': `${name} (read only)` }),
      ],
    }),
  });
  const desc = findLanguage(name, language);
  desc?.load().then((support) => view.dispatch({ effects: lang.reconfigure(support) }), () => {});
  return {
    view,
    setText(next) {
      const now = view.state.doc.toString();
      if (next === now) return;
      // Only the part that changed: what is above and below it keeps its place.
      let start = 0;
      const max = Math.min(now.length, next.length);
      while (start < max && now.charCodeAt(start) === next.charCodeAt(start)) start++;
      let end = 0;
      while (end < max - start && now.charCodeAt(now.length - 1 - end) === next.charCodeAt(next.length - 1 - end)) end++;
      view.dispatch({ changes: { from: start, to: now.length - end, insert: next.slice(start, next.length - end) } });
    },
    setWrap: (on) => view.dispatch({ effects: wrapping.reconfigure(on ? EditorView.lineWrapping : []) }),
    setDark: (on) => view.dispatch({ effects: look.reconfigure(textLook(on)) }),
    destroy: () => view.destroy(),
  };
}

/**
 * Two texts compared and edited side by side (a comparison's tab). Both sides can be edited
 * (unless `readOnly.left` / `.right`); on the ends of each change's ribbon, » and « copy it to
 * the other side, and Alt+→ / Alt+← copy the change at the cursor; Alt+↓ / Alt+↑ go to the next /
 * previous one. `options`: { whitespace, highlight, collapse } (lineDiff.js). `onChange(side,
 * text)` after each edit of a side; `onCursor({ index, count })` when the change at the cursor
 * (index, -1 for none) or the number of changes moves.
 */
export function createMergeEditor(parent, options) {
  return options.unified ? unifiedMergeEditor(parent, options) : sideBySideEditor(parent, options);
}

function sideBySideEditor(parent, { left, right, name = '', language = '', dark = false, wrap = false, readOnly = {}, options = {}, onChange = () => {}, onCursor = () => {} }) {
  const lang = new Compartment();
  let pair = null;
  let last = 'right'; // the side typed in or clicked last
  const sideOf = (side) => (side === 'left' ? 'a' : 'b');
  const viewOf = (side) => (side === 'left' ? pair.a : pair.b);
  // The change the cursor of the side used last is in: its index, else -1.
  const atCursor = () => (pair ? pair.current(sideOf(last)) : -1);
  let reported = '';
  const report = () => {
    if (!pair) return;
    const now = { index: atCursor(), count: pair.chunks().length };
    const key = `${now.index}:${now.count}`;
    if (key === reported) return;
    reported = key;
    onCursor(now);
  };
  const copyHere = (toRight) => {
    const i = atCursor();
    return i >= 0 && pair.copy(i, toRight);
  };
  const move = (step) => {
    pair.go(step, sideOf(last));
    viewOf(last).focus();
    report();
    return true;
  };
  const keys = (side) =>
    Prec.high(
      keymap.of([
        { key: 'Alt-ArrowRight', run: () => ((last = side), copyHere(true)) },
        { key: 'Alt-ArrowLeft', run: () => ((last = side), copyHere(false)) },
        { key: 'Alt-ArrowDown', run: () => ((last = side), move(1)) },
        { key: 'Alt-ArrowUp', run: () => ((last = side), move(-1)) },
      ]),
    );
  const extensions = (s) => {
    const side = s === 'a' ? 'left' : 'right';
    return [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      highlightActiveLine(),
      bracketMatching(),
      keys(side),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
      readOnly[side] ? [EditorState.readOnly.of(true)] : [],
      baseTheme(dark),
      syntaxHighlighting(dark ? DARK_STYLE : LIGHT_STYLE, { fallback: true }),
      wrap ? EditorView.lineWrapping : [],
      lang.of([]),
      EditorView.updateListener.of((u) => {
        if (u.focusChanged && u.view.hasFocus) last = side;
        if (u.docChanged) onChange(side, u.state.doc.toString());
        if (u.docChanged || u.selectionSet || u.focusChanged) queueMicrotask(report);
      }),
    ];
  };
  pair = createDiffView(parent, { left, right, options, extensions, readOnly: { a: Boolean(readOnly.left), b: Boolean(readOnly.right) }, onUpdate: () => queueMicrotask(report) });
  const desc = findLanguage(name, language);
  desc?.load().then((support) => [pair.a, pair.b].forEach((v) => v.dispatch({ effects: lang.reconfigure(support) })), () => {});
  queueMicrotask(report);
  return {
    destroy: () => pair.destroy(),
    next: () => move(1),
    previous: () => move(-1),
    count: () => pair.chunks().length,
    current: atCursor,
    /** The change at the cursor copied to the right (`toRight`) or the left; false when there is none. */
    copyHere,
    /** One whole side copied over the other. */
    copyAll: (toRight) => pair.copyAll(toRight),
    text: (side) => viewOf(side).state.doc.toString(),
    /** A side's text replaced (read again), as an edit Ctrl+Z takes back. */
    setText: (side, text) => {
      const view = viewOf(side);
      if (view.state.doc.toString() !== text) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: 'input.reload' });
    },
    focus: (side = last) => viewOf(side).focus(),
  };
}

/**
 * The same comparison as one text, for phones: the right side is the text, the left side's
 * lines show removed in place (CodeMirror's unified merge view, the left side its "original",
 * compared by lineDiff.js). The → and ← beside each change copy it as in the side-by-side one
 * (→ puts the left side's lines back in the text: a reject; ← makes the left side like the text:
 * an accept). Only the right side is typed in; the left one changes through ← (and Swap the
 * sides makes it the text).
 */
function unifiedMergeEditor(parent, { left, right, name = '', language = '', dark = false, wrap = false, readOnly = {}, options = {}, onChange = () => {}, onCursor = () => {} }) {
  const lang = new Compartment();
  let view = null;
  const chunks = () => (view && getChunks(view.state)?.chunks) || [];
  const atCursor = () => {
    const pos = view?.state.selection.main.head ?? -1;
    return chunks().findIndex((c) => pos >= c.fromB && pos <= Math.max(c.fromB, c.toB - 1));
  };
  let reported = '';
  const report = () => {
    if (!view) return;
    const now = { index: atCursor(), count: chunks().length };
    const key = `${now.index}:${now.count}`;
    if (key === reported) return;
    reported = key;
    onCursor(now);
  };
  // Left to right puts the left side's text back (reject); right to left takes the text into the left side (accept).
  const copyAt = (pos, toRight) => {
    if (readOnly[toRight ? 'right' : 'left']) return false;
    return toRight ? rejectChunk(view, pos) : acceptChunk(view, pos);
  };
  const copyChunk = (i, toRight) => {
    const ch = chunks()[i];
    return Boolean(ch) && copyAt(ch.fromB, toRight);
  };
  const copyHere = (toRight) => {
    const i = atCursor();
    return i >= 0 && copyChunk(i, toRight);
  };
  const move = (step) => {
    (step > 0 ? goToNextChunk : goToPreviousChunk)(view);
    view.focus();
    report();
    return true;
  };
  const control = (type, action) => {
    const toRight = type === 'reject';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cm-merge-copy-one ${toRight ? 'to-right' : 'to-left'}`;
    b.textContent = toRight ? '→' : '←';
    b.title = toRight ? 'Copy this change to the right (the text gets the left side’s lines)' : 'Copy this change to the left (the left side gets the text’s lines)';
    b.setAttribute('aria-label', toRight ? 'Copy this change to the right' : 'Copy this change to the left');
    if (readOnly[toRight ? 'right' : 'left']) b.hidden = true;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', action);
    return b;
  };
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: right,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        bracketMatching(),
        Prec.high(
          keymap.of([
            { key: 'Alt-ArrowRight', run: () => copyHere(true) },
            { key: 'Alt-ArrowLeft', run: () => copyHere(false) },
            { key: 'Alt-ArrowDown', run: () => move(1) },
            { key: 'Alt-ArrowUp', run: () => move(-1) },
          ]),
        ),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        readOnly.right ? [EditorState.readOnly.of(true)] : [],
        baseTheme(dark),
        syntaxHighlighting(dark ? DARK_STYLE : LIGHT_STYLE, { fallback: true }),
        wrap ? EditorView.lineWrapping : [],
        lang.of([]),
        unifiedDiff({ original: left, mergeControls: control, gutter: true, collapseUnchanged: { margin: 3, minSize: 4 } }, options),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange('right', u.state.doc.toString());
          const before = getOriginalDoc(u.startState);
          const after = getOriginalDoc(u.state);
          if (before !== after) onChange('left', after.toString());
          if (u.docChanged || u.selectionSet || u.focusChanged || before !== after) queueMicrotask(report);
        }),
      ],
    }),
  });
  const desc = findLanguage(name, language);
  desc?.load().then((support) => view.dispatch({ effects: lang.reconfigure(support) }), () => {});
  queueMicrotask(report);
  return {
    destroy: () => view.destroy(),
    next: () => move(1),
    previous: () => move(-1),
    count: () => chunks().length,
    current: atCursor,
    copyHere,
    copyAll: (toRight) => {
      if (readOnly[toRight ? 'right' : 'left']) return;
      if (toRight) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: getOriginalDoc(view.state).toString() }, userEvent: 'input.copy' });
      // From the last change back, so the places of the ones before stay put.
      else for (const ch of [...chunks()].reverse()) acceptChunk(view, ch.fromB);
    },
    text: (side) => (side === 'left' ? getOriginalDoc(view.state).toString() : view.state.doc.toString()),
    setText: (side, text) => {
      if (side === 'right' && view.state.doc.toString() !== text) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: 'input.reload' });
    },
    focus: () => view.focus(),
  };
}

// Showing only the lines that match a filter (or hiding them), per tab. Hidden
// runs collapse into a small marker; line numbers stay those of the file.
const setLineFilter = StateEffect.define();
class HiddenLines extends WidgetType {
  constructor(count) {
    super();
    this.count = count;
  }
  eq(other) {
    return other.count === this.count;
  }
  toDOM() {
    const el = document.createElement('div');
    el.className = 'cm-hidden-lines';
    el.textContent = `⋯ ${this.count.toLocaleString()} line${this.count === 1 ? '' : 's'} hidden`;
    return el;
  }
}
const NO_FILTER = { filter: null, test: null, deco: Decoration.none, shown: 0, total: 0 };
function applyFilter(doc, filter, test) {
  const { runs, shown } = hiddenRuns(doc.lines, (n) => doc.line(n).text, test, filter.mode);
  const deco = Decoration.set(runs.map(([a, b]) => Decoration.replace({ block: true, widget: new HiddenLines(b - a + 1) }).range(doc.line(a).from, doc.line(b).to)));
  return { filter, test, deco, shown, total: doc.lines };
}
const lineFilterField = StateField.define({
  create: () => NO_FILTER,
  update(value, tr) {
    let { filter, test } = value;
    for (const e of tr.effects) {
      if (!e.is(setLineFilter)) continue;
      filter = e.value;
      test = filter ? compileFilter(filter) : null;
    }
    if (!filter) return NO_FILTER;
    if (filter === value.filter && !tr.docChanged) return value;
    return applyFilter(tr.state.doc, filter, test);
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

// [[Links]] between notes: underlined; Ctrl/Cmd+click opens them (host option onOpenLink).
const wikiLinkMatcher = new MatchDecorator({ regexp: /\[\[[^[\]\n]+?\]\]/g, decoration: Decoration.mark({ class: 'cm-wikilink', attributes: { title: 'Ctrl+click to open' } }) });
const wikiLinks = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = wikiLinkMatcher.createDeco(view);
    }
    update(update) {
      this.decorations = wikiLinkMatcher.updateDeco(update, this.decorations);
    }
  },
  { decorations: (v) => v.decorations },
);

/** The [[link]] at a position, if any. */
function linkAt(state, pos) {
  const line = state.doc.lineAt(pos);
  return parseLinks(line.text).find((l) => pos - line.from >= l.from && pos - line.from <= l.to) ?? null;
}
/** The "file:line" at a position (a stack trace, a compiler's message), if any. */
function fileRefAt(state, pos) {
  const line = state.doc.lineAt(pos);
  if (line.length > 4000) return null;
  return findFileRefs(line.text).find((r) => pos - line.from >= r.from && pos - line.from < r.to) ?? null;
}

// ---- Ctrl+click: a name's definition (programs) ----

// The name a Ctrl+click would go to, underlined while Ctrl (Cmd on a Mac) is held over it. A
// view's own (a plugin, not the state), so it never stays in a tab's state when the tab moves.
const setDefLink = StateEffect.define();
const defLinkMark = Decoration.mark({ class: 'cm-def-link' });
const defLinkPlugin = ViewPlugin.fromClass(
  class {
    constructor() {
      this.range = null;
      this.decorations = Decoration.none;
    }
    update(u) {
      let range = u.docChanged ? null : this.range;
      for (const tr of u.transactions) for (const e of tr.effects) if (e.is(setDefLink)) range = e.value;
      if (range === this.range) return;
      this.range = range;
      this.decorations = range ? Decoration.set([defLinkMark.range(range.from, range.to)]) : Decoration.none;
    }
  },
  { decorations: (p) => p.decorations },
);
// Not names: strings, comments, keywords, numbers; markup's tags and attributes (JSX's components are).
const NOT_NAMES = new Set(['comment', 'string', 'keyword', 'number']);
const MARKUP_NODES = /^(?:Text|TagName|AttributeName|AttributeValue|UnquotedAttributeValue|EntityReference|CharacterReference|Comment|ProcessingInst|DoctypeDecl|Cdata)$/;
/**
 * The name at `pos` in a program (codeMenu.js definesNames): { from, to, word }; null in prose and
 * data files, on a keyword, a number, in a string or a comment, on a markup tag.
 */
function nameAt(state, pos) {
  const language = state.facet(languageName);
  if (!definesNames(language)) return null;
  const line = state.doc.lineAt(pos);
  if (line.length > 4000) return null;
  const w = wordAt(line.text, pos - line.from, { dashes: DASHED_LANGUAGES.has(language) });
  if (!w) return null;
  const from = line.from + w.from;
  const to = line.from + w.to;
  const node = syntaxTree(state).resolveInner(from, 1);
  if (node && node.from <= from && node.to >= to) {
    const kind = kindOfType(node.type);
    if (NOT_NAMES.has(kind) || (kind === 'tag' && language !== 'JSX' && language !== 'TSX') || MARKUP_NODES.test(node.name)) return null;
  }
  return { from, to, word: w.word };
}
/** The name under the pointer at (x, y) in a view: on its letters, not beside the line's end. */
function nameAtPoint(v, x, y) {
  const pos = v.posAtCoords({ x, y });
  if (pos === null) return null;
  const name = nameAt(v.state, pos);
  if (!name) return null;
  const start = v.coordsAtPos(name.from, 1);
  const end = v.coordsAtPos(name.to, -1);
  if (!start || !end || y < Math.min(start.top, end.top) || y > Math.max(start.bottom, end.bottom) || x < start.left - 1 || x > end.right + 1) return null;
  return name;
}

/**
 * Creates the editor in `parent`. `onChange(key, text, { urgent })` gets the text of the
 * tab after you type (debounced); `onCursor(info)` the cursor position.
 * `onOpenLink(target)` opens a [[link]]; `linkTargets()` lists names to complete after [[.
 * `onProblemAction(kind, key, problem)` ('explain' or 'fix') comes from a problem's tooltip.
 * `onOpenRef(ref, key)` opens a Ctrl+clicked "file:line"; `onDefinition({ key, pos })` goes to
 * the definition of a Ctrl+clicked name in a program (setting `ctrlClickDefinition`, on unless
 * false; the cursor is on it); `onTextMenu({ key, x, y, onName, hasSelection, readOnly, language })`
 * opens the text's right-click menu (a mouse's, or the keyboard's menu key: the cursor is where
 * it acts; a long press only with the option `noSystemMenu`). `onSuggest(request)` asks the
 * model for the text at the cursor (suggestions as you type, setting `inlineSuggest`);
 * `onNextEdit(request)` for the next edits after one (next-edit suggestions, setting `nextEdits`).
 * `setPanes(slots)` shows other tabs in panes beside it (up to three more, paneLayout.js); a
 * tab's state, with its undo history, moves between the panes.
 */
export function createEditorHost(parent, { onChange, onCursor, onShortcut, onOpenLink, onOpenRef, onDefinition, onTextMenu, onSuggest, onNextEdit, onImage, onPasteFiles, onPastePath, onProblems, onProblemAction, onDrop, onLineMenu, onGitMark, onGitChange, onBlame, onTestMark, onBreakpointClick, onBreakpointsMoved, onCommentMark, onCommentsMoved, crumbPlace, onCrumbMenu, linkTargets, settings }) {
  const states = new Map(); // key → EditorState
  const scroll = new Map(); // key → scroll position
  const textWatchers = new Map(); // key → Set of functions called when its text changes in a view (watchText)
  // A view hidden (another tab in the editor's place: a Terminals tab, Settings, a document; the
  // preview's full view) has no height, and the browser takes its scroll back to the top and says
  // so: that is not where the person left the file (0.65: a file came back at its first line).
  // Shown again with the same tab, it goes back to where it was.
  const keepPlace = (v, keyOf) => {
    let hidden = !v.scrollDOM.clientHeight;
    const watch = new ResizeObserver(() => {
      if (!v.scrollDOM.clientHeight) return void (hidden = true);
      if (!hidden) return;
      hidden = false;
      const top = scroll.get(keyOf());
      if (top != null && Math.abs(v.scrollDOM.scrollTop - top) > 1) v.scrollDOM.scrollTop = top;
    });
    watch.observe(v.scrollDOM);
    return () => watch.disconnect();
  };
  const pending = new Map(); // key → timer for onChange
  const lang = new Compartment();
  const theme = new Compartment();
  const wrap = new Compartment();
  const whitespace = new Compartment();
  const tabs = new Compartment();
  const gutter = new Compartment();
  const readOnly = new Compartment();
  const checks = new Compartment(); // problems as you type
  const aids = new Compartment(); // indentation guides, bracket colors, sticky scroll
  const gitBar = new Compartment(); // lines changed since the last commit (files in a Git repository)
  const blameBar = new Compartment(); // the blame column before the line numbers (gitBlame.js), per tab
  const testBar = new Compartment(); // a test file's tests: ▶ to run each, then how it went (testGutter.js)
  const debugBar = new Compartment(); // breakpoints and the paused line, for files that can be debugged (debugGutter.js)
  const server = new Compartment(); // a language server's completion, hover, problems (lsp.js)
  const crumbs = new Compartment(); // the breadcrumbs bar over the text (breadcrumbs.js)
  const mini = new Compartment(); // the minimap along the right (minimap.js)
  const keysCfg = new Compartment(); // the keymap, from the keys in effect (keys.js)
  const conflictsCfg = new Compartment(); // Git's conflict blocks: tints and their bars (conflictView.js)
  const indents = new Map(); // key → { tabs, size, source: 'detected' | 'editorconfig' | 'chosen' }
  let options = settings;
  let active = null;
  const extra = []; // { key, el, view }: the panes beside the main one, in order
  const bigKeys = new Set(); // tabs in the lighter editor for very large files
  // Macro being recorded: keys the keymaps handle, and typed or pasted text, in order.
  let recording = null;
  // The macro's own keys (Ctrl+Shift+R records, Alt+Shift+P plays, or the keys they have now) are not recorded.
  const MACRO_KEYS = (e) => isKeyFor(e, 'macro-record') || isKeyFor(e, 'macro-play');
  const recorder = [
    EditorView.domEventHandlers({
      keydown(e) {
        if (!recording || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key) || MACRO_KEYS(e)) return false;
        // Plain characters arrive as text (below); keep named keys and shortcuts.
        if (e.key.length > 1 || e.ctrlKey || e.metaKey || e.altKey) {
          recording.push({ type: 'key', key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey });
        }
        return false;
      },
      paste(e) {
        const text = e.clipboardData?.getData('text/plain');
        if (recording && text) recording.push({ type: 'text', text });
        return false;
      },
    }),
    EditorView.inputHandler.of((_view, _from, _to, text) => {
      if (recording) recording.push({ type: 'text', text });
      return false;
    }),
  ];

  // Replays one recorded step in a view, the way the keymaps and input handlers would.
  function replay(v, step) {
    if (step.type === 'key') return runScopeHandlers(v, new KeyboardEvent('keydown', step), 'editor');
    const { from, to } = v.state.selection.main;
    const handlers = v.state.facet(EditorView.inputHandler);
    const fallback = () => v.state.replaceSelection(step.text);
    if (!handlers.some((h) => h(v, from, to, step.text, fallback))) v.dispatch(v.state.replaceSelection(step.text), { userEvent: 'input.type', scrollIntoView: true });
    return true;
  }
  let focusedView = null; // the pane typed in last (null: the main one): commands and reading aloud use it
  // The view showing a tab, if one does.
  const viewOf = (key) => (!key ? null : key === active ? view : (extra.find((p) => p.key === key)?.view ?? null));
  const keyOfView = (v) => (v === view ? active : (extra.find((p) => p.view === v)?.key ?? null));
  const current = () => {
    const p = focusedView && extra.find((x) => x.view === focusedView);
    return p ? { key: p.key, view: p.view } : { key: active, view };
  };
  // Every view showing a tab now.
  const liveViews = () => [active ? view : null, ...extra.map((p) => p.view)].filter(Boolean);
  // The breadcrumbs bar, the same plugin for every view (its place from the app: `crumbPlace(key)`).
  const crumbsPlugin = breadcrumbsBar({
    placeOf: (v) => crumbPlace?.(v.state.facet(tabKey)) ?? [],
    scopeOf: (state, pos) => scopeEntries(state, pos),
    outlineOf: (state) => outlineOf(state),
    keyOf: (v) => v.state.facet(tabKey),
    onMenu: (m) => onCrumbMenu?.(m),
    auto: () => options.breadcrumbsAuto !== false,
  });
  const minimaps = { light: minimap({ dark: false }), dark: minimap({ dark: true }) };
  // Blame (gitBlame.js): at the end of the cursor's line (setting `gitBlame`), and the column a tab
  // may have; hovering or clicking either tells the app (its card).
  const blameEvent = (v, info) => onBlame?.({ key: keyOfView(v), ...info });
  const blamePlugin = inlineBlame({ enabled: () => options.gitBlame !== 'off', onEvent: blameEvent });
  const blameCol = blameColumn({ onEvent: blameEvent });
  // Git's conflict blocks (conflictView.js) in every text with markers; a bar's Compare, merge
  // view and model's merge go to the app (setConflictHandler).
  let conflictHandler = null;
  const conflictExt = [conflictView, conflictAction.of((v, a) => conflictHandler?.({ key: keyOfView(v), ...a }))];

  // A key in a view as the keyboard would press it (the edit bar's keys, Ctrl+letter): the
  // editor's keymaps take it, and the window's shortcuts see it bubble up.
  const pressOn = (v, { key, shiftKey = false, ctrlKey = false, altKey = false }) => {
    const e = new KeyboardEvent('keydown', { key, code: codeOfKey(key), shiftKey, ctrlKey, altKey, bubbles: true, cancelable: true });
    v.contentDOM.dispatchEvent(e);
    return e.defaultPrevented;
  };
  // Ctrl from the edit bar: the next character typed (or tapped in its symbols row) comes as
  // Ctrl+that key instead of being inserted. A callback for when it is used.
  let ctrlArmed = null;
  const stickyCtrl = EditorView.inputHandler.of((v, _from, _to, text) => {
    if (!ctrlArmed || [...text].length !== 1 || !text.trim()) return false;
    const used = ctrlArmed;
    ctrlArmed = null;
    // After CodeMirror has put the text back as it was.
    setTimeout(() => {
      pressOn(v, { key: text, ctrlKey: true, shiftKey: text !== text.toLowerCase() });
      used();
    }, 0);
    return true;
  });

  // A tap or click on a line number selects that line (Shift: up to it) and opens the small
  // menu by it (`onLineMenu`); a right-click or a long press opens it for the selection.
  const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const lineMenuAt = (v, e) => {
    focusedView = v === view ? null : v;
    const r = (e.target.closest?.('.cm-gutterElement') ?? e.target).getBoundingClientRect();
    onLineMenu?.({ key: keyOfView(v), x: r.right, top: r.top, bottom: r.bottom });
  };
  const selectTapped = (v, block, extend) => {
    const sel = lineTapSelection(v.state, block.from, block.to, { extend });
    // Not 'select.pointer': that puts the browser's selection in the text, which takes the focus.
    v.dispatch({ selection: EditorSelection.single(sel.anchor, sel.head), userEvent: 'select' });
  };
  const lineNumberHandlers = {
    mousedown(v, block, e) {
      // A right button keeps the focus where it is; its menu comes with `contextmenu`.
      if (e.button !== 0) return e.button === 2;
      selectTapped(v, block, e.shiftKey);
      // On a phone the keyboard stays down: the menu does not need it.
      if (!coarse()) v.focus();
      lineMenuAt(v, e);
      return true;
    },
    contextmenu(v, block, e) {
      const { from, to } = v.state.selection.main;
      if (from === to || block.to < from || block.from >= to) selectTapped(v, block, false);
      if (!coarse()) v.focus();
      lineMenuAt(v, e);
      return true;
    },
  };

  // Ctrl+click on a name in a program goes to its definition (Cmd on a Mac; Alt or Shift with it
  // leave CodeMirror's own clicks: Ctrl+Alt+click adds a cursor). While the key is held, the name
  // under the pointer is underlined: on a mouse move, or when the key goes down over it.
  const definitionClicks = () => Boolean(onDefinition) && options.ctrlClickDefinition !== false;
  const defKey = (e) => (isMacKeys() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey;
  let hover = null; // { v, x, y }: where the pointer is over a text
  const markName = (v, name) => {
    const was = v.plugin(defLinkPlugin)?.range ?? null;
    if (was === name || (was && name && was.from === name.from && was.to === name.to)) return;
    v.dispatch({ effects: setDefLink.of(name && { from: name.from, to: name.to }) });
  };
  const unmarkAll = () => liveViews().forEach((v) => markName(v, null));
  const onDefKey = (e) => {
    if (!defKey(e) || !definitionClicks()) return unmarkAll();
    if ((e.key === 'Control' || e.key === 'Meta') && hover?.v.dom.isConnected && !e.repeat) markName(hover.v, nameAtPoint(hover.v, hover.x, hover.y));
  };
  window.addEventListener('keydown', onDefKey, true);
  window.addEventListener('keyup', onDefKey, true);
  window.addEventListener('blur', unmarkAll);
  const defHandlers = {
    mousemove(e, v) {
      hover = { v, x: e.clientX, y: e.clientY };
      markName(v, defKey(e) && !e.buttons && definitionClicks() ? nameAtPoint(v, e.clientX, e.clientY) : null);
      return false;
    },
    mouseleave(_e, v) {
      hover = null;
      markName(v, null);
      return false;
    },
    // The text's own menu for a mouse's right-click (and the keyboard's menu key). A finger's long
    // press keeps the system's, with its selection handles, and Shift+right-click is the browser's
    // own; where there is no menu of the system's (the option `noSystemMenu`: the desktop app),
    // ours for those too.
    contextmenu(e, v) {
      const finger = e.pointerType === 'touch' || e.pointerType === 'pen' || (!e.pointerType && coarse());
      if (!onTextMenu || ((finger || e.shiftKey) && !options.noSystemMenu)) return false;
      const byKeys = !e.pointerType && e.button !== 2;
      let pos = v.state.selection.main.head;
      let x = e.clientX;
      let y = e.clientY;
      if (byKeys) {
        const at = v.coordsAtPos(pos);
        if (at) [x, y] = [at.left, at.bottom + 2];
      } else {
        pos = v.posAtCoords({ x, y }, false);
        // Outside the selection the cursor goes there first (as in IDEs); inside it, it stays.
        if (!v.state.selection.ranges.some((r) => !r.empty && pos >= r.from && pos <= r.to)) v.dispatch({ selection: { anchor: pos }, userEvent: 'select.pointer' });
      }
      e.preventDefault();
      markName(v, null);
      if (!v.hasFocus) v.focus();
      focusedView = v === view ? null : v;
      const { state } = v;
      onTextMenu({ key: keyOfView(v), x, y, onName: Boolean(nameAt(state, pos)), hasSelection: state.selection.ranges.some((r) => !r.empty), readOnly: state.readOnly, language: state.facet(languageName) });
      return true;
    },
  };

  // A tab's indentation: its own (detected, from .editorconfig, or picked), else the default.
  const indentFor = (key, o = options) => {
    const own = indents.get(key);
    return { tabs: own?.tabs ?? false, size: own?.size || o.tabSize, source: own?.source ?? 'default' };
  };
  const configFor = (o, key) => {
    const indent = indentFor(key, o);
    const big = bigKeys.has(key);
    return {
      theme: [baseTheme(o.dark), syntaxHighlighting(o.dark ? DARK_STYLE : LIGHT_STYLE, { fallback: true })],
      wrap: o.wordWrap && !big ? EditorView.lineWrapping : [],
      whitespace: o.showWhitespace ? [highlightWhitespace(), highlightTrailingWhitespace()] : [],
      tabs: [EditorState.tabSize.of(indent.size), indentUnit.of(indent.tabs ? '\t' : ' '.repeat(indent.size))],
      gutter: [o.lineNumbers ? lineNumbers({ domEventHandlers: lineNumberHandlers }) : [], foldGutter()],
      checks: o.problems !== false && !big ? [problemsLinter(key, onProblems, onProblemAction), lintGutter()] : [],
      aids: big ? [] : [o.indentGuides !== false ? indentGuides : [], o.bracketColors !== false ? bracketColors : [], o.stickyScroll !== false ? stickyScroll : []],
      crumbs: o.breadcrumbs !== false ? crumbsPlugin : [],
      minimap: o.minimap ? minimaps[o.dark ? 'dark' : 'light'] : [],
    };
  };
  // A new tab's indentation: the one picked for it, else what its text uses (`fresh`: not the pick).
  const settleIndent = (key, text, { fresh = false } = {}) => {
    const chosen = !fresh && options.indentChosen?.[key];
    if (chosen) return void indents.set(key, { tabs: Boolean(chosen.tabs), size: chosen.size, source: 'chosen' });
    if (indents.has(key) || options.detectIndent === false) return;
    const found = detectIndent(text);
    if (found) indents.set(key, { tabs: found.tabs, size: found.size ?? options.tabSize, source: 'detected' });
  };

  const flush = (key, urgent = false) => {
    if (!pending.has(key)) return;
    clearTimeout(pending.get(key));
    pending.delete(key);
    const state = viewOf(key)?.state ?? states.get(key);
    if (state) onChange(key, state.doc.toString(), { urgent });
  };

  // After [[: the names of your files.
  const linkCompletion = (ctx) => {
    const m = ctx.matchBefore(/\[\[[^\]\n]*/);
    if (!m || !linkTargets) return null;
    return {
      from: m.from + 2,
      validFor: /^[^\]\n]*$/,
      options: linkTargets().map((name) => ({
        label: name,
        type: 'text',
        apply: (view, _completion, from, to) => {
          const closed = view.state.sliceDoc(to, to + 2) === ']]';
          view.dispatch({ changes: { from, to, insert: closed ? name : `${name}]]` }, selection: { anchor: from + name.length + 2 } });
        },
      })),
    };
  };

  const report = (state, key) => {
    const sel = state.selection.main;
    const line = state.doc.lineAt(sel.head);
    onCursor?.({ key, line: line.number, column: sel.head - line.from + 1, selected: state.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0), lines: state.doc.lines, cursors: state.selection.ranges.length, scope: scopeAt(state, sel.head), indent: indentFor(key), conflicts: conflictsIn(state).length });
  };

  // The editor's commands with keys (keybindings.js EDITOR_COMMANDS) and how each runs here: the
  // rest are COMMANDS'. Ctrl+S and Alt+Z are the window's (its key handler sees them in the text too).
  const EDITOR_KEYED = {
    find: { run: openSearchPanel, scope: 'editor search-panel' },
    replace: { run: openReplacePanel },
    'goto-line': { run: gotoLine },
    format: { run: () => onShortcut?.('format') ?? true },
    // Code: definitions, usages, renaming; folding by level (as in Notepad++), problems (as in VS Code).
    'goto-definition': { run: () => onShortcut?.('definition') ?? true },
    'find-usages': { run: () => onShortcut?.('usages') ?? true },
    'rename-symbol': { run: () => onShortcut?.('renameSymbol') ?? true },
    'quick-fix': { run: () => onShortcut?.('quickFix') ?? true },
    'organize-imports': { run: () => onShortcut?.('organizeImports') ?? true },
  };
  const runOf = (id) => EDITOR_KEYED[id]?.run ?? COMMANDS[id];
  // CodeMirror's own keymaps, after the commands': a column from the keyboard (Shift+Alt+arrows, as
  // in Notepad++; before CodeMirror's copy line up/down), then Tab expanding an Emmet abbreviation
  // (HTML, XML, JSX: ul>li*3), else indenting.
  const builtInKeys = [
    ...columnKeymap,
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...historyKeymap,
    ...foldKeymap,
    ...completionKeymap,
    { key: 'Tab', run: emmetOnTab((state) => state.facet(languageName), () => options.emmet !== false) },
    indentWithTab,
  ];
  /**
   * The keymap from the keys in effect (keys.js): the editor's commands on their keys first; one
   * whose keys a preset or the person changed loses CodeMirror's own bindings for it (its old key
   * stops), and a key given to one of the window's commands is taken from CodeMirror (the window's
   * key handler runs it).
   */
  function editorKeymap(table = currentKeys(options)) {
    const ours = [];
    for (const id of EDITOR_COMMANDS) {
      const run = runOf(id);
      const scope = EDITOR_KEYED[id]?.scope;
      if (run) for (const combo of table.keys.get(id) ?? []) ours.push({ key: cmKey(combo), run, preventDefault: true, ...(scope ? { scope } : {}) });
    }
    const changed = [...table.keys.keys()].filter((id) => keysChanged(table, id));
    // Taken from CodeMirror: a window command's key someone gave it, and its own keys that one of
    // CodeMirror's bindings holds too (Ctrl+Shift+G is find previous there; Shift+F3 still is).
    const given = changed
      .filter((id) => !EDITOR_COMMANDS.has(id))
      .flatMap((id) => (table.keys.get(id) ?? []).filter((combo) => !(table.own.get(id) ?? []).includes(combo)));
    const taken = [...new Set([...given, ...builtInClashes(table, builtInKeys, { mac: isMacKeys() })])].map((combo) => ({ key: cmKey(combo), run: () => true, preventDefault: true }));
    const dropped = new Set(changed.filter((id) => EDITOR_COMMANDS.has(id)).map(runOf).filter(Boolean));
    return keymap.of([...ours, ...taken, ...builtInKeys.filter((b) => !dropped.has(b.run))]);
  }

  function extensions(key, text) {
    // A very large file gets a lighter editor: no wrapping, matching, completion or highlighting.
    const big = isBigText(text);
    if (big) bigKeys.add(key);
    settleIndent(key, text);
    const config = configFor(options, key);
    return [
      readOnly.of([]),
      // Before the recorder: a character turned into Ctrl+it is recorded as that key only.
      stickyCtrl,
      recorder,
      lineFilterField,
      // Blame: the tab's (the app gives it), the column first of the gutters, the inline text at the cursor's line.
      blameState,
      blameBar.of([]),
      blamePlugin,
      // Breakpoints, before the line numbers; a click or right-click goes to the app, as do the lines edits moved them to.
      debugBar.of([]),
      breakpointClick.of((v, at) => onBreakpointClick?.({ key: keyOfView(v), ...at })),
      breakpointsMoved.of((v, list) => onBreakpointsMoved?.({ key: keyOfView(v), list })),
      gutter.of(config.gutter),
      // Comments (commentView.js): the commented text marked, a mark beside the line that opens them.
      commentsView(),
      commentClick.of((v, at) => onCommentMark?.({ key: keyOfView(v), ...at })),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      big ? [] : [bracketMatching(), closeBrackets(), autocompletion({ activateOnTyping: true })],
      EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }, { autocomplete: linkCompletion }]),
      rectangularSelection(),
      crosshairCursor(),
      columnBox,
      highlightActiveLine(),
      // The selection's other occurrences, and the name under the cursor's.
      big ? [] : highlightSelectionMatches({ highlightWordAroundCursor: true, minSelectionLength: 2 }),
      readingField,
      search({ top: true, createPanel: createSearchPanel, scrollToMatch }),
      placeholder('Type or paste here. Everything is saved on this device as you type and synced to GitHub.'),
      keysCfg.of(editorKeymap()),
      lang.of([]),
      theme.of(config.theme),
      wrap.of(config.wrap),
      whitespace.of(config.whitespace),
      tabs.of(config.tabs),
      checks.of(config.checks),
      aids.of(config.aids),
      tabKey.of(key),
      crumbs.of(config.crumbs),
      mini.of(config.minimap),
      gitBar.of([]),
      // A click on a changed line's mark: the app offers to stage, revert or show that change.
      gitMarkClick.of((v, line, at) => onGitMark?.({ key: keyOfView(v), line, ...at })),
      // The peek's Revert and Stage: the app does them (its toasts, the staged text).
      gitChangeAction.of((v, { action, line }) => onGitChange?.({ key: keyOfView(v), action, line })),
      // Git's conflict blocks; not in the lighter editor for very large files.
      conflictsCfg.of(big ? [] : conflictExt),
      testBar.of([]),
      // A click on a test's mark: the app runs it.
      testMarkClick.of((v, test, at) => onTestMark?.({ key: keyOfView(v), test, ...at })),
      server.of([]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !update.transactions.some((tr) => tr.annotation(remote))) {
          clearTimeout(pending.get(key));
          // Pasted or dropped text is saved at once; typing a moment after the last key.
          if (update.transactions.some((tr) => tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop'))) {
            pending.set(key, null);
            flush(key, true);
          } else pending.set(key, setTimeout(() => flush(key), 250));
        }
        if (update.docChanged || update.selectionSet) report(update.state, key);
        if (update.docChanged) textWatchers.get(key)?.forEach((fn) => fn());
        // Comments moved with the text: the app keeps where they are now (a moment later).
        if (update.docChanged && commentsIn(update.state).length) onCommentsMoved?.(key);
      }),
      EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
      EditorView.domEventHandlers({
        scroll: (_e, v) => void (v.scrollDOM.clientHeight && scroll.set(key, v.scrollDOM.scrollTop)),
        // Files copied in another app (Explorer, Finder): `onPasteFiles` may open them where they
        // are (true: taken). An image (and no text) pasted or dropped: `onImage` reads its text
        // instead of inserting bytes. A path alone is pasted as text, and `onPastePath` offers it.
        paste(e) {
          const data = e.clipboardData;
          const files = [...(data?.files ?? [])];
          if (files.length && onPasteFiles?.(files)) {
            e.preventDefault();
            return true;
          }
          const text = data?.getData('text/plain') ?? '';
          const image = imageIn(data);
          if (image && onImage && !text) {
            e.preventDefault();
            onImage(image);
            return true;
          }
          const path = onPastePath && pastedPath(text);
          if (path) setTimeout(() => onPastePath(path), 0);
          return false;
        },
        drop(e, v) {
          // A tab dropped on the text (dragged out and back, or within the page) is not inserted.
          if (isOwnDrop(e.dataTransfer)) {
            e.preventDefault();
            return true;
          }
          const image = imageIn(e.dataTransfer);
          // Other files are added as files (the window's drop handler), not inserted into this one.
          if (!image || !onImage) return Boolean(e.dataTransfer?.files?.length);
          e.preventDefault();
          e.stopPropagation();
          const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
          if (pos !== null) v.dispatch({ selection: { anchor: pos } });
          onImage(image);
          return true;
        },
        mousedown(e, v) {
          if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return false;
          const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
          if (pos === null) return false;
          const link = onOpenLink ? linkAt(v.state, pos) : null;
          if (link) {
            e.preventDefault();
            onOpenLink(link.target);
            return true;
          }
          const ref = onOpenRef ? fileRefAt(v.state, pos) : null;
          if (ref) {
            e.preventDefault();
            onOpenRef(ref, keyOfView(v));
            return true;
          }
          // A name in a program: the cursor on it, then its definition.
          const name = definitionClicks() && defKey(e) ? nameAtPoint(v, e.clientX, e.clientY) : null;
          if (!name) return false;
          e.preventDefault();
          markName(v, null);
          v.dispatch({ selection: { anchor: Math.min(Math.max(pos, name.from), name.to) }, userEvent: 'select.pointer' });
          v.focus();
          focusedView = v === view ? null : v;
          onDefinition({ key: keyOfView(v), pos });
          return true;
        },
        ...defHandlers,
      }),
      defLinkPlugin,
      wikiLinks,
      // Renaming a tag renames its other end (HTML, XML, JSX).
      linkedTags(() => options.linkedTags !== false),
      // Grey text from the model after the cursor; Tab takes it.
      inlineSuggestions({
        ask: (request, v) => onSuggest({ ...request, key: keyOfView(v) }),
        enabled: () => Boolean(onSuggest && options.inlineSuggest),
        languageOf: (state) => state.facet(languageName),
        nameOf: (state) => state.facet(fileName),
      }),
      // The model's next edits after one (after the grey text, whose Tab and Escape come first); not in very large files.
      big
        ? []
        : nextEdits({
            ask: (request, v) => onNextEdit({ ...request, key: keyOfView(v) }),
            enabled: () => Boolean(onNextEdit && options.nextEdits),
            languageOf: (state) => state.facet(languageName),
            nameOf: (state) => state.facet(fileName),
          }),
      // The text itself is in the state's doc.
      [],
    ];
  }

  const view = new EditorView({ parent, state: EditorState.create({ doc: '' }) });
  keepPlace(view, () => active);
  view.dom.addEventListener('focusin', () => (focusedView = null));
  // CodeMirror's own style sets `display: flex !important`, which beats the
  // hidden attribute, so hiding needs an inline !important rule.
  const setVisible = (on) => (on ? view.dom.style.removeProperty('display') : view.dom.style.setProperty('display', 'none', 'important'));
  setVisible(false);

  // A pane beside the main one goes: its tab's state (with its undo history) is kept for where it shows next.
  const release = (p, { keep = true } = {}) => {
    if (keep) {
      states.set(p.key, p.view.state);
      flush(p.key);
      if (p.view.scrollDOM.clientHeight) scroll.set(p.key, p.view.scrollDOM.scrollTop);
    }
    if (focusedView === p.view) focusedView = null;
    p.unwatch?.();
    p.view.destroy();
  };
  // The pane showing `key` beside the main one, if one does, goes (the main pane takes it, or it closed).
  const takeOut = (key, opts) => {
    const at = extra.findIndex((p) => p.key === key);
    if (at === -1) return;
    const [p] = extra.splice(at, 1);
    release(p, opts);
  };

  async function loadLanguage(key, name, chosen) {
    if (bigKeys.has(key)) return PLAIN_TEXT;
    const desc = findLanguage(name, chosen);
    const support = desc ? (desc.support ?? (await desc.load().catch(() => null))) : null;
    // Older modes (and plain text) fold by indentation.
    const ownFolding = support && !(support.language instanceof StreamLanguage);
    const effects = lang.reconfigure([support ?? [], languageName.of(desc?.name ?? ''), fileName.of(name ?? ''), ownFolding ? [] : indentFolding]);
    if (viewOf(key)) viewOf(key).dispatch({ effects });
    else if (states.has(key)) states.set(key, states.get(key).update({ effects }).state);
    return desc?.name ?? PLAIN_TEXT;
  }

  return {
    view,

    /** Shows a tab (creating its editor state the first time). */
    show(key, { text, name, language }) {
      // From a pane beside it to the main one.
      takeOut(key);
      focusedView = null;
      if (active && active !== key) {
        flush(active);
        states.set(active, view.state);
        if (view.scrollDOM.clientHeight) scroll.set(active, view.scrollDOM.scrollTop);
      }
      let created = false;
      if (!states.has(key)) {
        states.set(key, EditorState.create({ doc: text, extensions: extensions(key, text) }));
        created = true;
      }
      active = key;
      setVisible(true);
      view.setState(states.get(key));
      requestAnimationFrame(() => view.scrollDOM.scrollTo({ top: scroll.get(key) ?? 0 }));
      report(view.state, key);
      if (created) return loadLanguage(key, name, language);
      return Promise.resolve(null);
    },

    hide() {
      if (active) {
        flush(active);
        states.set(active, view.state);
        if (view.scrollDOM.clientHeight) scroll.set(active, view.scrollDOM.scrollTop);
      }
      active = null;
      setVisible(false);
    },

    /** Replaces a tab's text with a version from elsewhere, touching only what differs. */
    replaceText(key, text) {
      const v = viewOf(key);
      const state = v ? v.state : states.get(key);
      const changes = state && minimalChange(state.doc.toString(), text);
      if (!changes) return;
      const tr = state.update({ changes, annotations: remote.of(true) });
      if (v) v.dispatch(tr);
      else states.set(key, tr.state);
    },

    /** Replaces a shown tab's text as an edit of yours: saved at once, and Ctrl+Z takes it back. */
    setTextAsEdit(key, text) {
      const v = viewOf(key);
      if (!v) return false;
      const changes = minimalChange(v.state.doc.toString(), text);
      if (changes) v.dispatch({ changes, userEvent: 'input.paste' });
      return true;
    },

    /** The selection of the pane typed in last: { key, from, to, text } (from === to when nothing is selected). */
    selectionInfo() {
      const { key, view: v } = current();
      if (!key) return null;
      const { from, to } = v.state.selection.main;
      return { key, from, to, text: v.state.sliceDoc(from, to), docLength: v.state.doc.length, doc: () => v.state.doc.toString() };
    },

    /** Replaces from–to in a shown tab when it still holds `expected`, as an edit you can undo. False when it changed. */
    replaceRange(key, from, to, expected, text) {
      const v = viewOf(key);
      if (!v || to > v.state.doc.length || v.state.sliceDoc(from, to) !== expected) return false;
      v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from, head: from + text.length }, userEvent: 'input.paste', scrollIntoView: true });
      v.focus();
      return true;
    },

    /**
     * Shows only the lines of a tab that match `filter` ({ pattern, regex,
     * caseSensitive, mode: 'show' | 'hide' }), or all of them (null).
     * Returns { shown, total }; throws when the pattern is invalid.
     */
    setLineFilter(key, filter) {
      if (filter) compileFilter(filter);
      const v = viewOf(key);
      const effects = setLineFilter.of(filter);
      if (v) v.dispatch({ effects });
      else if (states.has(key)) states.set(key, states.get(key).update({ effects }).state);
      return this.lineFilter(key);
    },
    /** The tab's filter and counts: { filter, shown, total }. */
    lineFilter(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      const f = state?.field(lineFilterField, false);
      return f?.filter ? { filter: f.filter, shown: f.shown, total: f.total } : { filter: null, shown: state?.doc.lines ?? 0, total: state?.doc.lines ?? 0 };
    },
    /** The lines the filter shows, as text. */
    shownLines(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      const f = state?.field(lineFilterField, false);
      if (!state) return '';
      if (!f?.filter) return state.doc.toString();
      const out = [];
      for (let n = 1; n <= state.doc.lines; n++) {
        const text = state.doc.line(n).text;
        if (f.test.test(text) === (f.filter.mode === 'show')) out.push(text);
      }
      return out.join('\n');
    },
    // ---- Macros ----
    startRecording() {
      recording = [];
      current().view.focus();
    },
    /** Stops recording; returns the steps (an empty list when nothing was done). */
    stopRecording() {
      const steps = recording ?? [];
      recording = null;
      return steps;
    },
    get recording() {
      return Boolean(recording);
    },
    /**
     * Plays a macro in the pane typed in last: `times` times, or with 'end'
     * until the cursor reaches the end of the file or stops moving. Returns how many times it ran.
     */
    playMacro(steps, times = 1) {
      const { key, view: v } = current();
      if (!key || !steps?.length || recording) return 0;
      const limit = times === 'end' ? 10000 : Math.max(1, Math.min(10000, times));
      let runs = 0;
      for (; runs < limit; runs++) {
        const before = v.state.selection.main.head;
        const lengthBefore = v.state.doc.length;
        for (const step of steps) replay(v, step);
        if (times !== 'end') continue;
        // Until the end: it has to move forward (or shorten the file) each time.
        const head = v.state.selection.main.head;
        const progressed = head > before || v.state.doc.length < lengthBefore;
        if (head >= v.state.doc.length || !progressed) {
          runs++;
          break;
        }
      }
      v.focus();
      return runs;
    },

    /** Makes a tab read-only (a followed log, the tail of a huge file) or editable again. */
    setReadOnly(key, on) {
      const v = viewOf(key);
      const effects = readOnly.reconfigure(on ? [EditorState.readOnly.of(true), EditorView.editable.of(true)] : []);
      if (v) v.dispatch({ effects });
      else if (states.has(key)) states.set(key, states.get(key).update({ effects }).state);
    },

    /** Adds text at the end of a tab (new lines of a followed file); `follow` keeps the end in view (with '' it only goes there). */
    appendText(key, text, { follow = true } = {}) {
      const v = viewOf(key);
      const state = v ? v.state : states.get(key);
      if (!state || (!text && !follow)) return;
      const end = state.doc.length;
      // Not in the undo history: a followed log would fill it.
      const spec = text ? { changes: { from: end, insert: text }, annotations: [remote.of(true), Transaction.addToHistory.of(false)] } : {};
      if (follow) Object.assign(spec, { selection: { anchor: end + text.length }, scrollIntoView: true });
      if (v) v.dispatch(spec);
      else states.set(key, state.update(spec).state);
    },

    /** Whether a tab is in the lighter editor for very large files. */
    isBig: (key) => bigKeys.has(key),

    /** Inserts text in place of the selection of the pane typed in last, the cursor `cursorOffset` into it. */
    insertAtCursor(text, cursorOffset = text.length, { focus = true } = {}) {
      const { key, view: v } = current();
      if (!key) return false;
      const { from, to } = v.state.selection.main;
      v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + cursorOffset }, userEvent: 'input.paste', scrollIntoView: true });
      if (focus) v.focus();
      return true;
    },

    /** Adds `text` as its own paragraph below the line where `pos` is (or the line before, at a line start), as an edit you can undo. */
    insertBelow(key, pos, text) {
      const v = viewOf(key);
      if (!v || pos > v.state.doc.length) return false;
      let line = v.state.doc.lineAt(pos);
      if (pos === line.from && pos > 0) line = v.state.doc.lineAt(pos - 1);
      const insert = `\n\n${text.trim()}`;
      v.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length }, userEvent: 'input.paste', scrollIntoView: true });
      return true;
    },

    /** The last `n` characters before the cursor of the pane typed in last ('' when none is open). */
    textBeforeCursor(n) {
      const { key, view: v } = current();
      if (!key) return '';
      const at = v.state.selection.main.from;
      return v.state.sliceDoc(Math.max(0, at - n), at);
    },

    /**
     * Shows the panes beside the main one: `slots` ([{ key, el, text, name, language }], in
     * order), each tab in its element (never the main pane's tab). A view stays with its element:
     * one whose element goes is let go, one whose tab changes takes the new tab's state. Every
     * state leaving a view is kept first, so a tab moving between panes keeps its undo history.
     * Resolves when the new tabs' languages are loaded.
     */
    setPanes(slots) {
      const wanted = slots.filter((s) => s?.key && s.el && s.key !== active);
      for (const p of [...extra]) {
        const slot = wanted.find((s) => s.el === p.el);
        if (slot?.key === p.key) continue;
        if (slot) {
          // Its element shows another tab now: this one's state is kept, the view taken over below.
          states.set(p.key, p.view.state);
          flush(p.key);
          if (p.view.scrollDOM.clientHeight) scroll.set(p.key, p.view.scrollDOM.scrollTop);
          p.key = null;
        } else {
          extra.splice(extra.indexOf(p), 1);
          release(p);
        }
      }
      const next = [];
      const loads = [];
      for (const s of wanted) {
        let p = extra.find((x) => x.el === s.el);
        if (!p || p.key !== s.key) {
          if (!states.has(s.key)) {
            states.set(s.key, EditorState.create({ doc: s.text ?? '', extensions: extensions(s.key, s.text ?? '') }));
            loads.push(() => loadLanguage(s.key, s.name, s.language));
          }
          if (p) {
            p.key = s.key;
            p.view.setState(states.get(s.key));
          } else {
            const v = new EditorView({ parent: s.el, state: states.get(s.key) });
            v.dom.addEventListener('focusin', () => (focusedView = v));
            p = { key: s.key, el: s.el, view: v };
            const made = p;
            p.unwatch = keepPlace(v, () => made.key);
          }
          const top = scroll.get(s.key);
          const pane = p;
          requestAnimationFrame(() => pane.view.scrollDOM.scrollTo({ top: top ?? 0 }));
        }
        next.push(p);
      }
      extra.splice(0, extra.length, ...next);
      // After the panes are known: a language loads into the view showing its tab.
      return Promise.all(loads.map((load) => load()));
    },

    /** Puts the cursor in pane `index` (0: the main one; 1–3: beside it). False when there is none. */
    focusPane(index) {
      const v = index === 0 ? (active ? view : null) : extra[index - 1]?.view;
      if (!v) return false;
      v.focus();
      focusedView = index === 0 ? null : v;
      return true;
    },
    /** Puts the cursor in the pane showing `key`. False when none does. */
    focusKey(key) {
      const v = viewOf(key);
      if (!v) return false;
      v.focus();
      focusedView = v === view ? null : v;
      return true;
    },
    /** The tabs of the panes beside the main one, in order. */
    get panes() {
      return extra.map((p) => p.key);
    },
    /** The pane typed in last: 0 the main one, 1–3 beside it. */
    get focusedPane() {
      return focusedView ? extra.findIndex((p) => p.view === focusedView) + 1 : 0;
    },

    setLanguage: loadLanguage,

    /** The breadcrumbs read their file's place again (the folders in Folders, a file's project or name changed). */
    refreshCrumbs() {
      for (const v of liveViews()) v.dispatch({ effects: refreshCrumbs.of(null) });
    },

    /** Focuses the breadcrumbs of the pane typed in last (false when it has none). */
    focusCrumbs() {
      const v = current().view;
      return Boolean(v && v.plugin(crumbsPlugin)?.focusLast());
    },

    applySettings(next) {
      const before = options;
      options = next;
      // Indentation picked elsewhere (another window) or no longer detected.
      for (const [key, state] of states) {
        const chosen = next.indentChosen?.[key];
        const was = indents.get(key)?.source;
        if (chosen) indents.set(key, { tabs: Boolean(chosen.tabs), size: chosen.size, source: 'chosen' });
        else if (was === 'chosen' || (was === 'detected' && next.detectIndent === false)) indents.delete(key);
        if (!indents.has(key)) settleIndent(key, (viewOf(key)?.state ?? state).doc.toString());
      }
      // Only what changed is set again (a new linter would check every tab again).
      const same = (k) => before?.[k] === next[k];
      const effectsFor = (key) => {
        const config = configFor(next, key);
        const effects = [theme.reconfigure(config.theme), wrap.reconfigure(config.wrap), whitespace.reconfigure(config.whitespace), tabs.reconfigure(config.tabs), gutter.reconfigure(config.gutter)];
        if (!same('problems')) effects.push(checks.reconfigure(config.checks));
        if (!same('indentGuides') || !same('bracketColors') || !same('stickyScroll')) effects.push(aids.reconfigure(config.aids));
        if (!same('breadcrumbs') || !same('breadcrumbsAuto')) effects.push(crumbs.reconfigure(config.crumbs));
        if (!same('minimap') || !same('dark')) effects.push(mini.reconfigure(config.minimap));
        if (keymapNow) effects.push(keysCfg.reconfigure(keymapNow));
        return effects;
      };
      const keymapNow = same('keyBindings') && same('keyPreset') ? null : editorKeymap(currentKeys(next));
      for (const [key, state] of states) if (!viewOf(key)) states.set(key, state.update({ effects: effectsFor(key) }).state);
      // The inline blame turned on or off: each pane looks again.
      const blame = same('gitBlame') ? [] : [refreshBlame.of(null)];
      if (active) view.dispatch({ effects: [...effectsFor(active), ...blame] });
      for (const p of extra) p.view.dispatch({ effects: [...effectsFor(p.key), ...blame] });
      if (active) report(view.state, active);
    },

    /**
     * The text a tab's file had at the last commit (files in a Git repository): its changed
     * lines get a bar next to the line numbers. null takes the bar away.
     */
    setGitBase(key, text) {
      const apply = (spec) => {
        const v = viewOf(key);
        if (v) v.dispatch(spec);
        else if (states.has(key)) states.set(key, states.get(key).update(spec).state);
      };
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state || bigKeys.has(key)) return;
      const has = Boolean(gitInfo(state)) || state.field(gitGutter[0], false) !== undefined;
      if (text === null) {
        if (has) apply({ effects: gitBar.reconfigure([]) });
        return;
      }
      if (!has) apply({ effects: gitBar.reconfigure(gitGutter) });
      apply({ effects: setGitBase.of(text) });
    },
    /**
     * A test file's tests and how the last run went (testGutter.js: { tests, states, failures }):
     * a mark at each test, failures with the problems. null takes them away.
     */
    setTestInfo(key, info) {
      const apply = (spec) => {
        const v = viewOf(key);
        if (v) v.dispatch(spec);
        else if (states.has(key)) states.set(key, states.get(key).update(spec).state);
      };
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state || bigKeys.has(key)) return;
      const has = hasTestGutter(state);
      if (!info) {
        if (has) apply({ effects: [testBar.reconfigure([]), problemsChanged.of(null)] });
        return;
      }
      // A field just added starts empty: the info goes in the next transaction.
      if (!has) apply({ effects: testBar.reconfigure(testGutter) });
      apply({ effects: setTestInfo.of(info) });
    },
    /** Does a tab have the test marks? */
    hasTests(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      return state ? hasTestGutter(state) : false;
    },
    /** A tab's test failures where edits since took them: [{ line, column, message, source }]. */
    testFailures(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state || !hasTestGutter(state)) return [];
      return testProblems(state).map((p) => {
        const line = state.doc.lineAt(p.from);
        return { line: line.number, column: p.from - line.from + 1, message: p.message, source: p.source };
      });
    },
    /**
     * A tab's breakpoints (debugGutter.js: [{ line, enabled?, condition?, logMessage?,
     * hitCondition?, verified? }]), shown in the gutter before the line numbers; null takes
     * the gutter away (a file that cannot be debugged).
     */
    setBreakpoints(key, list) {
      const apply = (spec) => {
        const v = viewOf(key);
        if (v) v.dispatch(spec);
        else if (states.has(key)) states.set(key, states.get(key).update(spec).state);
      };
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state || bigKeys.has(key)) return;
      const has = hasDebugGutter(state);
      if (!list) {
        if (has) apply({ effects: debugBar.reconfigure([]) });
        return;
      }
      // A field just added starts empty: the marks go in the next transaction.
      if (!has) apply({ effects: debugBar.reconfigure(debugGutter) });
      apply({ effects: setBreakpointMarks.of(list) });
    },
    /** A tab's breakpoints where edits took them: [{ line, … }]; null without the gutter. */
    breakpointsOf(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      return state && hasDebugGutter(state) ? breakpointsIn(state) : null;
    },
    /** The line a debugging run is paused on in a tab (0: none); the gutter must be there (setBreakpoints). */
    setPausedLine(key, line) {
      const v = viewOf(key);
      const state = v?.state ?? states.get(key);
      if (!state || !hasDebugGutter(state) || pausedLineOf(state) === (line || 0)) return;
      const spec = { effects: setPausedLine.of(line || 0) };
      if (v) {
        v.dispatch(spec);
        if (line && line <= v.state.doc.lines) v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.line(line).from, { y: 'center' }) });
      } else states.set(key, state.update(spec).state);
    },
    /** The line of a tab's cursor (1-based), or 0. */
    cursorLine(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      return state ? state.doc.lineAt(state.selection.main.head).number : 0;
    },
    /** { base, changes } of a tab's file against the last commit, or null. */
    gitChanges(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      return state ? gitInfo(state) : null;
    },
    /**
     * The change since the last commit whose mark is on `line` of a tab: { index, count, block,
     * line (its mark's), kind, removed, added }, or null.
     */
    gitChangeAt(key, line) {
      const state = viewOf(key)?.state ?? states.get(key);
      return state ? changeAt(state, line) : null;
    },
    /**
     * Puts the change at `line` of a shown tab back as it is at the last commit: one edit, so
     * Ctrl+Z brings it back. { line, kind } or null (no change there, read-only, not shown).
     */
    revertChange(key, line) {
      const v = viewOf(key);
      if (!v) return null;
      const done = revertChange(v, line);
      if (done) {
        v.focus();
        focusedView = v === view ? null : v;
      }
      return done;
    },
    /** Opens the peek under the change at `line` of a shown tab (false when none is there). */
    showChange(key, line) {
      const v = viewOf(key);
      if (!v || !showChange(v, line)) return false;
      v.focus();
      focusedView = v === view ? null : v;
      return true;
    },
    /** The line a tab's peek shows (0: closed); `close` closes it. */
    changePeek(key, { close = false } = {}) {
      const v = viewOf(key);
      const state = v?.state ?? states.get(key);
      const line = state ? peekLineOf(state) : 0;
      if (close && line && v) v.dispatch({ effects: peekChange.of(null) });
      return line;
    },
    /**
     * The next (1) or previous (-1) change since the last commit in the pane showing `key` (else
     * the one typed in last): the cursor goes there, and the peek with it when open. { index,
     * count } or null when nothing changed.
     */
    gotoChange(dir, key = null) {
      const { view: v } = key ? { view: viewOf(key) } : current();
      if (!v) return null;
      const moved = gotoChange(v, dir);
      if (moved) v.focus();
      return moved;
    },
    // ---- Git's conflict blocks (conflictView.js) ----
    /** The app's handler for a bar's Compare, merge view and model's merge: ({ key, action, index }). */
    setConflictHandler(fn) {
      conflictHandler = fn;
    },
    /** A tab's conflict blocks (shown or not): [{ index, start, end, line, endLine, labels, hasBase }]. */
    conflicts(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state) return [];
      return conflictsIn(state).map((c) => ({ index: c.index, start: c.start, end: c.end, line: state.doc.lineAt(c.start).number, endLine: state.doc.lineAt(Math.max(c.start, c.end - 1)).number, labels: c.labels, hasBase: Boolean(c.base) }));
    },
    /**
     * A conflict block of tab `key` with its texts: block `index`, else the one at the cursor (null
     * when there is none): { index, count, from, to, labels, op, ours, base, theirs, block, before,
     * after, line }.
     */
    conflictAt(key, index = null) {
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state) return null;
      const list = conflictsIn(state);
      const c = index == null ? conflictAtPos(state) : list[index];
      if (!c) return null;
      return { index: c.index, count: list.length, from: c.start, to: c.end, labels: c.labels, op: conflictInfoOf(state).op, ...conflictTexts(state, c) };
    },
    /**
     * Resolves a conflict block as `how` ('ours', 'theirs', 'both'…): of tab `key` (else the pane
     * typed in last), block `index` (else the one at the cursor). One edit: Ctrl+Z brings the block
     * back. { key, index, left (the blocks still there) } or null.
     */
    resolveConflict(how, { key = null, index = null } = {}) {
      const k = key ?? current().key;
      const state = viewOf(k)?.state ?? states.get(k);
      if (!state) return null;
      const i = index ?? conflictAtPos(state)?.index;
      const spec = i == null ? null : conflictResolution(state, i, how);
      if (!spec || !this.applyChanges(k, spec)) return null;
      return { key: k, index: i, left: conflictsIn(viewOf(k)?.state ?? states.get(k)).length };
    },
    /**
     * The next (1) or previous (-1) conflict block in the pane showing `key` (else the one typed in
     * last), wrapping round: the cursor goes to it. { key, index, count } or null when there is none.
     */
    gotoConflict(step, key = null) {
      const k = key ?? current().key;
      const v = viewOf(k);
      const moved = v ? gotoConflictIn(v, step) : null;
      if (!moved) return null;
      v.focus();
      focusedView = v === view ? null : v;
      return { key: k, ...moved };
    },
    /** What the app knows of a tab's conflicts: { op, compare, mergeView, model } (conflictView.js setConflictInfo). */
    setConflictInfo(key, info) {
      const spec = { effects: [setConflictInfo.of(info), problemsChanged.of(null)] };
      const v = viewOf(key);
      if (v) v.dispatch(spec);
      else if (states.has(key)) states.set(key, states.get(key).update(spec).state);
    },
    // ---- Blame (gitBlame.js) ----
    /** A tab's blame (git:blame's answer, or { status: 'big', size, max }), or null to take it away. */
    setBlame(key, data) {
      const v = viewOf(key);
      const spec = { effects: setBlame.of(data ?? null) };
      if (v) v.dispatch(spec);
      else if (states.has(key)) states.set(key, states.get(key).update(spec).state);
    },
    /** A tab's blame now (moved by edits), or null: { status, commits, lines, me, mapped, source, … }. */
    blameOf(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      return state ? blameOf(state) : null;
    },
    /** What blame says of a tab's line: { status, line, hash, commit, me, age, root, rel } (or big), or null. */
    blameAt(key, line) {
      const state = viewOf(key)?.state ?? states.get(key);
      return state ? blameAt(state, line) : null;
    },
    /** The blame column of a tab (before the line numbers): on or off. */
    setBlameColumn(key, on) {
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state || bigKeys.has(key) || this.hasBlameColumn(key) === Boolean(on)) return;
      const spec = { effects: blameBar.reconfigure(on ? blameCol : []) };
      const v = viewOf(key);
      if (v) v.dispatch(spec);
      else states.set(key, state.update(spec).state);
    },
    /** Does a tab show the blame column? */
    hasBlameColumn(key) {
      const state = viewOf(key)?.state ?? states.get(key);
      return Boolean(state && blameBar.get(state) === blameCol);
    },

    /** A tab's indentation: { tabs, size, source } (source: 'detected', 'editorconfig', 'chosen' or 'default'). */
    indentation: (key) => indentFor(key),

    /** Sets a tab's indentation ({ tabs, size, source }), or (null) goes back to what its text uses. */
    setIndentation(key, indent) {
      if (indent) indents.set(key, { tabs: Boolean(indent.tabs), size: indent.size || options.tabSize, source: indent.source ?? 'chosen' });
      else {
        indents.delete(key);
        const state = viewOf(key)?.state ?? states.get(key);
        if (state) settleIndent(key, state.doc.toString(), { fresh: true });
      }
      const effects = tabs.reconfigure(configFor(options, key).tabs);
      const v = viewOf(key);
      if (v) v.dispatch({ effects });
      else if (states.has(key)) states.set(key, states.get(key).update({ effects }).state);
      if (key === active) report(view.state, key);
      return indentFor(key);
    },

    /** Changes a shown tab's line indentation to tabs or spaces (the tab's size), as an edit you can undo. */
    convertIndentation(key, toTabs) {
      const v = viewOf(key);
      if (!v) return false;
      const { size } = indentFor(key);
      const changes = [];
      for (let n = 1; n <= v.state.doc.lines; n++) {
        const line = v.state.doc.line(n);
        const lead = /^[ \t]*/.exec(line.text)[0];
        if (!lead) continue;
        const next = convertIndent(lead, { toTabs, size });
        if (next !== lead) changes.push({ from: line.from, to: line.from + lead.length, insert: next });
      }
      if (changes.length) v.dispatch({ changes, userEvent: 'input' });
      this.setIndentation(key, { tabs: toTabs, size, source: indents.get(key)?.source === 'editorconfig' ? 'editorconfig' : 'chosen' });
      return changes.length;
    },

    /**
     * Forgets a tab's state (its text and undo history). `save: false` lets go of edits still
     * waiting to be passed on (a locked file whose text came back from elsewhere).
     */
    drop(key, { save = true } = {}) {
      if (save) flush(key);
      else {
        clearTimeout(pending.get(key));
        pending.delete(key);
      }
      bigKeys.delete(key);
      indents.delete(key);
      // hide() keeps the active tab's state, so hide first, then forget it; the view keeps
      // nothing of it either (a locked file's text is let go of when it locks again).
      if (key === active) {
        this.hide();
        view.setState(EditorState.create({ doc: '' }));
      }
      takeOut(key, { keep: false });
      states.delete(key);
      scroll.delete(key);
      onDrop?.(key);
    },

    // ---- Language servers (lsp.js) ----
    /** Puts a language server's extensions in a tab (shown or not); [] takes them out. */
    setLanguageServer(key, extensions) {
      const effects = server.reconfigure(extensions);
      if (viewOf(key)) viewOf(key).dispatch({ effects });
      else if (states.has(key)) states.set(key, states.get(key).update({ effects }).state);
    },
    /** Where a position of a shown tab is on screen ({ left, right, top, bottom }), or null. */
    coordsAt(key, pos) {
      const v = viewOf(key);
      return v ? v.coordsAtPos(Math.min(pos, v.state.doc.length)) : null;
    },
    /** A tab's editor state (shown or not), or null. */
    stateOf: (key) => viewOf(key)?.state ?? states.get(key) ?? null,
    /** The view showing a tab, if one does. */
    viewFor: (key) => viewOf(key),
    /** Problems again now (a server reported); a tab not shown gets them when shown. */
    refreshProblems(key) {
      const v = viewOf(key);
      if (!v) return;
      v.dispatch({ effects: problemsChanged.of(null) });
      forceLinting(v);
    },
    /** Applies changes ({ changes, userEvent… }, as for dispatch) to a tab shown or not, as an edit Ctrl+Z takes back. */
    applyChanges(key, spec) {
      const v = viewOf(key);
      if (v) {
        v.dispatch(spec);
        return true;
      }
      if (!states.has(key)) return false;
      const tr = states.get(key).update(spec);
      states.set(key, tr.state);
      if (tr.docChanged) {
        pending.set(key, null);
        flush(key, true);
      }
      return true;
    },

    /**
     * Puts a tab's text back to `text` when it is still `expected` (an Undo of an edit made
     * elsewhere), as an edit Ctrl+Z takes back; shown or not. False when it changed since.
     */
    restoreText(key, expected, text) {
      const state = viewOf(key)?.state ?? states.get(key);
      if (!state || state.doc.toString() !== expected) return false;
      const changes = minimalChange(expected, text);
      return changes ? this.applyChanges(key, { changes, userEvent: 'input' }) : true;
    },

    /** Marks the passage being read aloud in a tab ({ from, to }, or null to clear) and scrolls to it. */
    highlightReading(key, range) {
      const shown = viewOf(key);
      const isActive = Boolean(shown);
      const state = shown ? shown.state : states.get(key);
      if (!state) return;
      const len = state.doc.length;
      const r = range && { from: Math.min(range.from, len), to: Math.min(range.to, len) };
      const effects = [setReading.of(r && r.to > r.from ? r : null)];
      if (isActive && r && r.to > r.from) effects.push(EditorView.scrollIntoView(r.from, { y: 'center' }));
      if (isActive) shown.dispatch({ effects });
      else states.set(key, state.update({ effects }).state);
    },

    /** The text and selection of the pane typed in last: { key, text, from, to } (for reading aloud). */
    snapshot() {
      const { key, view: v } = current();
      if (!key) return null;
      const { main } = v.state.selection;
      return { key, text: v.state.doc.toString(), from: main.from, to: main.to };
    },

    flushAll() {
      for (const key of [...pending.keys()]) flush(key);
    },

    run(name, { focus = true } = {}) {
      const command = COMMANDS[name];
      const { key, view: v } = current();
      if (!command || !key) return false;
      if (focus) v.focus();
      return command(v);
    },

    /** A key pressed in the pane typed in last ({ key, shiftKey, ctrlKey, altKey }), as the keyboard would: the edit bar's keys. */
    pressKey(init) {
      const { key, view: v } = current();
      return key ? pressOn(v, init) : false;
    },

    /** The edit bar's Ctrl: the next character typed comes as Ctrl+it; `onUsed` is called then (null: dropped). */
    armCtrl(onUsed) {
      ctrlArmed = onUsed ?? null;
    },

    /** Types `text` in the pane typed in last, through the input handlers (so brackets close as typed). */
    typeText(text) {
      const { key, view: v } = current();
      if (!key || v.state.readOnly) return false;
      return replay(v, { type: 'text', text });
    },

    /** What Copy takes in the pane typed in last: the selection, or the cursor's line ({ text, ranges }). */
    clipText() {
      const { key, view: v } = current();
      return key ? clipRanges(v.state) : null;
    },

    /** Cut, once its text is on the clipboard: removes what Copy takes. */
    cut() {
      const { key, view: v } = current();
      if (!key || v.state.readOnly) return false;
      const { ranges } = clipRanges(v.state);
      if (!ranges.length) return false;
      v.dispatch({ changes: ranges, scrollIntoView: true, userEvent: 'delete.cut' });
      return true;
    },

    /** Paste: `text` in place of the selection (at each cursor). */
    paste(text) {
      const { key, view: v } = current();
      if (!key || v.state.readOnly || !text) return false;
      v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input.paste' });
      return true;
    },

    /** Brings the cursor of the pane typed in last into view (the edit bar took the status bar's place). */
    revealCursor() {
      const { key, view: v } = current();
      if (key) v.dispatch({ effects: EditorView.scrollIntoView(v.state.selection.main.head, { y: 'nearest', yMargin: 24 }) });
    },

    /** Whether the pane typed in last can be changed (not read-only). */
    canEdit() {
      const { key, view: v } = current();
      return Boolean(key) && !v.state.readOnly;
    },

    /** Moves the cursor to a line (1-based) and column, centering it. */
    reveal(line, column = 1, length = 0) {
      const doc = view.state.doc;
      const l = doc.line(Math.max(1, Math.min(line, doc.lines)));
      const from = Math.min(l.from + column - 1, l.to);
      view.dispatch({ selection: EditorSelection.single(from, Math.min(from + length, l.to)), effects: EditorView.scrollIntoView(from, { y: 'center' }) });
      view.focus();
    },

    selectionText() {
      const { state } = current().view;
      return state.selection.ranges.map((r) => state.sliceDoc(r.from, r.to)).join('\n');
    },

    /** The pane typed in last (or the one showing `of`), for code navigation: { key, text, pos, language, symbols }. */
    codeContext(of = null) {
      const { key, view: v } = of ? { key: of, view: viewOf(of) } : current();
      if (!key || !v) return null;
      const { state } = v;
      return { key, text: state.doc.toString(), pos: state.selection.main.head, selection: state.sliceDoc(state.selection.main.from, state.selection.main.to), language: state.facet(languageName), symbols: outlineOf(state) };
    },

    /**
     * The comments tab `key` shows (comments.js: placed in its text by their quotes), `active` the
     * one whose card is open. Kept with the tab's state when it is not in a view.
     */
    setComments(key, list, active = null) {
      const effects = setCommentsEffect.of({ list, active });
      const v = viewOf(key);
      if (v) v.dispatch({ effects });
      else if (states.has(key)) states.set(key, states.get(key).update({ effects }).state);
    },
    /** The comments of tab `key` where they are now (moved with what was typed). */
    commentsOf(key) {
      const st = viewOf(key)?.state ?? states.get(key);
      return st ? commentsIn(st) : [];
    },
    /** The comments of tab `key` (the pane typed in last) holding the cursor, innermost first. */
    commentsAtCursor(key = null) {
      const { key: k, view: v } = key ? { key, view: viewOf(key) } : current();
      const st = v?.state ?? states.get(k);
      if (!st) return [];
      const at = st.selection.main.head;
      return commentsIn(st).filter((c) => !c.resolved && c.from <= at && c.to >= at).sort((a, b) => a.to - a.from - (b.to - b.from)).map((c) => c.id);
    },
    /** Tab `key`'s text and selection: { key, text, from, to }. */
    textAndSelection(key = null) {
      const { key: k, view: v } = key ? { key, view: viewOf(key) } : current();
      const st = v?.state ?? states.get(k);
      if (!st) return null;
      return { key: k, text: st.doc.toString(), from: st.selection.main.from, to: st.selection.main.to, tokens: st.languageDataAt('commentTokens', st.selection.main.head)[0] ?? null };
    },
    /** Where on the screen position `pos` of tab `key` is (its view's coordinates), or null. */
    coordsIn(key, pos) {
      const v = viewOf(key);
      return v ? v.coordsAtPos(Math.min(pos, v.state.doc.length)) : null;
    },

    /** Calls `fn` each time the text of tab `key` changes in a view (typing, a reload); returns how to stop. */
    watchText(key, fn) {
      if (!textWatchers.has(key)) textWatchers.set(key, new Set());
      textWatchers.get(key).add(fn);
      return () => textWatchers.get(key)?.delete(fn);
    },

    /** Puts the cursor at `pos` in the pane typed in last (or the one showing `of`), scrolling only as far as it needs. */
    placeCursor(pos, of = null) {
      const { key, view: v } = of ? { key: of, view: viewOf(of) } : current();
      if (!key || !v) return;
      const at = Math.max(0, Math.min(pos, v.state.doc.length));
      v.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: 'select' });
    },

    /** Selects `ranges` ([{ from, to }]) in the pane typed in last (or the one showing `of`), the one at `main` as the main one. */
    selectRanges(ranges, main = 0, of = null) {
      const { key, view: v } = of ? { key: of, view: viewOf(of) } : current();
      if (!key || !v || !ranges.length) return;
      v.dispatch({ selection: EditorSelection.create(ranges.map((r) => EditorSelection.range(r.from, r.to)), main), effects: EditorView.scrollIntoView(ranges[main].from, { y: 'center' }), userEvent: 'select' });
      v.focus();
    },

    focus: () => view.focus(),
    get active() {
      return active;
    },
  };
}
