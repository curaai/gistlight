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
