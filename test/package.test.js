import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const manifest = JSON.parse(read('extension/manifest.json'));

test('the version is the same everywhere', () => {
  assert.equal(JSON.parse(read('package.json')).version, manifest.version);
  assert.ok(read('CHANGELOG.md').includes(`## [${manifest.version}]`));
});

test('every file named in the manifest exists', () => {
  const files = [
    ...Object.values(manifest.icons),
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    ...manifest.content_scripts.flatMap((script) => script.js),
    ...manifest.web_accessible_resources.flatMap((entry) => entry.resources),
  ];
  for (const file of files) assert.ok(existsSync(new URL('../extension/' + file.split('?')[0], import.meta.url)), file);
});

test('the service worker is a module and the quick menu script exists', () => {
  assert.equal(manifest.background.type, 'module');
  const [, file] = read('extension/lib/quick.js').match(/FILES = \['([^']+)'\]/);
  assert.ok(existsSync(new URL('../extension/' + file, import.meta.url)));
});

test('the popup over YouTube can be framed there and loads files that exist', () => {
  assert.ok(manifest.web_accessible_resources.some((entry) => entry.resources.includes('peek.html')));
  assert.ok(manifest.content_scripts.some((script) => script.js.includes('youtube-thumbs.js')));
  for (const [, file] of read('extension/peek.html').matchAll(/(?:href|src)="([^"]+)"/g))
    assert.ok(existsSync(new URL('../extension/' + file, import.meta.url)), file);
});

test('the name and description exist in both languages and fit the store', () => {
  for (const lang of ['en', 'ko']) {
    const messages = JSON.parse(read(`extension/_locales/${lang}/messages.json`));
    for (const [field, max] of [['name', 75], ['description', 132]]) {
      const text = messages[manifest[field].match(/^__MSG_(\w+)__$/)[1]].message;
      assert.ok(text && text.length <= max, `${lang} ${field}`);
    }
  }
});
