// Страница настроек: сохранение, сайты фич, правила «Переходов».
const { test, expect } = require('./support/fixtures');

function panel(page, slug) {
  return page.locator('section.panel#' + slug);
}

async function openSection(page, slug) {
  await page.goto(page.url().split('#')[0] + '#' + slug);
  await expect(panel(page, slug)).toBeVisible();
  return panel(page, slug);
}

test.describe('сохранение', () => {
  test('переключатель «Включено» и поля пишутся в storage и читаются после перезагрузки', async ({ optionsPage, ext }) => {
    const section = await openSection(optionsPage, 'redirects');
    await section.locator('.switch').click();
    await section.getByLabel('Пункты в контекстном меню').uncheck();
    await optionsPage.locator('#save').click();
    await expect(optionsPage.locator('#status')).toHaveText('Сохранено');

    expect(await ext.getStorage(['redirects.enabled', 'redirects.contextMenu', 'redirects.hotkey'])).toEqual({
      'redirects.enabled': false,
      'redirects.contextMenu': false,
      'redirects.hotkey': true
    });

    await optionsPage.reload();
    const reloaded = panel(optionsPage, 'redirects');
    await expect(reloaded).toHaveClass(/is-disabled/);
    await expect(reloaded.locator('.switch input')).not.toBeChecked();
    await expect(reloaded.getByLabel('Пункты в контекстном меню')).not.toBeChecked();
  });

  test('показывает сохранённые ранее настройки', async ({ optionsPage, ext }) => {
    await ext.setStorage({ 'mergeRequests.protectedBranches': 'main, hotfix/*', 'mergeRequests.minApprovals': 3 });
    await optionsPage.reload();
    const section = panel(optionsPage, 'merge-requests');
    await expect(section.locator('[data-field="protectedBranches"]')).toHaveValue('main, hotfix/*');
    await expect(section.locator('[data-field="minApprovals"]')).toHaveValue('3');
  });
});

test('настройки размера MR сохраняются в storage', async ({ optionsPage, ext }) => {
  const section = await openSection(optionsPage, 'merge-requests');
  await section.getByLabel('Размер MR под строкой «requested to merge … into …»').uncheck();
  await section.getByLabel('Пороги меток S / M / L / XL').fill('50, 200, 800');
  await section.getByLabel('Не учитывать в размере').fill('composer.lock\n*.min.js');
  await section.getByLabel('Метки массовой правки').fill('bulk-change');
  await optionsPage.locator('#save').click();
  await expect(optionsPage.locator('#status')).toHaveText('Сохранено');

  expect(await ext.getStorage([
    'mergeRequests.sizeBlock',
    'mergeRequests.sizeThresholds',
    'mergeRequests.sizeIgnore',
    'mergeRequests.sizeBulkLabels'
  ])).toEqual({
    'mergeRequests.sizeBlock': false,
    'mergeRequests.sizeThresholds': '50, 200, 800',
    'mergeRequests.sizeIgnore': 'composer.lock\n*.min.js',
    'mergeRequests.sizeBulkLabels': 'bulk-change'
  });
});

test.describe('сайты фичи', () => {
  test('адрес приводится к хосту, сохраняется сразу и регистрирует content script', async ({ optionsPage, ext }) => {
    const section = await openSection(optionsPage, 'merge-requests');
    const sites = section.locator('fieldset.sites');
    await sites.getByLabel('Адреса GitLab').fill('https://GitLab.example.com:8443/group/project');
    await sites.getByRole('button', { name: 'Добавить' }).click();

    await expect(optionsPage.locator('#status')).toHaveText('Сайт добавлен');
    await expect(sites.locator('.site-host')).toHaveText(['gitlab.example.com']);
    await expect(sites.locator('.site-warning')).toHaveCount(0);
    expect(await ext.getStorage(['mergeRequests.hosts'])).toEqual({ 'mergeRequests.hosts': ['gitlab.example.com'] });

    await expect.poll(async () => (await ext.registeredScripts()).map((s) => s.id)).toContain('feature-mergeRequests');
  });

  test('мусор вместо адреса не добавляется', async ({ optionsPage, ext }) => {
    const section = await openSection(optionsPage, 'jira');
    const sites = section.locator('fieldset.sites');
    await sites.getByLabel('Адреса Jira').fill('не сайт');
    await sites.getByLabel('Адреса Jira').press('Enter');

    await expect(optionsPage.locator('#status')).toHaveText('Не похоже на адрес сайта: не сайт');
    await expect(optionsPage.locator('#status')).toHaveClass(/error/);
    await expect(sites.locator('.site')).toHaveCount(0);
    expect(await ext.getStorage(['jira.hosts'])).toEqual({});
  });

  test('удаление сайта снимает content script', async ({ optionsPage, ext }) => {
    await ext.enableOn('jiraIssue', 'jira.example.com');
    await optionsPage.reload();
    const section = await openSection(optionsPage, 'jira');
    const sites = section.locator('fieldset.sites');
    await expect(sites.locator('.site-host')).toHaveText(['jira.example.com']);

    await sites.getByTitle('Убрать сайт и отозвать доступ').click();
    await expect(optionsPage.locator('#status')).toHaveText('Сайт убран');
    await expect(sites.locator('.sites-empty')).toBeVisible();
    await expect.poll(async () => (await ext.registeredScripts()).map((s) => s.id)).not.toContain('feature-jiraIssue');
  });
});

test.describe('правила «Переходов»', () => {
  const RULE = {
    title: 'Открыть в админке',
    page: '{env}.example.com/product/*-{id:num}',
    target: 'https://{env}-admin.example.com/products/{id}'
  };

  async function fillRule(row, rule) {
    await row.locator('.title').fill(rule.title);
    await row.locator('.project').fill(rule.page);
    await row.locator('.url').fill(rule.target);
  }

  test('проверка адреса показывает ссылку по правилу, правило сохраняется', async ({ optionsPage, ext }) => {
    const section = await openSection(optionsPage, 'redirects');
    await fillRule(section.locator('[data-rules="redirects"] .row').first(), RULE);

    const check = section.getByLabel('Адрес страницы');
    const result = section.locator('[data-check-result]');
    await check.fill('https://stage.example.com/product/brake-pad-c7011lr-512644?utm=x');
    await expect(result).toHaveText('Открыть в админке → https://stage-admin.example.com/products/512644');

    await check.fill('https://stage.example.com/catalog');
    await expect(result).toHaveText('Ни одно правило не подошло.');
    await expect(result).toHaveClass(/error/);

    await optionsPage.locator('#save').click();
    await expect(optionsPage.locator('#status')).toHaveText('Сохранено');
    expect(await ext.getStorage(['redirects.rules'])).toEqual({ 'redirects.rules': [RULE] });
  });

  test('кривой шаблон и ссылка с неизвестной переменной подсвечиваются', async ({ optionsPage }) => {
    const section = await openSection(optionsPage, 'redirects');
    const row = section.locator('[data-rules="redirects"] .row').first();

    await row.locator('.project').fill('example.com/product/{id');
    await expect(row.locator('.project')).toHaveClass(/invalid/);

    await row.locator('.project').fill('example.com/product/{id:num}');
    await row.locator('.url').fill('https://admin.example.com/products/{slug}');
    await expect(row.locator('.project')).not.toHaveClass(/invalid/);
    await expect(row.locator('.url')).toHaveClass(/invalid/);
  });

  test('правила добавляются и удаляются, пустые не сохраняются', async ({ optionsPage, ext }) => {
    const section = await openSection(optionsPage, 'redirects');
    const rows = section.locator('[data-rules="redirects"] .row');
    await fillRule(rows.first(), RULE);
    await section.getByRole('button', { name: '+ Добавить правило' }).click();
    await section.getByRole('button', { name: '+ Добавить правило' }).click();
    await expect(rows).toHaveCount(3);
    await fillRule(rows.nth(1), { title: 'Второе', page: 'example.com/a/{x}', target: 'https://example.com/b/{x}' });
    await rows.nth(1).getByTitle('Удалить правило').click();
    await expect(rows).toHaveCount(2);

    await optionsPage.locator('#save').click();
    await expect(optionsPage.locator('#status')).toHaveText('Сохранено');
    expect(await ext.getStorage(['redirects.rules'])).toEqual({ 'redirects.rules': [RULE] });
  });
});

test.describe('правила по проектам и префиксы Merge requests', () => {
  test('показывает сохранённые, добавляет, удаляет и сохраняет без пустых', async ({ optionsPage, ext }) => {
    await ext.setStorage({
      'mergeRequests.rules': [{ project: 'group/api', url: 'https://t.me/c/1/2' }],
      'mergeRequests.stageRules': [{ project: 'group', url: 'stage-2' }],
      'mergeRequests.commentPrefixes': [{ name: 'blocking', color: '#dd2b0e' }, { name: 'nit', color: '' }]
    });
    await optionsPage.reload();
    const section = await openSection(optionsPage, 'merge-requests');

    const topics = section.locator('[data-rules="topics"] .row');
    await expect(topics).toHaveCount(1);
    await expect(topics.first().locator('.project')).toHaveValue('group/api');
    await expect(topics.first().locator('.url')).toHaveValue('https://t.me/c/1/2');
    await expect(section.locator('[data-rules="jira"] .row')).toHaveCount(1);
    await expect(section.locator('[data-rules="jira"] .row .project')).toHaveValue('');
    await expect(section.locator('[data-rules="stage"] .row .url')).toHaveAttribute('type', 'text');

    await section.locator('[data-add-rule="topics"]').click();
    await topics.nth(1).locator('.project').fill(' group/web ');
    await topics.nth(1).locator('.url').fill('https://t.me/c/1/3');
    await section.locator('[data-add-rule="topics"]').click();
    await expect(topics).toHaveCount(3);
    await section.locator('[data-rules="jira"] .row .project').fill('group');
    await section.locator('[data-rules="stage"] .row').getByTitle('Удалить правило').click();
    await expect(section.locator('[data-rules="stage"] .row')).toHaveCount(0);

    const prefixes = section.locator('[data-prefixes] .prefix-row');
    await expect(prefixes).toHaveCount(2);
    await expect(prefixes.first().locator('.prefix-preview')).toHaveText('blocking');
    await expect(prefixes.first().locator('.prefix-colored')).toBeChecked();
    await expect(prefixes.nth(1).locator('.prefix-color')).toBeDisabled();
    await prefixes.nth(1).locator('.prefix-name').fill('nit:');
    await expect(prefixes.nth(1).locator('.prefix-preview')).toHaveText('nit');
    await section.locator('[data-add-prefix]').click();
    await prefixes.nth(2).locator('.prefix-name').fill('question');
    await prefixes.nth(2).locator('.prefix-colored').check();
    await expect(prefixes.nth(2).locator('.prefix-color')).toBeEnabled();
    await prefixes.first().getByTitle('Удалить префикс').click();

    await optionsPage.locator('#save').click();
    await expect(optionsPage.locator('#status')).toHaveText('Сохранено');
    expect(await ext.getStorage(['mergeRequests.rules', 'mergeRequests.jiraRules', 'mergeRequests.stageRules', 'mergeRequests.commentPrefixes']))
      .toEqual({
        'mergeRequests.rules': [
          { project: 'group/api', url: 'https://t.me/c/1/2' },
          { project: 'group/web', url: 'https://t.me/c/1/3' }
        ],
        'mergeRequests.jiraRules': [],
        'mergeRequests.stageRules': [],
        'mergeRequests.commentPrefixes': [{ name: 'nit', color: '' }, { name: 'question', color: '#1f75cb' }]
      });
  });
});

test.describe('раздел «Jira»', () => {
  test('без переключателя, с сайтами и общими настройками; у фич Jira блока «Сайты» нет', async ({ optionsPage, ext }) => {
    const section = await openSection(optionsPage, 'jira');
    await expect(section.locator('.switch')).toHaveCount(0);
    await expect(optionsPage.locator('#nav .nav-item[href="#jira"] .nav-dot')).toHaveCount(0);
    await expect(section.locator('fieldset.sites')).toHaveCount(1);
    await expect((await openSection(optionsPage, 'jira-issue')).locator('fieldset.sites')).toHaveCount(0);
    await expect((await openSection(optionsPage, 'jira-release')).locator('fieldset.sites')).toHaveCount(0);

    await openSection(optionsPage, 'jira');
    await section.getByLabel('Поле со ссылкой на MR').fill('MR link');
    await optionsPage.locator('#save').click();
    await expect(optionsPage.locator('#status')).toHaveText('Сохранено');
    expect(await ext.getStorage(['jira.mrField', 'jira.enabled', 'jiraIssue.mrField', 'jiraRelease.mrField']))
      .toEqual({ 'jira.mrField': 'MR link' });
  });

  test('правила меток проектов MR: показывает сохранённые, добавляет, удаляет, пустые не сохраняет', async ({ optionsPage, ext }) => {
    await ext.setStorage({
      'jira.mrLabelRules': [
        { project: 'shop/backend', label: 'back', area: 'backend' },
        { project: 'shop/old', label: 'old', area: '' }
      ]
    });
    await optionsPage.reload();
    const section = await openSection(optionsPage, 'jira');
    const rows = section.locator('[data-mr-label-rules] .row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first().locator('.project')).toHaveValue('shop/backend');
    await expect(rows.first().locator('.mr-label')).toHaveValue('back');
    await expect(rows.first().locator('.mr-area')).toHaveValue('backend');

    await rows.nth(1).locator('.remove').click();
    await section.locator('[data-add-mr-label-rule]').click();
    await rows.nth(1).locator('.project').fill('shop/web');
    await rows.nth(1).locator('.mr-label').fill('front');
    await section.locator('[data-add-mr-label-rule]').click();
    await rows.nth(2).locator('.project').fill('shop/no-label');
    await optionsPage.locator('#save').click();
    await expect(optionsPage.locator('#status')).toHaveText('Сохранено');

    expect(await ext.getStorage(['jira.mrLabelRules'])).toEqual({
      'jira.mrLabelRules': [
        { project: 'shop/backend', label: 'back', area: 'backend' },
        { project: 'shop/web', label: 'front', area: '' }
      ]
    });
  });

  test('сайт из раздела «Jira» регистрирует скрипты обеих фич', async ({ ext }) => {
    await ext.setStorage({ 'jira.hosts': ['jira.example.com'] });
    await expect.poll(async () => (await ext.registeredScripts()).map((s) => s.id).sort())
      .toEqual(expect.arrayContaining(['feature-jiraIssue', 'feature-jiraRelease']));
  });
});
