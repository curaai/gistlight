// Sharing without a server (a text copy, a file, or a link that carries the content) and the sync settings.
import * as store from './lib/store.js';
import { dialog, download, fill, h, icon, toast } from './lib/dom.js';
import { clean, CSS, fit, render, without } from './lib/page.js';
import { clock, toMarkdown } from './lib/summary.js';
import { CHANNEL, sync } from './lib/sync.js';
import { ctx, t, VIEWER } from './lib/context.js';

const words = () => ({ key: t('핵심 요약', 'Key points'), script: t('스크립트', 'Script'), contents: t('목차', 'Contents') });
const untitled = (item) => item.title || item.body?.slice(0, 60) || t('(제목 없음)', '(Untitled)');

/** Items and what they hold, as the nodes of lib/page.js. */
async function collect(ids) {
  const items = await store.listItems(); // newest first, as the workspace shows them
  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = new Set();

  async function node(item) {
    if (!item || seen.has(item.id)) return null;
    seen.add(item.id);
    const many = async (list) => (await inOrder(list)).filter(Boolean);
    const base = { type: item.type, title: untitled(item), url: item.url };
    if (item.type === 'note') return { ...base, text: item.body, links: item.links };
    if (item.type === 'chat') return { ...base, messages: item.messages };
    if (item.type === 'folder') {
      const held = items.filter((child) => child.folder === item.id && !child.archived).sort((a, b) => (b.type === 'folder') - (a.type === 'folder'));
      return { ...base, text: item.description, parts: await many(held) };
    }
    if (item.type === 'doc') {
      const parts = [];
      for (const section of item.sections ?? [])
        parts.push({ type: 'section', title: section.title, text: section.description, parts: await many(section.items.map((id) => byId.get(id))) });
      return { ...base, text: item.description, parts };
    }
    const text = await store.getText(item.id);
    return { ...base, by: item.channel, raw: item.raw, lines: text?.lines };
  }
  // One after another, so that an item held twice appears where it comes first.
  async function inOrder(list) {
    const out = [];
    for (const item of list) out.push(await node(item));
    return out;
  }

  // Something picked together with its folder appears inside the folder only.
  const picked = new Set(ids);
  const inside = (item) => {
    for (let up = item.folder, step = 0; up && step < items.length; up = byId.get(up)?.folder, step++) if (picked.has(up)) return true;
    return false;
  };
  const top = await inOrder(ids.map((id) => byId.get(id)).filter((item) => item && !inside(item)));
  const nodes = top.filter(Boolean);
  if (nodes.length === 1) return clean(nodes[0]);
  return clean({ type: 'folder', title: t(`자료 ${nodes.length}개`, `${nodes.length} items`), parts: nodes });
}

function markdown(node, level = 1) {
  const script = node.lines?.map((line) => (line.s !== undefined ? `[${clock(line.s)}] ` : line.p ? `[p.${line.p}] ` : '') + line.x).join('\n');
  const blocks = [
    node.raw ? toMarkdown(node).trim().replace(/^# .*/, () => '#'.repeat(level) + ' ' + node.title) : '#'.repeat(level) + ' ' + node.title,
    !node.raw && node.url,
    node.by && !node.raw && node.by,
    node.text,
    node.links?.map((link) => `- ${link.title}${link.url ? ' ' + link.url : ''}`).join('\n'),
    node.messages?.map((message) => (message.role === 'user' ? '**Q.** ' : '') + message.content).join('\n\n'),
    script && `${'#'.repeat(level + 1)} ${words().script}\n\n${script}`,
    ...(node.parts ?? []).map((part) => markdown(part, Math.min(level + 1, 6))),
  ];
  return blocks.filter(Boolean).join('\n\n');
}

/** One file that opens anywhere. It has no script, and its policy allows none. */
function html(page) {
  const head = [
    h('meta', { charset: 'utf-8' }),
    h('meta', { 'http-equiv': 'Content-Security-Policy', content: "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" }),
    h('meta', { name: 'viewport', content: 'width=device-width' }),
    h('title', {}, page.title),
    h('style', {}, CSS),
  ];
  return `<!doctype html>\n<html lang="${ctx.settings.ui}"><head>${head.map((node) => node.outerHTML).join('')}</head><body>${h('main', {}, render(page, words())).outerHTML}</body></html>\n`;
}

const count = (node) => (node.parts ? node.parts.reduce((sum, part) => sum + count(part), 0) : 1);
const hasScript = (node) => Boolean(node.lines?.length || node.parts?.some(hasScript));

export async function openShare(ids) {
  const full = await collect(ids);
  if (full.parts && !full.parts.length && !full.text) return toast(t('공유할 내용이 없습니다.', 'There is nothing to share.'));
  const script = h('input', { type: 'checkbox' });
  const page = () => (script.checked ? full : without(full, ['lines']));
  const status = h('p', { class: 'muted', role: 'status' });
  const say = (message) => (status.textContent = message);

  const copy = async (value, message) => {
    await navigator.clipboard.writeText(value);
    say(message);
  };
  const link = async () => {
    const { url, left } = await fit(page(), VIEWER);
    if (!url) return say(t('내용이 너무 커서 링크에 담을 수 없습니다. 웹 페이지로 저장해 보내세요.', 'This is too large for a link. Save it as a web page and send the file.'));
    const names = left.map((key) => ({ lines: t('스크립트', 'the script'), article: t('아티클', 'the article') })[key]).join(t(', ', ' and '));
    await copy(url, names ? t(`링크를 복사했습니다. 길이를 맞추려고 ${names}은(는) 뺐습니다.`, `Link copied. To keep it short enough, ${names} was left out.`) : t('링크를 복사했습니다.', 'Link copied.'));
  };
  const button = (name, label, run) => h('button', { type: 'button', onclick: () => run().catch((error) => say(error.message)) }, icon(name), label);

  const closed = dialog({
    title: t('공유', 'Share'),
    ok: t('닫기', 'Close'),
    body: [
      h('p', {}, h('b', {}, full.title), full.parts && h('span', { class: 'muted' }, ' · ' + t(`자료 ${count(full)}개`, `${count(full)} items`))),
      hasScript(full) && h('label', { class: 'check' }, script, t('스크립트(원문)도 넣기', 'Include the script (source text)')),
      h('div', { class: 'share-actions' },
        button('copy', t('글로 복사', 'Copy as text'), () => copy(markdown(page()) + '\n', t('Markdown 글로 복사했습니다.', 'Copied as Markdown.'))),
        button('download', t('웹 페이지로 저장', 'Save as web page'), async () => {
          download((full.title || 'gistlight').slice(0, 80) + '.html', html(page()), 'text/html');
          say(t('HTML 파일을 저장했습니다.', 'HTML file saved.'));
        }),
        VIEWER && button('share', t('링크 복사', 'Copy link'), link)),
      h('p', { class: 'muted' }, t('파일이나 링크를 가진 사람은 누구나 내용을 읽을 수 있습니다.', 'Anyone who has the file or the link can read it.')),
      status,
    ],
  });
  // Closing is not this dialog's main action, so its button is a plain one.
  status.closest('dialog').querySelector('button[value=ok]').classList.remove('primary');
  await closed;
}

// ---------- sync settings ----------

export function syncSettings() {
  const node = h('div', { class: 'sync-settings' });
  let busy = false;
  const act = (run) => async () => {
    if (busy) return;
    busy = true;
    try {
      await run();
    } catch (error) {
      toast(error.message);
    }
    busy = false;
    draw();
  };
  const button = (label, run, primary) => h('button', { type: 'button', class: primary && 'primary', onclick: act(run) }, label);

  async function draw() {
    const state = await sync.state();
    fill(node,
      h('p', { class: 'muted' }, t('Google Drive, OneDrive, Dropbox, iCloud 안의 폴더를 고르면 같은 폴더를 고른 다른 브라우저와 자료가 같아집니다. API 키, 설정, ChatGPT 계정, AGENTS.md는 폴더에 넣지 않습니다.', 'Choose a folder inside Google Drive, OneDrive, Dropbox or iCloud, and every browser that uses the same folder has the same library. API keys, settings, the ChatGPT account and AGENTS.md never go into it.')),
      !state
        ? window.showDirectoryPicker
          ? button(t('동기화 폴더 고르기', 'Choose a sync folder'), sync.connect, true)
          : h('p', { class: 'error' }, t('이 브라우저는 폴더 선택을 지원하지 않습니다.', 'This browser cannot pick folders.'))
        : [
          h('p', {}, t('폴더: ', 'Folder: '), h('b', {}, state.folder)),
          h('small', {}, state.last ? t('마지막 동기화: ', 'Last sync: ') + new Date(state.last).toLocaleString(ctx.settings.ui) : t('아직 동기화하지 않았습니다.', 'Not synced yet.')),
          state.needsPermission && h('p', {}, t('Chrome을 다시 켠 뒤에는 폴더 접근을 한 번 더 허용해야 합니다.', 'After a restart, Chrome asks you to allow the folder again.')),
          h('div', { class: 'row' },
            state.needsPermission ? button(t('폴더 접근 허용', 'Allow access'), sync.allow, true) : button(t('지금 동기화', 'Sync now'), sync.run),
            button(t('동기화 끊기', 'Stop syncing'), sync.disconnect)),
          h('small', {}, t('끊어도 폴더의 파일은 남습니다.', 'Stopping keeps the files in the folder.')),
          state.error && h('p', { class: 'error', role: 'alert' }, state.error),
        ]);
  }

  // A sync in this or another tab redraws the box while it is on screen.
  const channel = new BroadcastChannel(CHANNEL);
  let shown = false;
  channel.onmessage = () => {
    shown ||= node.isConnected;
    if (shown && !node.isConnected) return channel.close();
    draw();
  };
  draw();
  return node;
}
