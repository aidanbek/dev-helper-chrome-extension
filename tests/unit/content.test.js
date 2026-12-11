const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, createChrome, plain } = require('./support/load');

function setup(stored = {}) {
  const chrome = createChrome();
  for (const [key, value] of Object.entries(stored)) chrome.storage.sync.data.set(key, value);
  const frames = [];
  const observers = [];
  const globals = {
    requestAnimationFrame: (callback) => frames.push(callback),
    document: { documentElement: {} },
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        observers.push(this);
      }
      observe(target, options) {
        this.options = options;
      }
    }
  };
  const { DevHelper } = load(['common/storage.js', 'common/content.js'], { chrome, globals });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    while (frames.length) frames.shift()();
  };
  return { DevHelper, chrome, frames, observers, flush };
}

const feature = { id: 'demo', defaults: { enabled: true, mode: 'a' } };

test('mountFeature: загружает настройки и рисует один раз за кадр', async () => {
  const { DevHelper, observers, flush } = setup({ 'demo.mode': 'b' });
  const calls = [];
  let renders = 0;
  const { sync } = DevHelper.mountFeature({
    feature,
    onSettings: (values, changes, initial) => calls.push({ values: plain(values), changes: plain(changes), initial }),
    render: () => renders++
  });
  sync();
  sync();
  await flush();
  assert.deepEqual(calls, [{ values: { enabled: true, mode: 'b' }, changes: { enabled: true, mode: 'b' }, initial: true }]);
  assert.equal(renders, 1);
  assert.equal(observers.length, 1);
  assert.deepEqual(plain(observers[0].options), { childList: true, subtree: true, characterData: true });
});

test('mountFeature: изменения своей фичи приходят частично, настройки — целиком', async () => {
  const { DevHelper, chrome, flush } = setup();
  const calls = [];
  let renders = 0;
  DevHelper.mountFeature({
    feature,
    onSettings: (values, changes, initial) => calls.push({ values: plain(values), changes: plain(changes), initial }),
    render: () => renders++
  });
  await flush();
  await chrome.storage.sync.set({ 'demo.mode': 'c', 'other.mode': 'x' });
  await flush();
  assert.deepEqual(calls[1], { values: { enabled: true, mode: 'c' }, changes: { mode: 'c' }, initial: false });
  assert.equal(renders, 2);
});

test('mountFeature: чужие настройки — только перечисленные в use', async () => {
  const { DevHelper, chrome, flush } = setup({ 'shared.labels': 'x' });
  const calls = [];
  DevHelper.mountFeature({
    feature,
    use: { shared: { labels: '', types: '' } },
    onUse: (id, values, changes) => calls.push({ id, values: plain(values), changes: plain(changes) }),
    render: () => {},
    observe: false
  });
  await flush();
  await chrome.storage.sync.set({ 'shared.other': 1 });
  await chrome.storage.sync.set({ 'shared.types': 'Epic' });
  await flush();
  assert.deepEqual(calls, [
    { id: 'shared', values: { labels: 'x', types: '' }, changes: { labels: 'x', types: '' } },
    { id: 'shared', values: { labels: 'x', types: 'Epic' }, changes: { types: 'Epic' } }
  ]);
});

test('scriptsFor: базовые файлы первыми, без повторов', () => {
  const { DevHelper } = load(['common/sites.js']);
  assert.deepEqual(plain(DevHelper.sites.scriptsFor({ content: { js: ['common/storage.js', 'features/x/content.js'] } })),
    ['common/core.js', 'common/text.js', 'common/storage.js', 'common/content.js', 'features/x/content.js']);
});
