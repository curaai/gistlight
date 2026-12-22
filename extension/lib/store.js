// item:<id>  {id, type: youtube|pdf|web|note|folder, title, folder, archived, created, updated, ...}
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
export const saveText = (id, text) => db.set({ ['text:' + id]: text });

export async function listItems() {
  const keys = (await db.getKeys()).filter((key) => key.startsWith('item:'));
  return Object.values(await db.get(keys)).sort((a, b) => b.updated - a.updated);
}

export async function createItem(item, text) {
  const now = Date.now();
  const full = { id: crypto.randomUUID(), folder: null, archived: false, created: now, updated: now, ...item };
  await db.set({ ['item:' + full.id]: full, ...(text && { ['text:' + full.id]: text }) });
  return full;
}

/** Merges `patch` into the stored item. Does nothing if the item was deleted meanwhile. */
export async function updateItem(id, patch, touch = true) {
  const item = await getItem(id);
  if (!item) return null;
  const next = { ...item, ...patch, ...(touch && { updated: Date.now() }) };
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

export async function removeItems(ids) {
  await db.remove(ids.flatMap((id) => ['item:' + id, 'text:' + id]));
  const files = await navigator.storage.getDirectory();
  await Promise.all(ids.map((id) => files.removeEntry(id).catch(() => {})));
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

/** Everything except settings, which hold API keys, and the ChatGPT account. PDF files are left out too. */
export async function exportBackup() {
  const { settings: _, chatgpt: __, ...data } = await db.get(null);
  return JSON.stringify({ app: 'livewiki-alter', version: 1, data });
}

export async function importBackup(json) {
  const backup = JSON.parse(json);
  if (backup.app !== 'livewiki-alter') throw new Error('Not a LiveWiki Alter backup');
  const entries = Object.entries(backup.data).filter(([key]) => /^(item|text):/.test(key));
  await db.set(Object.fromEntries(entries));
  // Never replace instructions the user already has.
  if (typeof backup.data.agents === 'string' && !(await agents())) await saveAgents(backup.data.agents);
  return entries.filter(([key]) => key.startsWith('item:')).length;
}

export const onChange = (listener) =>
  db.onChanged.addListener((changes) => listener(Object.keys(changes)));
