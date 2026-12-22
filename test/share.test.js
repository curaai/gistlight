import assert from 'node:assert/strict';
import test from 'node:test';
import { clean, decode, encode, fit, LONG, render, without } from '../extension/lib/page.js';

const EVIL = '<script>alert(1)</script>';
const page = {
  type: 'folder',
  title: '한글 폴더 ' + EVIL,
  parts: [
    { type: 'youtube', title: '영상', url: 'https://www.youtube.com/watch?v=abc', raw: '# SUMMARY\n- 요점 [01:02]\n\n# ARTICLE\n## 🚀 장\n본문 ==강조==\n\n# QUESTIONS\n- 왜?', lines: [{ s: 62, x: '안녕' }] },
    { type: 'note', title: '노트', text: EVIL, links: [{ title: EVIL, url: 'javascript:alert(1)' }] },
  ],
};

// Records what render() asks for. In the browser every string child becomes a text node.
const h = (tag, props, ...children) => ({ tag, props: props ?? {}, children: children.flat(Infinity).filter(Boolean) });
const walk = (nodes, visit) => nodes.forEach((node) => typeof node === 'object' && (visit(node), walk(node.children, visit)));
const words = { key: '핵심 요약', script: '스크립트', contents: '목차' };

test('a link brings Korean text back unchanged', async () => {
  const code = await encode(clean(page));
  assert.match(code, /^1\.[\w-]+$/);
  assert.deepEqual(await decode(code), clean(page));
});

test('broken, foreign and oversized links are refused', async () => {
  await assert.rejects(decode('1.zzzz'));
  await assert.rejects(decode('hello'));
  await assert.rejects(decode((await encode(clean(page))).slice(0, 20)));
  await assert.rejects(decode(await encode({ type: 'virus' })));
  await assert.rejects(decode(await encode({ type: 'note', text: 'a'.repeat(5000) }), 1000), { code: 'large' });
});

test('script tags stay text and only web addresses become links', async () => {
  const tags = [];
  const hrefs = [];
  const texts = [];
  walk(render(await decode(await encode(page)), words, h), (node) => {
    tags.push(node.tag);
    if (node.props.href) hrefs.push(node.props.href);
    texts.push(...node.children.filter((child) => typeof child === 'string'));
  });
  assert.ok(!tags.includes('script'));
  assert.ok(texts.some((text) => text.includes(EVIL)));
  assert.ok(hrefs.every((href) => /^(https:|#s)/.test(href)), hrefs.join());
  assert.ok(hrefs.includes('https://www.youtube.com/watch?v=abc&t=62s'));
});

test('a long page loses its script first, then its article', async () => {
  let seed = 1;
  const noise = (length) => Array.from({ length }, () => String.fromCharCode(0xac00 + ((seed = (seed * 48271) % 2147483647) % 11000))).join('');
  const video = (script, article) => ({ type: 'youtube', title: 't', raw: `# SUMMARY\n- 요점\n# ARTICLE\n## 장\n${noise(article)}\n# MAP\n- 뿌리`, lines: [{ s: 0, x: noise(script) }] });
  const viewer = 'https://example.com/share/';

  assert.deepEqual((await fit(video(100, 100), viewer)).left, []);
  const noScript = await fit(video(30000, 100), viewer);
  assert.deepEqual(noScript.left, ['lines']);
  assert.ok(noScript.url.length <= LONG);
  const neither = await fit({ type: 'folder', title: 'f', parts: [video(30000, 30000)] }, viewer);
  assert.deepEqual(neither.left, ['lines', 'article']);
  const kept = (await decode(neither.url.split('#')[1])).parts[0].raw;
  assert.ok(kept.includes('요점') && kept.includes('뿌리') && !kept.includes('## 장'));
  assert.equal((await fit({ type: 'note', title: 'n', text: noise(40000) }, viewer)).url, null);
  assert.equal(without(video(1, 1), ['lines']).lines, undefined);
});
