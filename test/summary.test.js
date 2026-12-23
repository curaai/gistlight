import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTranslation, batches, clock, inline, numbered, parse, parseRef, sourceText, spans, system, toMarkdown, toSrt } from '../extension/lib/summary.js';

const RAW = `# SUMMARY
- First ==point==.
- Second point.
- Third point.

# TIMELINE
## [00:00] Opening
- [00:19] Says hello
- [01:02:03] Much later
## [05:07 - 06:00] Middle
- No marker here

# ARTICLE
## 🚀 Start
A paragraph with ==key phrase== and **bold**. [00:19]

# MAP
- Root
  - A
    - A1
  - B

# QUESTIONS
- Why?
`;

test('parses a full reply', () => {
  const content = parse(RAW);
  assert.equal(content.summary.length, 3);
  assert.deepEqual(content.timeline[0], {
    ref: '00:00',
    text: 'Opening',
    body: [{ ref: '00:19', text: 'Says hello' }, { ref: '01:02:03', text: 'Much later' }],
  });
  assert.equal(content.timeline[1].ref, '05:07 - 06:00');
  assert.deepEqual(content.timeline[1].body, [{ ref: null, text: 'No marker here' }]);
  assert.equal(content.article[0].text, '🚀 Start');
  assert.deepEqual(content.map, { text: 'Root', children: [{ text: 'A', children: [{ text: 'A1', children: [] }] }, { text: 'B', children: [] }] });
  assert.deepEqual(content.questions, ['Why?']);
});

test('never throws on a partly streamed reply', () => {
  for (let end = 0; end <= RAW.length; end++) parse(RAW.slice(0, end));
});

test('tolerates sloppy models', () => {
  assert.deepEqual(parse('<think>hm\n# SUMMARY\n- no</think>\n**SUMMARY**\n* yes').summary, ['yes']);
  assert.equal(parse('Just prose.').article[0].body[0], 'Just prose.');
  assert.equal(parse('<think>still thinking').article.length, 0);
});

test('reads markers', () => {
  assert.deepEqual(parseRef('1:02:03'), { s: 3723 });
  assert.deepEqual(parseRef('05:07 - 06:00'), { s: 307 });
  assert.deepEqual(parseRef('p.4, p.5'), { p: 4 });
  assert.equal(clock(3723), '1:02:03');
  assert.deepEqual(inline('see [12] and [p. 4]').map((piece) => piece.type), ['text', 'ref']); // [12] is a citation
});

test('exports Markdown with links into the video', () => {
  const text = toMarkdown({ title: 'T', type: 'youtube', url: 'https://www.youtube.com/watch?v=x', raw: RAW });
  assert.match(text, /\[00:19\]\(https:\/\/www\.youtube\.com\/watch\?v=x&t=19s\) Says hello/);
  assert.match(text, /\*\*key phrase\*\*/);
  assert.doesNotMatch(toMarkdown({ title: 'T', type: 'web', raw: RAW }, 'article'), /Opening/);
});

test('marks the source with times or pages', () => {
  assert.match(sourceText({ title: 'a"b' }, { lines: [{ s: 65, x: 'hi' }] }), /title="a'b">\n\[01:05\] hi/);
  assert.match(sourceText({ title: '' }, { lines: [{ p: 2, x: 'hi' }] }), /\[p\.2\]\nhi/);
});

test('writes SRT', () => {
  assert.equal(toSrt([{ s: 1.5, d: 2, x: 'hi' }]), '1\n00:00:01,500 --> 00:00:03,500\nhi\n');
});

test('translates in batches and survives skipped entries', () => {
  const lines = ['aaaa', 'bbbb', 'cccc'].map((x, s) => ({ s, x }));
  assert.deepEqual(batches(lines, 8).map((batch) => batch.length), [2, 1]);
  assert.deepEqual(batches([{ x: 'longer than the limit' }], 5).length, 1);
  assert.equal(numbered(lines.slice(0, 2)), '<source>\n1| aaaa\n2| bbbb\n</source>');
  assert.deepEqual(applyTranslation(lines, 'Sure!\n1| 가\n나\n3| 다').map((line) => line.x), ['가\n나', 'bbbb', '다']);
});

test('adds AGENTS.md to the base rules only when there is one', () => {
  assert.equal(system(''), system(' \n'));
  assert.ok(!system('').includes('AGENTS.md'));
  assert.ok(system('- Be brief.\n').startsWith(system('')));
  assert.match(system('- Be brief.\n'), /<agents_md>\n- Be brief\.\n<\/agents_md>$/);
});

test('measures the segments of the time strip', () => {
  const lengths = (starts, duration) => spans(starts.map((s) => ({ s })), duration).map((part) => part.length);
  assert.deepEqual(lengths([60, 0, 20], 100), [20, 40, 40]); // unsorted
  assert.deepEqual(lengths([0, 30, 30], 90), [30, 0, 60]); // equal starts
  assert.deepEqual(lengths([10], 100), [90]); // one topic
  assert.deepEqual(lengths([10]), [1]);
  assert.deepEqual(lengths([0, 10, 40]), [10, 30, 20]); // no duration: the average of the others
  assert.deepEqual(lengths([0, 50, 120], 100), [50, 50, 0]); // a start after the end
  assert.deepEqual(spans([], 100), []); // no topics: no strip
});

test('keeps the punctuation with the sentence, before its markers', () => {
  const shown = (line) => inline(line).map((piece) => (piece.type === 'ref' ? `[${piece.text}]` : piece.text)).join('');
  assert.equal(shown('담습니다 [01:02].'), '담습니다. [01:02]');
  assert.equal(shown('a [01:02] [01:20]. b [p.3], c[p.4]。'), 'a. [01:02] [01:20] b, [p.3] c。 [p.4]');
  assert.equal(shown('why [1][2]? yes [3]! so [12:34 - 13:00];'), 'why? [1][2] yes! [3] so; [12:34 - 13:00]');
  assert.equal(shown('done. [00:19].'), 'done. [00:19]');
  for (const same of ['at [01:02] the talk', '[00:19] Opening', 'items[0]; and x']) assert.equal(shown(same), same);
  assert.equal(inline('`a [1].`')[0].text, 'a [1].');
});
