const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, createChrome, plain } = require('./support/load');

const FILES = [
  'common/storage.js',
  'common/sites.js',
  'common/migrations.js',
  'common/backup.js',
  'features/merge-requests/feature.js',
  'features/jira/feature.js',
  'features/jira-issue/feature.js',
  'features/jira-release/feature.js',
  'features/redirects/feature.js',
  'features/cookies/feature.js'
];

function setup(stored = {}, options = {}) {
  const chrome = createChrome(options);
  for (const [key, value] of Object.entries(stored)) chrome.storage.sync.data.set(key, value);
  return { ...load(FILES, { chrome }), chrome };
}

function file(features, extra = {}) {
  return { app: 'dev-helper', format: 1, kind: 'full', features, ...extra };
}

test('parse: чужой, кривой и слишком новый файл', () => {
  const { DevHelper } = setup();
  assert.throws(() => DevHelper.backup.parse('{'), /Это не JSON/);
  assert.throws(() => DevHelper.backup.parse('{"app":"other"}'), /не настройки Dev Helper/);
  assert.throws(() => DevHelper.backup.parse('{"app":"dev-helper"}'), /нет версии формата/);
  assert.throws(() => DevHelper.backup.parse('{"app":"dev-helper","format":99,"features":{}}'), /более новой версии/);
  assert.throws(() => DevHelper.backup.parse('{"app":"dev-helper","format":1,"features":[]}'), /нет настроек фич/);
});

test('build: все фичи, team — без личных настроек', async () => {
  const { DevHelper } = setup({ 'mergeRequests.myUsername': 'jdoe', 'redirects.hotkey': false });
  const full = plain(await DevHelper.backup.build('full'));
  assert.equal(full.app, 'dev-helper');
  assert.deepEqual(Object.keys(full.features).sort(), ['cookies', 'jira', 'jiraIssue', 'jiraRelease', 'mergeRequests', 'redirects']);
  assert.equal('hosts' in full.features.jiraIssue.settings, false);
  assert.equal(full.features.mergeRequests.settings.myUsername, 'jdoe');
  assert.equal(full.features.redirects.settings.hotkey, false);
  assert.equal(full.features.redirects.version, 1);
  assert.equal(full.schema, DevHelper.migrations.SCHEMA);

  const team = plain(await DevHelper.backup.build('team'));
  assert.equal('myUsername' in team.features.mergeRequests.settings, false);
});

test('plan: неизвестные фичи и настройки, не тот тип, нормализация хостов', async () => {
  const { DevHelper } = setup();
  const planned = await DevHelper.backup.plan(file({
    nope: { version: 1, settings: {} },
    mergeRequests: {
      version: 1,
      settings: {
        hosts: ['https://GitLab.example.com:8443/g', 'gitlab.example.com', '!!'],
        minApprovals: '2',
        whatever: true,
        template: '{url}'
      }
    }
  }));
  assert.deepEqual(plain(planned.unknown), ['nope']);
  const [item] = planned.features;
  assert.deepEqual(plain(item.values), { hosts: ['gitlab.example.com'], template: '{url}' });
  assert.deepEqual(plain(item.skipped).map((s) => s.name).sort(), ['minApprovals', 'whatever']);
});

test('plan: неизменённые значения не попадают, списки можно дополнить', async () => {
  const { DevHelper } = setup({ 'redirects.rules': [{ title: 'a' }] });
  const data = file({ redirects: { version: 1, settings: { rules: [{ title: 'a' }, { title: 'b' }], hotkey: true } } });

  const replaced = await DevHelper.backup.plan(data);
  assert.deepEqual(plain(replaced.features[0].values), { rules: [{ title: 'a' }, { title: 'b' }] });

  const merged = await DevHelper.backup.plan(file({ redirects: { version: 1, settings: { rules: [{ title: 'b' }] } } }), { mergeLists: true });
  assert.deepEqual(plain(merged.features[0].values), { rules: [{ title: 'a' }, { title: 'b' }] });
});

test('apply и missingHosts: пишется только выбранное', async () => {
  const { DevHelper, chrome } = setup({}, { grantedHosts: ['a.example.com'] });
  const planned = await DevHelper.backup.plan(file({
    jira: { version: 1, settings: { hosts: ['a.example.com', 'b.example.com'] } },
    redirects: { version: 1, settings: { hotkey: false } }
  }));
  assert.deepEqual(plain(await DevHelper.backup.missingHosts(planned, ['jira'])), ['b.example.com']);
  await DevHelper.backup.apply(planned, ['jira']);
  assert.deepEqual(chrome.storage.sync.data.get('jira.hosts'), ['a.example.com', 'b.example.com']);
  assert.equal(chrome.storage.sync.data.has('redirects.hotkey'), false);
});

test('plan: настройка больше лимита sync пропускается', async () => {
  const { DevHelper } = setup();
  const rules = Array.from({ length: 200 }, (_, i) => ({ title: 'rule ' + i, page: 'example.com/' + i, target: 'https://example.com/' + i }));
  const planned = await DevHelper.backup.plan(file({ redirects: { version: 1, settings: { rules } } }));
  assert.equal(planned.features[0].skipped[0].name, 'rules');
  assert.match(planned.features[0].skipped[0].reason, /лимита/);
});

test('plan: файл старой схемы проходит те же миграции, что и storage', async () => {
  const { DevHelper } = setup();
  const planned = await DevHelper.backup.plan(file({
    mergeRequests: { version: 1, settings: { commentPrefixes: 'blocking nit' } },
    redirects: { version: 1, settings: 'мусор' }
  }));
  const [mr, redirects] = planned.features;
  assert.deepEqual(plain(mr.values), { commentPrefixes: [{ name: 'blocking', color: '' }, { name: 'nit', color: '' }] });
  assert.deepEqual(plain(redirects.notes), ['нет настроек — фича пропущена']);
});

test('plan: файл текущей схемы не мигрирует, новее — с заметкой', async () => {
  const { DevHelper } = setup();
  const schema = DevHelper.migrations.SCHEMA;
  const current = await DevHelper.backup.plan(file({ mergeRequests: { version: 1, settings: { commentPrefixes: 'nit' } } }, { schema }));
  assert.equal(current.features[0].skipped[0].name, 'commentPrefixes');

  const newer = await DevHelper.backup.plan(file({ redirects: { version: 1, settings: { hotkey: false } } }, { schema: schema + 1 }));
  assert.deepEqual(plain(newer.features[0].values), { hotkey: false });
  assert.match(newer.features[0].notes[0], /более новой версии/);
});

test('plan: файл до группы «Jira» — сайты и общие настройки переезжают в неё без лишних пропусков', async () => {
  const { DevHelper } = setup();
  const planned = await DevHelper.backup.plan(file({
    jiraIssue: { version: 1, settings: { hosts: ['a.example.com'], mrField: 'MR link', tgChat: 'bot' } },
    jiraRelease: { version: 1, settings: { hosts: ['b.example.com'], excludedLabels: 'docs', rowLabels: false } }
  }, { schema: 2 }));
  const byId = Object.fromEntries(planned.features.map((item) => [item.feature.id, item]));
  assert.deepEqual(plain(byId.jira.values), { hosts: ['a.example.com', 'b.example.com'], mrField: 'MR link', excludedLabels: 'docs' });
  assert.deepEqual(plain(byId.jiraIssue.values), { tgChat: 'bot' });
  assert.deepEqual(plain(byId.jiraRelease.values), { rowLabels: false });
  assert.deepEqual(plain(byId.jiraIssue.skipped), []);
  assert.deepEqual(plain(byId.jiraRelease.skipped), []);
});

test('plan: обязательные метки из старого файла не импортируются', async () => {
  const { DevHelper } = setup();
  const planned = await DevHelper.backup.plan(file({
    jira: { version: 1, settings: { requiredLabels: 'back', excludedLabels: 'docs' } }
  }, { schema: 4 }));
  assert.deepEqual(plain(planned.features[0].values), { excludedLabels: 'docs' });
  assert.deepEqual(plain(planned.features[0].skipped), []);
});
