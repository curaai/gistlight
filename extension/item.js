import * as store from './lib/store.js';
import { blocks, download, fill, h, icon, iconButton, menu, refButton, rich, toast } from './lib/dom.js';
import {
  LANGUAGES, applyTranslation, batches, chatPrompt, clock, inline, numbered, parse, parseRef, sourceText, summaryPrompt, system, toMarkdown, toSrt, translatePrompt,
} from './lib/summary.js';
import { CHATS, stream } from './lib/llm.js';
import { USAGE } from './lib/chatgpt.js';
import { captions, videoId } from './lib/youtube.js';
import { readPdf } from './lib/extract.js';
import * as context from './lib/context.js';
import { chatBox } from './chat.js';
import { article, map, timeline } from './item-tabs.js';
import { ghost, ghostStrip, noteForm, postHeight, preview } from './item-panel.js';
import { timeStrip } from './time-strip.js';
import { openShare } from './share.js';
import { channelMore } from './channel.js';

const { ctx, t } = context;

// ---------- adding sources ----------

export async function addYoutube(id) {
  const key = 'yt-' + id;
  if ((await store.getItem(key)) && (await store.getText(key))) return;
  const { meta, text } = await captions(id);
  await store.createItem({ id: key, type: 'youtube', ...meta }, text);
}

export async function addPdf(file, onProgress) {
  const { pages, lines } = await readPdf(file, onProgress);
  if (!lines.length) throw new Error(t('글자가 없는 PDF입니다. 스캔한 문서는 OCR을 거친 뒤 넣어 주세요.', 'This PDF has no text. Run OCR on scanned documents first.'));
  const item = await store.createItem({ type: 'pdf', title: file.name.replace(/\.pdf$/i, ''), url: file.url, pages, size: file.size }, { lines });
  await store.saveFile(item.id, file);
  return item;
}

// ---------- summarizing ----------

/**
 * Unfinished summaries: id -> {control, raw, error, prompt}. They continue while the user looks elsewhere.
 * With a web chat, `prompt` waits for the user to bring the reply back.
 */
export const jobs = new Map();
const watchers = new Set();
const notify = (id) => watchers.forEach((watch) => watch(id));
/** Calls `listener(id)` when a summary job changes. Returns a function that stops that. */
export function onJob(listener) {
  watchers.add(listener);
  return () => watchers.delete(listener);
}

const running = (id) => jobs.has(id) && !jobs.get(id).error && !jobs.get(id).prompt;

const usageLink = () => h('a', { href: USAGE, target: '_blank', rel: 'noreferrer' }, t('사용량 관리', 'Manage usage'));

/** Shown wherever requests count toward the ChatGPT plan. */
export const planNote = () => ctx.connection?.provider === 'chatgpt' && h('small', { class: 'muted' }, t('ChatGPT 구독 사용 중', 'Using ChatGPT plan'), ' · ', usageLink());

/** Copies a prompt for the user to paste into a chat site. */
async function handOff(prompt, site) {
  await navigator.clipboard.writeText(prompt);
  chrome.tabs.create({ url: site.url });
}

/** An error as text, or as text and a link. */
export const explain = (error) =>
  ({
    'no-captions': t('자막이 없는 영상이라 요약할 수 없습니다.', 'This video has no captions, so it cannot be summarized.'),
    unavailable: t('영상 정보를 가져오지 못했습니다. 비공개, 멤버십, 라이브 영상은 요약할 수 없습니다. ', 'Could not load this video. Private, members-only and live videos are not supported. ') + error.message,
    blocked: t('YouTube가 이 네트워크의 자막 요청을 잠시 막았습니다. 몇 시간 뒤에 다시 시도하세요.', 'YouTube is limiting caption requests from this network. Try again in a few hours.'),
    withheld: t('YouTube가 이 영상의 자막을 내주지 않았습니다. 잠시 뒤 다시 시도하세요.', 'YouTube did not hand over the captions of this video. Try again later.'),
    'no-llm': t('먼저 LLM을 연결하세요.', 'Connect an LLM first.'),
    'sign-in-cancelled': t('ChatGPT 로그인을 취소했습니다.', 'ChatGPT sign-in was cancelled.'),
    'sign-in-failed': t('ChatGPT에 연결하지 못했습니다. ', 'Could not connect to ChatGPT. ') + error.message,
    'plan-refused': t('ChatGPT 구독 사용을 허용하지 않아 연결하지 않았습니다.', 'Not connected, because using your ChatGPT plan was not allowed.'),
    subscription_sharing_usage_limit_exceeded: [t('ChatGPT 구독의 사용 한도에 도달했습니다. ', 'You reached a usage limit of your ChatGPT plan. '), usageLink()],
    subscription_sharing_user_not_eligible: t('이 계정은 구독을 다른 앱에서 쓸 수 없습니다. ChatGPT Go, Plus, Pro, Business 구독이 필요합니다.', 'This account cannot use its plan in other apps. You need ChatGPT Go, Plus, Pro or Business.'),
  })[error.code] ??
  (error instanceof TypeError ? t('LLM 서버에 연결하지 못했습니다. 설정의 API 주소를 확인하세요. ', 'Could not reach the LLM server. Check the API address in Settings. ') + error.message : error.message);

/** Runs `prepare` (which may fetch and save the source), then streams a summary into the item. */
export async function summarize(id, prepare) {
  if (running(id)) return;
  const job = { control: new AbortController(), raw: '', error: null };
  jobs.set(id, job);
  notify(id);
  try {
    await prepare?.();
    if (!ctx.connection) throw Object.assign(new Error(), { code: 'no-llm' });
    const [item, text] = await Promise.all([store.getItem(id), store.getText(id)]);
    const { language } = ctx.settings;
    if (ctx.connection.provider === 'web') {
      job.site = CHATS[ctx.connection.site];
      job.prompt = [system(await store.agents()), sourceText(item, text), summaryPrompt(item.type, language), 'One exception: wrap the whole output in a single ```markdown code block, so that it can be copied unchanged.'].join('\n\n');
      return notify(id);
    }
    const { text: raw, truncated } = await stream(ctx.connection, {
      system: system(await store.agents()),
      source: sourceText(item, text),
      turns: [{ role: 'user', content: summaryPrompt(item.type, language) }],
      signal: job.control.signal,
      onText: (value) => {
        job.raw = value;
        notify(id);
      },
    });
    await store.updateItem(id, { raw, truncated, model: ctx.connection.model });
    jobs.delete(id);
  } catch (error) {
    if (error.name === 'AbortError' || error.code === 'no-llm') jobs.delete(id);
    else Object.assign(job, { error: explain(error), code: error.code });
  }
  notify(id);
}

// ---------- item page ----------

/** What a visit to an item leaves behind, so that a redraw (theme, language) or a later visit returns to it. */
const states = new Map(); // id -> {tab, scroll: {tab: top}, closed, zoom, original, follow, draft}
const chats = new Map(); // id -> {messages, box, key, view}; kept in memory only
let pageDark = null; // YouTube's theme, when it changed after the panel was made

/** The part of job.raw being written now, from its last heading. */
export function writing(raw, type) {
  const heading = [...raw.matchAll(/^[#*\s]*(SUMMARY|TIMELINE|ARTICLE|MAP|QUESTIONS)[*:\s]*$/gm)].at(-1)?.[1];
  return {
    SUMMARY: t('핵심 요약을 쓰는 중', 'Writing the key points'),
    TIMELINE: type === 'pdf' ? t('페이지 요약을 쓰는 중', 'Writing the page summaries') : t('타임라인을 쓰는 중', 'Writing the timeline'),
    ARTICLE: t('아티클을 쓰는 중', 'Writing the article'),
    MAP: t('구조도를 그리는 중', 'Drawing the map'),
    QUESTIONS: t('추천 질문을 고르는 중', 'Picking questions'),
  }[heading] ?? (raw ? t('요약을 쓰는 중', 'Writing the summary') : t('내용을 읽는 중', 'Reading the source'));
}

export async function itemView(id, app) {
  let item;
  let text;
  let viewer = null;
  let shown = null; // the tab on screen
  let now = null; // seconds of the video
  let paused = false; // the user scrolled away from the current line
  const wide = !app.embed && !app.panel;
  const youtube = id.startsWith('yt-') ? id.slice(3) : null;
  if (!states.has(id)) states.set(id, { tab: 'timeline', scroll: {}, closed: new Set(), zoom: 1, original: false, follow: true, draft: null });
  const state = states.get(id);
  const load = async () => ([item, text] = await Promise.all([store.getItem(id), store.getText(id)]));
  await load();
  if (app.embed && ctx.settings.theme === 'system' && pageDark != null) document.documentElement.style.colorScheme = pageDark ? 'dark' : 'light';

  const run = () => summarize(id, youtube && (() => addYoutube(youtube)));
  const busy = () => running(id);
  const videoUrl = youtube && `https://www.youtube.com/watch?v=${youtube}`;

  // ----- player and PDF viewer -----

  const player = h('div');
  const source = h('div');
  const side = h('aside', {}, player, source);
  async function drawSide() {
    if (!wide || viewer || !item) return;
    if (item.type === 'youtube') {
      viewer = h('iframe', { class: 'video', title: item.title, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', src: `https://www.youtube.com/embed/${youtube}?enablejsapi=1&origin=${encodeURIComponent(location.origin)}` });
      // The player reports its time only after it has been asked to.
      viewer.addEventListener('load', () => tell({ event: 'listening', id: 1 }));
    } else if (item.type === 'pdf') {
      const file = await store.getFile(id);
      if (file) viewer = h('iframe', { class: 'pdf', title: item.title, src: URL.createObjectURL(file) });
    }
    if (viewer) player.replaceChildren(viewer);
  }
  const tell = (message) => viewer?.contentWindow?.postMessage(JSON.stringify(message), 'https://www.youtube.com');

  async function jump({ s, p }) {
    paused = false;
    if (p) {
      if (viewer) viewer.src = viewer.src.split('#')[0] + '#page=' + p;
      else {
        const file = await store.getFile(id);
        chrome.tabs.create({ url: (file ? URL.createObjectURL(file) : item.url) + '#page=' + p });
      }
    } else if (app.embed) parent.postMessage({ seek: s }, 'https://www.youtube.com');
    else if (viewer) {
      tell({ event: 'command', func: 'seekTo', args: [s, true] });
      tell({ event: 'command', func: 'playVideo', args: [] });
    } else {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (videoId(active?.url ?? '') === youtube) chrome.tabs.sendMessage(active.id, { seek: s });
      else chrome.tabs.create({ url: `${item.url}&t=${s}s` });
    }
  }

  // ----- scrolling: the card's body in the panel, the window elsewhere -----

  const body = h('div', { class: 'body' });
  const scrolls = () => (app.embed ? body : document.scrollingElement);
  const viewTop = () => (app.embed ? body.getBoundingClientRect().top : 0);
  const viewHeight = () => (app.embed ? body.clientHeight : innerHeight);
  // Not scrollIntoView: inside the iframe that would scroll the YouTube page too.
  const reveal = (node, offset = 48, behavior = 'smooth') =>
    scrolls().scrollTo({ top: scrolls().scrollTop + node.getBoundingClientRect().top - viewTop() - offset, behavior });
  const onScroll = () => (state.scroll[state.tab] = scrolls().scrollTop);

  /** Puts the root of the map in the middle of its box. */
  function centerMap() {
    const box = panel.querySelector('.map');
    const root = box?.querySelectorAll('rect')[1]; // the first is the background
    if (root) box.scrollTop = (root.y.baseVal.value + root.height.baseVal.value / 2) * state.zoom - box.clientHeight / 2;
  }

  function select(name) {
    if (name === state.tab) return;
    state.scroll[state.tab] = scrolls().scrollTop;
    state.tab = name;
    paused = false;
    draw();
    // A tab seen before returns to where it was. A new one starts at its top.
    const top = app.embed ? 0 : Math.min(scrolls().scrollTop, bar.offsetTop);
    scrolls().scrollTop = state.scroll[name] ?? top;
    // On a page the map starts below the fold: the first visit brings its tabs to the top.
    if (name === 'map' && !app.embed && state.scroll.map === undefined) reveal(bar, 0, 'auto');
    mark(true);
  }

  /** Stops following the video when the user scrolls the script by hand. */
  function byHand(event) {
    if (state.tab !== 'script' || !state.follow || paused || now == null) return;
    if (event.type === 'keydown' && (!/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(event.key) || event.target.closest('input, textarea, select, [role=tablist], [role=menu], button'))) return;
    if (event.type === 'pointerdown' && event.target !== scrolls()) return;
    paused = true;
    drawBack();
  }
  const back = h('button', { type: 'button', class: 'float follow-back', hidden: true, onclick: () => { paused = false; drawBack(); mark(true); } }, t('현재 위치', 'Current position'));
  const drawBack = () => (back.hidden = !(paused && state.tab === 'script'));

  /** Marks the line or the section being played. The script also follows it. */
  function mark(scroll) {
    drawBack();
    strip?.setTime(now);
    if (now == null || !['script', 'timeline'].includes(state.tab)) return;
    const row = [...panel.querySelectorAll('[data-s]')].findLast((candidate) => Number(candidate.dataset.s) <= now);
    const old = panel.querySelector('.now');
    if (old !== (row ?? null)) {
      old?.classList.remove('now');
      row?.classList.add('now');
    } else if (!scroll) return;
    if (row && state.tab === 'script' && state.follow && !paused) reveal(row, viewHeight() / 3);
  }

  // ----- time strip -----

  const stripBox = h('div', { class: 'strip-box' });
  let strip = null;
  let drawn; // what the strip shows, so that a redraw does not rebuild it under the pointer
  function drawStrip(content, covered) {
    const topics = content.timeline.flatMap((group) => {
      const ref = group.ref && parseRef(group.ref);
      return ref && 's' in ref ? [{ s: ref.s, title: inline(group.text).map((piece) => piece.text).join('') }] : [];
    });
    const waiting = busy() && youtube;
    const key = JSON.stringify([covered, waiting, topics, item?.duration]);
    if (key !== drawn) {
      drawn = key;
      strip = covered ? null : timeStrip(topics, item?.duration, (s) => jump({ s }));
      fill(stripBox, strip ? strip.node : !covered && waiting && ghostStrip());
      stripBox.hidden = !stripBox.firstChild;
    }
    // While the timeline is being written the last topic has no end yet, so nothing is marked as played.
    stripBox.classList.toggle('pending', busy() && !/^[#*\s]*(ARTICLE|MAP|QUESTIONS)[*:\s]*$/m.test(jobs.get(id).raw));
    strip?.setTime(now);
  }

  // ----- translation -----

  let translating = null;
  const translated = () => (text?.to === ctx.settings.language ? text.translated : []);

  /** Translates the script in batches and saves each one, so a stopped run can continue later. */
  async function translate() {
    if (!ctx.connection) return toast(t('먼저 LLM을 연결하세요.', 'Connect an LLM first.'));
    const language = ctx.settings.language;
    const done = [...translated()];
    state.original = false;
    translating = new AbortController();
    draw();
    try {
      for (const lines of batches(text.lines.slice(done.length))) {
        const { text: reply } = await stream(ctx.connection, {
          system: system(await store.agents()),
          source: numbered(lines),
          turns: [{ role: 'user', content: translatePrompt(language) }],
          signal: translating.signal,
        });
        done.push(...applyTranslation(lines, reply));
        text = { ...text, to: language, translated: [...done] };
        await store.saveText(id, text);
        draw();
      }
    } catch (error) {
      if (error.name !== 'AbortError') toast(explain(error));
    }
    translating = null;
    draw();
  }

  // ----- tabs -----

  const tabs = () => {
    const type = item?.type ?? 'youtube';
    return [
      type !== 'web' && ['timeline', type === 'pdf' ? t('페이지', 'Pages') : t('타임라인', 'Timeline')],
      ['article', t('아티클', 'Article')],
      ['script', type === 'youtube' ? t('스크립트', 'Script') : t('원문', 'Text')],
      ['map', t('구조도', 'Map')],
      ['chat', t('AI 채팅', 'AI chat')],
    ].filter(Boolean);
  };

  /** The script as shown: lines that are not translated yet show the original. */
  function lines() {
    const all = text?.lines ?? [];
    const done = translated().length;
    return done && !state.original ? [...translated(), ...all.slice(done)] : all;
  }
  const label = (line) => ('s' in line ? clock(line.s) : line.p ? 'p.' + line.p : null);

  function script() {
    const total = text?.lines.length ?? 0;
    const done = translated().length;
    const shownLines = lines();
    return [
      h('div', { class: 'row spread tools' },
        h('div', { class: 'row' },
          translating
            ? h('button', { type: 'button', onclick: () => translating.abort() }, h('span', { class: 'spinner' }), t(`번역 중지 (${done}/${total})`, `Stop translating (${done}/${total})`))
            : ctx.connection?.provider !== 'web' && done < total && text.lang !== ctx.settings.language && h('button', { type: 'button', onclick: translate }, done ? t('이어서 번역', 'Continue translating') : t('LLM으로 번역', 'Translate with the LLM')),
          done < total && text.lang !== ctx.settings.language && planNote(),
          done > 0 && h('button', { type: 'button', onclick: () => { state.original = !state.original; draw(); } }, state.original ? t('번역 보기', 'Show translation') : t('원문 보기', 'Show original')),
          item.type === 'youtube' && !app.panel && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.follow, onchange: (event) => { state.follow = event.target.checked; paused = false; mark(true); } }), t('자동 스크롤', 'Auto-scroll'))),
        h('div', { class: 'row' },
          !app.embed && iconButton('copy', t('스크립트 복사', 'Copy script'), copyTab),
          iconButton('download', item.type === 'youtube' ? t('자막 다운로드 (.srt)', 'Download subtitles (.srt)') : t('다운로드 (.txt)', 'Download (.txt)'), () =>
            item.type === 'youtube' ? download(item.title + '.srt', toSrt(shownLines), 'application/x-subrip') : download(item.title + '.txt', shownLines.map((line) => line.x).join('\n'), 'text/plain')))),
      h('ol', { class: 'script' }, shownLines.map((line) =>
        h('li', { 'data-s': 's' in line && String(line.s) }, label(line) && refButton(label(line), () => jump('s' in line ? { s: Math.floor(line.s) } : { p: line.p })), h('span', {}, line.x)))),
    ];
  }

  // ----- chat -----

  const view = {
    jump,
    questions: () => parse(jobs.get(id)?.raw || item?.raw).questions,
    async ask(question, { signal, onText }) {
      if (!ctx.connection) throw Object.assign(new Error(), { code: 'no-llm' });
      const web = ctx.connection.provider === 'web' && CHATS[ctx.connection.site];
      if (!web) select('chat');
      if (!text) throw new Error(t('먼저 영상을 요약하세요.', 'Summarize the video first.'));
      if (web) {
        await handOff([system(await store.agents()), sourceText(item, text), chatPrompt(question, ctx.settings.language)].join('\n\n'), web);
        return { handedOff: true };
      }
      const turns = chat.messages.slice(0, -1).map((message) => (message.role === 'user' ? { role: 'user', content: chatPrompt(message.content, ctx.settings.language) } : { role: 'assistant', content: message.content }));
      await stream(ctx.connection, { system: system(await store.agents()), source: sourceText(item, text), turns, signal, onText });
    },
  };
  // The box outlives this visit, so a redraw neither stops a reply nor loses a half-written question.
  const chat = (() => {
    const site = ctx.connection?.provider === 'web' && CHATS[ctx.connection.site];
    const key = `${ctx.settings.ui} ${site?.name ?? ''} ${ctx.connection?.provider}`;
    let entry = chats.get(id);
    if (entry?.key !== key) {
      entry?.box.stop();
      const messages = entry?.messages ?? [];
      entry = { messages, key, view }; // chatBox asks for questions while it is being built
      const to = entry;
      const note = site
        ? t(`질문을 보내면 원문과 함께 복사하고 ${site.name}을(를) 엽니다. 붙여 넣고 보내면 답은 그곳에 나옵니다.`, `Sending copies your question with the source and opens ${site.name}. Paste it there to get the reply.`)
        : t('대화는 저장되지 않습니다. 답변이 틀릴 수 있습니다.', 'Chats are not saved. Replies can be wrong.');
      entry.box = chatBox({
        messages,
        note: ctx.connection?.provider === 'chatgpt' ? [t('ChatGPT 구독 사용 중', 'Using ChatGPT plan'), ' · ', usageLink(), h('br'), note] : note,
        empty: t('이 자료에 대해 궁금한 것을 질문해 주세요.', 'Ask a question about this source.'),
        placeholder: t('무엇이든 물어보세요', 'Ask anything about this'),
        questions: () => to.view.questions(),
        jump: (ref) => to.view.jump(ref),
        ask: (...args) => to.view.ask(...args),
      });
      chats.set(id, entry);
    }
    entry.view = view;
    return entry;
  })();

  // ----- copy and share -----

  /** Copies what the open tab shows, and says which. */
  async function copyTab() {
    const [value, said] = state.tab === 'script'
      ? [[`# ${item?.title ?? ''}`, item?.url, lines().map((line) => (label(line) ? `[${label(line)}] ` : '') + line.x).join('\n')].filter(Boolean).join('\n\n') + '\n', item?.type === 'youtube' ? t('스크립트를 복사했습니다.', 'Script copied.') : t('원문을 복사했습니다.', 'Text copied.')]
      : state.tab === 'timeline' ? [toMarkdown(item, 'timeline'), item.type === 'pdf' ? t('페이지 요약을 복사했습니다.', 'Page summaries copied.') : t('타임라인을 복사했습니다.', 'Timeline copied.')]
      : state.tab === 'article' ? [toMarkdown(item, 'article'), t('아티클을 복사했습니다.', 'Article copied.')]
      : [toMarkdown(item), t('요약을 복사했습니다.', 'Summary copied.')];
    await navigator.clipboard.writeText(value);
    toast(said);
  }
  const canCopy = () => (state.tab === 'script' ? !!text : !!item?.raw);

  // ----- header -----

  const toggleTheme = () => {
    const scheme = document.documentElement.style.colorScheme;
    const dark = scheme === 'dark' || (scheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    store.saveSettings({ theme: dark ? 'light' : 'dark' });
  };
  function fold(folded) {
    ctx.settings.panelFolded = folded;
    store.saveSettings({ panelFolded: folded });
    draw();
    top.querySelector('[data-fold]').focus();
  }
  const setLanguage = async (language) => {
    await store.saveSettings({ language });
    toast(t(`요약 언어: ${LANGUAGES[language]}. 다음 요약부터 적용됩니다.`, `Summary language: ${LANGUAGES[language]}. It applies to the next summary.`),
      item?.raw && { label: t('다시 요약하기', 'Summarize again'), run });
  };
  function openMenu(button) {
    const { language } = ctx.settings;
    menu(button, [
      { icon: 'web', label: t(`요약 언어: ${LANGUAGES[language]}`, `Summary language: ${LANGUAGES[language]}`), run: () =>
        menu(button, Object.entries(LANGUAGES).map(([code, name]) => ({ icon: code === language ? 'check' : 'blank', label: name, run: () => setLanguage(code) }))) },
      item?.raw && !busy() && { icon: 'retry', label: t('다시 요약하기', 'Summarize again'), run },
      item && { icon: 'open', label: t('전체 화면으로 보기', 'View the full page'), run: () => app.openTab('#/item/' + id) },
      { icon: 'folder', label: t('워크스페이스', 'Workspace'), run: () => app.openTab('#/library') },
      { icon: 'chat', label: t('위키챗', 'Wiki chat'), run: () => app.openTab('#/chat') },
      { icon: 'gear', label: t('설정', 'Settings'), run: () => app.openTab('#/settings') },
      context.REPO && { icon: 'send', label: t('의견 보내기', 'Send feedback'), run: () => chrome.tabs.create({ url: context.REPO + '/issues' }) },
    ]);
  }

  function drawPanelHeader(folded) {
    const dark = getComputedStyle(document.documentElement).colorScheme;
    const isDark = dark === 'dark' || (dark !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    const menuButton = !folded && iconButton('more', t('메뉴', 'Menu'), () => openMenu(menuButton), { 'aria-haspopup': 'menu' });
    fill(top,
      h('b', { class: 'brand' }, h('img', { src: 'icons/48.png', alt: '' }), 'LiveWiki Alter'),
      h('div', { class: 'row actions' },
        iconButton(isDark ? 'sun' : 'moon', isDark ? t('밝은 화면으로', 'Light theme') : t('어두운 화면으로', 'Dark theme'), toggleTheme),
        menuButton,
        iconButton(folded ? 'down' : 'up', folded ? t('펼치기', 'Expand') : t('접기', 'Collapse'), () => fold(!folded), { 'data-fold': '', 'aria-expanded': String(!folded) })));
  }

  const date = (day) => new Date(day + 'T00:00').toLocaleDateString(ctx.settings.ui, { year: 'numeric', month: 'short', day: 'numeric' });
  function drawPageHeader() {
    const views = item?.views != null && new Intl.NumberFormat(ctx.settings.ui, { notation: 'compact', maximumFractionDigits: 1 }).format(item.views);
    fill(top,
      h('h1', {}, item?.title || (youtube ? t('유튜브 영상', 'YouTube video') : t('(제목 없음)', '(Untitled)'))),
      h('div', { class: 'detail' }, h('div', { class: 'row actions' },
        canCopy() && iconButton('copy', t('요약 복사', 'Copy summary'), copyTab),
        item?.raw && iconButton('download', t('내보내기 (.md)', 'Export (.md)'), () => download(item.title + '.md', toMarkdown(item), 'text/markdown')),
        item && iconButton('share', t('공유', 'Share'), () => openShare([id])),
        item && !busy() && iconButton('retry', t('다시 요약하기', 'Summarize again'), run),
        item && iconButton('note', t('노트 쓰기', 'Write a note'), () => app.newNote({ title: item.title, url: item.url, id })),
        item && iconButton('trash', t('삭제', 'Delete'), async () => { if (await app.remove([id])) app.go('#/library'); })),
      item && h('p', { class: 'meta' },
        item.channel && (item.channelId
          ? h('a', { href: '#/channel/' + item.channelId }, item.channel)
          : h('button', { type: 'button', class: 'plain', title: t('이 채널의 요약 찾기', 'Find summaries from this channel'), onclick: () => app.search(undefined, item.channel) }, item.channel)),
        [
          views && t(`조회수 ${views}회`, `${views} views`),
          item.published && date(item.published),
          item.duration && clock(item.duration),
          item.pages && t(`${item.pages}쪽`, `${item.pages} pages`),
          item.model,
        ].filter(Boolean).map((fact) => h('span', {}, fact)),
        item.url && h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, t('원본 열기', 'Open source')))),
    );
  }

  function drawSource() {
    if (!wide || !item || !text) return source.replaceChildren();
    const pdf = item.type === 'pdf';
    const facts = pdf
      ? [item.pages && t(`${item.pages}쪽`, `${item.pages} pages`), item.size && (item.size / 1048576).toFixed(1) + ' MB']
      : [item.duration && clock(item.duration), t(`${text.lines.length}단락`, `${text.lines.length} paragraphs`)];
    fill(source, h('button', { type: 'button', class: 'source', onclick: () => { select('script'); reveal(bar, 0); } },
      icon(pdf ? 'pdf' : 'doc'),
      h('span', {}, h('b', {}, pdf ? t('PDF 파일', 'PDF file') : item.type === 'youtube' ? t('스크립트', 'Script') : t('원문', 'Text')), h('small', {}, facts.filter(Boolean).join(' · ')))));
  }

  // ----- web chats -----

  async function takeReply(raw, site) {
    const { summary, article } = parse(raw);
    if (!summary.length || !article.length) return toast(t('요약을 찾지 못했습니다. 답 전체를 복사했는지 확인하세요.', 'No summary found. Make sure you copied the whole reply.'));
    await store.updateItem(id, { raw, truncated: false, model: site.name });
    jobs.delete(id);
    notify(id);
  }
  const pasteCard = ({ prompt, site }) =>
    h('ol', { class: 'notice steps' },
      h('li', {}, h('button', { class: 'primary', type: 'button', onclick: () => handOff(prompt, site) }, t(`프롬프트 복사하고 ${site.name} 열기`, `Copy the prompt and open ${site.name}`))),
      h('li', {}, t(`${site.name}에 붙여 넣고 보내세요.`, `Paste it into ${site.name} and send it.`)),
      h('li', {}, t('답이 끝나면 복사해서 여기에 붙여 넣으세요.', 'When the reply is done, copy it and paste it here.'),
        h('textarea', { rows: 2, 'aria-label': t('답 붙여넣기', 'Paste the reply'), placeholder: 'Ctrl+V / ⌘V', onpaste: (event) => takeReply(event.clipboardData.getData('text/plain'), site) })));

  // ----- page -----

  const top = h('header');
  const lead = h('div', { class: 'lead' });
  const bar = h('div', { class: 'tabs', role: 'tablist', onkeydown: (event) => {
    const names = tabs().map(([name]) => name);
    const at = names.indexOf(state.tab);
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: -1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(names.at(next % names.length));
    bar.querySelector('[aria-selected=true]').focus();
  } });
  const panel = h('div', { class: 'tab-panel', role: 'tabpanel' });
  const ai = h('p', { class: 'ai muted' }, t('AI가 쓴 글입니다. 틀릴 수 있으니 중요한 내용은 원본에서 확인하세요.', 'Written by AI. It can be wrong, so check important points against the source.'));
  const foot = h('footer');
  const more = h('div');
  const dock = h('div', { class: 'docked' }, chat.box.dock);
  const actionBar = h('div', { class: 'action-bar' });
  const overlay = h('div', { class: 'overlay' });
  let asked = false; // channelMore

  function drawActionBar() {
    fill(actionBar,
      iconButton('note', t('새 노트', 'New note'), () => {
        state.draft ??= { title: '', body: '' };
        drawNote();
        overlay.querySelector('input').focus();
      }),
      h('div', { class: 'row actions' },
        iconButton('copy', t('복사', 'Copy'), copyTab, { disabled: !canCopy() }),
        iconButton('share', t('공유', 'Share'), () => openShare([id]), { disabled: !item })));
  }
  function drawNote() {
    overlay.hidden = !state.draft;
    if (!state.draft) return overlay.replaceChildren();
    if (overlay.firstChild) return; // redrawing would take the caret away
    overlay.append(noteForm(state, {
      link: { title: item?.title ?? videoUrl, url: item?.url ?? videoUrl, ...(item && { id }) },
      openTab: app.openTab,
      done: () => { drawNote(); drawNotes(); actionBar.firstChild?.focus(); },
    }));
  }

  /** What happened, what to do, and one main action. */
  function failure({ error, code }) {
    const fromYouTube = ['no-captions', 'unavailable', 'blocked', 'withheld'].includes(code);
    return h('div', { class: 'failure', role: 'alert' },
      h('h2', {}, t('요약하지 못했습니다', 'Could not summarize')),
      h('p', { class: 'error' }, error),
      code === 'no-captions' && h('p', { class: 'muted' }, t('자막이 있는 영상을 열면 요약할 수 있습니다.', 'Open a video that has captions to summarize it.')),
      !fromYouTube && h('p', { class: 'muted' }, t('설정에서 연결을 확인한 뒤 다시 시도하세요.', 'Check the connection in Settings, then try again.')),
      h('div', { class: 'row' },
        h('button', { class: 'primary', type: 'button', onclick: run }, t('다시 시도', 'Try again')),
        !fromYouTube && h('button', { type: 'button', onclick: () => (app.embed ? app.openTab('#/settings') : app.go('#/settings')) }, t('설정 열기', 'Open Settings'))));
  }

  function draw() {
    const job = jobs.get(id);
    const content = parse(job?.raw || item?.raw);
    const folded = app.embed && !!ctx.settings.panelFolded;
    const writingNow = busy();
    if (!tabs().some(([name]) => name === state.tab)) state.tab = 'article';
    const ready = !!(item || content.summary.length || writingNow);
    // Nothing summarized yet: the panel shows the shape of what will come, with the one action on it.
    const covered = app.embed && !job && !item?.raw && (!item || state.tab === 'timeline');
    const summary = content.summary.length > 0 && h('div', { class: 'summary' }, h('h2', {}, t('핵심 요약', 'Key points')), h('ol', {}, content.summary.map((line) => h('li', {}, h('span', {}, rich(line, jump))))));
    const start = !ctx.connection ? app.connectCard() : !job && !item?.raw && h('button', { class: 'primary big', type: 'button', onclick: run }, item && item.type !== 'youtube' ? t('요약하기', 'Summarize') : t('영상 요약하기', 'Summarize video'));

    if (app.embed) {
      drawPanelHeader(folded);
      postHeight(folded);
      root.classList.toggle('folded-card', folded);
      drawActionBar();
      drawNote();
    } else drawPageHeader();
    // Room for times past an hour.
    root.style.setProperty('--stamp', item?.duration >= 3600 ? '56px' : '40px');

    fill(lead,
      !covered && start,
      job?.error && failure(job),
      job?.prompt && pasteCard(job),
      (!item?.raw || writingNow) && planNote(),
      !app.embed && summary,
      !app.embed && writingNow && !summary && ghost({ points: true, live: true }),
      !writingNow && item?.truncated && h('p', { class: 'error' }, t('모델의 출력 한도에 걸려 요약이 중간에 끊겼습니다.', 'The summary was cut off by the output limit of the model.')),
      writingNow && h('div', { class: 'float pill', role: 'status' }, h('span', { class: 'spinner' }), h('span', {}, writing(job.raw, item?.type)), h('button', { type: 'button', class: 'quiet', onclick: () => jobs.get(id)?.control.abort() }, t('중지', 'Stop'))),
    );

    drawStrip(content, covered);
    bar.hidden = !ready;
    panel.hidden = !ready && !covered;
    dock.hidden = !ready || (app.embed && state.tab !== 'chat');
    ai.hidden = !item?.raw || state.tab === 'chat' || state.tab === 'script';
    more.hidden = state.tab === 'chat';
    foot.hidden = app.embed && state.tab === 'chat'; // in the card they would push the chat input's log away
    root.classList.toggle('busy-card', writingNow);
    if (ready) {
      const focused = bar.contains(document.activeElement);
      fill(bar, tabs().map(([name, title]) =>
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(state.tab === name), tabindex: state.tab === name ? '0' : '-1', onclick: () => select(name) }, title)));
      if (focused) bar.querySelector('[aria-selected=true]').focus();
    }
    if (covered) {
      fill(panel, preview(start));
      shown = null;
      return;
    }
    if (!ready) return;
    if (state.tab === 'chat') {
      chat.box.refresh();
      if (shown !== 'chat') panel.replaceChildren(chat.box.log);
    } else {
      const nodes = state.tab === 'timeline' ? timeline(content, state.closed, jump, app.embed && (item?.type === 'pdf' ? t('페이지', 'Pages') : t('타임라인', 'Timeline')))
        : state.tab === 'article' ? article(content, jump, reveal)
        : state.tab === 'script' ? (item && text ? script() : [])
        : map(content, item, state);
      fill(panel,
        app.embed && state.tab === 'timeline' && summary,
        nodes.length ? nodes
          : writingNow && state.tab === 'timeline' ? ghost({ points: app.embed && !summary, topics: true, live: true })
          : writingNow ? h('p', { class: 'empty' }, t('작성 중입니다…', 'Writing…'))
          : !job && h('p', { class: 'empty' }, t('아직 요약이 없습니다.', 'No summary yet.')));
    }
    shown = state.tab;
    if (state.tab === 'map') centerMap();
    mark(false);
    drawSource();
    if (!asked && item?.type === 'youtube') {
      asked = true;
      // From the panel, another video opens in a tab: this one stays with the video on the page.
      channelMore(item, app.embed ? { ...app, openYoutube: (video) => app.openTab('#/item/yt-' + video) } : app).then((node) => node && more.append(node), () => {});
    }
  }

  async function drawNotes() {
    const notes = (await store.listItems()).filter((note) => note.type === 'note' && note.links.some((entry) => entry.id === id));
    fill(foot, notes.length > 0 && h('h2', {}, t(`노트 ${notes.length}개`, `Notes (${notes.length})`)), notes.map((note) =>
      h('a', { class: 'note-link', href: '#/note/' + note.id }, icon('note'), note.title || note.body.slice(0, 60) || t('(제목 없음)', '(Untitled)'))));
  }

  // ----- messages -----

  function onTime(seconds) {
    now = seconds;
    mark(false);
  }
  function onMessage(event) {
    if (event.origin !== 'https://www.youtube.com') return;
    if (app.embed) {
      if (!event.data || typeof event.data !== 'object') return; // other scripts on YouTube may send strings
      if ('time' in event.data) onTime(event.data.time);
      if ('dark' in event.data) {
        pageDark = !!event.data.dark;
        if (ctx.settings.theme !== 'system') return;
        document.documentElement.style.colorScheme = pageDark ? 'dark' : 'light';
        draw();
      }
      return;
    }
    if (event.source !== viewer?.contentWindow) return;
    try {
      const time = JSON.parse(event.data).info?.currentTime;
      if (time !== undefined) onTime(time);
    } catch {}
  }

  let queued = null;
  const watch = (changed) => {
    if (changed !== id || queued) return;
    // Redraw a streaming summary a few times a second, not for every token.
    queued = setTimeout(async () => {
      queued = null;
      if (!item || !busy()) await load();
      draw();
      drawSide();
    }, 150);
  };

  body.append(lead, bar, panel, ai, foot, more);
  const root = app.embed
    ? h('article', { class: 'item card-panel' }, top, body, dock, actionBar, back, overlay)
    : h('article', { class: 'item' + (wide && item?.type !== 'web' ? ' split' : '') }, h('div', { class: 'column' }, top, stripBox, body, dock, back), wide && side);
  // The panel's iframe must not navigate away from the video: its links open in a tab.
  if (app.embed) root.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#/"]');
    if (!link) return;
    event.preventDefault();
    app.openTab(link.getAttribute('href'));
  });
  // The panel keeps its tabs and the time strip above the scrolling body.
  if (app.embed) {
    root.insertBefore(bar, body);
    root.insertBefore(stripBox, body);
  }

  const scrollTarget = app.embed ? body : window;
  scrollTarget.addEventListener('scroll', onScroll);
  const hand = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
  hand.forEach((type) => scrollTarget.addEventListener(type, byHand, { passive: true }));
  watchers.add(watch);
  addEventListener('message', onMessage);
  draw();
  drawSide();
  drawNotes();
  // The caller puts the node on the page after this returns.
  const restore = setTimeout(() => {
    scrolls().scrollTop = state.scroll[state.tab] ?? 0;
    centerMap();
  });
  return {
    node: root,
    update: async () => { await load(); draw(); drawNotes(); },
    leave() {
      watchers.delete(watch);
      clearTimeout(queued);
      clearTimeout(restore);
      scrollTarget.removeEventListener('scroll', onScroll);
      hand.forEach((type) => scrollTarget.removeEventListener(type, byHand));
      removeEventListener('message', onMessage);
      translating?.abort();
      if (viewer?.src.startsWith('blob:')) URL.revokeObjectURL(viewer.src.split('#')[0]);
    },
  };
}
