// The article of one video, shown in a popup over YouTube (youtube-thumbs.js). Writes the summary when there is none.
import * as store from './lib/store.js';
import * as chatgpt from './lib/chatgpt.js';
import { fill, h, iconButton, rich, toast } from './lib/dom.js';
import { clock, parse, toMarkdown } from './lib/summary.js';
import { ctx, t } from './lib/context.js';
import { addYoutube, explain, jobs, onJob, planNote, summarize, writing } from './item.js';
import { article } from './item-tabs.js';

// A reload or update of the extension leaves this frame behind without a runtime. Nothing it still tries can
// work, so its errors end here. While the extension is there, they are reported as usual.
for (const type of ['error', 'unhandledrejection']) addEventListener(type, (event) => chrome.runtime?.id || event.preventDefault());

const YOUTUBE = 'https://www.youtube.com';
const VIDEO_ID = /^[\w-]{11}$/;
const query = new URLSearchParams(location.search);
const [header, main, footer] = ['header', 'main', 'footer'].map((tag) => document.querySelector(tag));
const points = h('section', { class: 'points' });
const state = h('div', { class: 'state' });
const text = h('div');
main.append(points, state, text);

let id = null;
let item = null;
let settled = false; // whether it is known if this video starts by itself
let compact = false;
const titles = new Map(); // video -> what its thumbnail's card calls it
const runs = new Map(); // key -> the promise of its summarize()
const stopped = new Map(); // key -> what had been written when it was stopped
const codes = new Map(); // key -> the code of the error that kept the source away

const key = () => 'yt-' + id;
const post = (message) => parent.postMessage(message, YOUTUBE);
const busyWith = (job) => !!job && !job.error && !job.control.signal.aborted;
const openTab = (hash) => chrome.tabs.create({ url: chrome.runtime.getURL('app.html') + hash });
const jump = ({ s }) => s !== undefined && post({ watch: s, id });
const reveal = (node) => main.scrollTo({ top: main.scrollTop + node.getBoundingClientRect().top - main.getBoundingClientRect().top - 8, behavior: 'smooth' });

async function start() {
  const video = id;
  const at = 'yt-' + video;
  stopped.delete(at);
  codes.delete(at);
  await runs.get(at); // a stopped run may still be waiting for the captions
  const run = summarize(at, () => addYoutube(video).catch((error) => {
    codes.set(at, error.code);
    throw error;
  }));
  runs.set(at, run);
  settled = true;
  draw();
  await run;
  await load();
}

/** Whether the user clicked this video's thumbnail just now. The note that says so is good for one start. */
let taking = Promise.resolve();
function clicked(video) {
  const take = async () => {
    const at = 'peek:' + (await chrome.tabs.getCurrent())?.id;
    const grant = (await chrome.storage.session.get(at))[at];
    if (grant?.id !== video) return false;
    await chrome.storage.session.remove(at);
    return Date.now() - grant.time < 10000;
  };
  return (taking = taking.then(take, take)); // one at a time, so that it cannot be taken twice
}

/** Starts by itself only after a click on the thumbnail: a page script can make this frame and send it messages. */
async function maybeStart() {
  const video = id;
  const provider = ctx.connection?.provider;
  if (provider && provider !== 'web' && !item?.raw && !jobs.has(key()) && !stopped.has(key()) && (await clicked(video)) && video === id) return start();
  if (video !== id) return;
  settled = true;
  draw();
}

async function load() {
  const video = id;
  const found = await store.getItem('yt-' + video);
  if (video !== id) return;
  item = found ?? null;
  draw();
}

async function show(video) {
  if (video !== id) {
    id = video;
    item = null;
    settled = false;
    drawn = {};
    draw();
    main.scrollTop = 0;
  }
  await load();
  maybeStart();
}

const bars = () =>
  h('div', { class: 'bars', 'aria-hidden': 'true' }, [[40, 96, 88, 72], [52, 92, 97, 60]].map((widths) =>
    h('div', {}, widths.map((width) => h('i', { class: 'skeleton', style: `width:${width}%` })))));
const action = (label, run, primary) => h('button', { type: 'button', class: primary && 'primary', onclick: (event) => event.isTrusted && run() }, label);
const notice = (message, button) => h('div', { class: 'notice' }, h('p', {}, message), button);

/** Below the key points: what is going on, when the article is not simply there. */
function status(job, content) {
  if (busyWith(job))
    return [
      h('div', { class: 'row' },
        h('p', { class: 'status', role: 'status' }, h('span', { class: 'spinner' }), writing(job.raw, 'youtube')),
        action(t('중지', 'Stop'), () => {
          stopped.set(key(), job.raw);
          job.control.abort();
          draw();
        })),
      planNote(),
      bars(),
    ];
  if (stopped.has(key()))
    return [h('p', { class: 'muted', role: 'status' }, t('요약을 중지했습니다.', 'Summarizing was stopped.')), action(t('다시 요약하기', 'Summarize again'), start, true)];
  const failed = job?.error && [
    h('p', { class: 'error', role: 'alert' }, job.error),
    // Asking again cannot help without captions, and only prolongs a block.
    !['no-captions', 'blocked'].includes(codes.get(key())) && action(t('다시 시도', 'Try again'), start, true),
  ];
  if (failed) return failed;
  if (item?.raw)
    return [
      item.truncated && h('p', { class: 'error' }, t('모델의 출력 한도에 걸려 요약이 중간에 끊겼습니다.', 'The summary was cut off by the output limit of the model.')),
      !content.article.length && [
        h('p', { class: 'muted' }, t('이 요약에는 아티클이 없습니다.', 'This summary has no article.')),
        ctx.connection && ctx.connection.provider !== 'web' && action(t('다시 요약하기', 'Summarize again'), start),
      ],
    ];
  if (!ctx.connection)
    return notice(t('요약하려면 먼저 사용할 LLM을 연결하세요.', 'Connect an LLM to start summarizing.'), action(t('LLM 연결하기', 'Connect an LLM'), () => openTab('#/settings'), true));
  if (ctx.connection.provider === 'web')
    return notice(
      t('지금은 웹 채팅에 연결되어 있어 여기서는 요약할 수 없습니다. 전체 화면에서는 프롬프트를 복사해 요약할 수 있습니다.', 'You are connected to a web chat, which cannot write here. In the full view you can copy the prompt and summarize.'),
      action(t('전체 화면에서 요약하기', 'Summarize in the full view'), () => openTab('#/item/' + key()), true));
  return settled ? [action(t('요약하기', 'Summarize'), start, true), planNote()] : bars();
}

let drawn = {};
/** Fills `node` only when `of` changed, so that text being read stays where it is. */
function change(name, node, of, make) {
  const next = JSON.stringify(of);
  if (drawn[name] === next) return;
  drawn[name] = next;
  fill(node, make());
}

function draw() {
  const job = jobs.get(key());
  const raw = (stopped.has(key()) ? stopped.get(key()) : job?.raw) || item?.raw;
  const content = parse(raw);
  const busy = busyWith(job);
  const { ui } = ctx.settings;
  const facts = [item?.channel, item?.duration && clock(item.duration)].filter(Boolean).join(' · ');
  const title = item?.title || titles.get(id);
  change('header', header, [ui, title, facts, busy], () => [
    h('div', {},
      h('h1', {}, title || (busy ? h('span', { class: 'skeleton' }) : t('유튜브 영상', 'YouTube video'))),
      facts && h('p', {}, facts)),
    iconButton('plus', t('닫기', 'Close'), () => post({ close: true })),
  ]);
  change('points', points, [ui, content.summary], () =>
    content.summary.length > 0 && [h('h2', {}, t('핵심 요약', 'Key points')), h('ol', {}, content.summary.map((line) => h('li', {}, h('span', {}, rich(line, jump)))))]);
  points.hidden = !content.summary.length;
  // With nothing but a message to show, the popup is made low. Not decided before the video is known.
  const low = !item?.raw && !content.summary.length && !busy;
  if (settled && low !== compact) {
    compact = low;
    document.body.classList.toggle('compact', low);
    post({ compact });
  }
  change('state', state, [ui, busy && writing(job.raw, 'youtube'), stopped.has(key()), job?.error && String(job.error), item?.raw, item?.truncated, ctx.connection?.provider, settled], () => status(job, content));
  // The article appears once it is whole.
  const whole = !busy && !stopped.has(key()) && content.article.length > 0;
  change('text', text, [ui, whole && content.article], () => whole && article(content, jump, reveal));
  change('footer', footer, [ui, id, whole], () => [
    action(t('영상 보기', 'Watch video'), () => post({ watch: null, id }), true),
    action(t('전체 요약 열기', 'Open full summary'), () => openTab('#/item/' + key())),
    iconButton('copy', t('아티클 복사', 'Copy article'), async () => {
      await navigator.clipboard.writeText(toMarkdown(item, 'article'));
      toast(t('아티클을 복사했습니다.', 'Article copied.'));
    }, { disabled: !whole }),
  ]);
}

async function loadSettings() {
  ctx.settings = await store.settings();
  ctx.connection = ctx.settings.connections[ctx.settings.provider] ?? null;
  if (ctx.connection?.provider === 'chatgpt') ctx.connection = { ...ctx.connection, token: chatgpt.accessToken, forget: chatgpt.forget };
  document.documentElement.lang = ctx.settings.ui;
}
// The popup follows YouTube's theme, so that it belongs to the page behind it.
const theme = (dark) => (document.documentElement.style.colorScheme = dark ? 'dark' : 'light');

theme(query.get('dark') === '1');
await loadSettings();

addEventListener('message', (event) => {
  if (event.origin !== YOUTUBE || event.source !== parent) return;
  const { video, title, dark } = event.data ?? {};
  if (dark !== undefined) theme(dark);
  if (!VIDEO_ID.test(video)) return;
  if (typeof title === 'string' && title) titles.set(video, title.slice(0, 200));
  show(video);
});
addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.defaultPrevented) post({ close: true });
});
store.onChange(async (keys) => {
  if (keys.includes('settings')) {
    await loadSettings();
    draw();
    maybeStart();
  }
  if (keys.includes('item:' + key())) load();
});
// A few redraws a second while text streams in, not one for every token.
let queued = 0;
onJob((job) => {
  if (job !== key() || queued) return;
  // A finished job is gone before its item is read again.
  queued = setTimeout(() => {
    queued = 0;
    if (jobs.has(key())) draw();
    else load();
  }, 150);
});

if (VIDEO_ID.test(query.get('v'))) show(query.get('v'));
post({ ready: true });
