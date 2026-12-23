import * as store from './lib/store.js';
import { dialog, download, fill, h, icon, iconButton, menu, toast } from './lib/dom.js';
import { LANGUAGES } from './lib/summary.js';
import { CHATS, listModels, PROVIDERS } from './lib/llm.js';
import * as chatgpt from './lib/chatgpt.js';
import { sync } from './lib/sync.js';
import { explain, itemView, jobs, summarize, addYoutube } from './item.js';
import { homeView, openPdf, quickSwitch, thumbSwitch, welcomeView } from './home.js';
import { openShare, syncSettings } from './share.js';
import { chatView } from './wikichat.js';
import { docView, newDoc } from './doc.js';
import { channelView } from './channel.js';
import { ctx, EMAIL, feedbackUrl, t } from './lib/context.js';

// A reload or update of the extension leaves this frame behind without a runtime. Nothing it still tries can
// work, so its errors end here. While the extension is there, they are reported as usual.
for (const type of ['error', 'unhandledrejection']) addEventListener(type, (event) => chrome.runtime?.id || event.preventDefault());

const query = new URLSearchParams(location.search);
const EMBED = query.has('embed'); // inside youtube.com
const PANEL = query.has('panel'); // browser side panel
document.body.classList.add(EMBED ? 'embed' : PANEL ? 'panel' : 'tab');
// The sidebar turns into a top bar in narrow windows and always in the side panel.
const narrow = matchMedia('(max-width: 760px)');
const bar = () => document.body.classList.toggle('bar', PANEL || narrow.matches);
narrow.addEventListener('change', bar);
bar();

const main = document.getElementById('main');
const TYPE_ICON = { youtube: 'youtube', pdf: 'pdf', web: 'web', note: 'note', chat: 'chat', doc: 'doc', folder: 'folder' };
const typeName = (type) =>
  ({ youtube: t('유튜브', 'YouTube'), pdf: 'PDF', web: t('웹페이지', 'Web page'), note: t('노트', 'Note'), chat: t('위키챗', 'Wiki chat'), doc: t('위키 문서', 'Wiki document'), folder: t('폴더', 'Folder') })[type];
const titleOf = (item) => item.title || t('(제목 없음)', '(Untitled)');
const date = (time) => new Date(time).toLocaleDateString(ctx.settings.ui, { year: 'numeric', month: 'short', day: 'numeric' });

const ROUTES = { folder: 'library', note: 'note', chat: 'chat', doc: 'doc' };
const link = (item) => `#/${ROUTES[item.type] ?? 'item'}/${item.id}`;
const go = (hash) => (location.hash === hash ? render() : (location.hash = hash));
const openTab = (hash) => chrome.tabs.create({ url: chrome.runtime.getURL('app.html') + hash });

const connectCard = () =>
  h('div', { class: 'notice' },
    h('p', {}, t('요약하려면 먼저 사용할 LLM을 연결하세요.', 'Connect an LLM to start summarizing.')),
    h('button', { class: 'primary', type: 'button', onclick: () => (EMBED ? openTab('#/settings') : go('#/settings')) }, t('LLM 연결하기', 'Connect an LLM')));

/** A list row: thumbnail or type icon, title, one line of detail, then whatever `extra` adds. */
const row = (item, extra) =>
  h('a', { class: 'media', href: link(item) },
    h('span', { class: 'media-shot' }, item.type === 'youtube' ? h('img', { class: 'ringed', src: `https://i.ytimg.com/vi/${item.id.slice(3)}/mqdefault.jpg`, alt: '', loading: 'lazy' }) : icon(TYPE_ICON[item.type])),
    h('span', { class: 'media-text' },
      h('span', { class: 'media-title' }, titleOf(item)),
      h('small', {}, [item.channel ?? typeName(item.type), date(item.updated)].filter(Boolean).join(' · '))),
    extra);

/** A saved summary is only opened. Anything else is fetched and summarized. */
async function openYoutube(id) {
  if (!(await store.getItem('yt-' + id))?.raw) summarize('yt-' + id, () => addYoutube(id));
  go('#/item/yt-' + id);
}

// ---------- navigation ----------

async function drawNav() {
  const nav = document.getElementById('nav');
  const items = await store.listItems();
  const [, page = '', id] = location.hash.split('/');
  const folded = !!ctx.settings.navFolded;
  const current = (on) => on && 'page';
  const button = (name, label, run, { key, on } = {}) =>
    h('button', { type: 'button', title: key ? `${label} (Ctrl+${key})` : label, 'aria-current': current(on), onclick: run }, icon(name), h('span', {}, label));
  const recent = items.filter((item) => item.type !== 'folder' && !item.archived).slice(0, 12);
  const row = (item) => {
    const open = item.id === id && ['item', 'note', 'chat', 'doc'].includes(page);
    const more = iconButton('more', t(`${titleOf(item)} 메뉴`, `Menu for ${titleOf(item)}`), () => menu(more, [
      { icon: 'folder', label: t('폴더 이동', 'Move to folder'), run: () => move([item.id], items) },
      { icon: 'trash', label: t('삭제', 'Delete'), run: async () => { if ((await remove([item.id])) && open) go('#/'); } },
    ]), { class: 'icon-button row-menu' });
    return h('div', { class: 'recent-row' },
      h('a', { href: link(item), title: titleOf(item), 'aria-current': current(open) }, icon(TYPE_ICON[item.type]), h('span', {}, titleOf(item))),
      more);
  };
  const sponsor = () => chrome.tabs.create({ url: 'https://github.com/sponsors/curaai' });
  // In the top bar there is no room for everything: the rest moves into this menu.
  const more = iconButton('more', t('더 보기', 'More'), () => menu(more, [
    PANEL && { icon: 'open', label: t('탭에서 열기', 'Open in a tab'), run: () => openTab(location.hash) },
    { icon: 'heart', label: 'GitHub Sponsors', run: sponsor },
  ]), { class: 'icon-button nav-more' });
  fill(nav,
    h('div', { class: 'nav-top' },
      h('a', { class: 'brand', href: '#/', title: 'Gistlight' }, h('img', { src: 'icons/48.png', alt: '' }), h('span', {}, 'Gistlight')),
      iconButton('sidebar', folded ? t('사이드바 펼치기', 'Expand sidebar') : t('사이드바 접기', 'Fold sidebar'), () => store.saveSettings({ navFolded: !folded }), { class: 'icon-button fold', 'aria-expanded': String(!folded) })),
    h('div', { class: 'nav-main' },
      button('plus', t('새 요약', 'New summary'), () => go('#/'), { key: 'J', on: page === '' }),
      button('search', t('검색', 'Search'), () => search(), { key: 'K' }),
      button('note', t('새 노트', 'New note'), () => newNote(), { key: 'I' }),
      button('chat', t('위키챗', 'Wiki chat'), () => go('#/chat'), { on: page === 'chat' }),
      button('folder', t('워크스페이스', 'Workspace'), () => go('#/library'), { on: page === 'library' })),
    h('div', { class: 'recent' }, recent.length > 0 && h('h2', {}, t('최근', 'Recent')), recent.map(row)),
    h('div', { class: 'nav-bottom' },
      PANEL && button('open', t('탭에서 열기', 'Open in a tab'), () => openTab(location.hash)),
      button('heart', 'GitHub Sponsors', sponsor),
      button('gear', t('설정', 'Settings'), () => go('#/settings'), { on: page === 'settings' }),
      more),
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

if (!EMBED) {
  addEventListener('dragover', (event) => event.preventDefault());
  addEventListener('drop', (event) => {
    event.preventDefault();
    openPdf(event.dataTransfer.files[0], app);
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
  const place_ = (id, label, props) => h('a', { href: '#/library/' + id, 'aria-current': place === id && 'page', ...props }, label);

  // Dragging a picked row takes the whole selection with it.
  const drag = (item) => ({
    draggable: 'true',
    ondragstart: (event) => event.dataTransfer.setData(DRAG, JSON.stringify(library.picked.has(item.id) ? picked : [item.id])),
  });
  const drop = (target) => ({
    ondragover: (event) => {
      if (!event.dataTransfer.types.includes(DRAG)) return;
      event.preventDefault();
      event.currentTarget.classList.add('over');
    },
    ondragleave: (event) => !event.currentTarget.contains(event.relatedTarget) && event.currentTarget.classList.remove('over'),
    ondrop: (event) => {
      const data = event.dataTransfer.getData(DRAG);
      if (!data) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.classList.remove('over');
      const ids = JSON.parse(data);
      if (target && store.withContents(ids, all).includes(target)) return; // a folder cannot go inside itself
      patchAll(ids, { folder: target, archived: false }, t('이동했습니다.', 'Moved.'));
    },
  });

  const details = (item) => {
    if (item.type === 'folder') return t(`항목 ${count(all, item)}개`, `${count(all, item)} items`);
    if (item.type === 'note') return t(`링크 ${item.links.length}개`, `${item.links.length} links`);
    if (item.type === 'chat') {
      const n = (item.messages ?? []).filter((message) => message.role === 'user').length;
      return t(`질문 ${n}개`, `${n} questions`);
    }
    if (item.type === 'doc') {
      const n = (item.sections ?? []).reduce((sum, section) => sum + section.items.length, 0);
      return t(`항목 ${n}개`, `${n} items`);
    }
    if (item.type === 'pdf') return t(`${item.pages}쪽`, `${item.pages} pages`);
    return item.channel ?? (item.url && new URL(item.url).hostname) ?? '';
  };
  const select = (name, value, options) =>
    h('select', { 'aria-label': name, onchange: (event) => { library[value] = event.target.value; redraw(); } },
      options.map(([key, label]) => h('option', { value: key, selected: library[value] === key }, label)));

  // What happened, and the one action that helps.
  const [emptyTitle, emptyNote, emptyLabel, emptyRun] = library.type
    ? [t('조건에 맞는 항목이 없습니다.', 'Nothing matches.'), t('다른 유형을 고르거나 필터를 지워 보세요.', 'Pick another type or clear the filter.'), t('필터 지우기', 'Clear filter'), () => { library.type = ''; redraw(); }]
    : place === 'archive'
      ? [t('아직 항목이 없습니다.', 'Nothing here yet.'), t('보관한 항목이 여기에 모입니다.', 'Items you archive are kept here.'), t('전체 보기', 'Show all'), () => go('#/library')]
      : folder
        ? [t('아직 항목이 없습니다.', 'Nothing here yet.'), t('항목을 골라 폴더 이동으로 넣거나 여기서 노트를 쓰세요.', 'Move items in with “Move”, or write a note here.'), t('여기에 노트 쓰기', 'Write a note here'), () => newNote({ folder: folder.id })]
        : [t('아직 항목이 없습니다.', 'Nothing here yet.'), t('요약, 노트, 채팅이 여기에 모입니다.', 'Summaries, notes and chats are collected here.'), t('요약 시작하기', 'Start a summary'), () => go('#/')];
  const act = (name, label, run, props) => h('button', { type: 'button', title: label, onclick: run, ...props }, icon(name), h('span', {}, label));

  return h('section', { class: 'library' },
    h('div', { class: 'row spread page-head' },
      h('h1', {}, folder && iconButton('back', t('위로', 'Up'), () => go('#/library/' + (folder.folder ?? 'all'))), h('span', {}, folder ? folder.title : t('워크스페이스', 'Workspace'))),
      h('div', { class: 'row' },
        folder && h('button', { type: 'button', onclick: () => editFolder(folder) }, t('폴더 편집', 'Edit folder')),
        folder && act('share', t('폴더 공유', 'Share folder'), () => openShare([folder.id])),
        act('note', t('새 노트', 'New note'), () => newNote({ folder: folder?.id })),
        act('folder', t('새 폴더', 'New folder'), () => editFolder(null, folder?.id)),
        act('doc', t('새 위키 문서', 'New wiki document'), () => newDoc(app)))),
    folder?.description && h('p', { class: 'muted' }, folder.description),
    // The selection's actions take the place of the filters, so the table below does not move.
    h('div', { class: 'toolbar' },
      h('div', { class: 'places' }, place_('all', t('전체', 'All')), place_('none', t('미분류', 'Uncategorized'), drop(null)), place_('archive', t('보관함', 'Archive'))),
      picked.length > 0
        ? h('div', { class: 'bulk', role: 'toolbar', 'aria-label': t('선택한 항목', 'Selected items') },
            h('b', {}, t(`${picked.length}개 선택`, `${picked.length} selected`)),
            act('folder', t('폴더 이동', 'Move'), () => move(picked, all), { class: 'quiet' }),
            act('share', t('공유', 'Share'), () => openShare(picked), { class: 'quiet' }),
            act('archive', place === 'archive' ? t('보관 해제', 'Unarchive') : t('보관', 'Archive'), () => archive(picked, place !== 'archive'), { class: 'quiet' }),
            act('trash', t('삭제', 'Delete'), () => remove(picked, all), { class: 'quiet danger' }))
        : h('div', { class: 'filters' },
            select(t('유형', 'Type'), 'type', [['', t('모든 유형', 'All types')], ...Object.keys(TYPE_ICON).map((type) => [type, typeName(type)])]),
            select(t('정렬', 'Sort'), 'sort', [['updated', t('업데이트순', 'Last updated')], ['created', t('추가순', 'Date added')], ['title', t('제목순', 'Title')]]))),
    items.length === 0
      ? h('div', { class: 'empty' }, h('h2', {}, emptyTitle), h('p', {}, emptyNote), h('button', { type: 'button', onclick: emptyRun }, emptyLabel))
      : h('table', { class: 'files' },
          h('thead', {}, h('tr', {},
            h('th', {}, h('input', { type: 'checkbox', 'aria-label': t('모두 선택', 'Select all'), checked: picked.length === items.length, indeterminate: picked.length > 0 && picked.length < items.length, onchange: (event) => { library.picked = new Set(event.target.checked ? items.map((item) => item.id) : []); redraw(); } })),
            [t('제목', 'Title'), t('유형', 'Type'), t('정보', 'Details'), t('날짜', 'Date')].map((label) => h('th', {}, label)))),
          h('tbody', {}, items.map((item) => h('tr', { ...drag(item), ...(item.type === 'folder' && !item.archived && drop(item.id)) },
            h('td', {}, h('input', { type: 'checkbox', 'aria-label': titleOf(item), checked: library.picked.has(item.id), onchange: (event) => { library.picked[event.target.checked ? 'add' : 'delete'](item.id); redraw(); } })),
            h('td', {}, h('a', { href: link(item), title: titleOf(item), draggable: 'false' }, icon(TYPE_ICON[item.type]), h('span', {}, titleOf(item)))),
            h('td', {}, typeName(item.type)),
            h('td', {}, details(item)),
            h('td', {}, date(item[library.sort === 'created' ? 'created' : 'updated'])))))));
}
const DRAG = 'application/x-gistlight-items';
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
  // A textarea, so that a long title wraps instead of being cut; it stays one line of text.
  const title = h('textarea', { class: 'note-title', rows: '1', placeholder: t('제목 (선택)', 'Title (optional)'), 'aria-label': t('제목', 'Title'), oninput: () => { title.value = title.value.replace(/[\r\n]+/g, ' '); save(); }, onkeydown: (event) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); body.focus(); } } }, note.title);
  const body = h('textarea', { class: 'note-body', placeholder: t('노트를 남겨 보세요', 'Write a note'), 'aria-label': t('내용', 'Body'), oninput: save }, note.body);
  const list = h('ul', { class: 'links' });
  // Items behind the links can be deleted while the note stays.
  const saved = new Map((await store.listItems()).map((item) => [item.id, item.type]));
  const target = (entry) => {
    if (entry.id && saved.has(entry.id)) return h('a', { href: '#/item/' + entry.id }, entry.title);
    if (entry.url) return h('a', { href: entry.url, target: '_blank', rel: 'noreferrer' }, entry.title);
    return h('span', { class: 'muted' }, entry.title, t(' (삭제된 항목)', ' (deleted item)'));
  };
  const drawLinks = () =>
    fill(list, note.links.map((entry, i) => h('li', {},
      icon(TYPE_ICON[saved.get(entry.id)] ?? 'web'),
      target(entry),
      iconButton('trash', t('링크 삭제', 'Remove link'), () => { note.links.splice(i, 1); drawLinks(); save(); }))));
  drawLinks();
  const node = h('section', { class: 'note' },
    h('div', { class: 'row spread' }, status, h('div', { class: 'row' },
      iconButton('share', t('공유', 'Share'), async () => { if (timer) await flush(); openShare([id]); }),
      iconButton('copy', t('복사', 'Copy'), async () => { await navigator.clipboard.writeText([title.value, body.value].filter(Boolean).join('\n\n')); toast(t('복사했습니다.', 'Copied.')); }),
      iconButton('download', t('내보내기 (.md)', 'Export (.md)'), () => download((title.value || 'note') + '.md', `# ${title.value}\n\n${body.value}\n\n${note.links.map((entry) => `- ${entry.title} ${entry.url ?? ''}`).join('\n')}\n`, 'text/markdown')),
      iconButton('trash', t('삭제', 'Delete'), async () => { if (await remove([id])) go('#/library'); }))),
    title, body,
    h('div', { class: 'related' },
      h('h2', {}, t('관련 링크', 'Related links')),
      list,
      h('button', { type: 'button', class: 'quiet', onclick: () => search((picked) => { note.links.push(picked); drawLinks(); save(); }) }, icon('plus'), t('링크 추가', 'Add link'))));
  // Leaving within 400 ms of typing must not lose text.
  return { node, leave: () => timer && flush() };
}

// ---------- search ----------

/** Searches titles, summaries, scripts, notes, chats and wiki documents. With `onPick` it returns a link for a note instead of opening it. */
async function search(onPick, text = '') {
  let rows = null;
  const results = h('ul', { class: 'results' });
  const input = h('input', { type: 'search', 'aria-label': t('검색', 'Search'), placeholder: onPick ? t('검색어 또는 링크', 'Search or paste a link') : t('제목, 요약, 스크립트, 노트, 채팅에서 검색', 'Search titles, summaries, scripts, notes and chats'), oninput: draw });
  const box = h('dialog', { class: 'search', onclose: () => box.remove(), onclick: (event) => event.target === box && box.close() },
    h('form', { method: 'dialog', onsubmit: (event) => { event.preventDefault(); results.querySelector('button')?.click(); } }, h('div', { class: 'search-field' }, icon('search'), input), results));
  function draw() {
    if (!rows) return;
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
  // The dialog opens at once, so typing is never lost while a large library loads.
  const items = (await store.listItems()).filter((item) => !onPick || !['folder', 'note', 'chat', 'doc'].includes(item.type));
  // ponytail: reads every script into memory and scans it; add an index if libraries reach thousands of items.
  const texts = await Promise.all(items.map((item) => store.getText(item.id)));
  rows = items.map((item, i) => {
    const body = [
      item.channel, item.raw, item.body, item.description,
      item.messages?.map((message) => message.content).join('\n'),
      item.sections?.map((section) => section.title + ' ' + (section.description ?? '')).join('\n'),
      texts[i]?.lines.map((line) => line.x).join(' '),
    ].filter(Boolean).join('\n');
    return { item, body, find: (titleOf(item) + '\n' + body).toLowerCase() };
  });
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
    const status = h('p', { class: 'muted', role: 'status' });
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
      h('div', { class: 'row' }, h('button', { class: 'primary' }, t('저장', 'Save')))));
  };

  const drawConnection = () => {
    if (provider === 'chatgpt') return drawPlan();
    if (provider === 'web') return drawWeb();
    const preset = PROVIDERS[provider];
    const saved = settings.connections[provider] ?? {};
    const base = h('input', { name: 'base', type: 'url', required: true, value: saved.base ?? preset.base, placeholder: 'https://example.com/v1' });
    const key = h('input', { name: 'key', type: 'password', autocomplete: 'off', required: !preset.keyless, value: saved.key ?? '' });
    const models = h('datalist', { id: 'models' });
    const model = h('input', { name: 'model', list: 'models', autocomplete: 'off', value: saved.model ?? preset.model ?? '', placeholder: t('모델 목록을 불러온 뒤 고르세요', 'Load the list, then pick a model') });
    const status = h('p', { class: 'muted', role: 'status' });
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
  // A ChatGPT sign-in does not outlast the browser, so a saved connection is not yet a connected one.
  const plan = settings.provider === 'chatgpt';
  const ready = !!ctx.connection && (!plan || (await chatgpt.signedIn()));
  const model = plan ? [(await store.chatgpt()).email, ctx.connection?.model].filter(Boolean).join(' · ') : ctx.connection?.model;
  const state = h('p', { class: 'connection', role: 'status', 'data-ready': String(ready) },
    ready ? [icon('check'), h('b', {}, t(`연결됨: ${model}`, `Connected: ${model}`))] : h('b', {}, ctx.connection ? t('다시 로그인해야 합니다', 'Sign in again to reconnect') : t('아직 연결하지 않았습니다', 'Not connected yet')));
  const section = (title, note, ...body) =>
    h('section', { class: 'group' },
      h('div', { class: 'group-head' }, h('h2', {}, title), note && h('p', { class: 'muted' }, note)),
      h('div', { class: 'group-body' }, body));

  return h('section', { class: 'settings' },
    h('div', { class: 'row spread page-head' },
      h('h1', {}, t('설정', 'Settings')),
      h('a', { href: '#/welcome' }, t('시작 안내', 'Getting started'))),
    section(t('LLM 연결', 'LLM connection'), t('연결 정보는 이 브라우저에만 있고, 요약할 내용은 고른 서비스로 바로 전송됩니다.', 'Your connection stays in this browser. Content goes straight to the service you choose.'),
      state,
      h('label', {}, t('서비스', 'Service'), services),
      connection),
    section(t('내 지침 (AGENTS.md)', 'Instructions (AGENTS.md)'), t('요약, 채팅, 번역을 할 때마다 LLM에 함께 보냅니다. 말투, 분량, 강조할 내용을 적으세요. 자동으로 저장되고 다음 요청부터 적용됩니다. 이미 만든 요약은 다시 요약해야 바뀝니다.', 'Sent to the LLM with every summary, chat and translation. Describe the tone, length and focus you want. Saved as you type and used from the next request. Summarize again to update an existing summary.'),
      await agentsEditor()),
    section(t('언어와 화면', 'Language and display'), null,
      h('div', { class: 'prefs' },
        h('label', {}, t('요약 언어', 'Summary language'), picker('language', settings.language, Object.entries(LANGUAGES), set('language'))),
        h('label', {}, t('화면 언어', 'Interface language'), picker('ui', settings.ui, [['ko', '한국어'], ['en', 'English']], set('ui'))),
        h('label', {}, t('테마', 'Theme'), picker('theme', settings.theme, [['system', t('시스템 설정', 'System')], ['light', t('라이트', 'Light')], ['dark', t('다크', 'Dark')]], set('theme'))))),
    section(t('버튼 표시', 'Buttons on pages'), null, quickSwitch(), thumbSwitch()),
    section(t('동기화', 'Sync'), null, syncSettings()),
    section(t('이번 달 사용량', 'This month'), null, await usage()),
    section(t('백업', 'Backup'), t('모든 자료는 이 브라우저에만 있습니다. 백업에는 요약, 스크립트, 노트, 폴더, AGENTS.md가 들어가고 API 키와 PDF 원본은 빠집니다.', 'Everything lives in this browser only. A backup has summaries, scripts, notes, folders and AGENTS.md, but not API keys or original PDFs.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: async () => download(`gistlight-${new Date().toISOString().slice(0, 10)}.json`, await store.exportBackup(), 'application/json') }, icon('download'), t('내보내기', 'Export')),
        h('button', { type: 'button', onclick: () => restore.click() }, t('가져오기', 'Import')), restore)),
    h('p', {}, out(feedbackUrl(), t('의견 보내기', 'Send feedback')), ' ' + EMAIL));
}

/** What was added this calendar month, counted from the stored items. */
async function usage() {
  const start = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const added = (await store.listItems()).filter((item) => item.created >= start);
  const of = (type) => added.filter((item) => item.type === type);
  const pdfs = of('pdf');
  const pages = pdfs.reduce((sum, item) => sum + (item.pages ?? 0), 0);
  const size = (pdfs.reduce((sum, item) => sum + (item.size ?? 0), 0) / 1048576).toFixed(1);
  const fact = (label, value, note) => h('div', {}, h('dt', {}, label), h('dd', {}, value, note && h('small', {}, note)));
  return h('dl', { class: 'usage' },
    fact(t('영상', 'Videos'), of('youtube').length),
    fact('PDF', pdfs.length, t(`${pages}쪽 · ${size} MB`, `${pages} pages · ${size} MB`)),
    fact(t('웹페이지', 'Web pages'), of('web').length));
}

// ---------- shell ----------

const app = { embed: EMBED, panel: PANEL, connectCard, openTab, newNote, remove, search, go, link, titleOf, row, openYoutube };
const missing = () => h('p', { class: 'empty' }, t('찾을 수 없는 항목입니다.', 'This item does not exist.'));
// Wiki chat sources and note links use #/item/ID for every type.
async function openItem(id) {
  const item = await store.getItem(id);
  if (item && ROUTES[item.type]) {
    location.replace(link(item)); // replaced, so that Back still works
    return document.createDocumentFragment();
  }
  // A video can be opened before it is saved; anything else must exist.
  return item || id?.startsWith('yt-') ? itemView(id, app) : missing();
}
const views = {
  item: openItem,
  library: libraryView,
  note: noteView,
  settings: settingsView,
  chat: (id) => chatView(id, app),
  doc: (id) => docView(id, app),
  channel: (id) => channelView(id, app),
  welcome: () => welcomeView(app),
};
let leave = null; // cleanup of the current view
let update = null; // refreshes the current view in place, for views that hold what the user typed
let turn = 0;

async function render() {
  const mine = ++turn;
  const [, page = '', id] = location.hash.split('/');
  await leave?.();
  leave = update = null;
  const result = await (views[page] ?? (() => homeView(app)))(id);
  const opened = result instanceof Node ? { node: result } : result;
  if (mine !== turn) return opened.leave?.(); // the user has moved on
  leave = opened.leave ?? null;
  update = opened.update ?? null;
  main.replaceChildren(opened.node);
  if (!EMBED) drawNav();
}

async function loadSettings() {
  ctx.settings = await store.settings();
  ctx.connection = ctx.settings.connections[ctx.settings.provider] ?? null;
  if (ctx.connection?.provider === 'chatgpt') ctx.connection = { ...ctx.connection, token: chatgpt.accessToken, forget: chatgpt.forget };
  const { theme, ui } = ctx.settings;
  document.documentElement.lang = ui;
  document.documentElement.style.colorScheme =
    theme !== 'system' ? theme : EMBED ? (query.get('dark') === '1' ? 'dark' : 'light') : 'light dark';
  document.body.classList.toggle('folded', !!ctx.settings.navFolded);
}

// These change how things look around a view, so redrawing it (and restarting its video) is not needed.
const LAYOUT = new Set(['navFolded', 'panelFolded', 'quickMenu', 'thumbButton']);

store.onChange(async (keys) => {
  const page = location.hash.split('/')[1] ?? '';
  if (keys.includes('settings')) {
    const before = ctx.settings;
    await loadSettings();
    if (!EMBED) drawNav();
    const changed = Object.keys(ctx.settings).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(ctx.settings[key]));
    if (changed.some((key) => !LAYOUT.has(key))) return render();
  }
  // Other keys (AGENTS.md, sync state) must not interrupt typing.
  if (EMBED || !keys.some((key) => key.startsWith('item:'))) return;
  drawNav();
  if (update) update();
  else if (page === 'library') render();
});
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'tab' && PANEL && !location.hash.split('/')[1]) update?.();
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
  show(query.get('v'));
} else {
  sync.start();
  drawNav();
  render();
}
