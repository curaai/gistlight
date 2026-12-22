// A shared page: what goes into it, how it looks and how it travels in a link.
// No chrome.* here, because share/view.js runs on an ordinary website.
import { h as element } from './dom.js';
import { clock, inline, parse, parseRef } from './summary.js';

export const LIMIT = 2 * 1024 * 1024; // of a link's content after decompression
export const LONG = 30000; // characters of a link

const TYPES = ['youtube', 'pdf', 'web', 'note', 'folder', 'chat', 'doc', 'section'];
export const webUrl = (value) => typeof value === 'string' && /^https?:\/\//i.test(value) && URL.canParse(value);
const string = (value) => (typeof value === 'string' ? value : '');
const array = (value) => (Array.isArray(value) ? value : []);

/** A node {type, title, url, by, text, raw, lines, links, messages, parts} with every field checked. */
export function clean(node, depth = 0) {
  if (depth > 8 || !TYPES.includes(node?.type)) throw new Error('Not a shared page');
  const out = { type: node.type, title: string(node.title) };
  for (const key of ['by', 'text', 'raw']) if (string(node[key])) out[key] = node[key];
  if (webUrl(node.url)) out.url = node.url;
  if (node.lines) out.lines = array(node.lines).map((line) => ({ x: string(line?.x), ...(Number.isFinite(line?.s) && { s: line.s }), ...(Number.isFinite(line?.p) && { p: line.p }) }));
  if (node.links) out.links = array(node.links).map((link) => ({ title: string(link?.title), ...(webUrl(link?.url) && { url: link.url }) }));
  if (node.messages) out.messages = array(node.messages).map((message) => ({ role: message?.role === 'user' ? 'user' : 'assistant', content: string(message?.content) }));
  if (node.parts) out.parts = array(node.parts).map((part) => clean(part, depth + 1));
  return out;
}

// ---------- links ----------

const pipe = (bytes, stream) => new Blob([bytes]).stream().pipeThrough(stream).getReader();

export async function encode(page) {
  const reader = pipe(JSON.stringify(page), new CompressionStream('deflate-raw'));
  let binary = '';
  for (let chunk; !(chunk = await reader.read()).done; ) for (const byte of chunk.value) binary += String.fromCharCode(byte);
  return '1.' + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Throws on a broken link, and on content above `limit`, without unpacking the rest. */
export async function decode(code, limit = LIMIT) {
  if (!code.startsWith('1.')) throw new Error('Unknown link');
  const binary = atob(code.slice(2).replaceAll('-', '+').replaceAll('_', '/'));
  const reader = pipe(Uint8Array.from(binary, (char) => char.charCodeAt(0)), new DecompressionStream('deflate-raw'));
  const text = new TextDecoder('utf-8', { fatal: true });
  let json = '';
  for (let size = 0, chunk; !(chunk = await reader.read()).done; ) {
    size += chunk.value.length;
    if (size > limit) {
      reader.cancel();
      throw Object.assign(new Error('Too large'), { code: 'large' });
    }
    json += text.decode(chunk.value, { stream: true });
  }
  return clean(JSON.parse(json));
}

/** The page without the given fields, at every level. */
export const without = (page, keys) => ({
  ...Object.fromEntries(Object.entries(page).filter(([key]) => !keys.includes(key))),
  ...(page.parts && { parts: page.parts.map((part) => without(part, keys)) }),
});

const has = (page, key) => Boolean(page[key]) || Boolean(page.parts?.some((part) => has(part, key)));

/** {url, left}: leaves out the script, then the article, until the link fits. `url` is null if it never does. */
export async function fit(page, viewer) {
  const left = [];
  for (const drop of [null, 'lines', 'article']) {
    if (drop) {
      if (!has(page, drop === 'article' ? 'raw' : drop)) continue;
      left.push(drop);
      // The article is one section of the summary reply.
      page = drop === 'article' ? withoutArticle(page) : without(page, [drop]);
    }
    const url = viewer + '#' + (await encode(page));
    if (url.length <= LONG) return { url, left };
  }
  return { url: null, left };
}

function withoutArticle(page) {
  let raw = page.raw;
  if (raw && /^[#*\s]*SUMMARY/m.test(raw)) raw = raw.replace(/^[#*\s]*ARTICLE[*:\s]*$[\s\S]*?(?=^[#*\s]*(?:MAP|QUESTIONS)[*:\s]*$|(?![\s\S]))/m, '');
  else raw = undefined; // a reply without the format is all article
  return { ...page, ...(page.raw && { raw }), ...(page.parts && { parts: page.parts.map(withoutArticle) }) };
}

// ---------- rendering ----------

// The token values and article type of docs/design.md, repeated: an exported file has no base.css and no network.
export const CSS = `
:root { color-scheme: light dark;
  --page: light-dark(#ffffff, #111113); --soft: light-dark(#f4f4f5, #1d1d21); --hover: light-dark(#eaeaec, #2a2a2f); --line: light-dark(#e9e9ec, #27272c);
  --ink: light-dark(#18181b, #f1f1f3); --muted: light-dark(#62626b, #a1a1aa); --now-soft: light-dark(#fff6dc, #262117); }
body { margin: 0; background: var(--page); color: var(--ink); font: 400 16px/28px system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; word-break: keep-all; overflow-wrap: anywhere; }
main { max-width: 68ch; margin: 0 auto; padding: 48px 20px 64px; }
h1, h2, h3, h4, h5 { margin: 32px 0 8px; text-wrap: balance; }
h1 { font-size: 26px; line-height: 34px; letter-spacing: -0.02em; margin: 0 0 12px; }
h2 { font-size: 22px; line-height: 30px; letter-spacing: -0.015em; margin-top: 48px; }
h3 { font-size: 18px; line-height: 26px; letter-spacing: -0.01em; }
h4, h5, h3.topic { font-size: 16px; line-height: 24px; font-weight: 650; letter-spacing: normal; margin: 24px 0 8px; }
p, ul, ol { margin: 0 0 16px; } p { text-wrap: pretty; }
ul, ol { padding-left: 24px; } li { margin: 4px 0; } li::marker { color: var(--muted); font-variant-numeric: tabular-nums; }
a { color: var(--ink); text-underline-offset: 3px; }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; border-radius: 4px; }
main > section + section { border-top: 1px solid var(--line); margin-top: 48px; }
section > :first-child { margin-top: 32px; }
.meta { color: var(--muted); font-size: 13px; line-height: 20px; margin: 0 0 4px; }
main > .meta:last-child { margin-top: 48px; padding-top: 16px; border-top: 1px solid var(--line); }
nav { margin: 32px 0; padding: 16px 0; border-block: 1px solid var(--line); font-size: 14px; line-height: 22px; }
nav b { color: var(--muted); font-size: 13px; }
nav ul { margin: 8px 0 0; padding: 0; list-style: none; }
.text { white-space: pre-line; }
.ref { color: var(--muted); font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; text-decoration: none; padding: 0 4px; margin-left: -4px; border-radius: 6px; }
a.ref:hover { color: var(--ink); background: var(--hover); }
/* a time stamp at the start of a line stands in its own column */
.at { padding-left: 72px; text-indent: -72px; }
.at > * { text-indent: 0; }
.at > .ref:first-child { display: inline-block; box-sizing: border-box; min-width: 72px; }
li.at { list-style: none; margin-left: -24px; }
mark { background: var(--now-soft); color: inherit; border-radius: 3px; padding: 1px 2px; box-decoration-break: clone; }
code { background: var(--soft); border-radius: 6px; padding: 1px 5px; font: 0.92em ui-monospace, Consolas, monospace; }
.message { margin: 16px 0; }
.message.user { width: fit-content; max-width: 85%; margin-left: auto; background: var(--soft); border-radius: 14px; padding: 8px 14px; white-space: pre-line; }
details { margin: 32px 0; border-top: 1px solid var(--line); padding-top: 16px; } summary { cursor: pointer; font-weight: 650; }
.lines { list-style: none; padding: 0; margin-top: 12px; white-space: pre-line; } .lines li { margin: 8px 0; } .lines li.at { margin-left: 0; }
@media print {
  :root { color-scheme: light; --page: #ffffff; }
  main { max-width: none; padding: 0; }
  h1, h2, h3, h4, h5, summary { break-after: avoid; }
  /* a closed script is printed too: nothing on this page can run to open it */
  details::details-content { content-visibility: visible; block-size: auto; }
  .message.user, code, mark { background: none; }
  .message.user { border: 1px solid var(--line); }
  mark { padding: 0; text-decoration: underline; text-decoration-thickness: 2px; }
  a { text-decoration: underline; }
}
`;

/** The page as DOM nodes, all text in text nodes. `words` are {key, script, contents}. */
export function render(page, words, h = element) {
  const anchor = (attributes, ...children) => h('a', attributes, ...children);
  const external = (href, ...children) => anchor({ href, target: '_blank', rel: 'noreferrer noopener' }, ...children);

  /** A time or page mark; a link to that second when the source is a video. */
  const mark = (label, node) => {
    const { s } = parseRef(label);
    if (node.type !== 'youtube' || s === undefined || !node.url) return h('span', { class: 'ref' }, label);
    const url = new URL(node.url);
    url.searchParams.set('t', s + 's');
    return anchor({ class: 'ref', href: url.href, target: '_blank', rel: 'noreferrer noopener' }, label);
  };
  const rich = (text, node) =>
    inline(text).map((piece) => {
      if (piece.type === 'ref') return mark(piece.text, node);
      return piece.type === 'text' ? piece.text : h({ mark: 'mark', bold: 'strong', code: 'code' }[piece.type], {}, piece.text);
    });
  /** Paragraphs, headings and flat lists. */
  const blocks = (text, node) => {
    const out = [];
    let items = null;
    for (const line of text.split(/\r?\n/)) {
      const item = line.match(/^\s*(?:([-*•])|\d+[.)])\s+(.*)$/);
      if (item) {
        const tag = item[1] ? 'ul' : 'ol';
        if (items?.tag !== tag) out.push((items = { tag, list: [] }));
        items.list.push(h('li', {}, rich(item[2], node)));
        continue;
      }
      items = null;
      const heading = line.match(/^#+\s+(.*)$/);
      if (heading) out.push(h('h5', {}, rich(heading[1], node)));
      else if (line.trim()) out.push(h('p', {}, rich(line, node)));
    }
    return out.map((block) => (block.list ? h(block.tag, {}, block.list) : block));
  };
  // With a time stamp the line starts with it, so that the stamps line up.
  const marked = (group, node) => [group.ref && mark(group.ref, node), group.ref && ' ', rich(group.text, node)];
  const at = (group, more = '') => ({ class: (group.ref ? 'at ' : '') + more });

  function body(node) {
    const { summary, timeline, article } = node.raw ? parse(node.raw) : { summary: [], timeline: [], article: [] };
    return [
      node.by && h('p', { class: 'meta' }, node.by),
      node.url && h('p', { class: 'meta' }, external(node.url, node.url)),
      node.text && h('div', { class: 'text' }, rich(node.text, node)),
      summary.length > 0 && [h('h3', {}, words.key), h('ol', {}, summary.map((line) => h('li', {}, rich(line, node))))],
      timeline.map((group) => [
        h('h3', at(group, 'topic'), marked(group, node)),
        h('ul', {}, group.body.map((point) => h('li', at(point), marked(point, node)))),
      ]),
      article.map((group) => [group.text && h('h3', {}, rich(group.text, node)), blocks(group.body.join('\n'), node)]),
      node.messages?.map((message) => h('div', { class: 'message ' + message.role }, message.role === 'user' ? message.content : blocks(message.content, node))),
      node.links?.length > 0 && h('ul', {}, node.links.map((link) => h('li', {}, link.url ? external(link.url, link.title || link.url) : link.title))),
      node.lines?.length > 0 &&
        h('details', {}, h('summary', {}, words.script), h('ul', { class: 'lines' }, node.lines.map((line) => {
          const label = line.s !== undefined ? clock(line.s) : line.p ? 'p.' + line.p : null;
          return h('li', { class: label ? 'at' : '' }, label && mark(label, node), label && ' ', line.x);
        }))),
    ];
  }

  // Folders and documents hold parts. Their headings get smaller as they go deeper.
  const part = (node, level, id) =>
    h('section', { id }, h('h' + Math.min(level, 4), {}, node.title), body(node), node.parts?.map((child, i) => part(child, level + 1, `${id}-${i}`)));
  const parts = page.parts ?? [];
  return [
    h('h1', {}, page.title),
    body(page),
    parts.length > 1 && h('nav', { 'aria-label': words.contents }, h('b', {}, words.contents), h('ul', {}, parts.map((child, i) => h('li', {}, anchor({ href: '#s' + i }, child.title || child.url || words.contents))))),
    parts.map((child, i) => part(child, 2, 's' + i)),
  ].flat(Infinity).filter(Boolean);
}
