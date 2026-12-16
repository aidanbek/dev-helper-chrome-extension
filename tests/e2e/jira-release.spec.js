// Фича «Релизы Jira» на фейковой Jira: чек-лист задач и метки не для релиза в строках списка релиза.
const { test, expect } = require('./support/fixtures');
const { HOST, ISSUES, fakeJira } = require('./support/jira');

const BAR = '.dhr-labels';
const CHECK = '.dhr-row-check';
const STATUS = BAR + ' .dhl-status';

function row(page, key) {
  return page.locator('.row', { has: page.locator('a[href="/browse/' + key + '"]') });
}

async function openRelease(context, page, ext, settings = {}, issues = ISSUES) {
  await ext.enableOn('jiraRelease', HOST, settings);
  const url = await fakeJira(context, issues);
  await page.goto(url);
  await expect(page.locator(BAR)).toBeVisible();
  return url;
}

test.describe('чек-лист задач', () => {
  test('чекбокс — первым в каждой строке списка', async ({ context, page, ext }) => {
    await openRelease(context, page, ext);

    await expect(page.locator(CHECK)).toHaveCount(ISSUES.length);
    for (const issue of ISSUES) {
      const first = row(page, issue.key).locator(':scope > :first-child');
      await expect(first).toHaveClass('dhr-row-check');
      await expect(first).not.toBeChecked();
    }
  });

  test('клик отмечает задачу и считается в панели, задачу не открывает', async ({ context, page, ext }) => {
    await openRelease(context, page, ext);

    const box = row(page, 'PRJ-2').locator(CHECK);
    await box.click();

    await expect(box).toBeChecked();
    await expect(row(page, 'PRJ-2')).toHaveAttribute('data-dhr-ticked', '');
    await expect(row(page, 'PRJ-1')).not.toHaveAttribute('data-dhr-ticked');
    await expect(page.locator(STATUS)).toContainText('отмечено 1 из 3');
    expect(await page.evaluate(() => document.body.dataset.opened)).toBeUndefined();

    await box.click();
    await expect(box).not.toBeChecked();
    await expect(row(page, 'PRJ-2')).not.toHaveAttribute('data-dhr-ticked');
    await expect(page.locator(STATUS)).not.toContainText('отмечено');
  });

  test('перезагрузка страницы сбрасывает отметки', async ({ context, page, ext }) => {
    await openRelease(context, page, ext);
    await row(page, 'PRJ-1').locator(CHECK).click();
    await row(page, 'PRJ-3').locator(CHECK).click();
    await expect(page.locator(STATUS)).toContainText('отмечено 2 из 3');

    await page.reload();
    await expect(page.locator(CHECK)).toHaveCount(ISSUES.length);
    for (const box of await page.locator(CHECK).all()) await expect(box).not.toBeChecked();
    await expect(page.locator('[data-dhr-ticked]')).toHaveCount(0);
    await expect(page.locator(STATUS)).not.toContainText('отмечено');
  });

  test('отметка скрытой фильтром задачи сохраняется', async ({ context, page, ext }) => {
    await openRelease(context, page, ext);
    await row(page, 'PRJ-2').locator(CHECK).click();

    const chip = page.locator(BAR + ' .dhl-chips [data-label="back"]');
    await chip.click();
    await expect(row(page, 'PRJ-2')).toBeHidden();
    await expect(page.locator(STATUS)).toContainText('отмечено 1 из 3');

    await chip.click();
    await expect(row(page, 'PRJ-2').locator(CHECK)).toBeChecked();
  });

  test('выключение в настройках убирает чекбоксы без перезагрузки', async ({ context, page, ext }) => {
    await openRelease(context, page, ext);
    await row(page, 'PRJ-1').locator(CHECK).click();

    await ext.setStorage({ 'jiraRelease.rowChecklist': false });
    await expect(page.locator(CHECK)).toHaveCount(0);
    await expect(page.locator('[data-dhr-ticked]')).toHaveCount(0);
    await expect(page.locator(STATUS)).not.toContainText('отмечено');

    await ext.setStorage({ 'jiraRelease.rowChecklist': true });
    await expect(page.locator(CHECK)).toHaveCount(ISSUES.length);
  });

  test('выключено в настройках — чекбоксов нет', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, { rowChecklist: false });
    await expect(page.locator('.dhr-row-labels').first()).toBeVisible();
    await expect(page.locator(CHECK)).toHaveCount(0);
  });
});

test.describe('метки в строке при наведении', () => {
  const SHORT = 'Fix utils';

  for (const [name, hover] of [
    ['скрытый текст кнопки «•••»', { text: 'More actions for PRJ-1 work item', srOnly: true }],
    ['видимый текст кнопки', { text: 'Open PRJ-1 in a new browser tab' }]
  ]) {
    test(name + ' длиннее названия — метки остаются после названия', async ({ context, page, ext }) => {
      const issues = [
        { key: 'PRJ-1', summary: SHORT, status: 'Done', labels: ['back', 'front'], hover },
        { key: 'PRJ-2', summary: 'Update price import', status: 'Done', labels: ['back'] }
      ];
      await openRelease(context, page, ext, {}, issues);

      const labels = row(page, 'PRJ-1').locator('.dhr-row-labels');
      const before = labels.locator('xpath=preceding-sibling::*[1]');
      await expect(before).toHaveText(SHORT);

      await row(page, 'PRJ-1').hover();
      await expect(row(page, 'PRJ-1').locator('.row-hover')).toBeVisible();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await expect(before).toHaveText(SHORT);
      await expect(row(page, 'PRJ-1').locator('.row-hover + .dhr-row-labels')).toHaveCount(0);
    });
  }
});

const REQUIRED_RULES = [
  { project: 'shop/back', label: 'back', area: '' },
  { project: 'shop/front', label: 'front', area: '' }
];

test.describe('метки не для релиза', () => {
  const RELEASE_ISSUES = [
    { key: 'PRJ-1', summary: 'Fix login form', status: 'Done', labels: ['back'] },
    { key: 'PRJ-2', summary: 'Add checkout autotests', status: 'Done', labels: ['autotest'] },
    { key: 'PRJ-3', summary: 'Update cart docs', status: 'Done', labels: ['front', 'docs'] },
    { key: 'PRJ-4', summary: 'Update price import', status: 'Done', labels: [] }
  ];
  const SETTINGS = { mrLabelRules: REQUIRED_RULES, excludedLabels: 'autotest, docs' };
  const BADGE = '.dhr-row-release';
  const ALERT = '.dhr-release-alert';
  const NO_RELEASE_CHIP = BAR + ' .dhl-chips [data-label=" no-release"]';
  const NO_REQUIRED_CHIP = BAR + ' .dhl-chips [data-label=" no-required"]';

  test('отметка в строке: «не для релиза» и «проверьте метки» при конфликте', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, SETTINGS, RELEASE_ISSUES);

    await expect(row(page, 'PRJ-2').locator(BADGE)).toHaveText('не для релиза');
    await expect(row(page, 'PRJ-2').locator(BADGE)).toHaveAttribute('data-state', 'exclude');
    await expect(row(page, 'PRJ-3').locator(BADGE)).toHaveText('проверьте метки');
    await expect(row(page, 'PRJ-3').locator(BADGE)).toHaveAttribute('data-state', 'conflict');
    await expect(row(page, 'PRJ-1').locator(BADGE)).toHaveCount(0);
    await expect(row(page, 'PRJ-4').locator(BADGE)).toHaveCount(0);
    await expect(row(page, 'PRJ-2').locator('.dhl-label.dhl-not-release')).toHaveText('autotest');
  });

  test('предупреждение над списком считает задачи и показывает их по клику', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, SETTINGS, RELEASE_ISSUES);

    const alert = page.locator(ALERT);
    await expect(alert).toContainText('1 задача не для релиза');
    await expect(alert).toContainText('1 задача с обязательной меткой и меткой не для релиза');

    await alert.click();
    await expect(page.locator(NO_RELEASE_CHIP)).toHaveClass(/dhl-selected/);
    await expect(row(page, 'PRJ-2')).toBeVisible();
    await expect(row(page, 'PRJ-3')).toBeVisible();
    await expect(row(page, 'PRJ-1')).toBeHidden();
    await expect(row(page, 'PRJ-4')).toBeHidden();
    expect(await page.evaluate(() => document.body.dataset.opened)).toBeUndefined();
  });

  test('чип «не для релиза» и «без обязательных меток» без нерелизных задач', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, SETTINGS, RELEASE_ISSUES);

    await expect(page.locator(NO_RELEASE_CHIP)).toHaveText('не для релиза · 2');
    await expect(page.locator(NO_REQUIRED_CHIP)).toHaveText('без обязательных меток · 1');

    await page.locator(NO_REQUIRED_CHIP).click();
    await expect(row(page, 'PRJ-4')).toBeVisible();
    await expect(row(page, 'PRJ-2')).toBeHidden();
    await page.locator(NO_REQUIRED_CHIP).click();

    await page.locator(NO_RELEASE_CHIP).click();
    await expect(page.locator(BAR + ' [data-action="copy"]')).toHaveText('Скопировать задачи (2)');
    await expect.poll(async () => decodeURIComponent(await page.locator(BAR + ' a.dhr-action').getAttribute('href')))
      .toContain('labels in ("autotest", "docs")');
  });

  test('без настройки отметок нет, включение — без перезагрузки', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, { mrLabelRules: REQUIRED_RULES }, RELEASE_ISSUES);

    await expect(page.locator(NO_REQUIRED_CHIP)).toHaveText('без обязательных меток · 2');
    await expect(page.locator(BADGE)).toHaveCount(0);
    await expect(page.locator(ALERT)).toHaveCount(0);
    await expect(page.locator(NO_RELEASE_CHIP)).toHaveCount(0);

    await ext.setStorage({ 'jira.excludedLabels': 'autotest' });
    await expect(row(page, 'PRJ-2').locator(BADGE)).toHaveText('не для релиза');
    await expect(page.locator(ALERT)).toContainText('1 задача не для релиза');
    await expect(page.locator(BADGE)).toHaveCount(1);
  });
});

test.describe('типы задач без обязательных меток', () => {
  const TYPED_ISSUES = [
    { key: 'PRJ-1', summary: 'Checkout redesign', status: 'Done', labels: [], type: 'Epic' },
    { key: 'PRJ-2', summary: 'Fix total rounding', status: 'Done', labels: [], type: 'Sub-task' },
    { key: 'PRJ-3', summary: 'Update price import', status: 'Done', labels: [], type: 'Task' },
    { key: 'PRJ-4', summary: 'Cart docs', status: 'Done', labels: ['back', 'docs'], type: 'Sub-task' }
  ];
  const SETTINGS = { mrLabelRules: REQUIRED_RULES, excludedLabels: 'docs', exemptTypes: 'epic, Sub-task' };
  const NO_REQUIRED_CHIP = BAR + ' .dhl-chips [data-label=" no-required"]';
  const BADGE = '.dhr-row-release';

  test('эпики и подзадачи не попадают в «без обязательных меток»', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, SETTINGS, TYPED_ISSUES);

    await expect(page.locator(NO_REQUIRED_CHIP)).toHaveText('без обязательных меток · 1');
    await page.locator(NO_REQUIRED_CHIP).click();
    await expect(row(page, 'PRJ-3')).toBeVisible();
    await expect(row(page, 'PRJ-1')).toBeHidden();
    await expect(row(page, 'PRJ-2')).toBeHidden();
    await expect.poll(async () => decodeURIComponent(await page.locator(BAR + ' a.dhr-action').getAttribute('href')))
      .toContain('issuetype not in ("Epic", "Sub-task")');
  });

  test('метка не для релиза у подзадачи — «не для релиза», а не «проверьте метки»', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, SETTINGS, TYPED_ISSUES);

    await expect(row(page, 'PRJ-4').locator(BADGE)).toHaveText('не для релиза');
    await expect(row(page, 'PRJ-4').locator('.dhl-label.dhl-required')).toHaveText('back');
  });

  test('без настройки типов — как раньше, включение без перезагрузки', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, { mrLabelRules: REQUIRED_RULES }, TYPED_ISSUES);

    await expect(page.locator(NO_REQUIRED_CHIP)).toHaveText('без обязательных меток · 3');

    await ext.setStorage({ 'jira.exemptTypes': 'Epic' });
    await expect(page.locator(NO_REQUIRED_CHIP)).toHaveText('без обязательных меток · 2');
  });
});

test.describe('метки проектов MR', () => {
  const GITLAB = 'https://gitlab.example.com/';
  const RULES = [
    { project: 'shop/backend', label: 'back', area: 'backend' },
    { project: 'shop/web', label: 'front', area: 'frontend' }
  ];
  const MISMATCH = BAR + ' .dhl-chips [data-label=" mr-mismatch"]';
  const issues = [
    { key: 'PRJ-1', summary: 'Fix login form', status: 'Done', labels: ['back', 'backend'], mrs: [GITLAB + 'shop/backend/-/merge_requests/1'] },
    { key: 'PRJ-2', summary: 'Add cart badge', status: 'In Progress', labels: ['front'], mrs: [GITLAB + 'shop/web/-/merge_requests/2'] },
    { key: 'PRJ-3', summary: 'Update price import', status: 'Done', labels: ['front', 'backend'], mrs: [GITLAB + 'shop/backend/-/merge_requests/3'] },
    { key: 'PRJ-4', summary: 'Epic', status: 'Done', labels: [], type: 'Epic', mrs: [GITLAB + 'shop/backend/-/merge_requests/4'] }
  ];

  function marks(page, key) {
    return row(page, key).locator('.dhr-label-missing');
  }

  test('недостающие метки в строке, лишняя — пунктиром, чип считает задачи', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, { mrLabelRules: RULES, exemptTypes: 'Epic' }, issues);

    await expect(marks(page, 'PRJ-1')).toHaveCount(0);
    await expect(marks(page, 'PRJ-2')).toHaveText(['+frontend']);
    await expect(marks(page, 'PRJ-2')).toHaveAttribute('title', 'Нет метки «frontend» для MR shop/web!2');
    await expect(marks(page, 'PRJ-3')).toHaveText(['+back']);
    await expect(row(page, 'PRJ-3').locator('.dhr-label-extra')).toHaveText('front');
    await expect(marks(page, 'PRJ-4')).toHaveCount(0);
    await expect(page.locator(MISMATCH)).toHaveText('несоответствие меток · 2');
  });

  test('чип «несоответствие меток» оставляет только такие задачи, в поиске — по ключам', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, { mrLabelRules: RULES, exemptTypes: 'Epic' }, issues);

    await page.locator(MISMATCH).click();
    await expect(row(page, 'PRJ-1')).toBeHidden();
    await expect(row(page, 'PRJ-4')).toBeHidden();
    await expect(row(page, 'PRJ-2')).toBeVisible();
    await expect(row(page, 'PRJ-3')).toBeVisible();
    const href = await page.locator(BAR + ' a.dhr-action').getAttribute('href');
    expect(decodeURIComponent(href)).toContain('key in (PRJ-2, PRJ-3)');
  });

  test('без кнопок MR проверка работает, выключение и пустые правила убирают её', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, { mrLabelRules: RULES, rowMrLinks: false }, issues);
    await expect(page.locator('.dhr-row-mr')).toHaveCount(0);
    await expect(marks(page, 'PRJ-2')).toHaveText(['+frontend']);

    await ext.setStorage({ 'jiraRelease.rowMrLabelsCheck': false });
    await expect(page.locator('.dhr-label-missing')).toHaveCount(0);
    await expect(page.locator(MISMATCH)).toHaveCount(0);

    await ext.setStorage({ 'jiraRelease.rowMrLabelsCheck': true });
    await expect(marks(page, 'PRJ-2')).toHaveText(['+frontend']);

    await ext.setStorage({ 'jira.mrLabelRules': [] });
    await expect(page.locator('.dhr-label-missing')).toHaveCount(0);
    await expect(page.locator(MISMATCH)).toHaveCount(0);
  });

  test('без правил чипа нет', async ({ context, page, ext }) => {
    await openRelease(context, page, ext, {}, issues);
    await expect(page.locator(BAR + ' .dhl-chips [data-label="back"]')).toBeVisible();
    await expect(page.locator(MISMATCH)).toHaveCount(0);
  });
});
