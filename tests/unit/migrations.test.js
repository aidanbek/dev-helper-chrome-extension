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

const JIRA_BEFORE = {
  'meta.schema': 2,
  'jiraIssue.hosts': ['a.example.com', 'b.example.com'],
  'jiraRelease.hosts': ['b.example.com', 'c.example.com'],
  'jiraIssue.mrField': 'Merge Request',
  'jiraRelease.mrField': 'MR link',
  'jiraRelease.requiredLabels': 'back, front',
  'jiraRelease.excludedLabels': 'docs',
  'jiraRelease.exemptTypes': 'Epic',
  'jiraIssue.tgChat': 'bot'
};

test('3: хосты Jira объединяются, поле MR — не по умолчанию, метки — из «Релизов»; старые ключи остаются', () => {
  const { DevHelper } = setup();
  const items = { ...JIRA_BEFORE };
  delete items['meta.schema'];
  const result = plain(DevHelper.migrations.STEPS[3]({ ...items }));
  assert.deepEqual(result, {
    ...items,
    'jira.hosts': ['a.example.com', 'b.example.com', 'c.example.com'],
    'jira.mrField': 'MR link',
    'jira.requiredLabels': 'back, front',
    'jira.excludedLabels': 'docs',
    'jira.exemptTypes': 'Epic'
  });
});

test('3: разные свои поля MR — побеждает «Задачи Jira»; оба по умолчанию — умолчание', () => {
  const { DevHelper } = setup();
  const step = DevHelper.migrations.STEPS[3];
  assert.equal(step({ 'jiraIssue.mrField': 'A', 'jiraRelease.mrField': 'B' })['jira.mrField'], 'A');
  assert.equal(step({ 'jiraIssue.mrField': 'Merge Request', 'jiraRelease.mrField': 'Merge Request' })['jira.mrField'], 'Merge Request');
  assert.equal('jira.mrField' in step({ 'jiraIssue.tgChat': 'x' }), false);
});

test('3: уже заданное в «Jira» не перезаписывается, хосты дополняются', () => {
  const { DevHelper } = setup();
  const result = plain(DevHelper.migrations.STEPS[3]({
    'jira.hosts': ['z.example.com'],
    'jira.requiredLabels': 'qa',
    'jiraIssue.hosts': ['a.example.com'],
    'jiraRelease.requiredLabels': 'back'
  }));
  assert.deepEqual(result['jira.hosts'], ['z.example.com', 'a.example.com']);
  assert.equal(result['jira.requiredLabels'], 'qa');
});

test('3: в файле старые ключи удаляются сразу', () => {
  const { DevHelper } = setup();
  const items = { ...JIRA_BEFORE };
  delete items['meta.schema'];
  const result = plain(DevHelper.migrations.STEPS[3](items, { file: true }));
  assert.deepEqual(Object.keys(result).filter((key) => !key.startsWith('jira.')), ['jiraIssue.tgChat']);
});

const JIRA_LEGACY_KEYS = [
  'jiraIssue.hosts',
  'jiraRelease.hosts',
  'jiraIssue.mrField',
  'jiraRelease.mrField',
  'jiraRelease.requiredLabels',
  'jiraRelease.excludedLabels',
  'jiraRelease.exemptTypes'
];

test('4: старые ключи Jira удаляются, остальное не трогается', () => {
  const { DevHelper } = setup();
  const result = plain(DevHelper.migrations.STEPS[4]({
    ...JIRA_BEFORE,
    'jira.hosts': ['a.example.com'],
    'jiraRelease.rowLabels': false
  }));
  assert.deepEqual(result, {
    'meta.schema': 2,
    'jiraIssue.tgChat': 'bot',
    'jira.hosts': ['a.example.com'],
    'jiraRelease.rowLabels': false
  });
  assert.deepEqual(plain(DevHelper.migrations.STEPS[4]({ ...result })), result);
});

test('run: со схемы 2 — шаг 3 переносит в «Jira», шаг 4 удаляет старые ключи, шаг 5 — обязательные метки', async () => {
  const { DevHelper, data } = setup({ ...JIRA_BEFORE, hotkey: false });
  const result = plain(await DevHelper.migrations.run());
  assert.equal(result.from, 2);
  assert.deepEqual(result.removed.sort(), JIRA_LEGACY_KEYS.slice().sort());
  assert.equal(data.get('hotkey'), false);
  assert.deepEqual(data.get('jira.hosts'), ['a.example.com', 'b.example.com', 'c.example.com']);
  assert.equal(data.get('jira.excludedLabels'), 'docs');
  assert.equal(data.has('jira.requiredLabels'), false);
  JIRA_LEGACY_KEYS.forEach((key) => assert.equal(data.has(key), false, key));
});

test('run: со схемы 3 — шаг 4 удаляет старые ключи, шаг 5 ничего не меняет', async () => {
  const { DevHelper, data } = setup({ ...JIRA_BEFORE, 'meta.schema': 3, 'jira.hosts': ['z.example.com'] });
  const result = plain(await DevHelper.migrations.run());
  assert.equal(result.from, 3);
  assert.deepEqual(result.changed, []);
  assert.deepEqual(result.removed.sort(), JIRA_LEGACY_KEYS.slice().sort());
  assert.deepEqual(data.get('jira.hosts'), ['z.example.com']);
  assert.equal(data.get('jiraIssue.tgChat'), 'bot');
});

const RULES = [{ project: 'g/main-backend', label: 'main-backend', area: 'backend' }, { project: 'g/web', label: 'Web', area: '' }];

test('5: обязательные метки удаляются, метки без правила — в лог', () => {
  const { DevHelper } = setup();
  const logged = [];
  DevHelper.log = (...args) => logged.push(args);
  const items = { 'jira.requiredLabels': 'main-backend, web mobile', 'jira.mrLabelRules': RULES, 'jira.excludedLabels': 'docs' };
  const result = plain(DevHelper.migrations.STEPS[5]({ ...items }));
  assert.deepEqual(result, { 'jira.mrLabelRules': RULES, 'jira.excludedLabels': 'docs' });
  assert.equal(logged.length, 1);
  assert.equal(logged[0][1], 'mobile');
  assert.deepEqual(plain(DevHelper.migrations.STEPS[5]({ ...result })), result);
  assert.equal(logged.length, 1);
});

test('5: все обязательные метки есть в правилах — без записи в лог', () => {
  const { DevHelper } = setup();
  const logged = [];
  DevHelper.log = (...args) => logged.push(args);
  const result = plain(DevHelper.migrations.STEPS[5]({ 'jira.requiredLabels': 'web', 'jira.mrLabelRules': RULES }));
  assert.deepEqual(result, { 'jira.mrLabelRules': RULES });
  assert.deepEqual(logged, []);
});

test('run: со схемы 4 — шаг 5 удаляет обязательные метки', async () => {
  const { DevHelper, data } = setup({ 'meta.schema': 4, 'jira.requiredLabels': 'web', 'jira.mrLabelRules': RULES });
  const result = plain(await DevHelper.migrations.run());
  assert.equal(result.from, 4);
  assert.deepEqual(result.removed, ['jira.requiredLabels']);
  assert.equal(data.has('jira.requiredLabels'), false);
  assert.deepEqual(data.get('jira.mrLabelRules'), RULES);
  assert.equal(data.get('meta.schema'), 5);
});
