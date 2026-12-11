// Миграции настроек: старые ключи в chrome.storage.sync приводятся к текущей схеме до того, как их читают.
const { test, expect } = require('./support/fixtures');

test('настройки старой схемы переезжают при открытии настроек', async ({ optionsPage, ext }) => {
  await ext.worker.evaluate(() => chrome.storage.sync.remove('meta.schema'));
  await ext.setStorage({
    template: '{title} — {url}',
    hotkey: false,
    'mergeRequests.commentPrefixes': 'blocking, nit'
  });

  await optionsPage.reload();
  const schema = await ext.worker.evaluate(() => globalThis.DevHelper.migrations.SCHEMA);
  await expect.poll(() => ext.getStorage(['meta.schema'])).toEqual({ 'meta.schema': schema });
  expect(await ext.getStorage(['template', 'hotkey', 'mergeRequests.template', 'mergeRequests.hotkey', 'mergeRequests.commentPrefixes']))
    .toEqual({
      'mergeRequests.template': '{title} — {url}',
      'mergeRequests.hotkey': false,
      'mergeRequests.commentPrefixes': [{ name: 'blocking', color: '' }, { name: 'nit', color: '' }]
    });

  await optionsPage.goto(optionsPage.url().split('#')[0] + '#merge-requests');
  const section = optionsPage.locator('section.panel#merge-requests');
  await expect(section.locator('[data-field="template"]')).toHaveValue('{title} — {url}');
  await expect(section.locator('[data-prefixes] .prefix-name')).toHaveCount(2);
});

test('background приводит настройки к текущей схеме', async ({ ext }) => {
  await ext.worker.evaluate(() => chrome.storage.sync.remove('meta.schema'));
  await ext.setStorage({ rules: [{ project: 'g', url: 'https://t.me/c/1/2' }] });
  await ext.worker.evaluate(() => globalThis.DevHelper.migrations.ensure());
  expect(await ext.getStorage(['rules', 'mergeRequests.rules'])).toEqual({
    'mergeRequests.rules': [{ project: 'g', url: 'https://t.me/c/1/2' }]
  });
});
