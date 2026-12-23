import assert from 'node:assert/strict';
import test from 'node:test';

// Just enough of the browser: one storage area and file system per device, switched by `use`.
let device;
const newDevice = () => ({ data: {}, files: folder() });
const use = (next) => (device = next);

function folder() {
  const files = new Map();
  const handle = (name) => ({
    kind: 'file',
    getFile: async () => new Blob([files.get(name)]),
    createWritable: async () => {
      let content;
      return { write: async (value) => (content = value), close: async () => { files.set(name, content); writes.push(name); } };
    },
  });
  const writes = [];
  return {
    files,
    writes,
    entries: async function* () { for (const name of files.keys()) yield [name, handle(name)]; },
    getFileHandle: async (name, options) => {
      if (!files.has(name) && !options?.create) throw new Error('NotFound');
      return handle(name);
    },
    removeEntry: async (name) => { if (!files.delete(name)) throw new Error('NotFound'); },
  };
}

const local = {
  get: async (keys) => structuredClone(keys === null ? device.data : Object.fromEntries([keys].flat().filter((key) => key in device.data).map((key) => [key, device.data[key]]))),
  set: async (values) => void Object.assign(device.data, structuredClone(values)),
  remove: async (keys) => [keys].flat().forEach((key) => delete device.data[key]),
  getKeys: async () => Object.keys(device.data),
  onChanged: { addListener() {} },
};
globalThis.chrome = { storage: { local }, i18n: { getUILanguage: () => 'ko' } };
Object.defineProperty(navigator, 'storage', { value: { getDirectory: async () => device.files } });

const store = await import('../extension/lib/store.js');
const { syncFolder, cleanItem } = await import('../extension/lib/sync.js');

const tick = () => new Promise((done) => setTimeout(done, 3));
const json = (dir, name) => JSON.parse(dir.files.get(name));
const file = (item, text) => JSON.stringify({ app: 'gistlight', item, text });

function setup() {
  const [a, b] = [use(newDevice()), use(newDevice())];
  return { a, b, dir: folder() };
}
async function sync(device, dir) {
  use(device);
  return syncFolder(dir);
}

test('items, texts and PDF files reach the other device, and nothing is written twice', async () => {
  const { a, b, dir } = setup();
  use(a);
  const note = await store.createItem({ type: 'note', title: '메모', body: '안녕', links: [] });
  const pdf = await store.createItem({ type: 'pdf', title: 'p', pages: 1, size: 3, url: 'file:///c/p.pdf' }, { lines: [{ p: 1, x: '글' }] });
  await store.saveFile(pdf.id, 'abc');
  await store.saveAgents('비밀');
  await store.saveSettings({ provider: 'openai', connections: { openai: { key: 'sk-secret' } } });
  assert.deepEqual(await sync(a, dir), []);
  assert.deepEqual([...dir.files.keys()].sort(), [note.id + '.json', pdf.id + '.json', pdf.id + '.pdf'].sort());
  const all = [...dir.files.values()].map(String).join();
  assert.ok(!all.includes('sk-secret') && !all.includes('비밀') && !all.includes('file:'));
  await sync(b, dir);
  assert.equal((await store.getItem(note.id)).body, '안녕');
  assert.equal((await store.getText(pdf.id)).lines[0].x, '글');
  assert.equal(await (await store.getFile(pdf.id)).text(), 'abc');
  dir.writes.length = 0;
  await sync(b, dir);
  await sync(a, dir);
  assert.deepEqual(dir.writes, []);
  assert.equal((await store.getItem(pdf.id)).url, 'file:///c/p.pdf'); // stays where the file is
});

test('the later change wins, and a deletion wins over older changes only', async () => {
  const { a, b, dir } = setup();
  use(a);
  const one = await store.createItem({ type: 'note', title: 'one', body: '', links: [] });
  const two = await store.createItem({ type: 'note', title: 'two', body: '', links: [] });
  await sync(a, dir);
  await sync(b, dir);

  await tick();
  use(a);
  await store.updateItem(one.id, { title: 'older' });
  await tick();
  use(b);
  await store.updateItem(one.id, { title: 'newer' });
  await sync(a, dir);
  await sync(b, dir);
  await sync(a, dir);
  assert.equal((await store.getItem(one.id)).title, 'newer');

  // Deleted on a, then edited on b: the edit survives. Deleted after the edit: gone everywhere.
  await tick();
  use(a);
  await store.removeItems([one.id]);
  await tick();
  use(b);
  await store.updateItem(one.id, { title: 'edited later' });
  await store.removeItems([two.id]);
  await sync(a, dir);
  await sync(b, dir);
  await sync(a, dir);
  assert.equal((await store.getItem(one.id)).title, 'edited later');
  assert.equal(await store.getItem(two.id), undefined);
  assert.ok(!dir.files.has(two.id + '.json'));
  assert.deepEqual(Object.keys(json(dir, 'deleted.json')), [two.id]);
});

test('damaged and foreign files are reported and left alone', async () => {
  const { a, dir } = setup();
  use(a);
  const mine = await store.createItem({ type: 'note', title: 'mine', body: '', links: [] });
  const later = Date.now() + 1000;
  const item = { id: 'x', type: 'note', title: 't', updated: later, links: [], body: '' };
  const bad = {
    [mine.id + '.json']: '{"app":"gistlight","item":{', // half written
    'wrongid.json': file({ ...item, id: 'other' }),
    'unknown.json': file({ ...item, id: 'unknown', type: 'settings' }),
    'field.json': file({ ...item, id: 'field', body: { toString: 1 } }),
    'deleted.json': '{"a":',
  };
  for (const [name, content] of Object.entries(bad)) dir.files.set(name, content);
  dir.files.set('notes (1).json', 'ignored');
  assert.deepEqual((await sync(a, dir)).sort(), Object.keys(bad).sort());
  for (const [name, content] of Object.entries(bad)) assert.equal(dir.files.get(name), content);
  assert.equal((await store.getItem(mine.id)).title, 'mine');
  assert.equal((await store.listItems()).length, 1);
  assert.throws(() => cleanItem({ ...item, id: '../x' }));
  assert.equal(cleanItem({ ...item, type: 'web', url: 'javascript:alert(1)' }).url, undefined);
  assert.deepEqual(cleanItem({ ...item, links: [{ title: 'a', url: 'data:text/html,x' }] }).links, [{ title: 'a' }]);
});

test('folders that hold each other after moves on two devices are pulled apart', async () => {
  const { a, dir } = setup();
  use(a);
  const one = await store.createItem({ type: 'folder', title: '1' });
  const two = await store.createItem({ type: 'folder', title: '2', folder: one.id });
  await store.updateItem(one.id, { folder: two.id });
  await sync(a, dir);
  const folders = await store.listItems();
  assert.ok(folders.some((item) => item.folder === null));
});

test('a backup carries the new types, no markers, and is synced after import', async () => {
  const { a, b, dir } = setup();
  use(a);
  const chat = await store.createItem({ type: 'chat', title: 'c', messages: [{ role: 'user', content: 'q' }] });
  const doc = await store.createItem({ type: 'doc', title: 'd', description: '', sections: [{ title: 's', description: '', items: [chat.id] }] });
  const gone = await store.createItem({ type: 'note', title: 'g', body: '', links: [] });
  await store.removeItems([gone.id]);
  const backup = await store.exportBackup();
  assert.ok(!backup.includes('gone:'));
  await tick();
  await store.removeItems([doc.id]);
  await sync(a, dir);
  await tick();
  assert.equal(await store.importBackup(backup), 2); // the deleted document comes back and stays
  await sync(a, dir);
  await sync(b, dir);
  assert.equal((await store.getItem(doc.id)).sections[0].items[0], chat.id);
  assert.equal((await store.getItem(chat.id)).messages[0].content, 'q');
  assert.equal(json(dir, 'deleted.json')[doc.id], undefined);
});

test('old items count as changed when they were updated', async () => {
  const { a, dir } = setup();
  use(a);
  device.data['item:old'] = { id: 'old', type: 'web', title: 'old', folder: null, updated: 5, created: 5, archived: false };
  dir.files.set('old.json', file({ ...device.data['item:old'], title: 'newer', changed: 6 }));
  await sync(a, dir);
  assert.equal((await store.getItem('old')).title, 'newer');
});

test('a backup made before the rename is still imported', async () => {
  use(newDevice());
  const note = { id: 'old', type: 'note', title: 'old', body: '', links: [], folder: null, updated: 5, created: 5 };
  assert.equal(await store.importBackup(JSON.stringify({ app: 'livewiki-alter', version: 1, data: { 'item:old': note } })), 1);
  assert.equal(JSON.parse(await store.exportBackup()).app, 'gistlight');
});

test('a sync folder written before the rename is still read', async () => {
  const { a, dir } = setup();
  use(a);
  const note = { id: 'old', type: 'note', title: 'old', body: '', links: [], folder: null, updated: 5, created: 5 };
  dir.files.set('old.json', JSON.stringify({ app: 'livewiki-alter', item: note }));
  assert.deepEqual(await sync(a, dir), []);
  assert.equal((await store.getItem('old')).title, 'old');
});
