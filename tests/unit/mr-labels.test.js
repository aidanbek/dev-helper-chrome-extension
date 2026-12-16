const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./support/load');

const { DevHelper } = load(['common/mr-links.js', 'common/mr-labels.js']);
const { parseRules, projectLabels, ruleFor, check } = DevHelper.mrLabels;

const GITLAB = 'https://gitlab.example.com/';
const BACK = GITLAB + 'shop/backend/-/merge_requests/12';
const BACK_2 = GITLAB + 'shop/backend/-/merge_requests/14/diffs';
const WEB = GITLAB + 'shop/web/site/-/merge_requests/3';
const PAY = GITLAB + 'shared/integration/payment/-/merge_requests/5';
const OTHER = GITLAB + 'shop/tools/-/merge_requests/1';

const RULES = parseRules([
  { project: 'shop/backend', label: 'backend-app', area: 'backend' },
  { project: 'shop/web', label: 'web', area: 'frontend' },
  { project: 'shop/web/site', label: 'site', area: 'frontend' },
  { project: 'shared/services/payment', label: 'payment', area: 'backend' },
  { project: 'shared/integration/payment', label: 'payment', area: 'backend' }
]);

test('parseRules: без регистра и слешей, пустые правила пропускаются', () => {
  assert.deepEqual(plain(parseRules([
    { project: ' /Shop/Backend/ ', label: ' Backend-App ', area: 'Backend' },
    { project: 'https://gitlab.example.com/shop/web', label: 'web' },
    { project: 'shop/x', label: '' },
    { project: '', label: 'y' },
    null
  ])), [
    { project: 'shop/backend', label: 'backend-app', area: 'backend' },
    { project: 'shop/web', label: 'web', area: '' }
  ]);
  assert.deepEqual(plain(parseRules(undefined)), []);
});

test('projectLabels: метки проектов без повторов и без областей', () => {
  assert.deepEqual(plain(projectLabels(RULES)), ['backend-app', 'web', 'site', 'payment']);
  assert.deepEqual(plain(projectLabels([])), []);
});

test('ruleFor: по сегментам с начала пути, выигрывает самое длинное правило', () => {
  assert.equal(ruleFor(RULES, 'shop/web/site').label, 'site');
  assert.equal(ruleFor(RULES, 'shop/web/admin').label, 'web');
  assert.equal(ruleFor(RULES, 'shop/backend/api').label, 'backend-app');
  assert.equal(ruleFor(RULES, 'shop/backend-legacy'), null);
  assert.equal(ruleFor(RULES, 'group/shop/backend'), null);
  assert.equal(ruleFor(RULES, ''), null);
});

test('check: всё на месте — несоответствия нет', () => {
  const result = plain(check({ urls: [BACK, BACK_2], labels: ['Backend-App', 'backend', 'urgent'], rules: RULES }));
  assert.deepEqual(result, { missing: [], mrProjects: [], labelProjects: [], extra: [], mismatch: false });
});

test('check: недостающие метки проекта и области со списком MR', () => {
  const result = plain(check({ urls: [BACK, BACK_2], labels: ['urgent'], rules: RULES }));
  assert.deepEqual(result.missing, [
    { label: 'backend-app', refs: ['shop/backend!12', 'shop/backend!14'] },
    { label: 'backend', refs: ['shop/backend!12', 'shop/backend!14'] }
  ]);
  assert.equal(result.mismatch, true);
});

test('check: несколько проектов у MR одной меткой — один проект', () => {
  const pay = check({ urls: [PAY], labels: ['payment', 'backend'], rules: RULES });
  assert.equal(pay.mismatch, false);

  const mixed = plain(check({ urls: [BACK, WEB], labels: ['backend-app', 'backend', 'site', 'frontend'], rules: RULES }));
  assert.deepEqual(mixed.mrProjects, ['backend-app', 'site']);
  assert.deepEqual(mixed.labelProjects, ['backend-app', 'site']);
  assert.deepEqual(mixed.missing, []);
  assert.equal(mixed.mismatch, true);
});

test('check: лишняя метка проекта — подсказка, а не несоответствие', () => {
  const result = plain(check({ urls: [BACK], labels: ['backend-app', 'backend', 'web'], rules: RULES }));
  assert.deepEqual(result.extra, ['web']);
  assert.deepEqual(result.labelProjects, ['backend-app', 'web']);
  assert.equal(result.mismatch, true);

  const onlyExtra = plain(check({ urls: [PAY], labels: ['payment', 'backend'], rules: RULES }));
  assert.deepEqual(onlyExtra.extra, []);
});

test('check: MR из проекта без правила не проверяется и отключает подсказку о лишних метках', () => {
  const unknown = plain(check({ urls: [OTHER], labels: ['web'], rules: RULES }));
  assert.deepEqual(unknown, { missing: [], mrProjects: [], labelProjects: [], extra: [], mismatch: false });

  const partly = plain(check({ urls: [OTHER, BACK], labels: ['backend-app', 'backend'], rules: RULES }));
  assert.equal(partly.mismatch, false);
});

test('check: без MR подсказок о лишних метках нет, без правил — ничего', () => {
  assert.deepEqual(plain(check({ urls: [], labels: ['web'], rules: RULES })).extra, []);
  assert.equal(check({ urls: [BACK], labels: [], rules: [] }).mismatch, false);
});

test('check: правило без области требует только метку проекта', () => {
  const rules = parseRules([{ project: 'shop/backend', label: 'backend-app' }]);
  assert.equal(check({ urls: [BACK], labels: ['backend-app'], rules }).mismatch, false);
});
