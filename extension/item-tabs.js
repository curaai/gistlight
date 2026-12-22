// The tabs of an item that only show the summary: timeline, article and map.
import { blocks, download, drawMap, h, icon, iconButton, refButton, rich, svgToPng } from './lib/dom.js';
import { parseRef } from './lib/summary.js';
import { t } from './lib/context.js';

/** Sections that open and close. `closed` holds the indexes of the closed ones and is kept by the caller. */
export function timeline(content, closed, jump, title) {
  const sections = content.timeline.map((group, i) => {
    const ref = group.ref && parseRef(group.ref);
    return h('details', { class: 'topic', open: !closed.has(i), 'data-s': ref && 's' in ref && String(ref.s), ontoggle: (event) => { closed[event.target.open ? 'delete' : 'add'](i); label(); } },
      h('summary', {}, h('h3', {}, group.ref && refButton(group.ref, jump), h('span', {}, rich(group.text, jump))), icon('down')),
      h('ul', {}, group.body.map((point) => h('li', {}, point.ref && refButton(point.ref, jump), h('span', {}, rich(point.text, jump))))));
  });
  if (!sections.length) return [];
  const all = h('button', { type: 'button', class: 'quiet', onclick: () => {
    const open = closed.size > 0;
    closed.clear();
    sections.forEach((section, i) => {
      if (!open) closed.add(i);
      section.open = open;
    });
    label();
  } });
  function label() {
    all.replaceChildren(icon(closed.size ? 'expand' : 'shrink'), closed.size ? t('모두 펼치기', 'Expand all') : t('모두 접기', 'Collapse all'));
  }
  label();
  return [h('div', { class: 'row topics-head ' + (title ? 'spread' : 'end') }, title && h('h2', {}, title), all), ...sections];
}

/** The article, with a table of contents when it has three sections or more. `reveal` scrolls to a node. */
export function article(content, jump, reveal) {
  const sections = content.article.map((group) =>
    h('section', { class: 'article' }, group.text && h('h3', {}, rich(group.text, jump)), blocks(group.body.join('\n'), jump)));
  const headings = sections.map((section) => section.querySelector(':scope > h3')).filter(Boolean);
  const toc = headings.length >= 3 && h('nav', { class: 'contents', 'aria-label': t('목차', 'Table of contents') },
    h('b', {}, t('목차', 'Contents')),
    h('ol', {}, headings.map((heading) => h('li', {}, h('button', { type: 'button', class: 'quiet', onclick: () => reveal(heading) }, heading.textContent)))));
  return toc ? [toc, ...sections] : sections;
}

/** `state.zoom` is kept by the caller. */
export function map(content, item, state) {
  if (!content.map) return [];
  const svg = drawMap(content.map);
  const { width, height } = svg.viewBox.baseVal;
  const label = h('output');
  const scale = (value) => {
    state.zoom = Math.min(3, Math.max(0.25, value));
    svg.setAttribute('width', width * state.zoom);
    svg.setAttribute('height', height * state.zoom);
    label.textContent = Math.round(state.zoom * 100) + '%';
  };
  scale(state.zoom);
  return [
    h('div', { class: 'row end tools' },
      iconButton('minus', t('축소', 'Zoom out'), () => scale(state.zoom - 0.25)),
      label,
      iconButton('plus', t('확대', 'Zoom in'), () => scale(state.zoom + 0.25)),
      iconButton('retry', t('원래 크기', 'Reset zoom'), () => scale(1)),
      iconButton('download', t('이미지로 저장 (.png)', 'Save as image (.png)'), async () => download(item.title + '.png', await svgToPng(svg)))),
    h('div', { class: 'map' }, svg),
  ];
}
