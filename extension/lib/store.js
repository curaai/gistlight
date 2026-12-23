// item:<id>  {id, type: youtube|pdf|web|note|folder|chat|doc, title, folder, archived, created, updated, changed, ...}
//            `updated` is what the user sees; `changed` is set by every write and decides which copy wins in a sync.
// gone:<id>  when the item was deleted, so that the sync can delete it elsewhere
// text:<id>  {lines, lang?, translated?}   kept apart so lists stay fast
// settings   see DEFAULTS
// chatgpt    {host, client, subject, email, refused}   this browser's ChatGPT registration; tokens are never stored here
// agents     the user's AGENTS.md: instructions added to every request
// PDF files are in the origin private file system, named by item id.
const db = chrome.storage.local;

export const DEFAULTS = {
  ui: chrome.i18n.getUILanguage().startsWith('ko') ? 'ko' : 'en',
  language: chrome.i18n.getUILanguage().startsWith('ko') ? 'ko' : 'en',
  theme: 'system',
  provider: null,
  connections: {}, // provider: {provider, base, key, model}
  navFolded: false,
  panelFolded: false,
  quickMenu: false,
  thumbButton: true, // the summary button on YouTube thumbnails
};
export const settings = async () => ({ ...DEFAULTS, ...(await read('settings')) });
export const saveSettings = async (patch) => db.set({ settings: { ...(await settings()), ...patch } });

const read = async (key) => (await db.get(key))[key];
export const chatgpt = async () => (await read('chatgpt')) ?? {};
export const saveChatgpt = (registration) => db.set({ chatgpt: registration });
export const agents = async () => (await read('agents')) ?? '';
export const saveAgents = (text) => db.set({ agents: text });
export const getItem = (id) => read('item:' + id);
export const getText = (id) => read('text:' + id);
export const saveText = async (id, text) => {
  const item = await getItem(id);
  await db.set({ ['text:' + id]: text, ...(item && { ['item:' + id]: { ...item, changed: Date.now() } }) });
};
/** Items written before `changed` existed count as changed when the user last saw them change. */
export const changedAt = (item) => item.changed ?? item.updated ?? 0;

export async function listItems() {
  const keys = (await db.getKeys()).filter((key) => key.startsWith('item:'));
  return Object.values(await db.get(keys)).sort((a, b) => b.updated - a.updated);
}

export async function createItem(item, text) {
  const now = Date.now();
  const full = { id: crypto.randomUUID(), folder: null, archived: false, created: now, updated: now, ...item, changed: now };
  await db.set({ ['item:' + full.id]: full, ...(text && { ['text:' + full.id]: text }) });
  await db.remove('gone:' + full.id);
  return full;
}

/** Merges `patch` into the stored item. Does nothing if the item was deleted meanwhile. */
export async function updateItem(id, patch, touch = true) {
  const item = await getItem(id);
  if (!item) return null;
  const now = Date.now();
  const next = { ...item, ...patch, ...(touch && { updated: now }), changed: now };
  await db.set({ ['item:' + id]: next });
  return next;
}

/** Ids plus everything inside the folders among them. */
export function withContents(ids, items) {
  const all = new Set(ids);
  for (let size = -1; size !== all.size; ) {
    size = all.size;
    for (const item of items) if (all.has(item.folder)) all.add(item.id);
  }
  return [...all];
}

/** Adds a web page, or refreshes the text of the one saved from the same address. */
export async function addWeb({ title, url, lines }) {
  const known = (await listItems()).find((item) => item.type === 'web' && item.url === url);
  if (!known) return createItem({ type: 'web', title, url }, { lines });
  await saveText(known.id, { lines });
  return updateItem(known.id, { title });
}

/** `at` is the time of a deletion made elsewhere. */
export async function removeItems(ids, at = Date.now()) {
  await markGone(Object.fromEntries(ids.map((id) => [id, at])));
  await db.remove(ids.flatMap((id) => ['item:' + id, 'text:' + id]));
  const files = await navigator.storage.getDirectory();
  await Promise.all(ids.map((id) => files.removeEntry(id).catch(() => {})));
}

/** {id: time of deletion} */
export async function listGone() {
  const keys = (await db.getKeys()).filter((key) => key.startsWith('gone:'));
  return Object.fromEntries(Object.entries(await db.get(keys)).map(([key, time]) => [key.slice(5), time]));
}
export const markGone = async (times) => db.set(Object.fromEntries(Object.entries(times).map(([id, time]) => ['gone:' + id, time])));
export const unmarkGone = (ids) => db.remove(ids.map((id) => 'gone:' + id));

/** Stores a copy from another device as it is, unless this one changed meanwhile. */
export async function putSynced(item, text) {
  const current = await getItem(item.id);
  if (current && changedAt(current) >= changedAt(item)) return;
  await db.set({ ['item:' + item.id]: item, ...(text && { ['text:' + item.id]: text }) });
}

export async function saveFile(id, file) {
  const files = await navigator.storage.getDirectory();
  const writer = await (await files.getFileHandle(id, { create: true })).createWritable();
  await writer.write(file);
  await writer.close();
}

export async function getFile(id) {
  const files = await navigator.storage.getDirectory();
  const file = await files.getFileHandle(id).then((handle) => handle.getFile(), () => null);
  return file && new Blob([file], { type: 'application/pdf' });
}

// What a backup or a file in the sync folder says made it. New ones say the first name. The second is the
// name before the rename: what was saved under it stays readable.
export const APPS = ['gistlight', 'livewiki-alter'];

/** Everything except settings, which hold API keys, and the ChatGPT account. PDF files are left out too. */
export async function exportBackup() {
  const { settings: _, chatgpt: __, ...data } = await db.get(null);
  for (const key of Object.keys(data)) if (key.startsWith('gone:')) delete data[key];
  return JSON.stringify({ app: APPS[0], version: 1, data });
}

export async function importBackup(json) {
  const backup = JSON.parse(json);
  if (!APPS.includes(backup.app)) throw new Error('Not a Gistlight backup');
  const entries = Object.entries(backup.data).filter(([key]) => /^(item|text):/.test(key));
  // An import is a write: it wins over deletions and older copies in the sync folder.
  const now = Date.now();
  await db.set(Object.fromEntries(entries.map(([key, value]) => [key, key.startsWith('item:') ? { ...value, changed: now } : value])));
  await unmarkGone(entries.filter(([key]) => key.startsWith('item:')).map(([key]) => key.slice(5)));
  // Never replace instructions the user already has.
  if (typeof backup.data.agents === 'string' && !(await agents())) await saveAgents(backup.data.agents);
  return entries.filter(([key]) => key.startsWith('item:')).length;
}

/** Calls `listener` with the changed keys. Deletion markers are bookkeeping that no screen shows. */
export const onChange = (listener) =>
  db.onChanged.addListener((changes) => {
    const keys = Object.keys(changes).filter((key) => !key.startsWith('gone:'));
    if (keys.length) listener(keys);
  });
