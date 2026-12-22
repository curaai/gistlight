import * as store from './lib/store.js';
import { blocks, download, drawMap, fill, h, icon, iconButton, refButton, rich, svgToPng, toast } from './lib/dom.js';
import {
  applyTranslation, batches, chatPrompt, clock, numbered, parse, sourceText, summaryPrompt, system, toMarkdown, toSrt, translatePrompt,
} from './lib/summary.js';
import { CHATS, stream } from './lib/llm.js';
import { USAGE } from './lib/chatgpt.js';
import { captions, videoId } from './lib/youtube.js';
import { readPdf } from './lib/extract.js';
import { ctx, t } from './lib/context.js';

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

export async function addWeb({ title, url, lines }) {
  const known = (await store.listItems()).find((item) => item.type === 'web' && item.url === url);
  if (!known) return store.createItem({ type: 'web', title, url }, { lines });
  await store.saveText(known.id, { lines });
  return store.updateItem(known.id, { title });
}

// ---------- summarizing ----------

/**
 * Unfinished summaries: id -> {control, raw, error, prompt}. They continue while the user looks elsewhere.
 * With a web chat, `prompt` waits for the user to bring the reply back.
 */
export const jobs = new Map();
const watchers = new Set();
const notify = (id) => watchers.forEach((watch) => watch(id));

const running = (id) => jobs.has(id) && !jobs.get(id).error && !jobs.get(id).prompt;

const usageLink = () => h('a', { href: USAGE, target: '_blank', rel: 'noreferrer' }, t('사용량 관리', 'Manage usage'));

/** Shown wherever requests count toward the ChatGPT plan. */
const planNote = () => ctx.connection?.provider === 'chatgpt' && h('small', { class: 'muted' }, t('ChatGPT 구독 사용 중', 'Using ChatGPT plan'), ' · ', usageLink());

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
    else job.error = explain(error);
  }
  notify(id);
}

// ---------- item page ----------

const chats = new Map(); // id -> messages; kept in memory only

export async function itemView(id, app) {
  let item;
  let text;
  let tab = 'timeline';
  let original = false;
  let follow = true;
  let zoom = 1;
  let viewer = null;
  let shown = null;
  const wide = !app.embed && !app.panel;
  const load = async () => ([item, text] = await Promise.all([store.getItem(id), store.getText(id)]));
  await load();

  const youtube = id.startsWith('yt-') ? id.slice(3) : null;
  const run = () => summarize(id, youtube && (() => addYoutube(youtube)));

  // ----- player and PDF viewer -----

  const side = h('aside');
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
    if (viewer) side.replaceChildren(viewer);
  }
  const tell = (message) => viewer?.contentWindow?.postMessage(JSON.stringify(message), 'https://www.youtube.com');

  async function jump({ s, p }) {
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

  // ----- translation -----

  let translating = null;
  const translated = () => (text?.to === ctx.settings.language ? text.translated : []);

  /** Translates the script in batches and saves each one, so a stopped run can continue later. */
  async function translate() {
    if (!ctx.connection) return toast(t('먼저 LLM을 연결하세요.', 'Connect an LLM first.'));
    const language = ctx.settings.language;
    const done = [...translated()];
    original = false;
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

  const timeline = (content) =>
    content.timeline.map((group) => h('section', { class: 'topic' },
      h('h3', {}, group.ref && refButton(group.ref, jump), h('span', {}, rich(group.text, jump))),
      h('ul', {}, group.body.map((point) => h('li', {}, point.ref && refButton(point.ref, jump), h('span', {}, rich(point.text, jump)))))));

  const article = (content) =>
    content.article.map((group) => h('section', { class: 'article' }, group.text && h('h3', {}, rich(group.text, jump)), blocks(group.body.join('\n'), jump)));

  function script() {
    const source = text?.lines ?? [];
    const done = translated().length;
    // Lines that are not translated yet show the original.
    const lines = done && !original ? [...translated(), ...source.slice(done)] : source;
    const plain = () => lines.map((line) => line.x).join('\n');
    return [
      h('div', { class: 'row spread tools' },
        h('div', { class: 'row' },
          translating
            ? h('button', { type: 'button', onclick: () => translating.abort() }, h('span', { class: 'spinner' }), t(`번역 중지 (${done}/${source.length})`, `Stop translating (${done}/${source.length})`))
            : ctx.connection?.provider !== 'web' && done < source.length && text.lang !== ctx.settings.language && h('button', { type: 'button', onclick: translate }, done ? t('이어서 번역', 'Continue translating') : t('LLM으로 번역', 'Translate with the LLM')),
          done > 0 && h('button', { type: 'button', onclick: () => { original = !original; draw(); } }, original ? t('번역 보기', 'Show translation') : t('원문 보기', 'Show original')),
          item.type === 'youtube' && !app.panel && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: follow, onchange: (event) => (follow = event.target.checked) }), t('자동 스크롤', 'Auto-scroll'))),
        h('div', { class: 'row' },
          iconButton('copy', t('복사', 'Copy'), () => copy(plain())),
          iconButton('download', item.type === 'youtube' ? t('자막 다운로드 (.srt)', 'Download subtitles (.srt)') : t('다운로드 (.txt)', 'Download (.txt)'), () =>
            item.type === 'youtube' ? download(item.title + '.srt', toSrt(lines), 'application/x-subrip') : download(item.title + '.txt', plain(), 'text/plain')))),
      h('ol', { class: 'script' }, lines.map((line) => {
        const label = 's' in line ? clock(line.s) : line.p ? 'p.' + line.p : null;
        return h('li', { 'data-s': 's' in line && String(line.s) }, label && refButton(label, () => jump('s' in line ? { s: Math.floor(line.s) } : { p: line.p })), h('span', {}, line.x));
      })),
    ];
  }

  function map(content) {
    if (!content.map) return [];
    const svg = drawMap(content.map);
    const { width, height } = svg.viewBox.baseVal;
    const label = h('output');
    const scale = (value) => {
      zoom = Math.min(3, Math.max(0.25, value));
      svg.setAttribute('width', width * zoom);
      svg.setAttribute('height', height * zoom);
      label.textContent = Math.round(zoom * 100) + '%';
    };
    scale(zoom);
    return [
      h('div', { class: 'row end tools' },
        h('button', { type: 'button', 'aria-label': t('축소', 'Zoom out'), onclick: () => scale(zoom - 0.25) }, '−'),
        label,
        h('button', { type: 'button', 'aria-label': t('확대', 'Zoom in'), onclick: () => scale(zoom + 0.25) }, '+'),
        iconButton('retry', t('원래 크기', 'Reset zoom'), () => scale(1)),
        iconButton('download', t('이미지로 저장 (.png)', 'Save as image (.png)'), async () => download(item.title + '.png', await svgToPng(svg)))),
      h('div', { class: 'map' }, svg),
    ];
  }

  // The chat keeps one set of nodes per visit, so typing survives redraws of the page around it.
  const chat = (() => {
    if (!chats.has(id)) chats.set(id, []);
    const messages = chats.get(id);
    const log = h('div', { class: 'log', 'aria-live': 'polite' });
    const input = h('textarea', { rows: '2', placeholder: t('무엇이든 물어보세요', 'Ask anything about this'), 'aria-label': t('질문', 'Question') });
    const send = h('button', { class: 'icon-button primary' });
    const web = ctx.connection?.provider === 'web' && CHATS[ctx.connection.site];
    let control = null;
    let failed = null;

    const refresh = () => {
      send.replaceChildren(icon(control ? 'stop' : 'send'));
      send.setAttribute('aria-label', control ? t('중지', 'Stop') : t('보내기', 'Send'));
      const { questions } = parse(jobs.get(id)?.raw || item?.raw);
      fill(log,
        !messages.length && h('p', { class: 'empty' }, t('이 자료에 대해 궁금한 것을 질문해 주세요.', 'Ask a question about this source.')),
        messages.map((message, i) => h('div', { class: 'message ' + message.role },
          message.role === 'user' ? message.content : blocks(message.content, jump),
          message.role === 'assistant' && !message.content && h('span', { class: 'busy' }, t('답변을 쓰는 중입니다…', 'Writing a reply…')),
          message.role === 'assistant' && message.content && !(control && i === messages.length - 1) && iconButton('copy', t('복사', 'Copy'), () => copy(message.content)))),
        failed && h('p', { class: 'error', role: 'alert' }, failed),
        !messages.length && h('div', { class: 'suggest' }, questions.map((question) => h('button', { type: 'button', onclick: () => ask(question) }, question))),
      );
    };
    async function ask(question) {
      if (control || !question.trim()) return;
      if (!ctx.connection) return toast(t('먼저 LLM을 연결하세요.', 'Connect an LLM first.'));
      if (!text) return toast(t('먼저 영상을 요약하세요.', 'Summarize the video first.'));
      input.value = '';
      if (web) return handOff([system(await store.agents()), sourceText(item, text), chatPrompt(question.trim(), ctx.settings.language)].join('\n\n'), web);
      failed = null;
      control = new AbortController();
      messages.push({ role: 'user', content: question.trim() }, { role: 'assistant', content: '' });
      const reply = messages.at(-1);
      refresh();
      try {
        await stream(ctx.connection, {
          system: system(await store.agents()),
          source: sourceText(item, text),
          turns: messages.slice(0, -1).map((message) => (message.role === 'user' ? { ...message, content: chatPrompt(message.content, ctx.settings.language) } : message)),
          signal: control.signal,
          onText: (value) => {
            reply.content = value;
            refresh();
          },
        });
      } catch (error) {
        if (error.name !== 'AbortError') failed = explain(error);
        // Drop a question without an answer, and give it back for another try.
        if (!reply.content) {
          messages.splice(-2);
          input.value = question;
        }
      }
      control = null;
      refresh();
    }
    const form = h('form', { class: 'ask', onsubmit: (event) => { event.preventDefault(); control ? control.abort() : ask(input.value); } }, input, send);
    input.addEventListener('keydown', (event) => {
      // isComposing: Enter that confirms Korean or Japanese input must not send.
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        ask(input.value);
      }
    });
    refresh();
    return { node: h('div', { class: 'chat' }, log, form, planNote(), h('small', { class: 'muted' }, web
      ? t(`질문을 보내면 원문과 함께 복사하고 ${web.name}을(를) 엽니다. 붙여 넣고 보내면 답은 그곳에 나옵니다.`, `Sending copies your question with the source and opens ${web.name}. Paste it there to get the reply.`)
      : t('대화는 저장되지 않습니다. 답변이 틀릴 수 있습니다.', 'Chats are not saved. Replies can be wrong.'))), refresh, stop: () => control?.abort() };
  })();

  // ----- page -----

  const copy = async (value) => {
    await navigator.clipboard.writeText(value);
    toast(t('복사했습니다.', 'Copied.'));
  };
  const actions = () => {
    const part = ['timeline', 'article'].includes(tab) ? tab : undefined;
    return h('div', { class: 'row actions' },
      item?.raw && iconButton('copy', t('요약 복사', 'Copy summary'), () => copy(toMarkdown(item, part))),
      item?.raw && !app.embed && iconButton('download', t('내보내기 (.md)', 'Export (.md)'), () => download(item.title + '.md', toMarkdown(item), 'text/markdown')),
      item && !busy() && iconButton('retry', t('다시 요약하기', 'Summarize again'), run),
      item && iconButton('note', t('노트 쓰기', 'Write a note'), () => app.newNote({ title: item.title, url: item.url, id })),
      item && !app.embed && iconButton('trash', t('삭제', 'Delete'), async () => { if (await app.remove([id])) app.go('#/library'); }),
      app.embed && iconButton('folder', t('워크스페이스', 'Workspace'), () => app.openTab('#/library')),
      app.embed && item && iconButton('open', t('탭에서 열기', 'Open in a tab'), () => app.openTab('#/item/' + id)),
      app.embed && iconButton('gear', t('설정', 'Settings'), () => app.openTab('#/settings')));
  };
  const busy = () => running(id);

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

  const top = h('header');
  const lead = h('div', { class: 'lead' });
  const bar = h('div', { class: 'tabs', role: 'tablist' });
  const panel = h('div', { class: 'tab-panel', role: 'tabpanel' });
  const foot = h('footer');

  function draw() {
    const job = jobs.get(id);
    const content = parse(job?.raw || item?.raw);
    if (!tabs().some(([name]) => name === tab)) tab = 'article';
    fill(top,
      app.embed ? h('b', { class: 'brand' }, h('img', { src: 'icons/48.png', alt: '' }), 'LiveWiki Alter') : h('h1', {}, item?.title ?? t('유튜브 영상', 'YouTube video')),
      actions(),
      !app.embed && item && h('p', { class: 'muted meta' },
        item.channel && h('button', { type: 'button', class: 'plain', title: t('이 채널의 요약 찾기', 'Find summaries from this channel'), onclick: () => app.search(undefined, item.channel) }, item.channel),
        item.url && h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, t('원본 열기', 'Open source')),
        [item.duration && clock(item.duration), item.pages && t(`${item.pages}쪽`, `${item.pages} pages`), item.size && (item.size / 1048576).toFixed(1) + ' MB', item.model]
          .filter(Boolean).map((fact) => h('span', {}, fact))),
    );
    fill(lead,
      !ctx.connection && app.connectCard(),
      job?.error && h('p', { class: 'error', role: 'alert' }, job.error, ' ', h('button', { type: 'button', onclick: run }, t('다시 시도', 'Try again'))),
      busy() && h('div', { class: 'row busy', role: 'status' }, h('span', { class: 'spinner' }), job.raw ? t('요약을 쓰는 중입니다…', 'Writing the summary…') : t('내용을 읽는 중입니다…', 'Reading the source…'), h('button', { type: 'button', onclick: () => jobs.get(id)?.control.abort() }, t('중지', 'Stop'))),
      job?.prompt && pasteCard(job),
      !job && !item?.raw && ctx.connection && h('button', { class: 'primary big', type: 'button', onclick: run }, item && item.type !== 'youtube' ? t('요약하기', 'Summarize') : t('영상 요약하기', 'Summarize video')),
      !item?.raw && planNote(),
      content.summary.length > 0 && h('div', { class: 'summary' }, h('h2', {}, t('핵심 요약', 'Key points')), h('ol', {}, content.summary.map((line) => h('li', {}, h('span', {}, rich(line, jump)))))),
      !busy() && item?.truncated && h('p', { class: 'error' }, t('모델의 출력 한도에 걸려 요약이 중간에 끊겼습니다.', 'The summary was cut off by the output limit of the model.')),
    );

    const ready = item || content.summary.length;
    bar.hidden = panel.hidden = !ready;
    if (!ready) return;
    fill(bar, tabs().map(([name, label]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === name), onclick: () => { tab = name; draw(); } }, label)));
    if (tab === 'chat') {
      chat.refresh();
      if (shown !== 'chat') panel.replaceChildren(chat.node);
    } else {
      const nodes = { timeline, article, script, map }[tab](content);
      fill(panel, nodes.length ? nodes : h('p', { class: 'empty' }, busy() ? t('작성 중입니다…', 'Writing…') : t('아직 요약이 없습니다.', 'No summary yet.')));
    }
    shown = tab;
  }

  async function drawNotes() {
    const notes = (await store.listItems()).filter((note) => note.type === 'note' && note.links.some((entry) => entry.id === id));
    fill(foot, notes.length > 0 && h('h2', {}, t(`노트 ${notes.length}개`, `Notes (${notes.length})`)), notes.map((note) =>
      h('a', { class: 'note-link', href: '#/note/' + note.id, onclick: (event) => { if (app.embed) { event.preventDefault(); app.openTab('#/note/' + note.id); } } }, icon('note'), note.title || note.body.slice(0, 60) || t('(제목 없음)', '(Untitled)'))));
  }

  // ----- following the video -----

  function onTime(seconds) {
    if (tab !== 'script') return;
    const rows = [...panel.querySelectorAll('[data-s]')];
    const row = rows.findLast((candidate) => Number(candidate.dataset.s) <= seconds);
    if (!row || row.classList.contains('now')) return;
    panel.querySelector('.now')?.classList.remove('now');
    row.classList.add('now');
    if (!follow) return;
    // Not scrollIntoView: inside the iframe that would scroll the YouTube page too.
    const page = document.scrollingElement;
    page.scrollTo({ top: page.scrollTop + row.getBoundingClientRect().top - innerHeight / 3, behavior: 'smooth' });
  }
  function onMessage(event) {
    if (event.origin !== 'https://www.youtube.com') return;
    if (app.embed) return void ('time' in event.data && onTime(event.data.time));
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
  watchers.add(watch);
  addEventListener('message', onMessage);
  draw();
  drawSide();
  drawNotes();
  return {
    node: h('article', { class: 'item' + (wide && item?.type !== 'web' ? ' split' : '') }, h('div', { class: 'body' }, top, lead, bar, panel, foot), wide && side),
    leave() {
      watchers.delete(watch);
      clearTimeout(queued);
      removeEventListener('message', onMessage);
      chat.stop();
      translating?.abort();
      if (viewer?.src.startsWith('blob:')) URL.revokeObjectURL(viewer.src.split('#')[0]);
    },
  };
}
