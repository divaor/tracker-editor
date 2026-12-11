import { html, useLayoutEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { Icon } from './icons.js';

// Items left out (false) and the separators they leave at the ends or next to each other.
export function tidyItems(items) {
  const out = [];
  for (const item of items ?? []) {
    if (!item || (item.separator && (!out.length || out.at(-1).separator))) continue;
    out.push(item);
  }
  if (out.at(-1)?.separator) out.pop();
  return out;
}

const childrenOf = (item) => tidyItems(typeof item.items === 'function' ? item.items() : item.items);
const isLeaf = (item) => item && !item.separator && !item.heading && !item.items;

/**
 * A submenu item (0.59): `items` (a list, false ones left out) under one row with ▸. None left:
 * null; one: that item itself (a submenu of one is a detour); `keep` keeps it a submenu anyway.
 */
export function submenu(label, icon, items, { hint, keep = false, key } = {}) {
  const list = tidyItems(items).filter((item, i, all) => !(item.separator && i === all.length - 1));
  const real = list.filter((item) => !item.separator && !item.heading);
  if (!real.length) return null;
  if (real.length === 1 && !keep) return real[0];
  return { label, icon, items: list, hint, key };
}

/** Every item a person can run, submenus opened out, with their submenu's name before them (the filter). */
export function flatItems(items, trail = []) {
  const out = [];
  for (const item of tidyItems(items)) {
    if (item.separator || item.heading) continue;
    if (item.items) out.push(...flatItems(childrenOf(item), [...trail, item.label]));
    else out.push(trail.length ? { ...item, path: trail, key: `${trail.join('›')}›${item.key ?? item.label}` } : item);
  }
  return out;
}

// Touch screens and narrow windows open a submenu in the menu's own place (with a way back);
// elsewhere it opens beside its row.
const inPlace = () => matchMedia?.('(pointer: coarse)').matches || innerWidth < 640;

function Row({ item, index, onRun, onOpen, onHover, open }) {
  const sub = Boolean(item.items);
  return html`<button type="button" role="menuitem" class="menu-item ${item.danger ? 'danger' : ''} ${sub ? 'has-sub' : ''} ${open ? 'sub-open' : ''}" disabled=${item.disabled}
    title=${item.hint} data-index=${index} aria-haspopup=${sub ? 'menu' : undefined} aria-expanded=${sub ? Boolean(open) : undefined}
    onClick=${(e) => (sub ? onOpen(e.currentTarget, true) : onRun(item))}
    onPointerEnter=${(e) => e.pointerType === 'mouse' && onHover(sub ? e.currentTarget : null)}>
    ${item.icon ? html`<${Icon} name=${item.icon} size=${15} />` : html`<span class="menu-icon" />`}<span>${item.path ? html`<span class="menu-path">${item.path.join(' › ')} › </span>` : ''}${item.label}</span>${item.hint && !sub && html`<span class="menu-hint">${item.hint}</span>`}${item.checked && html`<${Icon} name="check" size=${14} />`}${sub && html`<${Icon} name="chevronRight" size=${14} />`}
  </button>`;
}

/**
 * One list of items: the menu itself, or a submenu beside its row (`anchor`: the row's rect, `side`
 * the parent's). Rows with `items` open their submenu on a click, Enter, → or a short hover.
 */
function Panel({ items, label, at, anchor, parentRect, onRun, onDrill, back, className = '', filter, depth = 0, register, keepOpen }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(at ? { left: at.x, top: at.y } : { left: -9999, top: 0 });
  const [open, setOpen] = useState(null); // { index, rect, focus }
  const [query, setQuery] = useState('');
  const hover = useRef(0);
  const token = useRef({}); // this panel, so its leaving does not drop a newer panel's place
  const q = query.trim().toLowerCase();
  const shown = filter && q ? flatItems(items).filter((item) => `${(item.path ?? []).join(' ')} ${item.label}`.toLowerCase().includes(q)) : tidyItems(items);

  useLayoutEffect(() => {
    const el = ref.current;
    const r = el.getBoundingClientRect();
    let x;
    let y;
    if (anchor) {
      // Beside its row, on the side with room; level with it.
      x = anchor.right - 2;
      if (x + r.width > innerWidth - 8) x = (parentRect?.left ?? anchor.left) - r.width + 2;
      y = anchor.top - 6;
    } else {
      x = at.right ? at.x - r.width : at.x;
      y = at.above ? at.y - r.height : at.y;
    }
    setPos({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
    if (!anchor || anchor.focus) (el.querySelector('.menu-filter') ?? el.querySelector('button:not(:disabled)'))?.focus();
  }, []);
  // The open submenu closes (focus back on its row) from the outside: ← and Escape in it.
  register?.(depth, token.current, () => {
    if (!open) return false;
    // By its place among the items (separators and headings are not buttons).
    const row = ref.current?.querySelector(`:scope > button.menu-item[data-index="${open.index}"]`);
    setOpen(null);
    row?.focus();
    return true;
  });
  useLayoutEffect(
    () => () => {
      clearTimeout(hover.current);
      register?.(depth, token.current, null);
    },
    [],
  );

  const rows = shown;
  const openSub = (button, index, focus) => {
    clearTimeout(hover.current);
    setOpen({ index, rect: button.getBoundingClientRect(), focus });
  };
  const hoverRow = (button, index) => {
    clearTimeout(hover.current);
    if (open?.index === index) return;
    hover.current = setTimeout(() => (button ? openSub(button, index, false) : setOpen(null)), button ? 140 : 280);
  };
  const sub = open && rows[open.index]?.items ? rows[open.index] : null;

  return html`<div class="menu ${className} ${depth ? 'submenu' : ''}" role="menu" aria-label=${label} ref=${ref} data-depth=${depth}
      style=${{ left: `${pos.left}px`, top: `${pos.top}px` }} onPointerEnter=${() => (clearTimeout(hover.current), keepOpen?.())}>
      ${back && html`<button type="button" class="menu-item menu-back" onClick=${back.run}><${Icon} name="chevronLeft" size=${15} /><span>${back.label}</span></button><div class="menu-separator" role="separator" />`}
      ${filter &&
      html`<input class="menu-filter" type="search" placeholder="Filter" aria-label=${`Filter ${label}`} value=${query} spellcheck=${false} autocomplete="off"
        onInput=${(e) => (setQuery(e.currentTarget.value), setOpen(null))}
        onKeyDown=${(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const first = flatItems(shown).find((item) => !item.disabled);
          if (first) onRun(first);
        }} />`}
      ${filter && q && !shown.length && html`<div class="menu-heading" role="presentation">Nothing matches</div>`}
      ${rows.map((item, i) =>
        item.separator
          ? html`<div class="menu-separator" key=${`s${i}`} role="separator" />`
          : item.heading
            ? html`<div class="menu-heading" key=${item.key ?? `h${i}`} role="presentation">${item.color && html`<span class="view-dot" style=${{ '--gc': item.color }} />`}${item.label}</div>`
            : html`<${Row} key=${item.key ?? item.label} item=${item} index=${i} open=${open?.index === i} onRun=${onRun}
                onOpen=${(button, focus) => (onDrill ? onDrill(item) : openSub(button, i, focus))}
                onHover=${(button) => !onDrill && hoverRow(button, i)} />`,
      )}
    </div>
    ${sub &&
    html`<${Panel} key=${`sub${open.index}`} items=${childrenOf(sub)} label=${sub.label} anchor=${{ left: open.rect.left, right: open.rect.right, top: open.rect.top, focus: open.focus }}
      parentRect=${ref.current?.getBoundingClientRect()} onRun=${onRun} className=${className} depth=${depth + 1} register=${register}
      keepOpen=${() => clearTimeout(hover.current)} />`}`;
}

/**
 * A small menu at a point: { x, y }, or { x, y, right: true } to end at x
 * (under a button at the window's edge), `above: true` to end at y (over the status bar). Fixed, so bars that scroll sideways
 * do not clip it. Items: { label, icon?, run, disabled?, danger?, checked?, hint?, key? },
 * { label, icon?, items: [...] | () => [...] } (a submenu: beside its row, or in place on touch
 * screens with a way back; `submenu()` makes one), { separator: true } or { heading: true, label, color? }.
 * Closes on a choice, a click elsewhere or Escape (in a submenu: that submenu first).
 * `filter`: a field over a long list narrows it by label, submenus' items too (Enter takes the first match).
 */
export function Menu({ items, at, onClose, label = 'Menu', owner, className = '', filter = false }) {
  const root = useRef(null);
  const [trail, setTrail] = useState([]); // submenus opened in place (touch screens)
  const closers = useRef(new Map()); // depth → close that panel's open submenu
  const register = (depth, token, close) => {
    if (close) closers.current.set(depth, { token, close });
    else if (closers.current.get(depth)?.token === token) closers.current.delete(depth);
  };
  useLayoutEffect(() => {
    const el = root.current;
    // A press on the button that opened it is left to the button, which toggles.
    const onDown = (e) => !el.contains(e.target) && !owner?.current?.contains(e.target) && onClose();
    const panelOf = () => document.activeElement?.closest?.('.menu');
    const closeDeepest = () => {
      const depths = [...closers.current.keys()].sort((a, b) => b - a);
      for (const d of depths) if (closers.current.get(d)?.close()) return true;
      return false;
    };
    const onKey = (e) => {
      const panel = panelOf();
      const inside = panel && el.contains(panel);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (closeDeepest()) return;
        if (trailRef.current.length) return setTrail((t) => t.slice(0, -1));
        onClose();
        return;
      }
      if (!inside) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        if (document.activeElement?.classList.contains('menu-filter') && (e.key === 'Home' || e.key === 'End')) return;
        e.preventDefault();
        const buttons = [...panel.querySelectorAll(':scope > button:not(:disabled)')];
        const i = buttons.indexOf(document.activeElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
      if (e.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup') === 'menu') {
        e.preventDefault();
        document.activeElement.click();
      }
      if (e.key === 'ArrowLeft' && Number(panel.dataset.depth) > 0) {
        e.preventDefault();
        closers.current.get(Number(panel.dataset.depth) - 1)?.close();
      }
      if (e.key === 'ArrowLeft' && trailRef.current.length && !document.activeElement?.classList.contains('menu-filter')) {
        e.preventDefault();
        setTrail((t) => t.slice(0, -1));
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);
  const trailRef = useRef(trail);
  trailRef.current = trail;
  const take = (item) => {
    onClose();
    item.run();
  };
  const here = trail.at(-1);
  const drill = inPlace();
  return html`<div class="menu-root" ref=${root}>
    <${Panel} key=${`p${trail.length}`} items=${here ? childrenOf(here) : items} label=${here?.label ?? label} at=${at} onRun=${take} className=${className}
      filter=${filter && !here} register=${register}
      onDrill=${drill ? (item) => setTrail((t) => [...t, item]) : null}
      back=${here && { label: trail.length > 1 ? trail.at(-2).label : 'Back', run: () => setTrail((t) => t.slice(0, -1)) }} />
  </div>`;
}

/** A button that opens a Menu under it. `items` may be a function, called when it opens. */
export function MenuButton({ items, label, icon = 'more', className = 'icon-btn sm' }) {
  const [at, setAt] = useState(null);
  const button = useRef(null);
  const toggle = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(at ? null : { x: r.right, y: r.bottom + 4, right: true });
  };
  return html`<button type="button" ref=${button} class=${className} aria-label=${label} title=${label} aria-haspopup="menu" aria-expanded=${Boolean(at)} onClick=${toggle}>
      <${Icon} name=${icon} size=${16} />
    </button>
    ${at && html`<${Menu} items=${typeof items === 'function' ? items() : items} at=${at} label=${label} owner=${button}
        onClose=${() => {
          setAt(null);
          button.current?.focus();
        }} />`}`;
}
