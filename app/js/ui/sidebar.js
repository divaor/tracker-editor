import { Component, html, useEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { timeAgo } from '../format.js';
import { isLocal, saveSettings } from '../settings.js';
import { fileKey, repoKey, store } from '../store.js';
import { projectKey } from '../tracker-model.js';
import { Icon } from './icons.js';
import { FileIcon } from './fileIcon.js';
import { ClearButton, ScopeBar, Segmented } from './components.js';
import { FoldersView } from './folders.js';
import { Splitter } from './splitter.js';

const SORTS = [
  { id: 'recent', label: 'Recent' },
  { id: 'name', label: 'Name' },
  { id: 'project', label: 'Project' },
];

function tagCounts(rows) {
  const counts = new Map();
  for (const r of rows) for (const t of r.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// One list for the editor's files and the tracker's documents.
const fileRow = (f) => ({ key: fileKey(f.id), name: f.name, project: f.project, tags: f.tags, modifiedAt: f.modifiedAt, updatedAt: f.updatedAt, unsynced: f.dirty || f.pending, id: f.id, encrypted: f.encrypted || store.isLocked(f.id), snippet: f.snippet, language: f.language });
const docRow = (d) => ({ key: repoKey(d.path), name: d.name, project: d.project, tags: d.tags, modifiedAt: d.modifiedAt, updatedAt: d.modifiedAt, unsynced: store.repoTab(d.path)?.dirty, id: `r:${d.path}`, item: d.item.title });

const MODES = [
  { id: 'files', label: 'My files', icon: 'cloud' },
  { id: 'folders', label: 'Folders', icon: 'folder' },
];

/** Desktop: your files (synced) or folders on this computer (not synced). */
const ModeSwitch = ({ mode }) =>
  window.desktop?.folders && html`<${Segmented} small options=${MODES} value=${mode} onChange=${(id) => saveSettings({ sidebarMode: id })} label="Show" />`;

const SIDEBAR_MIN = 200;
const sidebarMax = () => Math.max(SIDEBAR_MIN, Math.min(960, innerWidth - 360));

/** The handle on the sidebar's right edge (long names in folders): the width is kept in the settings. */
function SidebarResize() {
  const drag = useRef({ start: 0, width: 0 });
  const app = () => document.querySelector('.app');
  return html`<${Splitter} className="sidebar-resize" label="Resize the sidebar"
    onStart=${() => {
      drag.current.start = drag.current.width = document.querySelector('.sidebar')?.offsetWidth ?? 288;
    }}
    onMove=${(delta) => {
      drag.current.width = Math.round(Math.max(SIDEBAR_MIN, Math.min(sidebarMax(), drag.current.start + delta)));
      app()?.style.setProperty('--sidebar', `${drag.current.width}px`);
    }}
    onEnd=${() => saveSettings({ sidebarWidth: drag.current.width })}
    onReset=${() => (app()?.style.removeProperty('--sidebar'), saveSettings({ sidebarWidth: 0 }))} />`;
}

export function Sidebar({ files, docs, projects, settings, activeKey, openKeys = [], actions }) {
  if (window.desktop?.folders && settings.sidebarMode === 'folders') {
    return html`<aside class="sidebar folders" aria-label="Folders">
      <div class="sidebar-top"><${ModeSwitch} mode="folders" /></div>
      <${FoldersView} settings=${settings} activeKey=${activeKey} openKeys=${openKeys} actions=${actions} />
      <${SidebarResize} />
    </aside>`;
  }
  return html`<${FileSidebar} files=${files} docs=${docs} projects=${projects} settings=${settings} activeKey=${activeKey} actions=${actions} />`;
}

function FileSidebar({ files, docs, projects, settings, activeKey, actions }) {
  const [filter, setFilter] = useState('');
  const [tag, setTag] = useState(null);
  const [sort, setSort] = useState('recent');
  const byKey = new Map(projects.map((p) => [p.key, p]));
  const q = filter.trim().toLowerCase();
  const rows = [...files.map(fileRow), ...docs.map(docRow)];
  const shown = rows
    .filter((r) => !tag || r.tags.some((t) => t.toLowerCase() === tag.toLowerCase()))
    .filter((r) => !q || [r.name, r.project, r.item ?? '', ...r.tags].some((s) => s.toLowerCase().includes(q)))
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      if (sort === 'project') return (a.project || '￿').localeCompare(b.project || '￿') || a.name.localeCompare(b.name, undefined, { numeric: true });
      return (b.modifiedAt > a.modifiedAt ? 1 : b.modifiedAt < a.modifiedAt ? -1 : 0) || (b.updatedAt > a.updatedAt ? 1 : -1);
    });
  const tags = tagCounts(rows);
  const trashCount = store.trash().length;
  return html`<aside class="sidebar" aria-label="Files">
    <div class="sidebar-top">
      <${ModeSwitch} mode="files" />
      <${ScopeBar} scope=${settings.projectScope} projects=${projects} onChange=${(scope) => saveSettings({ projectScope: scope })} />
      <div class="sidebar-filter">
        <${Icon} name="search" size=${15} />
        <input value=${filter} onInput=${(e) => setFilter(e.currentTarget.value)} placeholder=${`Filter ${rows.length} file${rows.length === 1 ? '' : 's'}`} aria-label="Filter files"
          onKeyDown=${(e) => e.key === 'Escape' && filter && (e.preventDefault(), e.stopPropagation(), setFilter(''))} />
        <${ClearButton} value=${filter} onClear=${() => setFilter('')} label="Clear the filter" />
      </div>
      ${tags.length > 0 &&
      html`<div class="sidebar-tags">
        ${tags.slice(0, 18).map(
          ([t, n]) => html`<button type="button" key=${t} class="tag ${tag === t ? 'active' : ''}" aria-pressed=${tag === t} onClick=${() => setTag(tag === t ? null : t)}>#${t} <span class="muted">${n}</span></button>`,
        )}
      </div>`}
      <${Segmented} small options=${SORTS} value=${sort} onChange=${setSort} label="Sort files" />
    </div>
    <${FileList} rows=${shown} sort=${sort} byKey=${byKey} plain=${settings.fileIcons === false} activeKey=${activeKey} actions=${actions} resetKey=${`${q}|${tag}|${sort}|${settings.projectScope.join(',')}`}>
      ${!shown.length &&
      html`<p class="muted small empty-list">${rows.length ? 'No files match.' : 'No files here yet.'}${
        settings.projectScope.length ? html` <button type="button" class="btn link" onClick=${() => saveSettings({ projectScope: [] })}>Show all projects</button>` : ''
      }</p>`}
    <//>
    <div class="sidebar-foot">
      <button type="button" class="btn sm" onClick=${() => actions.newFile()}><${Icon} name="plus" size=${15} />New</button>
      <button type="button" class="btn sm" aria-label="New locked file" title="New file locked with a password: asked for every time it opens" onClick=${() => actions.newLockedFile()}><${Icon} name="lock" size=${15} /></button>
      <button type="button" class="btn sm" onClick=${() => actions.openFromDisk()}><${Icon} name="upload" size=${15} />Import</button>
      <button type="button" class="btn sm trash-btn" aria-label="Trash" title="Deleted files: restore them" onClick=${() => actions.openDialog({ type: 'trash' })}>
        <${Icon} name="trash" size=${15} />${trashCount > 0 && html`<span class="count">${trashCount}</span>`}
      </button>
    </div>
    <${SidebarResize} />
  </aside>`;
}

// The list draws ROWS_AT_ONCE rows, and more as it is scrolled near its end; each row draws
// again only when something it shows changed. Until 0.63.1 every note and tracker document was a
// row in the page (thousands, tens of thousands of elements), all drawn again on each change.
const ROWS_AT_ONCE = 150;

function FileList({ rows, sort, byKey, plain, activeKey, actions, resetKey, children }) {
  const [limit, setLimit] = useState(ROWS_AT_ONCE);
  const list = useRef(null);
  const end = useRef(null);
  const reset = useRef(resetKey);
  // Another filter, tag, sort or scope: from the top again (scrolled there too, or the end of
  // the shorter list would be in sight and draw more at once).
  if (reset.current !== resetKey) {
    reset.current = resetKey;
    if (limit !== ROWS_AT_ONCE) setLimit(ROWS_AT_ONCE);
    if (list.current) list.current.scrollTop = 0;
  }
  const more = rows.length > limit;
  useEffect(() => {
    if (!more || !end.current || typeof IntersectionObserver !== 'function') return;
    // A new observer after each step: it says at once whether the end is still near (a fast scroll).
    const watch = new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && setLimit((n) => n + ROWS_AT_ONCE), { root: list.current, rootMargin: '0px 0px 800px 0px' });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [more, limit]);
  let lastProject = null;
  return html`<div class="file-list" ref=${list}>
    ${rows.slice(0, limit).map((f) => {
      const project = f.project ? byKey.get(projectKey(f.project)) : null;
      const header = sort === 'project' && f.project !== lastProject;
      lastProject = f.project;
      return html`
        ${header && html`<div class="file-group" key=${`g-${f.project}`}>${f.project ? html`<span class="project-dot" style=${{ '--pc': project?.color }} />${f.project}` : 'No project'}</div>`}
        <${FileRow} key=${f.key} id=${f.id} name=${f.name} language=${f.language} encrypted=${f.encrypted} snippet=${f.snippet} unsynced=${Boolean(f.unsynced) && !isLocal()} item=${f.item}
          project=${sort !== 'project' ? f.project : ''} color=${project?.color} tags=${f.tags} ago=${timeAgo(f.modifiedAt)} active=${activeKey === f.key} plain=${plain} actions=${actions} />
      `;
    })}
    ${more && html`<div class="file-list-more" ref=${end} aria-hidden="true">${(rows.length - limit).toLocaleString()} more…</div>`}
    ${children}
  </div>`;
}

const sameTags = (a, b) => a === b || (a.length === b.length && a.every((t, i) => t === b[i]));

/** One file or tracker document; drawn again only when what it shows changed. */
class FileRow extends Component {
  shouldComponentUpdate(next) {
    const now = this.props;
    for (const k in next) if (k !== 'tags' && next[k] !== now[k]) return true;
    return !sameTags(now.tags, next.tags);
  }

  render({ id, name, language, encrypted, snippet, unsynced, item, project, color, tags, ago, active, plain, actions }) {
    return html`<button type="button" class="file-row ${active ? 'active' : ''}" onClick=${() => actions.openFile(id)} title=${item ? `${name} · from the tracker: ${item}` : name}>
      <span class="file-row-main">
        <${FileIcon} name=${name} language=${language} size=${16} plain=${plain} />
        <span class="file-name">${encrypted && html`<${Icon} name="lock" size=${12} />`}${snippet && html`<${Icon} name="snippet" size=${12} />`}${name}</span>
        ${unsynced && html`<span class="tab-dot" title="Not synced yet" />`}
      </span>
      ${item && html`<span class="file-item"><${Icon} name="doc" size=${13} /><span>${item}</span></span>`}
      <span class="file-meta">
        ${project && html`<span class="mini-project"><span class="project-dot" style=${{ '--pc': color }} />${project}</span>`}
        ${tags.slice(0, 3).map((t) => html`<span class="mini-tag" key=${t}>#${t}</span>`)}
        <span class="spacer" />
        <span class="muted">${ago}</span>
      </span>
    </button>`;
  }
}
