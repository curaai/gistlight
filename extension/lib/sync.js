// Keeps devices in step through a folder the user picks, for example inside a cloud drive.
// <id>.json {app, item, text}, <id>.pdf, and deleted.json {id: time}. Settings, keys, accounts and AGENTS.md never go there.
import * as store from './store.js';
import { t } from './context.js';
import { webUrl } from './page.js';

const APP = 'livewiki-alter';
const DELETED = 'deleted.json';
const ID = /^[\w-]{1,64}$/;
const TYPES = ['youtube', 'pdf', 'web', 'note', 'folder', 'chat', 'doc'];

// ---------- checking what comes from the folder ----------

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = (value) => typeof value === 'string';
const number = (value) => Number.isFinite(value);
const isId = (value) => string(value) && ID.test(value);
const check = (ok) => {
  if (!ok) throw new Error('invalid');
};
const list = (value = [], map) => {
  check(Array.isArray(value));
  return value.map((entry) => (check(object(entry)), map(entry)));
};
/** {title, url?, id?}: links of notes and sources of chat replies. */
const link = ({ title, url, id }) => ({ title: string(title) ? title : '', ...(webUrl(url) && { url }), ...(isId(id) && { id }) });

const FIELDS = {
  title: string, archived: (v) => typeof v === 'boolean', folder: (v) => v === null || isId(v),
  created: number, updated: number, changed: number,
  raw: string, truncated: (v) => typeof v === 'boolean', model: string,
  channel: string, channelId: string, published: string, views: number, duration: number, pages: number, size: number,
  body: string, description: string,
};

/** A checked copy of an item from outside, or an Error. Links that are not http(s) are dropped. */
export function cleanItem(item) {
  check(object(item) && isId(item.id) && item.id + '.json' !== DELETED && TYPES.includes(item.type) && number(item.updated));
  const out = {};
  for (const [key, value] of Object.entries(item)) {
    if (value === undefined || (value === null && key !== 'folder')) continue;
    if (Object.hasOwn(FIELDS, key)) check(FIELDS[key](value));
    else if (!['string', 'number', 'boolean'].includes(typeof value) || (/url/i.test(key) && !webUrl(value))) continue;
    out[key] = value;
  }
  out.title ??= '';
  out.folder ??= null;
  if (item.type === 'note') Object.assign(out, { body: out.body ?? '', links: list(item.links, link) });
  if (item.type === 'chat')
    out.messages = list(item.messages, ({ role, content, sources }) => {
      check(['user', 'assistant'].includes(role) && string(content));
      return { role, content, ...(sources && { sources: list(sources, link) }) };
    });
  if (item.type === 'doc')
    out.sections = list(item.sections, ({ title = '', description = '', items = [] }) => {
      check(string(title) && string(description) && Array.isArray(items) && items.every(isId));
      return { title, description, items };
    });
  return out;
}

function cleanText(text) {
  if (text === undefined) return;
  check(object(text));
  const lines = (value) =>
    list(value, (line) => {
      check(string(line.x) && ['s', 'd', 'p'].every((key) => line[key] === undefined || number(line[key])));
      return line;
    });
  return { ...text, lines: lines(text.lines), ...(text.translated && { translated: lines(text.translated) }) };
}

// ---------- merging ----------

const readJson = async (handle) => JSON.parse(await (await handle.getFile()).text());

async function write(dir, name, content) {
  const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writer.write(content);
  await writer.close();
}

/** The PDF next to an item goes whichever way is missing. A half-copied one has the wrong size and is left alone. */
async function syncPdf(dir, item, files) {
  const name = item.id + '.pdf';
  const right = (blob) => blob && (item.size === undefined || blob.size === item.size);
  const local = await store.getFile(item.id);
  const remote = files.has(name) ? await files.get(name).getFile() : null;
  if (right(local) && !right(remote)) await write(dir, name, local);
  else if (right(remote) && !right(local)) await store.saveFile(item.id, remote);
}

/** A folder deleted elsewhere can leave things behind, and moves on two devices can put folders into each other. */
async function repairFolders(gone) {
  const items = new Map((await store.listItems()).map((item) => [item.id, item]));
  for (const item of items.values()) {
    const seen = new Set();
    let up = item.folder;
    while (up && up !== item.id && !seen.has(up)) {
      seen.add(up);
      up = items.get(up)?.folder;
    }
    if (up === item.id || (item.folder && !items.has(item.folder) && gone[item.folder] !== undefined)) {
      item.folder = null;
      await store.updateItem(item.id, { folder: null }, false);
    }
  }
}

/**
 * One merge of this browser with the folder. The later `changed` wins, and a deletion wins over older changes only.
 * Returns the names of damaged files; their items are left as they are on both sides.
 */
export async function syncFolder(dir) {
  const files = new Map();
  for await (const [name, handle] of dir.entries()) if (handle.kind === 'file') files.set(name, handle);
  const skipped = [];

  let remoteGone = {};
  let goneDamaged = false;
  if (files.has(DELETED)) {
    try {
      remoteGone = await readJson(files.get(DELETED));
      check(object(remoteGone) && Object.entries(remoteGone).every(([id, time]) => isId(id) && number(time)));
    } catch {
      remoteGone = {};
      goneDamaged = true;
      skipped.push(DELETED);
    }
  }
  const localGone = await store.listGone();
  const gone = { ...remoteGone };
  for (const [id, time] of Object.entries(localGone)) gone[id] = Math.max(time, gone[id] ?? 0);

  const locals = new Map((await store.listItems()).map((item) => [item.id, item]));
  const names = [...files.keys()].filter((name) => name !== DELETED && name.endsWith('.json') && ID.test(name.slice(0, -5)));
  const learned = {};
  const revived = [];
  // ponytail: reads every file on every run; remember their lastModified if folders reach thousands of items.
  for (const id of new Set([...locals.keys(), ...names.map((name) => name.slice(0, -5)), ...Object.keys(gone)])) {
    const name = id + '.json';
    const local = locals.get(id);
    let remote = null;
    if (files.has(name)) {
      try {
        const data = await readJson(files.get(name));
        check(data?.app === APP && data.item?.id === id);
        remote = { item: cleanItem(data.item), text: cleanText(data.text) };
      } catch {
        skipped.push(name);
        continue;
      }
    }
    const mine = local ? store.changedAt(local) : -1;
    const theirs = remote ? store.changedAt(remote.item) : -1;

    if (gone[id] > Math.max(mine, theirs)) {
      // Without a record of the deletion, other devices would bring the file back, so it stays.
      if (localGone[id] !== gone[id]) learned[id] = gone[id];
      if (local) await store.removeItems([id], gone[id]);
      if (!goneDamaged) {
        for (const file of [name, id + '.pdf']) if (files.has(file)) await dir.removeEntry(file);
      }
      continue;
    }
    if (gone[id] !== undefined && (local || remote)) {
      delete gone[id];
      revived.push(id);
    }
    if (!local && !remote) continue;

    const item = theirs > mine ? remote.item : local;
    if (item.type === 'pdf') await syncPdf(dir, item, files);
    if (theirs > mine) {
      // Links to local files stay on this device; the folder never has them.
      await store.putSynced({ ...(local?.url && !webUrl(local.url) && { url: local.url }), ...item }, remote.text);
    } else if (mine > theirs) {
      let copy;
      try {
        copy = cleanItem({ ...local, updated: local.updated ?? mine });
      } catch {
        skipped.push(name);
        continue;
      }
      await write(dir, name, JSON.stringify({ app: APP, item: copy, text: await store.getText(id) }));
    }
  }

  if (Object.keys(learned).length) await store.markGone(learned);
  if (revived.length) await store.unmarkGone(revived);
  const sorted = (times) => JSON.stringify(Object.fromEntries(Object.entries(times).sort()));
  if (!goneDamaged && sorted(gone) !== sorted(remoteGone)) await write(dir, DELETED, sorted(gone));

  await repairFolders(gone);
  return skipped;
}

// ---------- the picked folder ----------

// The folder handle can only be kept in IndexedDB. The state of the last run is there too, so that saving it redraws nothing.
let opened;
async function db(mode, run) {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('sync', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const transaction = (await opened).transaction('kv', mode);
  const request = run(transaction.objectStore('kv'));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}
const get = (key) => db('readonly', (kv) => kv.get(key));
const put = (key, value) => db('readwrite', (kv) => kv.put(value, key));
const forget = () => db('readwrite', (kv) => kv.clear());

export const CHANNEL = 'sync';
const announce = () => {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(null);
  channel.close();
};
const locked = (run) => navigator.locks.request(CHANNEL, run);
const allowed = async (dir) => (await dir.queryPermission({ mode: 'readwrite' })) === 'granted';

let lastRun = 0;

async function run() {
  lastRun = Date.now();
  await locked(async () => {
    const dir = await get('handle');
    if (!dir || !(await allowed(dir))) return;
    const before = await get('state');
    try {
      await put('state', { last: Date.now(), skipped: await syncFolder(dir) });
    } catch (error) {
      await put('state', { ...before, error: { name: error.name, message: error.message } });
    }
  });
  announce();
}

/** Asks the user for a folder. Call it from a click. */
async function connect() {
  let dir;
  try {
    dir = await showDirectoryPicker({ id: 'livewiki-sync', mode: 'readwrite' });
  } catch (error) {
    if (error.name === 'AbortError') return;
    throw error;
  }
  await locked(async () => {
    await forget();
    await put('handle', dir);
  });
  await run();
}

/** Stops syncing. The files stay in the folder. */
async function disconnect() {
  await locked(forget);
  announce();
}

/** Chrome may ask again after a restart. Call it from a click. */
async function allow() {
  const dir = await get('handle');
  if (dir && (await dir.requestPermission({ mode: 'readwrite' })) === 'granted') await run();
}

function explain({ error, skipped }) {
  if (error?.name === 'NotFoundError') return t('폴더를 찾을 수 없습니다. 드라이브가 연결되어 있는지 확인하거나 폴더를 다시 고르세요.', 'The folder is missing. Check that the drive is connected, or choose the folder again.');
  if (error) return t('동기화하지 못했습니다: ', 'Could not sync: ') + error.message;
  if (!skipped?.length) return '';
  const names = skipped.slice(0, 5).join(', ') + (skipped.length > 5 ? ', …' : '');
  return t(`읽을 수 없는 파일 ${skipped.length}개는 건너뛰었습니다: ${names}`, `Skipped ${skipped.length} file(s) that cannot be read: ${names}`);
}

async function state() {
  const dir = await get('handle');
  if (!dir) return null;
  const saved = (await get('state')) ?? {};
  return { folder: dir.name, last: saved.last ?? null, needsPermission: !(await allowed(dir)), error: explain(saved) };
}

let started = false;
/** Syncs now, shortly after changes, and when the window is used again. */
function start() {
  if (started) return;
  started = true;
  let timer;
  store.onChange((keys) => {
    if (!keys.some((key) => key.startsWith('item:') || key.startsWith('text:'))) return;
    clearTimeout(timer);
    timer = setTimeout(run, 5000);
  });
  addEventListener('focus', () => Date.now() - lastRun >= 60_000 && run());
  run();
}

export const sync = { connect, disconnect, allow, run, state, start };
