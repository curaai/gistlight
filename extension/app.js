import * as store from './lib/store.js';
import { dialog, download, fill, h, icon, iconButton, toast } from './lib/dom.js';
import { LANGUAGES } from './lib/summary.js';
import { CHATS, listModels, PROVIDERS } from './lib/llm.js';
import * as chatgpt from './lib/chatgpt.js';
import { videoId } from './lib/youtube.js';
import { readTab } from './lib/extract.js';
import { addPdf, addWeb, addYoutube, explain, itemView, jobs, summarize } from './item.js';
import { ctx, t } from './lib/context.js';

const query = new URLSearchParams(location.search);
const EMBED = query.has('embed'); // inside youtube.com
const PANEL = query.has('panel'); // browser side panel
document.body.classList.add(EMBED ? 'embed' : PANEL ? 'panel' : 'tab');

const main = document.getElementById('main');
const TYPE_ICON = { youtube: 'youtube', pdf: 'pdf', web: 'web', note: 'note', folder: 'folder' };
const typeName = (type) =>
  ({ youtube: t('유튜브', 'YouTube'), pdf: 'PDF', web: t('웹페이지', 'Web page'), note: t('노트', 'Note'), folder: t('폴더', 'Folder') })[type];
const titleOf = (item) => item.title || t('(제목 없음)', '(Untitled)');
const date = (time) => new Date(time).toLocaleDateString(ctx.settings.ui, { year: 'numeric', month: 'short', day: 'numeric' });

const link = (item) => (item.type === 'folder' ? '#/library/' + item.id : item.type === 'note' ? '#/note/' + item.id : '#/item/' + item.id);
const go = (hash) => (location.hash === hash ? render() : (location.hash = hash));
const openTab = (hash) => chrome.tabs.create({ url: chrome.runtime.getURL('app.html') + hash });

// ---------- navigation ----------

async function drawNav() {
  const nav = document.getElementById('nav');
  const button = (name, label, run, key) =>
    h('button', { type: 'button', title: key ? `${label} (Ctrl+${key})` : label, onclick: run }, icon(name), h('span', {}, label));
  const items = await store.listItems();
  const recent = items.filter((item) => item.type !== 'folder' && !item.archived).slice(0, 12);
  fill(nav,
    h('a', { class: 'brand', href: '#/' }, h('img', { src: 'icons/48.png', alt: '' }), h('span', {}, 'LiveWiki Alter')),
    button('plus', t('새 요약', 'New summary'), () => go('#/'), 'J'),
    button('search', t('검색', 'Search'), () => search(), 'K'),
    button('note', t('새 노트', 'New note'), () => newNote(), 'I'),
    button('folder', t('워크스페이스', 'Workspace'), () => go('#/library')),
    button('gear', t('설정', 'Settings'), () => go('#/settings')),
    PANEL && button('open', t('탭에서 열기', 'Open in a tab'), () => openTab(location.hash)),
    button('coffee', 'Buy Me a Coffee', () => chrome.tabs.create({ url: 'https://buymeacoffee.com/curaai' })),
    h('div', { class: 'recent' }, recent.map((item) =>
      h('a', { href: link(item), title: titleOf(item) }, icon(TYPE_ICON[item.type]), h('span', {}, titleOf(item))))),
  );
}

addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || EMBED) return;
  const run = { j: () => go('#/'), k: () => search(), i: () => newNote() }[event.key.toLowerCase()];
  if (run && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    run();
  }
});

// ---------- home ----------

async function homeView() {
  const input = h('input', { type: 'text', 'aria-label': t('유튜브 링크', 'YouTube link'), placeholder: t('유튜브 링크를 붙여 넣거나 PDF를 끌어다 놓으세요', 'Paste a YouTube link or drop a PDF') });
  const file = h('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true, onchange: () => openPdf(file.files[0]) });
  const submit = (event) => {
    event.preventDefault();
    const id = videoId(input.value);
    if (id) openYoutube(id);
    else toast(t('올바른 유튜브 링크를 넣어 주세요.', 'Enter a valid YouTube link.'));
  };
  const recent = (await store.listItems()).filter((item) => item.type !== 'folder' && !item.archived).slice(0, 6);
  return h('section', { class: 'home' },
    h('h1', {}, t('무엇을 요약할까요?', 'What should we summarize?')),
    !ctx.connection && connectCard(),
    PANEL && (await currentTabCard()),
    h('form', { class: 'ask', onsubmit: submit },
      iconButton('plus', t('PDF 추가', 'Add a PDF'), () => file.click()),
      input, file,
      h('button', { class: 'primary' }, t('요약하기', 'Summarize'))),
    recent.length > 0 && h('h2', {}, t('최근 항목', 'Recent')),
    h('div', { class: 'cards' }, recent.map(card)));
}

const connectCard = () =>
  h('div', { class: 'notice' },
    h('p', {}, t('요약하려면 먼저 사용할 LLM을 연결하세요.', 'Connect an LLM to start summarizing.')),
    h('button', { class: 'primary', type: 'button', onclick: () => (EMBED ? openTab('#/settings') : go('#/settings')) }, t('LLM 연결하기', 'Connect an LLM')));

const card = (item) =>
  h('a', { class: 'card', href: link(item) },
    item.type === 'youtube' ? h('img', { src: thumbnail(item), alt: '', loading: 'lazy' }) : h('span', { class: 'thumb' }, icon(TYPE_ICON[item.type])),
    h('span', { class: 'card-title' }, titleOf(item)),
    h('small', {}, [item.channel, date(item.updated)].filter(Boolean).join(' · ')));
const thumbnail = (item) => `https://i.ytimg.com/vi/${item.id.slice(3)}/mqdefault.jpg`;

async function currentTabCard() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url;
  if (!/^https?:|^file:/.test(url ?? ''))
    return h('div', { class: 'notice' }, h('p', {}, t('지금 보는 페이지를 읽으려면 툴바의 LiveWiki Alter 아이콘을 누르세요.', 'Click the LiveWiki Alter toolbar icon to read the current page.')));
  const id = videoId(url);
  const save = async (andSummarize) => {
    try {
      const page = await readTab(tab.id);
      if (page.pdf) return openPdf(await fetchPdf(url, tab.title), andSummarize);
      if (!page.lines.length) return toast(t('이 페이지에서 글을 찾지 못했습니다.', 'No text found on this page.'));
      const item = await addWeb(page);
      if (andSummarize) summarize(item.id);
      else toast(t('페이지를 저장했습니다.', 'Page saved.'));
      go(link(item));
    } catch (error) {
      toast(t('이 페이지는 읽을 수 없습니다: ', 'Cannot read this page: ') + error.message);
    }
  };
  return h('div', { class: 'notice' },
    h('p', {}, h('b', {}, t('지금 보는 페이지: ', 'Current page: ')), tab.title || url),
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'button', onclick: () => (id ? openYoutube(id) : save(true)) }, t('이 페이지 요약', 'Summarize page')),
      !id && h('button', { type: 'button', onclick: () => save(false) }, t('이 페이지 저장', 'Save page')),
      h('button', { type: 'button', onclick: () => newNote({ title: tab.title, url }) }, t('노트 쓰기', 'Write a note'))));
}

async function fetchPdf(url, title) {
  if (url.startsWith('file:')) throw new Error(t('내 컴퓨터의 PDF는 이 창에 끌어다 놓으세요.', 'Drop local PDFs onto this panel.'));
  const origins = [new URL(url).origin + '/*'];
  if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins })))
    throw new Error(t('사이트 접근을 허용해야 합니다.', 'Site access is required.'));
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const name = title || decodeURIComponent(new URL(url).pathname.split('/').pop());
  return Object.assign(new File([await response.blob()], name, { type: 'application/pdf' }), { url });
}

function openYoutube(id) {
  summarize('yt-' + id, () => addYoutube(id));
  go('#/item/yt-' + id);
}

async function openPdf(file, andSummarize = true) {
  if (!file) return;
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return toast(t('PDF 파일만 넣을 수 있습니다.', 'Only PDF files are supported.'));
  try {
    toast(t('PDF를 읽는 중입니다…', 'Reading the PDF…'));
    const item = await addPdf(file, (page, pages) => toast(t(`PDF를 읽는 중입니다… ${page}/${pages}쪽`, `Reading the PDF… page ${page} of ${pages}`)));
    toast(t('PDF를 저장했습니다.', 'PDF saved.'));
    if (andSummarize) summarize(item.id);
    go(link(item));
  } catch (error) {
    toast(error.message);
  }
}
if (!EMBED) {
  addEventListener('dragover', (event) => event.preventDefault());
  addEventListener('drop', (event) => {
    event.preventDefault();
    openPdf(event.dataTransfer.files[0]);
  });
}

// ---------- workspace ----------

const library = { type: '', sort: 'updated', picked: new Set() };

async function libraryView(place = 'all') {
  const all = await store.listItems();
  const folder = all.find((item) => item.id === place && item.type === 'folder');
  const inside = {
    all: (item) => !item.archived && !(item.folder && item.type === 'folder'),
    none: (item) => !item.archived && !item.folder && item.type !== 'folder',
    archive: (item) => item.archived,
  }[place] ?? ((item) => item.folder === place && !item.archived);
  const items = all
    .filter((item) => inside(item) && (!library.type || item.type === library.type))
    .sort((a, b) => (library.sort === 'title' ? titleOf(a).localeCompare(titleOf(b)) : b[library.sort] - a[library.sort]))
    .sort((a, b) => (b.type === 'folder') - (a.type === 'folder'));
  for (const id of library.picked) if (!items.some((item) => item.id === id)) library.picked.delete(id);
  const picked = [...library.picked];
  const redraw = () => render();
  const place_ = (id, label) => h('a', { href: '#/library/' + id, 'aria-current': place === id && 'page' }, label);

  const details = (item) => {
    if (item.type === 'folder') return t(`항목 ${count(all, item)}개`, `${count(all, item)} items`);
    if (item.type === 'note') return t(`링크 ${item.links.length}개`, `${item.links.length} links`);
    if (item.type === 'pdf') return t(`${item.pages}쪽`, `${item.pages} pages`);
    return item.channel ?? (item.url && new URL(item.url).hostname) ?? '';
  };
  const select = (name, value, options) =>
    h('select', { 'aria-label': name, onchange: (event) => { library[value] = event.target.value; redraw(); } },
      options.map(([key, label]) => h('option', { value: key, selected: library[value] === key }, label)));

  return h('section', { class: 'library' },
    h('div', { class: 'row spread' },
      h('h1', {}, folder && iconButton('back', t('위로', 'Up'), () => go('#/library/' + (folder.folder ?? 'all'))), folder ? folder.title : t('워크스페이스', 'Workspace')),
      h('div', { class: 'row' },
        folder && h('button', { type: 'button', onclick: () => editFolder(folder) }, t('폴더 편집', 'Edit folder')),
        h('button', { type: 'button', onclick: () => newNote({ folder: folder?.id }) }, icon('note'), t('새 노트', 'New note')),
        h('button', { type: 'button', onclick: () => editFolder(null, folder?.id) }, icon('folder'), t('새 폴더', 'New folder')))),
    folder?.description && h('p', { class: 'muted' }, folder.description),
    h('div', { class: 'row spread' },
      h('div', { class: 'places' }, place_('all', t('전체', 'All')), place_('none', t('미분류', 'Uncategorized')), place_('archive', t('보관함', 'Archive'))),
      h('div', { class: 'row' },
        select(t('유형', 'Type'), 'type', [['', t('모든 유형', 'All types')], ...Object.keys(TYPE_ICON).map((type) => [type, typeName(type)])]),
        select(t('정렬', 'Sort'), 'sort', [['updated', t('업데이트순', 'Last updated')], ['created', t('추가순', 'Date added')], ['title', t('제목순', 'Title')]]))),
    picked.length > 0 && h('div', { class: 'row notice' },
      h('b', {}, t(`${picked.length}개 선택`, `${picked.length} selected`)),
      h('button', { type: 'button', onclick: () => move(picked, all) }, icon('folder'), t('폴더 이동', 'Move')),
      h('button', { type: 'button', onclick: () => archive(picked, place !== 'archive') }, icon('archive'), place === 'archive' ? t('보관 해제', 'Unarchive') : t('보관', 'Archive')),
      h('button', { type: 'button', class: 'danger', onclick: () => remove(picked, all) }, icon('trash'), t('삭제', 'Delete'))),
    items.length === 0
      ? h('p', { class: 'empty' }, t('아직 항목이 없습니다.', 'Nothing here yet.'))
      : h('table', {},
          h('thead', {}, h('tr', {},
            h('th', {}, h('input', { type: 'checkbox', 'aria-label': t('모두 선택', 'Select all'), checked: picked.length === items.length, onchange: (event) => { library.picked = new Set(event.target.checked ? items.map((item) => item.id) : []); redraw(); } })),
            [t('제목', 'Title'), t('유형', 'Type'), t('정보', 'Details'), t('날짜', 'Date')].map((label) => h('th', {}, label)))),
          h('tbody', {}, items.map((item) => h('tr', {},
            h('td', {}, h('input', { type: 'checkbox', 'aria-label': titleOf(item), checked: library.picked.has(item.id), onchange: (event) => { library.picked[event.target.checked ? 'add' : 'delete'](item.id); redraw(); } })),
            h('td', {}, h('a', { href: link(item) }, icon(TYPE_ICON[item.type]), titleOf(item))),
            h('td', {}, typeName(item.type)),
            h('td', {}, details(item)),
            h('td', {}, date(item[library.sort === 'created' ? 'created' : 'updated'])))))));
}
const count = (all, folder) => all.filter((item) => item.folder === folder.id && !item.archived).length;

async function editFolder(folder, parent = null) {
  const data = await dialog({
    title: folder ? t('폴더 편집', 'Edit folder') : t('새 폴더', 'New folder'),
    ok: t('저장', 'Save'), cancel: t('취소', 'Cancel'),
    body: [
      h('label', {}, t('이름', 'Name'), h('input', { name: 'title', required: true, maxlength: '30', value: folder?.title ?? '' })),
      h('label', {}, t('소개 (선택)', 'Description (optional)'), h('textarea', { name: 'description', maxlength: '200', rows: '3' }, folder?.description ?? '')),
    ],
  });
  if (!data) return;
  if (folder) await store.updateItem(folder.id, data);
  else await store.createItem({ type: 'folder', folder: parent, ...data });
}

async function move(ids, all) {
  const blocked = new Set(store.withContents(ids, all)); // a folder cannot go inside itself
  const path = (folder) => (folder.folder ? path(all.find((item) => item.id === folder.folder)) + ' / ' : '') + folder.title;
  const folders = all.filter((item) => item.type === 'folder' && !item.archived && !blocked.has(item.id));
  const data = await dialog({
    title: t('폴더로 이동', 'Move to folder'), ok: t('이동', 'Move'), cancel: t('취소', 'Cancel'),
    body: h('select', { name: 'folder', 'aria-label': t('폴더', 'Folder') },
      h('option', { value: '' }, t('폴더 없음', 'No folder')),
      folders.map((folder) => h('option', { value: folder.id }, path(folder)))),
  });
  if (data) await patchAll(ids, { folder: data.folder || null }, t('이동했습니다.', 'Moved.'));
}
const archive = (ids, archived) =>
  patchAll(ids, { archived, ...(archived && { folder: null }) }, archived ? t('보관함으로 옮겼습니다.', 'Archived.') : t('보관을 해제했습니다.', 'Unarchived.'));

async function patchAll(ids, patch, message) {
  const before = await Promise.all(ids.map(store.getItem));
  await Promise.all(ids.map((id) => store.updateItem(id, patch, false)));
  library.picked.clear();
  toast(message, {
    label: t('실행 취소', 'Undo'),
    run: () => Promise.all(before.map((item) => store.updateItem(item.id, { folder: item.folder, archived: item.archived }, false))),
  });
}

async function remove(ids, all) {
  const everything = store.withContents(ids, all ?? (await store.listItems()));
  const yes = await dialog({
    title: t('삭제할까요?', 'Delete?'), ok: t('삭제', 'Delete'), cancel: t('취소', 'Cancel'), danger: true,
    body: h('p', {}, t(`항목 ${everything.length}개를 지웁니다. 폴더 안의 항목도 지워지며 되돌릴 수 없습니다.`, `This deletes ${everything.length} item(s), including folder contents. It cannot be undone.`)),
  });
  if (!yes) return false;
  for (const id of everything) jobs.get(id)?.control.abort();
  await store.removeItems(everything);
  library.picked.clear();
  return true;
}

// ---------- notes ----------

async function newNote({ title = '', url, id, folder = null } = {}) {
  const links = url || id ? [{ title: title || url, url, id }] : [];
  const note = await store.createItem({ type: 'note', title: '', body: '', links, folder });
  if (EMBED) openTab('#/note/' + note.id);
  else go('#/note/' + note.id);
}

async function noteView(id) {
  const note = await store.getItem(id);
  if (!note) return missing();
  const status = h('small', { role: 'status' });
  let timer;
  const save = () => {
    clearTimeout(timer);
    status.textContent = '';
    timer = setTimeout(flush, 400);
  };
  const flush = async () => {
    clearTimeout(timer);
    timer = null;
    await store.updateItem(id, { title: title.value, body: body.value, links: note.links });
    status.textContent = t('저장됨', 'Saved');
  };
  const title = h('input', { class: 'note-title', value: note.title, placeholder: t('제목 (선택)', 'Title (optional)'), 'aria-label': t('제목', 'Title'), oninput: save });
  const body = h('textarea', { class: 'note-body', placeholder: t('노트를 남겨 보세요', 'Write a note'), 'aria-label': t('내용', 'Body'), oninput: save }, note.body);
  const list = h('ul', { class: 'links' });
  const drawLinks = () =>
    fill(list, note.links.map((entry, i) => h('li', {},
      entry.id ? h('a', { href: '#/item/' + entry.id }, entry.title) : h('a', { href: entry.url, target: '_blank', rel: 'noreferrer' }, entry.title),
      iconButton('trash', t('링크 삭제', 'Remove link'), () => { note.links.splice(i, 1); drawLinks(); save(); }))));
  drawLinks();
  const node = h('section', { class: 'note' },
    h('div', { class: 'row spread' }, status, h('div', { class: 'row' },
      iconButton('copy', t('복사', 'Copy'), async () => { await navigator.clipboard.writeText([title.value, body.value].filter(Boolean).join('\n\n')); toast(t('복사했습니다.', 'Copied.')); }),
      iconButton('download', t('내보내기 (.md)', 'Export (.md)'), () => download((title.value || 'note') + '.md', `# ${title.value}\n\n${body.value}\n\n${note.links.map((entry) => `- ${entry.title} ${entry.url ?? ''}`).join('\n')}\n`, 'text/markdown')),
      iconButton('trash', t('삭제', 'Delete'), async () => { if (await remove([id])) go('#/library'); }))),
    title, body,
    h('h2', {}, t('관련 링크', 'Related links')),
    list,
    h('button', { type: 'button', onclick: () => search((picked) => { note.links.push(picked); drawLinks(); save(); }) }, icon('plus'), t('링크 추가', 'Add link')));
  // Leaving within 400 ms of typing must not lose text.
  return { node, leave: () => timer && flush() };
}

// ---------- search ----------

/** Searches titles, summaries, scripts and notes. With `onPick` it returns a link for a note instead of opening it. */
async function search(onPick, text = '') {
  const items = (await store.listItems()).filter((item) => !onPick || !['folder', 'note'].includes(item.type));
  // ponytail: reads every script into memory and scans it; add an index if libraries reach thousands of items.
  const texts = await Promise.all(items.map((item) => store.getText(item.id)));
  const rows = items.map((item, i) => {
    const body = [item.channel, item.raw, item.body, item.description, texts[i]?.lines.map((line) => line.x).join(' ')].filter(Boolean).join('\n');
    return { item, body, find: (titleOf(item) + '\n' + body).toLowerCase() };
  });
  const results = h('ul', { class: 'results' });
  const input = h('input', { type: 'search', 'aria-label': t('검색', 'Search'), placeholder: onPick ? t('검색어 또는 링크', 'Search or paste a link') : t('제목, 요약, 스크립트, 노트에서 검색', 'Search titles, summaries, scripts and notes'), oninput: draw });
  const box = h('dialog', { class: 'search', onclose: () => box.remove(), onclick: (event) => event.target === box && box.close() },
    h('form', { method: 'dialog', onsubmit: (event) => { event.preventDefault(); results.querySelector('button')?.click(); } }, input, results));
  function draw() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = rows.filter((row) => words.every((word) => row.find.includes(word))).slice(0, 30);
    const pick = (value) => { box.close(); value(); };
    const typed = onPick && URL.canParse(input.value.trim()) && /^https?:/.test(input.value.trim()) ? input.value.trim() : null;
    fill(results,
      typed && h('li', {}, h('button', { type: 'button', onclick: () => pick(() => onPick({ title: typed, url: typed })) }, icon('web'), typed)),
      found.map(({ item, body }) => {
        const at = words.length ? body.toLowerCase().indexOf(words[0]) : -1;
        const snippet = at < 0 ? '' : body.slice(Math.max(0, at - 30), at + 80).replace(/[#*=\n]+/g, ' ');
        return h('li', {}, h('button', { type: 'button', onclick: () => pick(() => (onPick ? onPick({ id: item.id, title: titleOf(item), url: item.url }) : go(link(item)))) },
          icon(TYPE_ICON[item.type]), h('span', {}, titleOf(item), snippet && h('small', {}, snippet))));
      }));
    if (!results.children.length) results.append(h('li', { class: 'empty' }, t('검색 결과가 없습니다.', 'No results.')));
  }
  box.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const stops = [input, ...results.querySelectorAll('button')];
    stops[(stops.indexOf(document.activeElement) + step + stops.length) % stops.length].focus();
  });
  document.body.append(box);
  box.showModal();
  input.value = text;
  draw();
}

// ---------- settings ----------

const agentsExample = () => t(`# 공통
- 존댓말로 쓴다.
- 전문 용어는 처음 나올 때 쉬운 말로 풀어 쓴다.

# 요약
- 핵심 요약은 5개로 쓴다.
- 숫자, 날짜, 고유명사를 빠뜨리지 않는다.
- 광고와 구독 요청은 뺀다.

# 채팅
- 결론부터 세 문장 안에 답한다.
`, `# General
- Explain technical terms in plain words the first time they appear.

# Summaries
- Write 5 key points.
- Keep numbers, dates and names.
- Leave out ads and requests to subscribe.

# Chat
- Start with the answer and stay within three sentences.
`);

/** The editor for the user's AGENTS.md. Every keystroke is saved, so nothing is lost when Settings closes. */
async function agentsEditor() {
  const area = h('textarea', { class: 'agents', rows: 12, spellcheck: false, 'aria-label': 'AGENTS.md', placeholder: t('예: 존댓말로 쓴다. 핵심 요약은 5개로 쓴다.', 'Example: Write 5 key points. Leave out ads.'), oninput: () => store.saveAgents(area.value) }, await store.agents());
  const replace = async (text) => {
    const before = area.value;
    area.value = text;
    await store.saveAgents(text);
    toast(t('AGENTS.md를 바꿨습니다.', 'AGENTS.md replaced.'), before && { label: t('실행 취소', 'Undo'), run: () => replace(before) });
  };
  const file = h('input', { type: 'file', accept: '.md,.markdown,.txt', hidden: true, onchange: async () => {
    await replace(await file.files[0].text());
    file.value = ''; // so that the same file can be picked again
  } });
  return [
    area,
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: () => replace(agentsExample()) }, t('예시 넣기', 'Use the example')),
      h('button', { type: 'button', onclick: () => file.click() }, t('파일에서 가져오기', 'Import a file')),
      h('button', { type: 'button', onclick: () => download('AGENTS.md', area.value, 'text/markdown') }, icon('download'), t('내보내기 (.md)', 'Export (.md)')), file),
  ];
}

async function settingsView() {
  const { settings } = ctx;
  let provider = settings.provider ?? 'chatgpt';
  const picker = (name, value, options, onchange) =>
    h('select', { name, onchange }, options.map(([key, label]) => h('option', { value: key, selected: key === value }, label)));
  const connection = h('div');

  const use = (id, connection) => store.saveSettings({ provider: id, connections: { ...settings.connections, [id]: { provider: id, ...connection } } });
  const muted = (...children) => h('p', { class: 'muted' }, ...children);
  const out = (href, label) => h('a', { href, target: '_blank', rel: 'noreferrer' }, label);

  /** Uses a ChatGPT plan through OpenAI's own sign-in for open-source apps. */
  const drawPlan = async () => {
    const saved = settings.connections.chatgpt;
    const { client, email } = await store.chatgpt();
    const connected = settings.provider === 'chatgpt' && (await chatgpt.signedIn());
    const status = h('p', { class: 'muted', role: 'status' }, connected && t(`연결됨: ${email}`, `Connected: ${email}`));
    const attempt = async (run) => {
      try {
        await run();
      } catch (error) {
        fill(status, explain(error));
      }
    };
    const signIn = (another) => () => attempt(async () => {
      if (!(await chrome.permissions.request({ origins: chatgpt.ORIGINS }))) throw new Error(t('OpenAI에 접근하도록 허용해야 합니다.', 'Access to OpenAI is required.'));
      fill(status, t('새 탭에서 ChatGPT에 로그인하고 구독 사용을 허용하세요…', 'Sign in to ChatGPT in the new tab and allow using your plan…'));
      await chatgpt.signIn(another);
      const list = await chatgpt.models();
      const model = list.find(({ slug }) => slug === saved?.model) ?? list[0];
      if (!model) throw new Error(t('이 계정에서 쓸 수 있는 모델이 없습니다.', 'This account has no available models.'));
      await use('chatgpt', { base: chatgpt.API, model: model.slug });
      if (!saved) await dialog({ title: t('ChatGPT 구독을 사용합니다', "You're using your ChatGPT plan"), body: muted(t('이제 요약, 채팅, 번역이 ChatGPT 구독의 사용량을 씁니다. ', 'Summaries, chats and translations now count toward your ChatGPT plan. '), out(chatgpt.USAGE, t('사용량 관리', 'Manage usage'))), ok: t('확인', 'Got it') });
    });
    const signOut = () => attempt(async () => {
      const confirmed = await chatgpt.signOut();
      await store.saveSettings({ provider: null });
      toast(confirmed ? t('ChatGPT 연결을 끊었습니다.', 'Disconnected from ChatGPT.') : t('이 브라우저에서는 끊었지만 OpenAI의 확인을 받지 못했습니다. ChatGPT 설정에서도 연결을 해제하세요.', 'Disconnected here, but OpenAI did not confirm it. Disconnect the app in ChatGPT settings too.'));
    });
    const model = h('select', { onchange: () => use('chatgpt', { ...saved, model: model.value }) }, saved && h('option', { value: saved.model }, saved.model));
    if (provider !== 'chatgpt') return; // the user picked another service meanwhile
    fill(connection, h('form', { onsubmit: (event) => event.preventDefault() },
      muted(t('API 키 없이 ChatGPT Go, Plus, Pro, Business 구독으로 씁니다. OpenAI가 공식으로 제공하는 연결 방식이고, 사용량은 구독 한도에서 빠집니다.', 'Use your ChatGPT Go, Plus, Pro or Business plan instead of an API key. This is a connection OpenAI offers officially, and usage counts toward your plan.')),
      connected
        ? [h('label', {}, t('모델', 'Model'), model),
          h('div', { class: 'row' }, out(chatgpt.USAGE, t('사용량 관리', 'Manage usage')), h('button', { type: 'button', onclick: signOut }, t('연결 끊기', 'Disconnect')))]
        : [h('div', { class: 'row' },
            h('button', { type: 'button', class: 'chatgpt', 'data-oai-siwc-button': true, onclick: signIn(false) }, 'Continue with ChatGPT'),
            client && h('button', { type: 'button', onclick: signIn(true) }, t('다른 계정으로 연결', 'Use another account'))),
          muted(t('로그인 정보는 디스크에 저장하지 않습니다. 브라우저를 다시 켜면 한 번 더 로그인합니다.', 'Your sign-in is never written to disk, so you sign in again after restarting the browser.'))],
      status));
    if (!connected) return;
    attempt(async () => fill(model, (await chatgpt.models()).map(({ slug, display_name }) => h('option', { value: slug, selected: slug === saved.model }, display_name))));
  };

  /** Other subscriptions have no official connection, so the user carries the prompt and the reply. */
  const drawWeb = () => {
    const saved = settings.connections.web;
    const site = picker('site', saved?.site, Object.entries(CHATS).map(([id, { name }]) => [id, name]));
    fill(connection, h('form', { onsubmit: async (event) => {
      event.preventDefault();
      await use('web', { site: site.value, model: CHATS[site.value].name });
      toast(t('LLM을 연결했습니다.', 'LLM connected.'));
    } },
      muted(t('API 키 없이 평소 쓰는 웹 채팅으로 요약합니다. 프롬프트를 복사해 주면 직접 붙여 넣어 보내고, 답을 복사해 돌아옵니다. 번역은 할 수 없고 채팅 답은 그 사이트에 나옵니다.', 'Summarize with the web chat you already use, without an API key. Paste the prepared prompt there, send it, and bring the reply back. Translation is not available, and chat replies appear on that site.')),
      h('label', {}, t('웹 채팅', 'Web chat'), site),
      h('div', { class: 'row' }, h('button', { class: 'primary' }, t('저장', 'Save'))),
      h('p', { class: 'muted', role: 'status' }, settings.provider === 'web' && t(`연결됨: ${saved.model}`, `Connected: ${saved.model}`))));
  };

  const drawConnection = (note) => {
    if (provider === 'chatgpt') return drawPlan();
    if (provider === 'web') return drawWeb();
    const preset = PROVIDERS[provider];
    const saved = settings.connections[provider] ?? {};
    const base = h('input', { name: 'base', type: 'url', required: true, value: saved.base ?? preset.base, placeholder: 'https://example.com/v1' });
    const key = h('input', { name: 'key', type: 'password', autocomplete: 'off', required: !preset.keyless, value: saved.key ?? '' });
    const models = h('datalist', { id: 'models' });
    const model = h('input', { name: 'model', list: 'models', autocomplete: 'off', value: saved.model ?? preset.model ?? '', placeholder: t('모델 목록을 불러온 뒤 고르세요', 'Load the list, then pick a model') });
    const status = h('p', { class: 'muted', role: 'status' }, note ?? (settings.provider === provider ? t(`연결됨: ${saved.model}`, `Connected: ${saved.model}`) : ''));
    const read = () => ({ provider, base: base.value.trim(), key: key.value.trim(), model: model.value.trim() });
    const allow = async () => {
      const { protocol, hostname } = new URL(base.value.trim());
      if (!(await chrome.permissions.request({ origins: [`${protocol}//${hostname}/*`] }))) throw new Error(t('이 주소에 접근하도록 허용해야 합니다.', 'Access to this address is required.'));
    };
    const load = async () => {
      if (!form.reportValidity()) return;
      status.textContent = t('모델 목록을 불러오는 중입니다…', 'Loading models…');
      try {
        await allow();
        const ids = await listModels(read());
        fill(models, ids.map((id) => h('option', { value: id })));
        if (!ids.includes(model.value)) model.value = '';
        status.textContent = t(`모델 ${ids.length}개를 불러왔습니다. 모델 칸을 눌러 고르세요.`, `Loaded ${ids.length} models. Click the model field to pick one.`);
        model.focus();
      } catch (error) {
        status.textContent = t('불러오지 못했습니다: ', 'Could not load: ') + error.message;
      }
    };
    const form = h('form', { onsubmit: async (event) => {
      event.preventDefault();
      if (!model.value.trim()) return load();
      try {
        await allow();
        await store.saveSettings({ provider, connections: { ...settings.connections, [provider]: read() } });
        toast(t('LLM을 연결했습니다.', 'LLM connected.'));
      } catch (error) {
        status.textContent = error.message;
      }
    } },
      h('label', {}, t('API 주소', 'API address'), base),
      h('label', {}, h('span', {}, 'API key ', preset.keys && h('a', { href: preset.keys, target: '_blank', rel: 'noreferrer' }, t('키 만들기', 'Get a key')), preset.keyless && t('(필요한 경우만)', '(only if required)')), key),
      provider === 'anthropic' && muted(t('Claude Max, Ultra, Team 구독에는 매달 쓸 수 있는 API 크레딧이 들어 있습니다. ', 'Claude Max, Ultra and Team plans include API credits every month. '), out('https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers', t('받는 방법', 'How to claim them'))),
      h('label', {}, t('모델', 'Model'), model, models),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: load }, t('모델 목록 불러오기', 'Load models')), h('button', { class: 'primary' }, t('저장', 'Save'))),
      status);
    connection.replaceChildren(form);
  };
  drawConnection();

  const restore = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async () => {
    try {
      const added = await store.importBackup(await restore.files[0].text());
      toast(t(`항목 ${added}개를 가져왔습니다.`, `Imported ${added} items.`));
      render(); // show the restored AGENTS.md, so that typing cannot overwrite it
    } catch (error) {
      toast(error.message);
    }
  } });
  const set = (key) => (event) => store.saveSettings({ [key]: event.target.value });
  const services = picker('provider', provider, [], (event) => { provider = event.target.value; drawConnection(); });
  const group = (label, options) => h('optgroup', { label }, options.map(([id, name]) => h('option', { value: id, selected: id === provider }, name)));
  services.append(
    group(t('구독으로 쓰기', 'With a subscription'), [['chatgpt', t('ChatGPT 구독', 'ChatGPT plan')], ['web', t('웹 채팅 (Claude, Gemini, ChatGPT)', 'Web chat (Claude, Gemini, ChatGPT)')]]),
    group(t('API로 쓰기', 'With an API'), Object.entries(PROVIDERS).map(([id, { name }]) => [id, name])));
  return h('section', { class: 'settings' },
    h('h1', {}, t('설정', 'Settings')),
    h('h2', {}, t('LLM 연결', 'LLM connection')),
    h('p', { class: 'muted' }, t('연결 정보는 이 브라우저에만 있고, 요약할 내용은 고른 서비스로 바로 전송됩니다.', 'Your connection stays in this browser. Content goes straight to the service you choose.')),
    h('label', {}, t('서비스', 'Service'), services),
    connection,
    h('h2', {}, t('내 지침 (AGENTS.md)', 'Instructions (AGENTS.md)')),
    h('p', { class: 'muted' }, t('요약, 채팅, 번역을 할 때마다 LLM에 함께 보냅니다. 말투, 분량, 강조할 내용을 적으세요. 자동으로 저장되고 다음 요청부터 적용됩니다. 이미 만든 요약은 다시 요약해야 바뀝니다.', 'Sent to the LLM with every summary, chat and translation. Describe the tone, length and focus you want. Saved as you type and used from the next request. Summarize again to update an existing summary.')),
    await agentsEditor(),
    h('h2', {}, t('언어와 화면', 'Language and display')),
    h('label', {}, t('요약 언어', 'Summary language'), picker('language', settings.language, Object.entries(LANGUAGES), set('language'))),
    h('label', {}, t('화면 언어', 'Interface language'), picker('ui', settings.ui, [['ko', '한국어'], ['en', 'English']], set('ui'))),
    h('label', {}, t('테마', 'Theme'), picker('theme', settings.theme, [['system', t('시스템 설정', 'System')], ['light', t('라이트', 'Light')], ['dark', t('다크', 'Dark')]], set('theme'))),
    h('h2', {}, t('백업', 'Backup')),
    h('p', { class: 'muted' }, t('모든 자료는 이 브라우저에만 있습니다. 백업에는 요약, 스크립트, 노트, 폴더, AGENTS.md가 들어가고 API 키와 PDF 원본은 빠집니다.', 'Everything lives in this browser only. A backup has summaries, scripts, notes, folders and AGENTS.md, but not API keys or original PDFs.')),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: async () => download(`livewiki-alter-${new Date().toISOString().slice(0, 10)}.json`, await store.exportBackup(), 'application/json') }, icon('download'), t('내보내기', 'Export')),
      h('button', { type: 'button', onclick: () => restore.click() }, t('가져오기', 'Import')), restore));
}

// ---------- shell ----------

const missing = () => h('p', { class: 'empty' }, t('찾을 수 없는 항목입니다.', 'This item does not exist.'));
let leave = null; // cleanup of the current view
let turn = 0;

async function render() {
  const mine = ++turn;
  const [, page = '', id] = location.hash.split('/');
  await leave?.();
  leave = null;
  const view = { item: openItem, library: libraryView, note: noteView, settings: settingsView }[page] ?? homeView;
  const result = await view(id);
  const opened = result instanceof Node ? { node: result } : result;
  if (mine !== turn) return opened.leave?.(); // the user has moved on
  leave = opened.leave ?? null;
  main.replaceChildren(opened.node);
}
const openItem = (id) => itemView(id, { embed: EMBED, panel: PANEL, connectCard, openTab, newNote, remove, search, go });

async function loadSettings() {
  ctx.settings = await store.settings();
  ctx.connection = ctx.settings.connections[ctx.settings.provider] ?? null;
  if (ctx.connection?.provider === 'chatgpt') ctx.connection = { ...ctx.connection, token: chatgpt.accessToken, forget: chatgpt.forget };
  const { theme, ui } = ctx.settings;
  document.documentElement.lang = ui;
  document.documentElement.style.colorScheme =
    theme !== 'system' ? theme : EMBED ? (query.get('dark') === '1' ? 'dark' : 'light') : 'light dark';
}

store.onChange(async (keys) => {
  if (keys.every((key) => key === 'agents')) return; // a redraw would interrupt typing
  const page = location.hash.split('/')[1] ?? '';
  if (keys.includes('settings')) {
    await loadSettings();
    if (!EMBED) drawNav();
    return render();
  }
  if (EMBED) return;
  drawNav();
  if (page === '' || page === 'library') render();
});
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'tab' && PANEL && !location.hash.split('/')[1]) render();
});
addEventListener('hashchange', () => {
  library.picked.clear();
  render();
});

await loadSettings();
if (EMBED) {
  const show = (id) => go('#/item/yt-' + id);
  addEventListener('message', (event) => {
    if (event.origin === 'https://www.youtube.com' && /^[\w-]{11}$/.test(event.data?.video)) show(event.data.video);
  });
  // Let the iframe grow with its content up to a limit, then scroll inside.
  new ResizeObserver(() => parent.postMessage({ height: Math.min(main.offsetHeight, 640) }, 'https://www.youtube.com')).observe(main);
  show(query.get('v'));
} else {
  drawNav();
  render();
}
