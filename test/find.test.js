import { test } from 'node:test';
import assert from 'node:assert/strict';
import { find, passages, words } from '../extension/lib/find.js';

const rows = [
  { id: 'roman', title: '로만 우주망원경 소개', summary: '암흑 에너지를 연구한다', body: '허블과 같은 거울, 넓은 시야. 외계행성도 찾는다.' },
  { id: 'kimchi', title: '김치찌개 끓이는 법', summary: '돼지고기를 먼저 볶는다', body: '묵은지를 쓰면 맛이 깊다.' },
  { id: 'sleep', title: 'Why we sleep', summary: 'Sleep consolidates memory.', body: 'Caffeine blocks adenosine receptors.' },
];
const ids = (question, list = rows) => find(question, list).map((row) => row.id);

test('Korean questions with particles', () => {
  assert.deepEqual(ids('망원경은 뭘 연구해?'), ['roman']);
  assert.deepEqual(ids('암흑에너지에 대해 알려줘'), ['roman']);
  assert.deepEqual(ids('김치찌개에는 어떤 고기를 넣어?'), ['kimchi']);
});

test('English, plurals and a particle stuck to a Latin word', () => {
  assert.deepEqual(ids('What do receptors do with caffeine?'), ['sleep']);
  assert.deepEqual(ids('caffeine은 무엇을 막아?'), ['sleep']);
});

test('the title counts most and rare words count more', () => {
  const list = [
    { id: 'body', title: 'other', summary: '', body: 'telescope' },
    { id: 'title', title: 'telescope', summary: '', body: '' },
  ];
  assert.deepEqual(ids('telescopes', list), ['title', 'body']);
  const common = [1, 2, 3].map((n) => ({ id: 'c' + n, title: 'video', summary: '', body: '' }));
  assert.equal(ids('video quasar', [...common, { id: 'q', title: 'quasar', summary: '', body: '' }])[0], 'q');
});

test('no match at all', () => {
  assert.deepEqual(ids('양자컴퓨터의 큐비트는 어떻게 동작해?'), []);
  assert.deepEqual(ids('blockchain consensus'), []);
  assert.deepEqual(ids('what is this about?'), []);
  assert.deepEqual(words('더 자세히 알려줘'), []);
});

test('passages keep their order and the limit, and cut long pages around the match', () => {
  const lines = [{ s: 0, x: '인사말입니다' }, { s: 15, x: '암흑 물질 이야기' }, { s: 30, x: '광고' }, { s: 45, x: '암흑 에너지 이야기' }];
  assert.deepEqual(passages('암흑 에너지', lines, 1000).map((line) => line.s), [15, 45]);
  const page = [{ p: 1, x: 'x '.repeat(5000) + 'quasar ' + 'y '.repeat(5000) }];
  const [cut] = passages('quasar', page, 500);
  assert.ok(cut.x.length <= 500 && cut.x.includes('quasar'));
  const many = Array.from({ length: 100 }, (_, i) => ({ s: i, x: 'quasar '.repeat(20) }));
  assert.ok(passages('quasar', many, 1000).reduce((sum, line) => sum + line.x.length, 0) <= 1000);
});
