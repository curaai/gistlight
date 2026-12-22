// The home page (input, YouTube search, current tab, examples) and the first-run guide.
import * as store from './lib/store.js';
import { fill, h, icon, iconButton, rich, toast } from './lib/dom.js';
import { clock, parse } from './lib/summary.js';
import { searchVideos, videoId } from './lib/youtube.js';
import { setQuickMenu } from './lib/quick.js';
import { readTab } from './lib/extract.js';
import { addPdf, summarize } from './item.js';
import { ctx, t } from './lib/context.js';

const thumb = (id) => h('img', { class: 'ringed', src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, alt: '', loading: 'lazy' });

// ---------- PDFs and the current tab ----------

export async function openPdf(file, app, andSummarize = true) {
  if (!file) return;
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return toast(t('PDF 파일만 넣을 수 있습니다.', 'Only PDF files are supported.'));
  try {
    toast(t('PDF를 읽는 중입니다…', 'Reading the PDF…'));
    const item = await addPdf(file, (page, pages) => toast(t(`PDF를 읽는 중입니다… ${page}/${pages}쪽`, `Reading the PDF… page ${page} of ${pages}`)));
    toast(t('PDF를 저장했습니다.', 'PDF saved.'));
    if (andSummarize) summarize(item.id);
    app.go(app.link(item));
  } catch (error) {
    toast(error.message);
  }
}

async function fetchPdf(url, title) {
  if (url.startsWith('file:')) throw new Error(t('내 컴퓨터의 PDF는 이 창에 끌어다 놓으세요.', 'Drop local PDFs onto this window.'));
  const origins = [new URL(url).origin + '/*'];
  if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins })))
    throw new Error(t('사이트 접근을 허용해야 합니다.', 'Site access is required.'));
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const name = title || decodeURIComponent(new URL(url).pathname.split('/').pop());
  return Object.assign(new File([await response.blob()], name, { type: 'application/pdf' }), { url });
}

async function currentTabCard(app) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url;
  if (!/^https?:|^file:/.test(url ?? ''))
    return h('div', { class: 'notice' }, h('p', {}, t('지금 보는 페이지를 읽으려면 툴바의 LiveWiki Alter 아이콘을 누르세요.', 'Click the LiveWiki Alter toolbar icon to read the current page.')));
  const id = videoId(url);
  const save = async (andSummarize) => {
    try {
      const page = await readTab(tab.id);
      if (page.pdf) return openPdf(await fetchPdf(url, tab.title), app, andSummarize);
      if (!page.lines.length) return toast(t('이 페이지에서 글을 찾지 못했습니다.', 'No text found on this page.'));
      const item = await store.addWeb(page);
      if (andSummarize) summarize(item.id);
      else toast(t('페이지를 저장했습니다.', 'Page saved.'));
      app.go(app.link(item));
    } catch (error) {
      toast(t('이 페이지는 읽을 수 없습니다: ', 'Cannot read this page: ') + error.message);
    }
  };
  return h('div', { class: 'notice' },
    h('p', {}, h('b', {}, t('지금 보는 페이지: ', 'Current page: ')), tab.title || url),
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'button', onclick: () => (id ? app.openYoutube(id) : save(true)) }, t('이 페이지 요약', 'Summarize page')),
      !id && h('button', { type: 'button', onclick: () => save(false) }, t('이 페이지 저장', 'Save page')),
      h('button', { type: 'button', onclick: () => app.newNote({ title: tab.title, url }) }, t('노트 쓰기', 'Write a note'))));
}

// ---------- examples ----------

let loading;
const examples = () => (loading ??= fetch('examples.json').then((response) => response.json()));

/** Saves the shipped summary as a normal item, so it opens without any LLM. */
async function openExample(app) {
  const { raw, lines, ...meta } = (await examples()).video;
  const id = 'yt-' + meta.id;
  if (!(await store.getItem(id))?.raw) {
    await store.createItem({ ...meta, id, type: 'youtube', raw: raw[ctx.settings.language === 'ko' ? 'ko' : 'en'], model: t('예시', 'Example') }, { lines, lang: 'en' });
  }
  app.go('#/item/' + id);
}

/** The finished example is shown as itself, so it is clear what a summary is before anything is clicked. */
async function exampleCards(app) {
  const { video, links } = await examples();
  const points = parse(video.raw[ctx.settings.language === 'ko' ? 'ko' : 'en']).summary.slice(0, 3);
  return h('section', { class: 'examples' },
    h('h2', {}, t('예시로 시작해 보세요', 'Start with an example')),
    h('div', { class: 'card feature' },
      h('span', { class: 'shot' }, thumb(video.id), h('span', { class: 'length' }, clock(video.duration))),
      h('div', { class: 'feature-text' },
        // The title's button covers the whole block, so all of it opens the summary.
        h('h3', {}, h('button', { type: 'button', class: 'stretch', onclick: () => openExample(app) }, video.title)),
        h('small', {}, video.channel, ' · ', h('b', {}, t('완성된 요약 보기 (LLM 불필요)', 'Finished summary, no LLM needed'))),
        h('ol', { class: 'points' }, points.map((point) => h('li', {}, rich(point)))))),
    h('div', { class: 'example-list' }, links.map((entry) =>
      h('button', { type: 'button', class: 'card media', onclick: () => app.openYoutube(entry.id) },
        h('span', { class: 'media-shot' }, thumb(entry.id)),
        h('span', { class: 'media-text' },
          h('span', { class: 'media-title' }, entry.title),
          h('small', {}, entry.channel, ' · ', t('눌러서 요약하기', 'Click to summarize')))))),
    h('p', { class: 'muted' }, h('a', { href: '#/welcome' }, t('처음이신가요? 시작 안내 보기', 'New here? Read the getting started guide'))));
}

// ---------- home ----------

/** What the text in the input is, before it is sent. */
function kindOf(value) {
  const text = value.trim();
  if (!text) return '';
  if (videoId(text)) return 'youtube';
  if (/^(https?|file):\/\/\S+\.pdf([?#]\S*)?$/i.test(text)) return 'pdf';
  if (/^(https?:\/\/|www\.)\S*$|^[\w-]+(\.[\w-]+)+\/\S*$/i.test(text)) return 'wrong';
  return 'words';
}

export async function homeView(app) {
  let search = null; // {words, state: 'loading' | 'done' | 'error', videos, error}
  let dropping = null; // hint while a file is dragged over

  const input = h('input', { type: 'text', 'aria-label': t('유튜브 링크 또는 검색어', 'YouTube link or search words'), placeholder: t('유튜브 링크나 검색어를 넣거나 PDF를 끌어다 놓으세요', 'Paste a YouTube link, type to search, or drop a PDF'), oninput: () => { if (!input.value.trim()) search = null; drawHint(); drawBody(); } });
  const file = h('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true, onchange: () => openPdf(file.files[0], app) });
  const send = h('button', { class: 'primary' });
  const hint = h('p', { class: 'hint', role: 'status' });
  const results = h('div', { class: 'found', 'aria-live': 'polite' });
  const below = h('div', { class: 'below' });

  function drawHint() {
    const kind = kindOf(input.value);
    send.textContent = kind === 'words' ? t('검색', 'Search') : t('요약하기', 'Summarize');
    hint.textContent = dropping ?? {
      youtube: t('✓ 유튜브 링크', '✓ YouTube link'),
      pdf: t('✓ PDF 링크', '✓ PDF link'),
      wrong: t('⚠ 유튜브나 PDF 링크가 아닙니다', '⚠ Not a YouTube or PDF link'),
      words: t('링크가 아니므로 유튜브에서 검색합니다', 'Not a link, so this searches YouTube'),
    }[kind] ?? '';
    hint.dataset.kind = dropping ? 'pdf' : kind;
  }

  async function find(words) {
    const mine = (search = { words, state: 'loading' });
    drawBody();
    try {
      mine.videos = await searchVideos(words);
      mine.state = 'done';
    } catch (error) {
      mine.state = 'error';
      mine.error = error.message;
    }
    if (search === mine) drawBody();
  }

  const submit = async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    const kind = kindOf(text);
    if (kind === 'youtube') return app.openYoutube(videoId(text));
    if (kind === 'words') return find(text);
    if (kind === 'pdf') {
      try {
        return await openPdf(await fetchPdf(text), app);
      } catch (error) {
        return toast(t('PDF를 가져오지 못했습니다: ', 'Could not get the PDF: ') + error.message);
      }
    }
    toast(t('올바른 유튜브 링크를 넣어 주세요.', 'Enter a valid YouTube link.'));
  };

  const close = () => {
    search = null;
    input.value = '';
    drawHint();
    drawBody();
    input.focus();
  };

  async function drawResults() {
    if (!search) return fill(results);
    const mine = search;
    const saved = new Set((await store.listItems()).map((item) => item.id));
    if (search !== mine) return;
    const row = (video) => {
      const id = 'yt-' + video.id;
      const known = saved.has(id);
      return h('li', {},
        h('span', { class: 'shot' }, thumb(video.id), video.duration && h('span', { class: 'length' }, video.duration)),
        h('span', { class: 'about' },
          h('b', {}, video.title),
          h('small', {}, [video.channel, video.views, video.published].filter(Boolean).join(' · ')),
          known && h('small', { class: 'saved' }, t('✓ 저장한 영상', '✓ Saved'))),
        known
          ? h('button', { type: 'button', 'aria-label': t(`열기: ${video.title}`, `Open: ${video.title}`), onclick: () => app.go('#/item/' + id) }, t('열기', 'Open'))
          : h('button', { type: 'button', class: 'primary', 'aria-label': t(`요약하기: ${video.title}`, `Summarize: ${video.title}`), onclick: () => app.openYoutube(video.id) }, t('요약하기', 'Summarize')));
    };
    fill(results,
      h('div', { class: 'row spread' },
        h('h2', {}, t(`“${mine.words}” 검색 결과`, `Results for “${mine.words}”`)),
        h('button', { type: 'button', onclick: close }, t('검색 닫기', 'Close search'))),
      mine.state === 'loading' && h('p', { class: 'row busy' }, h('span', { class: 'spinner' }), t('유튜브에서 찾는 중입니다…', 'Searching YouTube…')),
      mine.state === 'error' && h('div', { class: 'notice' },
        h('p', { class: 'error', role: 'alert' }, t('검색하지 못했습니다. ', 'Search failed. '), mine.error),
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => find(mine.words) }, t('다시 시도', 'Try again')))),
      mine.state === 'done' && (mine.videos.length
        ? h('ul', { class: 'videos' }, mine.videos.map(row))
        : h('p', { class: 'empty' }, t('검색 결과가 없습니다. 다른 말로 찾아보세요.', 'No videos found. Try other words.'))));
  }

  async function drawBelow() {
    const items = (await store.listItems()).filter((item) => item.type !== 'folder');
    const recent = items.filter((item) => !item.archived).slice(0, 6);
    fill(below,
      !ctx.connection && app.connectCard(),
      app.panel && (await currentTabCard(app)),
      recent.length > 0 && h('section', { class: 'recents' }, h('h2', {}, t('최근 항목', 'Recent')), h('div', { class: 'recent-list' }, recent.map((item) => app.row(item)))),
      items.length === 0 && (await exampleCards(app)));
  }

  function drawBody() {
    below.hidden = !!search;
    drawResults();
  }

  const overFile = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    const type = event.dataTransfer.items[0]?.type;
    dropping = !type || type === 'application/pdf' ? t('PDF를 놓으면 읽습니다', 'Drop the PDF to read it') : t('⚠ PDF 파일만 넣을 수 있습니다', '⚠ Only PDF files are supported');
    drawHint();
  };
  const endFile = (event) => {
    if (event.type === 'dragleave' && event.currentTarget.contains(event.relatedTarget)) return;
    dropping = null;
    drawHint();
  };

  const node = h('section', { class: 'home', ondragenter: overFile, ondragleave: endFile, ondrop: endFile },
    h('h1', {}, t('무엇을 요약할까요?', 'What should we summarize?')),
    h('div', { class: 'composer' },
      h('form', { class: 'ask', onsubmit: submit },
        iconButton('plus', t('PDF 추가', 'Add a PDF'), () => file.click()),
        input, file, send),
      hint),
    results, below);

  drawHint();
  await drawBelow();
  // Items change while a summary runs in the background: redraw around the input, never the input.
  return { node, update: () => { drawBelow(); drawResults(); } };
}

// ---------- welcome ----------

const switchRow = (box, label, note) =>
  h('div', { class: 'switch' },
    h('label', { class: 'check' }, box, h('span', {}, label)),
    h('p', { class: 'muted' }, note));

/** The on/off switch for the menu shown on every web page. */
export function quickSwitch() {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: !!ctx.settings.quickMenu, onchange: async () => {
    const want = box.checked;
    try {
      box.checked = await setQuickMenu(want);
    } catch (error) {
      box.checked = !want;
      return toast(error.message);
    }
    if (want && !box.checked) toast(t('사이트 접근을 허용해야 켤 수 있습니다.', 'Allow site access to turn this on.'));
  } });
  return switchRow(box, t('모든 웹페이지에 퀵메뉴 보이기', 'Show the quick menu on every web page'),
    t('페이지 옆의 작은 메뉴로 새 노트를 쓰거나 그 페이지를 저장합니다. 켤 때 사이트 접근 허용을 묻습니다.', 'A small menu at the side of a page to write a note or save that page. Turning it on asks for site access.'));
}

/** The on/off switch for the summary button on YouTube thumbnails. */
export function thumbSwitch() {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: !!ctx.settings.thumbButton, onchange: () => store.saveSettings({ thumbButton: box.checked }) });
  return switchRow(box, t('유튜브 썸네일에 요약 버튼 보이기', 'Show a summary button on YouTube thumbnails'),
    t('썸네일의 버튼을 누르면 팝업에서 아티클을 봅니다. 요약이 없으면 연결한 LLM으로 새로 만듭니다.', 'Press the button on a thumbnail to read the article in a popup. If there is no summary yet, your connected LLM writes one.'));
}

export async function welcomeView(app) {
  const { video } = await examples();
  const videos = (await store.listItems()).filter((item) => item.type === 'youtube');
  const done = [!!ctx.connection, videos.some((item) => !['예시', 'Example'].includes(item.model)), videos.some((item) => item.raw)];
  const next = done.indexOf(false); // the one step that gets the primary button
  const out = (href, label, main) => h('a', { class: main ? 'button primary' : 'button', href, target: '_blank', rel: 'noreferrer' }, label);
  const main = (i) => (next === i ? 'primary' : null);
  const step = (i, title, text, action) =>
    h('li', { 'data-done': String(done[i]) },
      h('span', { class: 'num' }, done[i] ? icon('check') : i + 1),
      h('div', {},
        h('h3', {}, title, done[i] && h('small', {}, t('완료', 'Done'))),
        h('p', { class: 'muted' }, text),
        h('div', { class: 'row' }, action)));
  const faq = (question, answer) => h('details', {}, h('summary', {}, question), h('p', {}, answer));
  return h('section', { class: 'welcome' },
    h('div', { class: 'page-head' },
      h('h1', {}, t('LiveWiki Alter 시작하기', 'Getting started with LiveWiki Alter')),
      h('p', { class: 'muted' }, t(`3단계 중 ${done.filter(Boolean).length}단계 완료`, `${done.filter(Boolean).length} of 3 steps done`))),
    h('ol', { class: 'guide' },
      step(0, t('LLM 연결', 'Connect an LLM'),
        t('ChatGPT 구독, API 키, 내 컴퓨터의 모델, 웹 채팅 중 하나를 고르세요.', 'Pick a ChatGPT plan, an API key, a model on your computer or a web chat.'),
        h('button', { type: 'button', class: main(0), onclick: () => app.go('#/settings') }, ctx.connection ? t('연결 확인하기', 'Check the connection') : t('LLM 연결하기', 'Connect an LLM'))),
      step(1, t('유튜브 영상 열기', 'Open a YouTube video'),
        t('자막이 있는 영상의 페이지를 열면 LiveWiki Alter 패널이 영상 옆에 나타납니다.', 'On the page of a video with captions, the LiveWiki Alter panel appears beside the player.'),
        out(video.url, t('예시 영상 열기', 'Open a sample video'), next === 1)),
      step(2, t('패널에서 요약 읽기', 'Read the summary in the panel'),
        t('패널의 “영상 요약하기”를 누르면 핵심 요약, 타임라인, 아티클이 채워집니다. 먼저 결과가 어떤지 볼 수도 있습니다.', 'Press “Summarize video” in the panel for key points, a timeline and an article. You can look at a finished one first.'),
        h('button', { type: 'button', class: main(2), onclick: () => openExample(app) }, t('예시 요약 보기', 'See an example summary')))),
    h('h2', {}, t('퀵메뉴', 'Quick menu')),
    quickSwitch(),
    h('h2', {}, t('자주 묻는 질문', 'Questions and answers')),
    h('div', { class: 'faq' },
      faq(t('자막이 없는 영상도 요약되나요?', 'Can it summarize a video without captions?'), t('안 됩니다. 요약은 자막을 읽어 만들기 때문에 사람이 올렸거나 자동으로 생성된 자막이 있어야 합니다. 비공개, 멤버십, 라이브 영상도 지원하지 않습니다.', 'No. Summaries are written from captions, so the video needs uploaded or auto-generated ones. Private, members-only and live videos are not supported either.')),
      faq(t('내 자료는 어디에 저장되나요?', 'Where is my data stored?'), t('이 브라우저 안에만 저장됩니다. 서버가 없고, 요약할 내용은 고른 LLM 서비스로 바로 전송됩니다. 설정에서 백업 파일을 만들 수 있습니다.', 'Only inside this browser. There is no server, and content goes straight to the LLM service you chose. You can make a backup file in Settings.')),
      faq(t('비용이 드나요?', 'Does it cost anything?'), t('확장 프로그램은 무료입니다. LLM 비용은 고른 방식에 따릅니다. 이미 있는 구독이나 내 컴퓨터의 모델을 쓰면 추가 비용이 없고, API 키는 쓴 만큼 청구됩니다.', 'The extension is free. The LLM costs depend on your choice: an existing subscription or a local model costs nothing extra, and an API key is billed by use.')),
      faq(t('어떤 언어를 지원하나요?', 'Which languages are supported?'), t('화면은 한국어와 영어이고, 요약은 한국어, English, 日本語, 中文, Español, Français, Deutsch 중에서 고릅니다. 영상의 언어와 달라도 됩니다.', 'The interface is Korean or English. Summaries can be Korean, English, Japanese, Chinese, Spanish, French or German, whatever language the video is in.')),
      faq(t('PDF도 되나요?', 'Does it work with PDFs?'), t('홈이나 사이드 패널에 끌어다 놓거나 + 버튼으로 넣으세요. 쪽 번호가 붙은 요약을 만듭니다. 글자가 없는 스캔 문서는 OCR을 먼저 거쳐야 합니다.', 'Drop one onto the home page or the side panel, or use the + button. The summary cites page numbers. Scanned documents need OCR first.'))));
}
