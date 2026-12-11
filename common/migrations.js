(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;

  const VERSION_KEY = 'meta.schema';

  const MR_LEGACY_KEYS = ['template', 'boldTitle', 'hotkey', 'listButtons', 'openTelegram', 'telegramApp', 'defaultTopicUrl', 'rules'];

  const STEPS = {
    2(items) {
      for (const name of MR_LEGACY_KEYS) {
        if (!(name in items)) continue;
        items['mergeRequests.' + name] = items[name];
        delete items[name];
      }
      const prefixes = items['mergeRequests.commentPrefixes'];
      if (typeof prefixes === 'string') {
        items['mergeRequests.commentPrefixes'] = DevHelper.splitList(prefixes).map((name) => ({ name, color: '' }));
      }
      return items;
    }
  };

  const SCHEMA = Math.max(1, ...Object.keys(STEPS).map(Number));

  function upgrade(items, from) {
    let result = JSON.parse(JSON.stringify(items));
    for (let version = from + 1; version <= SCHEMA; version++) result = STEPS[version](result) || result;
    return result;
  }

  function versionOf(value) {
    return Number.isInteger(value) && value > 0 ? value : 1;
  }

  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  async function migrate() {
    const stored = await chrome.storage.sync.get(null);
    const from = versionOf(stored[VERSION_KEY]);
    if (from >= SCHEMA) return { from, to: from, changed: [], removed: [] };

    const items = { ...stored };
    delete items[VERSION_KEY];
    const next = upgrade(items, from);

    const changed = Object.keys(next).filter((key) => !same(next[key], items[key]));
    const removed = Object.keys(items).filter((key) => !(key in next));
    const values = { [VERSION_KEY]: SCHEMA };
    changed.forEach((key) => { values[key] = next[key]; });
    await chrome.storage.sync.set(values);
    if (removed.length) await chrome.storage.sync.remove(removed);
    DevHelper.log('настройки обновлены до схемы', SCHEMA, 'с', from + ':', [...changed, ...removed].join(', ') || 'без изменений');
    return { from, to: SCHEMA, changed, removed };
  }

  let running = null;

  function run() {
    if (!running) running = migrate().finally(() => { running = null; });
    return running;
  }

  function ensure() {
    return run().catch((e) => {
      DevHelper.log('не удалось обновить настройки:', e && e.message);
    });
  }

  DevHelper.migrations = { SCHEMA, VERSION_KEY, STEPS, upgrade, versionOf, run, ensure };
})();
