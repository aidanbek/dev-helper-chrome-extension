const { test, expect } = require('./support/fixtures');

const HOST = 'jira.example.com';
const ORIGIN = 'https://' + HOST;
const ISSUE_URL = ORIGIN + '/browse/PRJ-7';
const CHAT = 'example_bot';
const GITLAB = 'https://gitlab.example.com/';
const BACK_MR = GITLAB + 'shop/main-backend/-/merge_requests/12';
const FRONT_MR = GITLAB + 'shop/web/main-site/-/merge_requests/3/diffs';
const FRONT_MR_CLEAN = GITLAB + 'shop/web/main-site/-/merge_requests/3';
const BACK_MR_2 = GITLAB + 'shop/main-backend/-/merge_requests/14';

const HEADING = 'data-component-selector="jira-issue-field-heading-field-heading-title"';
const BLOCK = '.dhj-block';
const TG = BLOCK + ' .dhj-btn[data-kind="telegram"]';
const STAGE = BLOCK + ' .dhj-btn[data-kind="stage"]';
const PIPELINE = BLOCK + ' .dhj-btn[data-kind="pipeline"]';
const NOTE = BLOCK + ' .dhj-note';

function issuePage(status, mrs) {
  const links = mrs.map((url) => `<a href="${url}">${url}</a>`).join(' ');
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>PRJ-7 - Jira</title></head>
<body>
  <div style="display: flex; gap: 8px">
    <div data-testid="ref-spotlight-target-status-spotlight">
      <button data-testid="issue-field-status.ui.status-view.status-button.status-button">
        <span data-testid="issue-field-status.ui.status-view.status-button.status-button--text">${status}</span>
      </button>
    </div>
    <button>Agents</button>
  </div>
  <div>
    <div><h3 ${HEADING}>Merge Request</h3><div>${links}</div></div>
    <div><h3 ${HEADING}>Labels</h3><div><a href="#">back</a></div></div>
  </div>
</body>
</html>`;
}

async function openIssue(context, page, ext, { settings = {}, status = 'Тестирование', mrs = [BACK_MR, FRONT_MR] } = {}) {
  await ext.enableOn('jiraIssue', HOST, { tgChat: CHAT, ...settings });
  await context.route(ORIGIN + '/**', (route) => route.fulfill({ contentType: 'text/html', body: issuePage(status, mrs) }));
  await page.goto(ISSUE_URL);
}

function chatLinks(text) {
  const encoded = encodeURIComponent(text);
  return { web: 'https://t.me/' + CHAT + '?text=' + encoded, app: 'tg://resolve?domain=' + CHAT + '&text=' + encoded };
}

test.describe('кнопка Telegram', () => {
  test('по умолчанию — «Забронировать stage» первой в блоке с /stage_take по проектам MR', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, { mrs: [BACK_MR, FRONT_MR, BACK_MR_2] });

    const button = page.locator(TG);
    const expected = chatLinks('/stage_take main-backend main-site');
    await expect(button).toHaveText('Забронировать stage');
    await expect(page.locator(BLOCK + ' .dhj-btn').first()).toHaveAttribute('data-kind', 'telegram');
    await expect(button).toHaveAttribute('href', expected.web);
    await expect(button).toHaveAttribute('data-app', expected.app);
  });

  test('название и шаблон из настроек, все подстановки', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, {
      settings: { tgLabel: 'Позвать QA', tgTemplate: '{key}: {projects} | {paths} | {mrs}' },
      mrs: [BACK_MR, FRONT_MR]
    });

    const button = page.locator(TG);
    const text = 'PRJ-7: main-backend main-site | shop/main-backend shop/web/main-site | ' + BACK_MR + ' ' + FRONT_MR_CLEAN;
    await expect(button).toHaveText('Позвать QA');
    await expect(button).toHaveAttribute('href', chatLinks(text).web);
  });

  test('клик открывает приложение, а не вкладку t.me', async ({ context, page, ext }) => {
    await openIssue(context, page, ext);
    const pages = context.pages().length;

    await page.locator(TG).click();

    expect(page.url()).toBe(ISSUE_URL);
    expect(context.pages()).toHaveLength(pages);
  });

  test('чат задан через @ или ссылку t.me, неверное имя — кнопки нет', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, { settings: { tgChat: 'не чат' }, mrs: [BACK_MR] });
    await expect(page.locator(STAGE)).toBeVisible();
    await expect(page.locator(TG)).toHaveCount(0);

    await ext.setStorage({ 'jiraIssue.tgChat': '@' + CHAT });
    await expect(page.locator(TG)).toHaveAttribute('href', /^https:\/\/t\.me\/example_bot\?text=/);

    await ext.setStorage({ 'jiraIssue.tgChat': 'https://t.me/' + CHAT });
    await expect(page.locator(TG)).toHaveAttribute('href', /^https:\/\/t\.me\/example_bot\?text=/);
  });

  test('без чата, без шаблона или выключена — кнопки нет', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, { settings: { tgChat: '' }, mrs: [BACK_MR] });
    await expect(page.locator(STAGE)).toBeVisible();
    await expect(page.locator(TG)).toHaveCount(0);

    await ext.setStorage({ 'jiraIssue.tgChat': CHAT, 'jiraIssue.tgTemplate': '' });
    await expect(page.locator(STAGE)).toBeVisible();
    await expect(page.locator(TG)).toHaveCount(0);

    await ext.setStorage({ 'jiraIssue.tgTemplate': '/stage_take {projects}', 'jiraIssue.tgButton': false });
    await expect(page.locator(STAGE)).toBeVisible();
    await expect(page.locator(TG)).toHaveCount(0);
  });

  test('в другом статусе кнопки нет, с пустым статусом — есть', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, { status: 'В работе', settings: { pipelineLabels: 'back' } });
    await expect(page.locator(PIPELINE)).toBeVisible();
    await expect(page.locator(TG)).toHaveCount(0);

    await ext.setStorage({ 'jiraIssue.tgStatus': '' });
    await expect(page.locator(TG)).toBeVisible();
    await expect(page.locator(BLOCK + ' .dhj-btn').first()).toHaveAttribute('data-kind', 'telegram');
  });

  test('без MR в поле и подстановкой про MR неактивна, причина рядом', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, { mrs: [] });

    await expect(page.locator(TG)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator(TG)).not.toHaveAttribute('href');
    await expect(page.locator(NOTE)).toHaveText('В поле «Merge Request» нет ссылки на MR');
  });

  test('без MR в поле, но шаблон без подстановок про MR — активна', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, { settings: { tgTemplate: 'Посмотри {key}' }, mrs: [] });

    await expect(page.locator(TG)).toHaveAttribute('aria-disabled', 'false');
    await expect(page.locator(TG)).toHaveAttribute('href', chatLinks('Посмотри PRJ-7').web);
  });

  test('одна в блоке с несколькими MR — перечисляет их без ошибки', async ({ context, page, ext }) => {
    await openIssue(context, page, ext, { settings: { stageButton: false } });

    await expect(page.locator(NOTE)).toHaveText('MR shop/main-backend!12, shop/web/main-site!3');
    await expect(page.locator(NOTE)).not.toHaveClass(/dhj-error/);
    await expect(page.locator(TG)).toHaveAttribute('aria-disabled', 'false');
  });
});
