const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, createChrome, plain } = require('./support/load');

function setup(stored = {}) {
  const chrome = createChrome();
  for (const [key, value] of Object.entries(stored)) chrome.storage.sync.data.set(key, value);
  const { DevHelper } = load(['common/migrations.js'], { chrome });
  return { DevHelper, chrome, data: chrome.storage.sync.data };
}

test('каждая миграция идемпотентна и ничего не делает на пустых настройках', () => {
  const { DevHelper } = setup();
  for (const [version, step] of Object.entries(DevHelper.migrations.STEPS)) {
    assert.deepEqual(plain(step({})), {}, 'шаг ' + version);
  }
  const sample = { template: 't', 'mergeRequests.commentPrefixes': 'nit, blocking', 'redirects.rules': [] };
  const once = plain(DevHelper.migrations.upgrade(sample, 1));
  const twice = plain(DevHelper.migrations.upgrade(once, 1));
  assert.deepEqual(twice, once);
});

test('2: ключи без префикса переезжают в mergeRequests, строка префиксов становится списком', () => {
  const { DevHelper } = setup();
  const result = plain(DevHelper.migrations.upgrade({
    template: '{url}',
    rules: [{ project: 'g', url: 'u' }],
    'mergeRequests.template': 'старое',
    'mergeRequests.commentPrefixes': 'blocking, nit',
    unrelated: 1
  }, 1));
  assert.deepEqual(result, {
    'mergeRequests.template': '{url}',
    'mergeRequests.rules': [{ project: 'g', url: 'u' }],
    'mergeRequests.commentPrefixes': [{ name: 'blocking', color: '' }, { name: 'nit', color: '' }],
    unrelated: 1
  });
});

test('upgrade не меняет исходный объект и пропускает пройденные шаги', () => {
  const { DevHelper } = setup();
  const items = { template: 'x' };
  assert.deepEqual(plain(DevHelper.migrations.upgrade(items, DevHelper.migrations.SCHEMA)), { template: 'x' });
  DevHelper.migrations.upgrade(items, 1);
  assert.deepEqual(items, { template: 'x' });
});

test('versionOf: нет или мусор — 1', () => {
  const { DevHelper } = setup();
  assert.equal(DevHelper.migrations.versionOf(undefined), 1);
  assert.equal(DevHelper.migrations.versionOf('2'), 1);
  assert.equal(DevHelper.migrations.versionOf(0), 1);
  assert.equal(DevHelper.migrations.versionOf(3), 3);
});

test('run: пишет изменённое, удаляет старые ключи и запоминает схему', async () => {
  const { DevHelper, data } = setup({ hotkey: false, 'redirects.hotkey': true });
  const result = plain(await DevHelper.migrations.run());
  assert.deepEqual(result, { from: 1, to: DevHelper.migrations.SCHEMA, changed: ['mergeRequests.hotkey'], removed: ['hotkey'] });
  assert.equal(data.get('mergeRequests.hotkey'), false);
  assert.equal(data.has('hotkey'), false);
  assert.equal(data.get('redirects.hotkey'), true);
  assert.equal(data.get('meta.schema'), DevHelper.migrations.SCHEMA);
});

test('run: на свежей установке только запоминает схему', async () => {
  const { DevHelper, data } = setup();
  await DevHelper.migrations.run();
  assert.deepEqual([...data.keys()], ['meta.schema']);
});

test('run: схема текущая или новее — ничего не трогает', async () => {
  const { DevHelper, data } = setup({ 'meta.schema': 99, hotkey: false });
  const result = plain(await DevHelper.migrations.run());
  assert.deepEqual(result, { from: 99, to: 99, changed: [], removed: [] });
  assert.equal(data.get('hotkey'), false);
});

test('run: параллельные вызовы делят один проход', async () => {
  const { DevHelper } = setup({ hotkey: false });
  const [a, b] = await Promise.all([DevHelper.migrations.run(), DevHelper.migrations.run()]);
  assert.equal(a, b);
});
