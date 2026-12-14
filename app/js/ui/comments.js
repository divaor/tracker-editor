// Comments on files, what is drawn (0.65; commentActions.js does the work): the card by the text
// (a new comment, or a line's threads: replies, Resolve, Delete, the model's answer) and the
// Comments panel (every comment of the file, open or resolved; Add, Review with the model, Copy with
// the comments).
import { html, useEffect, useLayoutEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { Icon } from './icons.js';
import { MenuButton } from './menu.js';
import { liveComments, liveNotes } from '../comments.js';
import { timeAgo } from '../format.js';

const authorOf = (n) => (n.by === 'model' ? n.who || 'The model' : n.by === 'claude' ? 'Claude' : 'You');
const clip = (s, max = 90) => {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/** A text box that sends with Enter (Shift+Enter: a new line) and grows with what is typed. */
function Writer({ placeholder, label, onSend, onCancel, autoFocus = false, initial = '', send = 'Send' }) {
  const [text, setText] = useState(initial);
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(160, el.scrollHeight + 2)}px`;
    el.style.overflowY = el.scrollHeight > 160 ? 'auto' : 'hidden';
  }, [text]);
  const go = () => {
    if (!text.trim()) return;
    onSend(text.trim());
    setText('');
  };
  return html`<div class="comment-writer">
    <textarea ref=${ref} rows="1" value=${text} placeholder=${placeholder} aria-label=${label} spellcheck=${true}
      onInput=${(e) => setText(e.currentTarget.value)}
      onKeyDown=${(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          go();
        } else if (e.key === 'Escape' && onCancel) {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }} />
    <div class="comment-writer-row">
      ${onCancel && html`<button type="button" class="btn ghost sm" onClick=${onCancel}>Cancel</button>`}
      <button type="button" class="btn primary sm" disabled=${!text.trim()} onClick=${go}>${send}</button>
    </div>
  </div>`;
}

function Note({ note, onEdit, onRemove }) {
  const [editing, setEditing] = useState(false);
  if (editing) return html`<div class="comment-note editing"><${Writer} label="Edit the comment" placeholder="The comment" initial=${note.text} autoFocus send="Save" onSend=${(t) => (onEdit(t), setEditing(false))} onCancel=${() => setEditing(false)} /></div>`;
  return html`<div class="comment-note ${note.by}">
    <div class="comment-note-head">
      <span class="comment-author">${note.by === 'model' && html`<${Icon} name="sparkle" size=${12} />`}${authorOf(note)}</span>
      <span class="muted small" title=${note.edited ? `Edited ${new Date(note.edited).toLocaleString()}` : new Date(note.at).toLocaleString()}>${timeAgo(note.at)}${note.edited ? ' · edited' : ''}</span>
      ${note.by === 'me' &&
      html`<span class="comment-note-tools">
        <button type="button" class="icon-btn xs" aria-label="Edit" title="Edit" onClick=${() => setEditing(true)}><${Icon} name="edit" size=${12} /></button>
        <button type="button" class="icon-btn xs" aria-label="Delete this note" title="Delete this note" onClick=${onRemove}><${Icon} name="trash" size=${12} /></button>
      </span>`}
    </div>
    <div class="comment-text">${note.text}</div>
  </div>`;
}

/** One comment: what it is on, its notes, a reply, Resolve, the model's answer, Delete. */
export function Thread({ fileKey, comment, actions, canAsk, asking, focusReply = false }) {
  const notes = liveNotes(comment);
  return html`<div class="comment-thread ${comment.resolved ? 'resolved' : ''}" data-comment=${comment.id}>
    <div class="comment-quote" title=${comment.quote}>
      <span class="comment-line">Line ${comment.line}</span>
      ${comment.orphan ? html`<em class="muted">Its text is gone from the file</em>` : comment.quote ? html`<q>${clip(comment.quote, 70)}</q>` : null}
    </div>
    ${notes.map((n) => html`<${Note} key=${n.id} note=${n} onEdit=${(t) => actions.editCommentNote(fileKey, comment.id, n.id, t)} onRemove=${() => actions.removeCommentNote(fileKey, comment.id, n.id)} />`)}
    ${asking === comment.id && html`<p class="muted small comment-asking"><${Icon} name="sparkle" size=${12} />The model is writing its answer…</p>`}
    <${Writer} label="Reply" placeholder=${comment.resolved ? 'Reply (opens it again)' : 'Reply'} autoFocus=${focusReply}
      onSend=${(t) => (comment.resolved && actions.resolveComment(fileKey, comment.id, false), actions.replyComment(fileKey, comment.id, t))} />
    <div class="comment-actions">
      <button type="button" class="btn ghost sm" onClick=${() => actions.resolveComment(fileKey, comment.id, !comment.resolved)}>
        <${Icon} name=${comment.resolved ? 'undo' : 'check'} size=${14} />${comment.resolved ? 'Open again' : 'Resolve'}
      </button>
      ${canAsk &&
      html`<button type="button" class="btn ghost sm" disabled=${asking === comment.id} title="The model answers in this thread (the lines around it and the thread go to it)" onClick=${() => actions.askModelInComment(fileKey, comment.id)}>
        <${Icon} name="sparkle" size=${14} />Ask the model
      </button>`}
      <span class="spacer" />
      <button type="button" class="icon-btn sm danger" aria-label="Delete the comment" title="Delete the comment (with its replies)" onClick=${() => actions.deleteComment(fileKey, comment.id)}><${Icon} name="trash" size=${14} /></button>
    </div>
  </div>`;
}

/**
 * The card by the text: a new comment on the selection (card.draft), or the threads card.ids
 * (a line's mark clicked, Ctrl+Alt+M on a comment). Escape or a click elsewhere closes it.
 */
export function CommentCard({ card, comments, actions, canAsk, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  const threads = (card.ids ?? []).map((id) => comments.find((c) => c.id === id)).filter(Boolean);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const a = card.at ?? { x: innerWidth / 2 - r.width / 2, y: innerHeight / 3 };
    let top = a.y;
    if (top + r.height > innerHeight - 8) top = Math.max(8, a.y - r.height - 28);
    setPos({ left: Math.max(8, Math.min(a.x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(top, innerHeight - r.height - 8)) });
  }, [card.at?.x, card.at?.y, threads.length, Boolean(card.draft)]);
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onClose(true);
    };
    const away = (e) => {
      if (ref.current?.contains(e.target) || e.target.closest?.('.cm-comment-mark, .menu, .toast')) return;
      onClose(false);
    };
    addEventListener('keydown', key, true);
    addEventListener('pointerdown', away, true);
    return () => (removeEventListener('keydown', key, true), removeEventListener('pointerdown', away, true));
  }, [onClose]);
  // Its threads all gone (deleted here or elsewhere): nothing left to show.
  useEffect(() => {
    if (!card.draft && card.ids?.length && !threads.length) onClose(false);
  }, [threads.length]);
  return html`<div class="comment-card" ref=${ref} role="dialog" aria-label=${card.draft ? 'New comment' : 'Comments'} style=${pos ? { left: `${pos.left}px`, top: `${pos.top}px` } : { left: '0px', top: '0px', opacity: 0 }}>
    ${card.draft
      ? html`<div class="comment-thread new">
          ${card.draft.quote && html`<div class="comment-quote"><q>${clip(card.draft.quote, 70)}</q></div>`}
          <${Writer} label="New comment" placeholder="Comment… (Enter to save, Shift+Enter for a new line)" autoFocus send="Comment" onSend=${(t) => actions.saveNewComment(card, t)} onCancel=${() => onClose(true)} />
        </div>`
      : threads.map((c, i) => html`<${Thread} key=${c.id} fileKey=${card.key} comment=${c} actions=${actions} canAsk=${canAsk} asking=${card.asking} focusReply=${i === 0 && card.focus === 'reply'} />`)}
  </div>`;
}

/** Every comment of the open file (Ctrl+Shift+Alt+M or the status bar's count): open ones, resolved ones folded. */
export function CommentsPanel({ name, fileKey, comments, actions, canAsk, why, onClose }) {
  const [showResolved, setShowResolved] = useState(false);
  const all = liveComments(comments);
  const open = all.filter((c) => !c.resolved);
  const resolved = all.filter((c) => c.resolved);
  const shown = showResolved ? resolved : open;
  const copyItems = () => [
    { label: 'Copy the file with its comments listed at the end', icon: 'copy', run: () => actions.copyWithComments(fileKey, 'end') },
    { label: 'Copy the file with its comments in the text', icon: 'code', hint: 'As the language’s own comments, above their lines', run: () => actions.copyWithComments(fileKey, 'inline') },
    { label: 'Copy only the comments', icon: 'list', run: () => actions.copyCommentsList(fileKey) },
    { label: 'Copy for Claude with the comments', icon: 'claude', run: () => actions.copyForClaudeWithComments(fileKey) },
  ];
  return html`<aside class="panel comments-panel" aria-label="Comments">
    <div class="panel-head">
      <h2><${Icon} name="chat" size=${16} />Comments</h2>
      <span class="spacer" />
      ${!why && html`<button type="button" class="btn sm" title="On the selection, else the line (Ctrl+Alt+M)" onClick=${() => actions.addComment(fileKey)}><${Icon} name="plus" size=${14} />Add</button>`}
      ${!why && canAsk && html`<button type="button" class="btn sm" title="The model reads the file and leaves its comments on exact pieces of it" onClick=${() => actions.reviewWithComments(fileKey)}><${Icon} name="sparkle" size=${14} />Review</button>`}
      ${!why && all.length > 0 && html`<${MenuButton} label="Copy with the comments" icon="copy" items=${copyItems} />`}
      <button type="button" class="icon-btn sm" aria-label="Close" onClick=${onClose}><${Icon} name="x" size=${16} /></button>
    </div>
    <div class="panel-body">
      ${why
        ? html`<p class="muted small">${why}</p>`
        : html`<p class="muted small">${all.length ? `${open.length} open${resolved.length ? `, ${resolved.length} resolved` : ''} in ${name}` : `No comments on ${name} yet. Select some text and press Ctrl+Alt+M (or right-click → Add a comment).`}</p>
          ${resolved.length > 0 &&
          html`<div class="segmented comments-filter" role="group" aria-label="Which comments">
            <button type="button" aria-pressed=${!showResolved} onClick=${() => setShowResolved(false)}>Open (${open.length})</button>
            <button type="button" aria-pressed=${showResolved} onClick=${() => setShowResolved(true)}>Resolved (${resolved.length})</button>
          </div>`}
          <div class="comments-list">
            ${shown.map((c) => {
              const [first, ...rest] = liveNotes(c);
              return html`<button type="button" class="comment-row ${c.resolved ? 'resolved' : ''} ${c.orphan ? 'orphan' : ''}" key=${c.id} onClick=${() => actions.revealComment(fileKey, c.id)}>
                <span class="comment-row-head"><span class="comment-line">Line ${c.line}</span>${c.orphan ? html`<em class="muted small">its text is gone</em>` : html`<q>${clip(c.quote, 50)}</q>`}</span>
                <span class="comment-row-text"><b>${authorOf(first)}:</b> ${clip(first.text, 140)}</span>
                ${rest.length > 0 && html`<span class="muted small">${rest.length} repl${rest.length === 1 ? 'y' : 'ies'} · last by ${authorOf(rest.at(-1))}</span>`}
              </button>`;
            })}
          </div>`}
    </div>
  </aside>`;
}
