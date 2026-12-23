import { inline, parseRef } from './summary.js';

/** h('button', {class: 'primary', onclick}, 'Save'). Strings become text nodes, so model output is never HTML. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...solid(children));
  return node;
}
const solid = (children) => children.flat(Infinity).filter((child) => child != null && child !== false && child !== '');

/** replaceChildren that skips null and false, as h() does. */
export const fill = (node, ...children) => node.replaceChildren(...solid(children));

const ICONS = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5',
  folder: 'M3 6h6l2 2h10v11H3z',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0M6 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  youtube: 'M3 6h18v12H3zM10 9v6l5-3z',
  pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6',
  web: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  download: 'M12 4v11M7 11l5 5 5-5M4 20h16',
  retry: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  send: 'M4 12l16-8-6 16-3-7z',
  stop: 'M7 7h10v10H7z',
  back: 'M15 5l-7 7 7 7',
  coffee: 'M4 9h13v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM17 11h2a2 2 0 0 1 0 5h-2M8 3v3M13 3v3',
  heart: 'M12 20s-8-4.6-8-10.7A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3C20 15.4 12 20 12 20z',
  share: 'M18 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6M6 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 16a3 3 0 1 0 0 6 3 3 0 0 0 0-6M8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  sidebar: 'M3 5h18v14H3zM9 5v14',
  chat: 'M4 5h16v11H9l-5 4z',
  doc: 'M5 3h10l4 4v14H5zM8 9h5M8 13h8M8 17h8',
  more: 'M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  expand: 'M7 9l5-5 5 5M7 15l5 5 5-5',
  shrink: 'M7 4l5 5 5-5M7 20l5-5 5 5',
  check: 'M5 12l5 5 9-10',
  blank: '',
  users: 'M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M2 20c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M18 14c2.5.5 4 2.5 4 6',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
export const iconButton = (name, label, onclick, props) =>
  h('button', { class: 'icon-button', type: 'button', title: label, 'aria-label': label, onclick, ...props }, icon(name));

export const refButton = (label, onRef) =>
  h('button', { class: 'ref', type: 'button', onclick: () => onRef?.(parseRef(label)) }, label);

/** Inline marks, bold, code and clickable [12:34] or [p.4] markers. */
export const rich = (text, onRef) =>
  inline(text).map((piece) => {
    if (piece.type === 'ref') return refButton(piece.text, onRef);
    return piece.type === 'text' ? piece.text : h({ mark: 'mark', bold: 'strong', code: 'code' }[piece.type], {}, piece.text);
  });

/** Paragraphs, headings and flat lists: all that a chat reply needs. */
export function blocks(text, onRef) {
  const out = [];
  for (const line of text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').split(/\r?\n/)) {
    const heading = line.match(/^#+\s+(.*)$/);
    const item = line.match(/^\s*(?:([-*•])|\d+[.)])\s+(.*)$/);
    if (heading) out.push(h('h4', {}, rich(heading[1], onRef)));
    else if (item) {
      const tag = item[1] ? 'UL' : 'OL';
      if (out.at(-1)?.tagName !== tag) out.push(h(tag.toLowerCase()));
      out.at(-1).append(h('li', {}, rich(item[2], onRef)));
    } else if (line.trim()) out.push(h('p', {}, rich(line, onRef)));
  }
  return out;
}

/**
 * A popup menu under `button`. Calling it again closes it. Outside clicks and Escape close it (popover),
 * arrow keys, Home and End move between entries. `items` are {icon, label, run}; falsy ones are skipped.
 */
export function menu(button, items) {
  // A click on the button light-dismisses the popover first, but the node is still here: do not reopen.
  if (button.menuBox?.isConnected) return void button.menuBox.remove();
  const box = h('div', { class: 'menu', role: 'menu', popover: 'auto' },
    items.filter(Boolean).map((item) => h('button', { type: 'button', role: 'menuitem', tabindex: '-1', onclick: () => { close(); item.run(); } },
      item.icon && icon(item.icon), h('span', {}, item.label))));
  const close = () => {
    box.remove();
    button.setAttribute('aria-expanded', 'false');
    button.focus();
  };
  box.addEventListener('toggle', (event) => {
    if (event.newState !== 'closed') return;
    box.remove();
    button.setAttribute('aria-expanded', 'false');
  });
  box.addEventListener('keydown', (event) => {
    const entries = [...box.children];
    const at = entries.indexOf(document.activeElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (event.key === 'Tab') return close();
    if (next === undefined) return;
    event.preventDefault();
    entries.at(next % entries.length).focus();
  });
  button.menuBox = box;
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'true');
  // Inside a dialog the menu has to live in the dialog, or it could not be clicked.
  (button.closest('dialog') ?? document.body).append(box);
  box.showPopover();
  // Below the button and right-aligned to it, above it when there is no room, never outside the window.
  const at = button.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = box;
  const top = at.bottom + 4 + height <= innerHeight ? at.bottom + 4 : Math.max(8, at.top - 4 - height);
  box.style.left = Math.max(8, Math.min(at.right - width, innerWidth - width - 8)) + 'px';
  box.style.top = top + 'px';
  box.style.transformOrigin = top > at.top ? 'top right' : 'bottom right';
  box.firstChild?.focus({ preventScroll: true });
}

let hide;
export function toast(message, action) {
  const box = document.getElementById('toast');
  fill(box, message, action && h('button', { type: 'button', onclick: () => { box.className = ''; action.run(); } }, action.label));
  box.className = 'show';
  clearTimeout(hide);
  hide = setTimeout(() => (box.className = ''), action ? 6000 : 3000);
}

/** Modal form. Resolves to its FormData as an object, or null when dismissed. */
export function dialog({ title, body, ok, cancel, danger }) {
  return new Promise((resolve) => {
    const form = h('form', { method: 'dialog' },
      h('h3', {}, title),
      body,
      h('div', { class: 'row end' },
        cancel && h('button', { type: 'button', onclick: () => box.close() }, cancel),
        h('button', { class: danger ? 'danger' : 'primary', value: 'ok' }, ok)));
    const box = h('dialog', {
      onclose: () => {
        resolve(box.returnValue === 'ok' ? Object.fromEntries(new FormData(form)) : null);
        box.remove();
      },
    }, form);
    document.body.append(box);
    box.showModal();
  });
}

export function download(name, content, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  h('a', { href: url, download: name.replace(/[\\/:*?"<>|]+/g, ' ').trim() }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Draws a {text, children} tree left to right. */
export function drawMap(root) {
  const NS = 'http://www.w3.org/2000/svg';
  const style = getComputedStyle(document.body);
  const color = (name) => style.getPropertyValue(name).trim();
  const probe = h('span', { style: 'display:none' });
  document.body.append(probe);
  // Resolve light-dark() to plain colors so the exported image keeps them.
  const resolve = (name) => ((probe.style.color = color(name)), getComputedStyle(probe).color);
  const [ink, paper, line, fillColor, onFill, tint] = ['--ink', '--page', '--edge', '--fill', '--on-fill', '--tint'].map(resolve);
  probe.remove();

  const font = "13px 'Pretendard Variable', system-ui, sans-serif";
  const pen = document.createElement('canvas').getContext('2d');
  pen.font = font;
  const HEIGHT = 30;
  const GAP = 12;
  const columns = [];
  const nodes = [];
  let row = 0;
  (function place(node, depth, parent) {
    const box = { text: node.text, depth, parent, width: pen.measureText(node.text).width + 24 };
    columns[depth] = Math.max(columns[depth] ?? 0, box.width);
    nodes.push(box);
    const kids = node.children.map((child) => place(child, depth + 1, box));
    box.y = kids.length ? (kids[0].y + kids.at(-1).y) / 2 : row++ * (HEIGHT + GAP);
    return box;
  })(root, 0, null);
  const left = columns.map((_, i) => 16 + columns.slice(0, i).reduce((sum, width) => sum + width + 48, 0));
  const width = left.at(-1) + columns.at(-1) + 16;
  const height = row * (HEIGHT + GAP) - GAP + 32;

  const make = (tag, attributes, text) => {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (text) node.textContent = text;
    return node;
  };
  const svg = make('svg', { xmlns: NS, width, height, viewBox: `0 0 ${width} ${height}`, role: 'img' });
  svg.append(make('rect', { width, height, fill: paper }));
  for (const { depth, y, parent } of nodes) {
    if (!parent) continue;
    const x1 = left[parent.depth] + parent.width;
    const x2 = left[depth];
    const [y1, y2] = [parent.y, y].map((value) => value + 16 + HEIGHT / 2);
    const mid = (left[depth - 1] + columns[depth - 1] + x2) / 2;
    svg.append(make('path', { d: `M${x1} ${y1}H${mid - 12}C${mid} ${y1} ${mid} ${y2} ${mid + 12} ${y2}H${x2}`, fill: 'none', stroke: line, 'stroke-width': 1, 'stroke-opacity': 0.6 }));
  }
  for (const { text, depth, y, width: w } of nodes) {
    const x = left[depth];
    // The root is filled and its branches are tinted; the leaves are only text.
    if (depth < 2) svg.append(make('rect', { x, y: y + 16, width: w, height: HEIGHT, rx: 8, fill: depth ? tint : fillColor }));
    svg.append(make('text', { x: x + 12, y: y + 16 + 20, textLength: w - 24, lengthAdjust: 'spacingAndGlyphs', fill: depth ? ink : onFill, style: `font:${font}` }, text));
  }
  return svg;
}

export async function svgToPng(svg) {
  const { width, height } = svg.viewBox.baseVal;
  const copy = svg.cloneNode(true);
  copy.setAttribute('width', width * 2);
  copy.setAttribute('height', height * 2);
  const image = new Image();
  image.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await image.decode();
  const canvas = new OffscreenCanvas(width * 2, height * 2);
  canvas.getContext('2d').drawImage(image, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}
