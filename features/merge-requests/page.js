(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = (DevHelper.mergeRequests = {});
  const feature = DevHelper.getFeature('mergeRequests');

  const BTN_ID = 'glmrh-copy-btn';
  const JIRA_BTN_ID = 'glmrh-jira-btn';
  const STAGE_BTN_ID = 'glmrh-stage-btn';
  const ROW_BTN_CLASS = 'glmrh-row-btn';
  const ACTIONS_ID = 'glmrh-actions';
  const CONFLICT_ID = 'glmrh-conflict-warning';
  const REQUEST_NOTICE_ID = 'glmrh-request-notice';

  const MR_PATH_RE = /\/-\/merge_requests\/(\d+)/;
  const MR_LINK_RE = /\/-\/merge_requests\/\d+(?:[?#]|$)/;

  const TITLE_SELECTORS = [
    '[data-testid="title-content"]',
    'h1.merge-request-title-text',
    '.merge-request-details h1.title',
    '.detail-page-description h1.title',
    '.detail-page-header h1',
    'h1.title'
  ];

  function getSettings() {
    return DevHelper.storage.getFeature(feature.id, feature.defaults);
  }

  // ---------- страница MR ----------

  function isMrPage() {
    return MR_PATH_RE.test(location.pathname);
  }

  // https://gitlab.example.com/group/project/-/merge_requests/123/diffs?x=1 ->
  // https://gitlab.example.com/group/project/-/merge_requests/123
  function getMrUrl() {
    const m = location.pathname.match(MR_PATH_RE);
    if (!m) return location.href;
    const end = m.index + m[0].length;
    return location.origin + location.pathname.slice(0, end);
  }

  function cleanTitle(raw) {
    return (raw || '')
      .replace(/\s+/g, ' ')
      .replace(/\s*\(![0-9]+\)\s*$/, '')
      .trim();
  }

  // Префиксы, по которым GitLab считает MR черновиком (включая устаревшие WIP)
  const DRAFT_TITLE_RE = /^\s*(?:\[draft\]|\(draft\)|draft:|draft\s+-\s|\[wip\]|\(wip\)|wip:)/i;

  function isDraftTitle(title) {
    return DRAFT_TITLE_RE.test(title || '');
  }

  function getMrTitle() {
    for (const sel of TITLE_SELECTORS) {
      const el = document.querySelector(sel);
      const text = cleanTitle(el && el.textContent);
      if (text) return text;
    }
    // Фолбэк: "Название (!123) · Merge requests · Group / Project · GitLab"
    return cleanTitle(document.title.split(' · ')[0]);
  }

  function firstText(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const text = (el && el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return text;
    }
    return '';
  }

  function getSourceBranch() {
    return firstText([
      '[data-testid="source-branch"]',
      '.js-source-branch',
      '.mr-source-target .ref-container',
      '.ref-container'
    ]);
  }

  function getAuthor() {
    return firstText([
      '[data-testid="author-link"] .author',
      '[data-testid="author-link"]',
      '.detail-page-header .author-link .author',
      '.detail-page-header .author-link'
    ]);
  }

  // ---------- автор MR ----------

  // <a class="author-link" data-username="jdoe" href="/jdoe"> — username, а не отображаемое имя
  function usernameOf(link) {
    if (!link) return '';
    const fromData = link.getAttribute('data-username');
    if (fromData) return fromData.toLowerCase();
    const href = link.getAttribute('href') || '';
    const m = href.match(/^(?:https?:\/\/[^/]+)?\/([^/?#]+)\/?$/);
    return m ? decodeURIComponent(m[1]).toLowerCase() : '';
  }

  function getAuthorUsername() {
    return usernameOf(document.querySelector(
      '.merge-request-author-container .author-link, [data-testid="author-link"], .detail-page-header .author-link'
    ));
  }

  function getRowAuthorUsername(row) {
    if (!row) return '';
    return usernameOf(row.querySelector(
      '[data-testid="issuable-author"], .issuable-authored .author-link, .author-link'
    ));
  }

  // "@jdoe, other" -> ['jdoe', 'other']
  function parseUsernames(value) {
    return DevHelper.splitList(value, {
      separator: /[\s,;]+/,
      map: (name) => name.replace(/^@/, '').toLowerCase()
    });
  }

  // Username не указан — кнопки на всех MR. Автора не удалось определить — тоже показываем:
  // лучше лишняя кнопка, чем пропавшая из-за изменившейся разметки GitLab.
  function isOwnMr(author) {
    if (!MR.myUsernames.length || !author) return true;
    return MR.myUsernames.includes(author);
  }

  // ---------- правила по проектам ----------

  const projectPathOf = DevHelper.rules.projectPathOf;

  function resolveTopicUrl(settings, mrUrl) {
    return DevHelper.rules.resolve(settings.rules, settings.defaultTopicUrl, mrUrl);
  }

  // Ключ задачи Jira: PROJ-123. Только заглавные — как в Jira; «release-1» в ветке не примем за задачу
  const JIRA_KEY_RE = /(?<![A-Za-z0-9])([A-Z][A-Z0-9_]+-[1-9]\d*)(?!\d)/;

  function findJiraKey(text) {
    const m = (text || '').match(JIRA_KEY_RE);
    return m ? m[1] : '';
  }

  // https://jira.example.com, https://jira.example.com/browse/ -> https://jira.example.com/browse/PROJ-123
  function jiraIssueUrl(base, key) {
    return base.replace(/\/+$/, '').replace(/\/browse$/i, '') + '/browse/' + key;
  }

  // ---------- шаблон ----------

  const { escapeHtml } = DevHelper.clipboard;

  const PLACEHOLDER_RE = /\{(\w+)\}/g;

  function tidy(text) {
    return text
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function renderPlain(template, data) {
    const text = template.replace(PLACEHOLDER_RE, (match, key) =>
      Object.prototype.hasOwnProperty.call(data, key) ? data[key] : match
    );
    return tidy(text);
  }

  // Telegram (Desktop и Web) при вставке подхватывает флейвор text/html,
  // поэтому название приезжает жирным; text/plain — фолбэк для всего остального.
  function renderHtml(template, data) {
    let out = '';
    let last = 0;
    let match;
    PLACEHOLDER_RE.lastIndex = 0;

    while ((match = PLACEHOLDER_RE.exec(template))) {
      out += escapeHtml(template.slice(last, match.index));
      const key = match[1];
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        const value = escapeHtml(data[key]);
        out += key === 'title' && value ? '<b>' + value + '</b>' : value;
      } else {
        out += escapeHtml(match[0]);
      }
      last = match.index + match[0].length;
    }
    out += escapeHtml(template.slice(last));

    return out
      .replace(/[ \t]+(?=\n|$)/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .replace(/\n/g, '<br>');
  }

  // ---------- кнопки ----------

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_COPY = 'copy-to-clipboard';
  const ICON_EXTERNAL = 'external-link';
  const ICON_WARNING = 'warning-solid';
  const ICON_MERGE_REQUEST = 'merge-request';
  const ICON_DOC_CHANGES = 'doc-changes';
  const ICON_REMOVE = 'remove';
  const ICON_CHEVRON_DOWN = 'chevron-down';
  const ICON_CHEVRON_RIGHT = 'chevron-right';
  const ICON_EYE = 'eye';
  const ICON_EYE_SLASH = 'eye-slash';

  // Фолбэк, если спрайт иконок GitLab на странице не нашёлся
  const FALLBACK_ICON_PATHS = {
    [ICON_COPY]:
      'M5 2a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V2Zm2-.5h6a.5.5 0 0 1 .5.5v8' +
      'a.5.5 0 0 1-.5.5H7a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5ZM3.5 4H3a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h6' +
      'a2 2 0 0 0 2-2v-.5H9.5v.5a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V6a.5.5 0 0 1 .5-.5h.5V4Z',
    [ICON_WARNING]:
      'M7.13 1.5a1 1 0 0 1 1.74 0l6.5 11.5a1 1 0 0 1-.87 1.5h-13a1 1 0 0 1-.87-1.5l6.5-11.5Z' +
      'M7.25 5.5h1.5V10h-1.5V5.5Zm0 5.75h1.5v1.5h-1.5v-1.5Z',
    [ICON_EXTERNAL]:
      'M9 1.75A.75.75 0 0 1 9.75 1h4.5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0V3.56L8.53 8.53a.75.75 ' +
      '0 0 1-1.06-1.06l4.97-4.97H9.75A.75.75 0 0 1 9 1.75ZM3.5 3A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8' +
      'a1.5 1.5 0 0 0 1.5-1.5V10a.75.75 0 0 0-1.5 0v2.5h-8v-8H6A.75.75 0 0 0 6 3H3.5Z',
    [ICON_MERGE_REQUEST]:
      'M4 1a2 2 0 1 0 0 4a2 2 0 1 0 0-4Zm0 1a1 1 0 1 1 0 2a1 1 0 1 1 0-2ZM3.5 5.5h1v5.5h-1ZM4 11a2 2 0 1 0 0 4' +
      'a2 2 0 1 0 0-4Zm0 1a1 1 0 1 1 0 2a1 1 0 1 1 0-2ZM12 11a2 2 0 1 0 0 4a2 2 0 1 0 0-4Zm0 1a1 1 0 1 1 0 2' +
      'a1 1 0 1 1 0-2ZM11.5 5.5h1V11h-1ZM8 4.5h4.5v1H8ZM8 2.5v5L5.5 5Z',
    [ICON_REMOVE]:
      'M6 1h4a1 1 0 0 1 1 1v1h3v1.5h-1V13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4.5H2V3h3V2a1 1 0 0 1 1-1Z' +
      'M4.5 4.5V13a.5.5 0 0 0 .5.5h6a.5.5 0 0 0 .5-.5V4.5h-7ZM6 6h1.25v6H6V6ZM8.75 6H10v6H8.75V6Z',
    [ICON_CHEVRON_DOWN]: 'M3.5 5 8 9.5 12.5 5l1 1L8 11.5 2.5 6l1-1Z',
    [ICON_CHEVRON_RIGHT]: 'M5 3.5 9.5 8 5 12.5l1 1L11.5 8 6 2.5l-1 1Z',
    [ICON_EYE]:
      'M8 3c3.5 0 6 2.5 7 5-1 2.5-3.5 5-7 5S2 10.5 1 8c1-2.5 3.5-5 7-5Zm0 1.5C5.5 4.5 3.6 6.1 2.650 8 3.6 9.9 5.5 11.5 8 11.5S12.4 9.9 13.350 8C12.4 6.1 10.5 4.5 8 4.5ZM8 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
    [ICON_EYE_SLASH]:
      'M8 3c3.5 0 6 2.5 7 5-1 2.5-3.5 5-7 5S2 10.5 1 8c1-2.5 3.5-5 7-5Zm0 1.5C5.5 4.5 3.6 6.1 2.650 8 3.6 9.9 5.5 11.5 8 11.5S12.4 9.9 13.350 8C12.4 6.1 10.5 4.5 8 4.5ZM8 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z' +
      'M2.5 1.5 14.5 13.5l-1 1L1.5 2.5Z',
    // Лист с «+» и «−»
    [ICON_DOC_CHANGES]:
      'M3 1h6.5L13 4.5V15H3V1Zm1.5 1.5v11h7V5.5H8.5v-3h-4ZM7.25 5v1.5h-1.5V8h1.5v1.5h1.5V8h1.5V6.5h-1.5V5h-1.5Z' +
      'M5.75 11h4.5v1.5h-4.5V11Z'
  };

  // /assets/icons-<hash>.svg — берём у любой иконки GitLab на странице
  function iconSprite() {
    const use = document.querySelector('svg use[href*=".svg#"]');
    return use ? use.getAttribute('href').split('#')[0] : '';
  }

  function buildIcon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 's16 gl-icon gl-button-icon');
    svg.setAttribute('aria-hidden', 'true');

    const sprite = iconSprite();
    if (sprite) {
      const use = document.createElementNS(SVG_NS, 'use');
      use.setAttribute('href', sprite + '#' + name);
      svg.appendChild(use);
    } else {
      svg.setAttribute('viewBox', '0 0 16 16');
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill', 'currentColor');
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('d', FALLBACK_ICON_PATHS[name]);
      svg.appendChild(path);
    }
    return svg;
  }

  function setIcon(btn, name) {
    const use = btn.querySelector('svg use');
    if (use) use.setAttribute('href', use.getAttribute('href').split('#')[0] + '#' + name);
  }

  function flash(btn, message, isError) {
    const label = btn.querySelector('.gl-button-text');
    if (label) label.textContent = message;
    btn.setAttribute('aria-label', message);
    setIcon(btn, isError ? 'error' : 'check');

    btn.classList.toggle('glmrh-error', !!isError);
    btn.classList.toggle('glmrh-done', !isError);
    clearTimeout(btn._glmrhFlash);
    btn._glmrhFlash = setTimeout(() => {
      btn.classList.remove('glmrh-done', 'glmrh-error');
      setIcon(btn, ICON_COPY);
      MR.renderButton(btn);
    }, 1800);
  }

  Object.assign(MR, {
    ACTIONS_ID,
    BTN_ID,
    CONFLICT_ID,
    ICON_CHEVRON_DOWN,
    ICON_CHEVRON_RIGHT,
    ICON_COPY,
    ICON_DOC_CHANGES,
    ICON_EXTERNAL,
    ICON_EYE,
    ICON_EYE_SLASH,
    ICON_MERGE_REQUEST,
    ICON_REMOVE,
    ICON_WARNING,
    JIRA_BTN_ID,
    MR_LINK_RE,
    MR_PATH_RE,
    REQUEST_NOTICE_ID,
    ROW_BTN_CLASS,
    STAGE_BTN_ID,
    buildIcon,
    cleanTitle,
    findJiraKey,
    firstText,
    flash,
    getAuthor,
    getAuthorUsername,
    getMrTitle,
    getMrUrl,
    getRowAuthorUsername,
    getSettings,
    getSourceBranch,
    isDraftTitle,
    isMrPage,
    isOwnMr,
    jiraIssueUrl,
    parseUsernames,
    projectPathOf,
    renderHtml,
    renderPlain,
    resolveTopicUrl,
    setIcon
  });
})();
