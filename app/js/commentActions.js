// Comments on files, the app's side (0.65; comments.js the data, commentView.js the editor's marks,
// commentStore.js where they are kept, ui/comments.js the card and the panel): adding one (on the
// selection, else the line), replying, resolving, deleting (with Undo), the model's reply in a thread
// and its review as comments, keeping their places as the text changes, and the file copied with
// them (in the text as the language's comments, or listed at the end). Never for a file locked with
// a password or encrypted: neither the comments nor the text go anywhere. app.js makes it on each
// render with what it shares, and puts its functions on `actions`.
import {
  addNote, cleanReply, commentsList, commentsWithin, deleteComment, editNote, liveComments, moveComment, newComment, openComments, parseReview,
  removeNote, replyMessages, reviewMessages, setResolved, withComment, withComments,
} from './comments.js';
import { commentsOf, keepsComments, saveComments } from './commentStore.js';
import { parseKey, store } from './store.js';
import { isContentPath, isRemotePath } from './where.js';
import { dismissToast } from './ui/components.js';

const MOVED_MS = 1200;
const moving = new Map(); // tab key → timer (commentsMoved)

export function createCommentActions({ host, actions, toast, setCommentCard, setPanel, getSettings, llmClient, askReady, isPrivate, tabName, isMarkdown }) {
  const h = () => host();
  const who = () => getSettings().device || '';
  const modelName = () => getSettings().llm?.chatModel || 'the model';

  /** Why tab `key` cannot have comments, or ''. */
  const notHere = (key) => {
    if (!key || !keepsComments(key)) return 'Open a file first: comments are on a file’s text.';
    if (isPrivate(key)) return 'A file locked with a password or encrypted has no comments: they would be kept readable beside it.';
    const k = parseKey(key);
    if (k.kind === 'disk' && store.diskTab(k.path)?.doc) return 'Comments are on text: show the document “As text” first.';
    return '';
  };
  const keyNow = (key) => key ?? h()?.textAndSelection()?.key ?? store.session.active;
  const listOf = (key) => commentsOf(key);
  // The comments where they are now: the editor's places (moved with what was typed) over what is kept.
  const placedOf = (key) => {
    const here = new Map((h()?.commentsOf(key) ?? []).map((c) => [c.id, c]));
    return listOf(key).map((c) => {
      const p = here.get(c.id);
      return p && !c.deleted ? { ...c, from: p.from, to: p.to, line: p.line, ...(p.orphan ? { orphan: true } : {}) } : c;
    });
  };
  const find = (key, id) => listOf(key).find((c) => c.id === id && !c.deleted);
  const put = (key, c) => saveComments(key, withComment(listOf(key), c));
  const cardAt = (key, pos) => {
    const r = h()?.coordsIn(key, pos);
    return r ? { x: r.left, y: r.bottom + 4 } : null;
  };

  /** Ctrl+Alt+M: a new comment on the selection (else the line); on a comment with nothing selected, its thread. */
  const addComment = (key = null) => {
    const ctx = h()?.textAndSelection(key);
    const k = ctx?.key ?? keyNow(key);
    const why = notHere(k);
    if (why) return toast(why);
    if (!ctx) return toast('Open the file in the editor first.');
    if (ctx.from === ctx.to) {
      const ids = h().commentsAtCursor(k);
      if (ids.length) return setCommentCard({ key: k, ids, at: cardAt(k, ctx.from) });
    }
    // What it will be on: the selection, else the line's words (as newComment takes them).
    const on = newComment(ctx.text, ctx.from, ctx.to, '-', {});
    setCommentCard({ key: k, ids: [], draft: { from: ctx.from, to: ctx.to, quote: on?.quote ?? '' }, at: cardAt(k, ctx.from) });
  };
  /** The card's new comment written. */
  const saveNewComment = (card, text) => {
    const ctx = h()?.textAndSelection(card.key);
    if (!ctx || !text.trim()) return;
    const c = newComment(ctx.text, card.draft.from, card.draft.to, text, { who: who() });
    put(card.key, c);
    setCommentCard({ ...card, ids: [c.id], draft: null });
  };
  /** The comments starting on a line (its mark in the gutter), or those given. */
  const showComments = (key, ids, at = null) => {
    if (!ids?.length) return;
    const c = find(key, ids[0]);
    setCommentCard({ key, ids, at: at ?? (c ? cardAt(key, c.from) : null) });
  };
  const reply = (key, id, text) => {
    const c = find(key, id);
    if (c && text.trim()) put(key, addNote(c, text, { who: who() }));
  };
  const resolve = (key, id, on = true) => {
    const c = find(key, id);
    if (!c) return;
    put(key, setResolved(c, on));
    if (on) toast('Resolved: it is kept, folded away in the Comments panel.', { timeout: 4000, action: { label: 'Undo', run: () => put(key, setResolved(find(key, id) ?? c, false)) } });
  };
  const remove = (key, id) => {
    const c = find(key, id);
    if (!c) return;
    put(key, deleteComment(c));
    toast('Comment deleted', { timeout: 6000, action: { label: 'Undo', run: () => put(key, { ...c, updated: new Date(Date.now() + 1).toISOString() }) } });
  };
  const editNoteOf = (key, id, noteId, text) => {
    const c = find(key, id);
    if (c) put(key, editNote(c, noteId, text));
  };
  const removeNoteOf = (key, id, noteId) => {
    const c = find(key, id);
    if (c) put(key, removeNote(c, noteId));
  };

  const modelBusy = new Set();
  /** The model writes its reply in comment `id`'s thread (the lines around it and the thread go to it). */
  const askModel = async (key, id) => {
    const why = notHere(key);
    if (why) return toast(why);
    if (!askReady()) return toast('Connect a model that answers at once in Settings → Model, and it can answer in comments.', { action: { label: 'Settings', run: () => actions.showSettings() } });
    const c = find(key, id);
    const ctx = h()?.textAndSelection(key);
    if (!c || !ctx || modelBusy.has(id)) return;
    modelBusy.add(id);
    setCommentCard((card) => (card ? { ...card, asking: id } : card));
    try {
      const answer = cleanReply(await llmClient().chat({ model: getSettings().llm.chatModel, purpose: 'comment', messages: replyMessages({ name: tabName(key), text: ctx.text, comment: c }) }));
      if (!answer) throw new Error('its answer was empty');
      put(key, addNote(find(key, id) ?? c, answer, { by: 'model', who: modelName() }));
    } catch (err) {
      toast(`The model did not answer: ${err.message}`, { kind: 'error', timeout: 8000 });
    } finally {
      modelBusy.delete(id);
      setCommentCard((card) => (card ? { ...card, asking: null } : card));
    }
  };
  /** The model reads the file (or the selection) and leaves its comments on exact pieces of it. */
  const reviewWithComments = async (key = null, { focus = '' } = {}) => {
    const k = keyNow(key);
    const why = notHere(k);
    if (why) return toast(why);
    if (!askReady()) return toast('Connect a model that answers at once in Settings → Model, and it can review the file with comments.', { action: { label: 'Settings', run: () => actions.showSettings() } });
    const ctx = h()?.textAndSelection(k);
    if (!ctx?.text.trim()) return toast('The file is empty.');
    h().flushAll?.();
    toast('The model is reading the file and writing its comments…', { key: 'comment-review', timeout: 180000 });
    let reply = '';
    try {
      reply = await llmClient().chat({ model: getSettings().llm.chatModel, purpose: 'comment', messages: reviewMessages({ name: tabName(k), text: ctx.text, focus, existing: openComments(listOf(k)) }) });
    } catch (err) {
      dismissToast('comment-review');
      return toast(`The model did not review it: ${err.message}`, { kind: 'error', timeout: 10000 });
    }
    dismissToast('comment-review');
    const now = h()?.textAndSelection(k)?.text ?? ctx.text;
    const found = parseReview(reply, now);
    if (!found.length) return toast('The model left no comments.', { timeout: 5000 });
    const made = found.map((f) => newComment(now, f.from, f.to, f.text, { by: 'model', who: modelName() }));
    saveComments(k, [...listOf(k), ...made]);
    setPanel('comments');
    toast(`${made.length} comment${made.length === 1 ? '' : 's'} from the model`, { timeout: 6000, action: { label: 'Undo', run: () => saveComments(k, listOf(k).map((c) => (made.some((m) => m.id === c.id) ? deleteComment(c) : c))) } });
  };

  /**
   * The editor moved comments with the text: a comment whose own words were edited (or deleted)
   * keeps its new words as its quote, a moment after typing stops. Moves alone are not written:
   * the quote finds them again.
   */
  const commentsMoved = (key) => {
    clearTimeout(moving.get(key));
    moving.set(
      key,
      setTimeout(() => {
        moving.delete(key);
        const placed = new Map((h()?.commentsOf(key) ?? []).map((c) => [c.id, c]));
        const ctx = h()?.textAndSelection(key);
        if (!ctx || !placed.size) return;
        let changed = false;
        const list = listOf(key).map((c) => {
          const p = placed.get(c.id);
          if (!p || c.deleted) return c;
          const words = ctx.text.slice(p.from, p.to);
          if (words === c.quote || (p.orphan && p.from === p.to)) return c;
          changed = true;
          return moveComment(c, ctx.text, p.from, p.to);
        });
        if (changed) saveComments(key, list);
      }, MOVED_MS),
    );
  };

  /** Tab `key`'s text with its comments: `mode` 'inline' | 'end' (resolved ones left out). */
  const textWithComments = (key, mode = 'end') => {
    const ctx = h()?.textAndSelection(key);
    const text = ctx?.text ?? '';
    return withComments(text, placedOf(key), { mode, tokens: ctx?.tokens, markdown: isMarkdown(key), name: tabName(key) });
  };
  const copyWithComments = async (key = null, mode = 'end') => {
    const k = keyNow(key);
    const why = notHere(k);
    if (why) return toast(why);
    const n = openComments(placedOf(k)).length;
    await navigator.clipboard.writeText(textWithComments(k, mode));
    toast(n ? `Copied with its ${n} comment${n === 1 ? '' : 's'} ${mode === 'inline' ? 'in the text' : 'listed at the end'}` : 'Copied (it has no open comments)');
  };
  /** The selection with the comments on it listed after it. */
  const copySelectionWithComments = async (key = null) => {
    const ctx = h()?.textAndSelection(key);
    if (!ctx || ctx.from === ctx.to) return copyWithComments(key, 'end');
    const within = commentsWithin(placedOf(ctx.key), ctx.from, ctx.to).filter((c) => !c.resolved);
    const text = ctx.text.slice(ctx.from, ctx.to);
    await navigator.clipboard.writeText(within.length ? `${text}\n\n--- Comments (${within.length}) ---\n${commentsList(within)}\n` : text);
    toast(within.length ? `Copied with its ${within.length} comment${within.length === 1 ? '' : 's'}` : 'Copied (no comments on it)');
  };
  /** The comments alone, as a list. */
  const copyCommentsList = async (key = null) => {
    const k = keyNow(key);
    const list = openComments(placedOf(k));
    if (!list.length) return toast('No open comments on this file.');
    await navigator.clipboard.writeText(`Comments on ${tabName(k)} (${list.length}):\n${commentsList(list)}\n`);
    toast('The comments are on the clipboard');
  };
  /** For Claude: a file here by its path (Claude Code reads it) and the comments listed; the rest with its text. */
  const copyForClaudeWithComments = async (key = null) => {
    const k = keyNow(key);
    const why = notHere(k);
    if (why) return toast(why);
    const p = parseKey(k);
    const list = openComments(placedOf(k));
    if (p.kind === 'disk' && !isRemotePath(p.path) && !isContentPath(p.path)) {
      const quoted = /\s/.test(p.path) ? `"${p.path}"` : p.path;
      await navigator.clipboard.writeText(`${quoted}\n\nComments on it (${list.length}), by line:\n${commentsList(list)}\n`);
      return toast('The path and its comments are on the clipboard: paste them into Claude');
    }
    await navigator.clipboard.writeText(`${tabName(k)}:\n\`\`\`\n${h()?.textAndSelection(k)?.text ?? ''}\n\`\`\`\n\nComments on it (${list.length}), by line:\n${commentsList(list)}\n`);
    toast(`${tabName(k)} and its comments are on the clipboard: paste them into Claude`);
  };
  const countOf = (key) => (key && keepsComments(key) && !isPrivate(key) ? openComments(listOf(key)).length : 0);
  const allOf = (key) => (key && keepsComments(key) && !isPrivate(key) ? liveComments(placedOf(key)) : []);

  return {
    commentsAllowed: (key) => !notHere(key),
    commentsWhy: notHere,
    addComment,
    saveNewComment,
    openComments: showComments,
    replyComment: reply,
    resolveComment: resolve,
    deleteComment: remove,
    editCommentNote: editNoteOf,
    removeCommentNote: removeNoteOf,
    askModelInComment: askModel,
    reviewWithComments,
    commentsMoved,
    textWithComments,
    copyWithComments,
    copySelectionWithComments,
    copyCommentsList,
    copyForClaudeWithComments,
    commentCount: countOf,
    commentsShown: allOf,
  };
}
