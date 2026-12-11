const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./support/load');

const MR = 'https://gitlab.example.com/group/billing/api/-/merge_requests/12';
const { DevHelper } = load(['common/rules.js'], { url: MR });

test('projectPathOf: путь проекта с подгруппами', () => {
  assert.equal(DevHelper.rules.projectPathOf('/a/b/c/project/-/merge_requests/1'), 'a/b/c/project');
  assert.equal(DevHelper.rules.projectPathOf('/dashboard/merge_requests'), '');
});

test('resolve: выигрывает самое вложенное правило', () => {
  const rules = [
    { project: 'group', url: 'https://t.me/group' },
    { project: 'group/billing', url: 'https://t.me/billing' },
    { project: 'group/billing/api', url: 'https://t.me/api' }
  ];
  assert.equal(DevHelper.rules.resolve(rules, '', MR), 'https://t.me/api');
});

test('resolve: совпадение по сегментам, а не подстроке', () => {
  const rules = [{ project: 'billing', url: 'https://t.me/billing' }];
  assert.equal(DevHelper.rules.resolve(rules, 'fallback', 'https://gitlab.example.com/group/billing-legacy/-/merge_requests/1'), 'fallback');
  assert.equal(DevHelper.rules.resolve(rules, 'fallback', MR), 'https://t.me/billing');
});

test('resolve: звёздочка внутри сегмента и правило с хостом', () => {
  assert.equal(DevHelper.rules.resolve([{ project: 'group/bill*', url: 'u1' }], '', MR), 'u1');
  assert.equal(DevHelper.rules.resolve([{ project: 'https://gitlab.example.com/group', url: 'u2' }], '', MR), 'u2');
});

test('resolve: пустые правила пропускаются, иначе fallback', () => {
  assert.equal(DevHelper.rules.resolve([{ project: '', url: 'x' }, { project: 'group', url: ' ' }], ' fb ', MR), 'fb');
});
