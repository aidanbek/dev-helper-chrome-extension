(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;

  const VERSION_KEY = 'meta.schema';

  const MR_LEGACY_KEYS = ['template', 'boldTitle', 'hotkey', 'listButtons', 'openTelegram', 'telegramApp', 'defaultTopicUrl', 'rules'];

  const JIRA_FEATURES = ['jiraIssue', 'jiraRelease'];
  const JIRA_MR_FIELD = 'Merge Request';
  const JIRA_LABEL_KEYS = ['requiredLabels', 'excludedLabels', 'exemptTypes'];
  const JIRA_REQUIRED_KEY = 'jira.requiredLabels';
  const JIRA_RULES_KEY = 'jira.mrLabelRules';

  function jiraMrField(items) {
    const values = JIRA_FEATURES.map((id) => items[id + '.mrField']).filter((value) => typeof value === 'string');
    const custom = values.filter((value) => value.trim() && value.trim() !== JIRA_MR_FIELD);
    if (custom.length > 1 && custom[0].trim() !== custom[1].trim()) {
      DevHelper.log('поле MR в «Задачах Jira» и «Релизах Jira» разное — в раздел «Jira» взято', custom[0]);
    }
    return custom.length ? custom[0] : values[0];
  }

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
    },

    3(items, { file } = {}) {
      const hosts = ['jira', ...JIRA_FEATURES]
        .map((id) => items[id + '.hosts'])
        .filter(Array.isArray)
        .flat();
      if (hosts.length) items['jira.hosts'] = Array.from(new Set(hosts));

      if (!('jira.mrField' in items)) {
        const mrField = jiraMrField(items);
        if (mrField !== undefined) items['jira.mrField'] = mrField;
      }

      for (const name of JIRA_LABEL_KEYS) {
        const key = 'jiraRelease.' + name;
        if (key in items && !('jira.' + name in items)) items['jira.' + name] = items[key];
      }

      if (file) {
        for (const id of JIRA_FEATURES) ['hosts', 'mrField'].forEach((name) => delete items[id + '.' + name]);
        JIRA_LABEL_KEYS.forEach((name) => delete items['jiraRelease.' + name]);
      }
      return items;
    },

    4(items) {
      for (const id of JIRA_FEATURES) ['hosts', 'mrField'].forEach((name) => delete items[id + '.' + name]);
      JIRA_LABEL_KEYS.forEach((name) => delete items['jiraRelease.' + name]);
      return items;
    },

    5(items) {
      if (!(JIRA_REQUIRED_KEY in items)) return items;
      const rules = Array.isArray(items[JIRA_RULES_KEY]) ? items[JIRA_RULES_KEY] : [];
      const covered = new Set(rules.map((rule) => DevHelper.normalize(rule && rule.label)));
      const lost = DevHelper.splitList(items[JIRA_REQUIRED_KEY], { map: DevHelper.normalize })
        .filter((label) => !covered.has(label));
      if (lost.length) {
        DevHelper.log('обязательные метки теперь — метки проектов MR; без правила остались:', lost.join(', '));
      }
      delete items[JIRA_REQUIRED_KEY];
      return items;
    }
  };

  const SCHEMA = Math.max(1, ...Object.keys(STEPS).map(Number));

  function upgrade(items, from, context = {}) {
    let result = JSON.parse(JSON.stringify(items));
    for (let version = from + 1; version <= SCHEMA; version++) result = STEPS[version](result, context) || result;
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
