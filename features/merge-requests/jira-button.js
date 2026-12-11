(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;
  const feature = DevHelper.getFeature('mergeRequests');

  // ---------- кнопка «Открыть задачу в Jira» ----------

  const LABEL_JIRA = 'Открыть задачу в Jira';
  const HINT_JIRA_NO_KEY = 'Ключ задачи Jira (например PROJ-123) не найден ни в ветке, ни в названии MR';
  const HINT_JIRA_NO_URL = 'Jira для этого проекта не настроена — укажите URL в настройках расширения';

  // Ключ ищем сначала в исходной ветке, затем в названии MR
  function describeJira() {
    const current = MR.settings || feature.defaults;
    const key = MR.findJiraKey(MR.getSourceBranch()) || MR.findJiraKey(MR.getMrTitle());
    if (!key) return { hint: HINT_JIRA_NO_KEY };

    const base = DevHelper.rules.resolve(current.jiraRules, current.defaultJiraUrl, MR.getMrUrl());
    if (!base) return { hint: HINT_JIRA_NO_URL };

    const url = MR.jiraIssueUrl(base, key);
    return { url, hint: 'Открыть ' + key + ' в Jira' };
  }

  // Ветка дорисовывается асинхронно — перерисовываем на каждом sync.
  // Меняем только атрибуты: их MutationObserver не слушает, иначе sync зациклился бы
  function renderJiraButton(link) {
    const { url, hint } = describeJira();
    if (url) {
      if (link.getAttribute('href') !== url) link.setAttribute('href', url);
    } else if (link.hasAttribute('href')) {
      link.removeAttribute('href');
    }
    link.classList.toggle('glmrh-disabled', !url);
    link.setAttribute('aria-disabled', String(!url));
    MR.setTooltip(link, hint);
  }

  // Ссылка, а не кнопка: работают средний клик и «открыть в новой вкладке».
  // Неактивное состояние — своим классом: у .btn.disabled GitLab отключает pointer-events и тултип
  function buildJiraButton() {
    const link = document.createElement('a');
    link.id = MR.JIRA_BTN_ID;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'gl-button btn btn-md btn-default has-tooltip';
    link.setAttribute('data-placement', 'bottom');
    link.setAttribute('data-container', 'body');
    link.setAttribute('aria-label', LABEL_JIRA);

    const label = document.createElement('span');
    label.className = 'gl-button-text';
    label.textContent = LABEL_JIRA;
    link.append(MR.buildIcon(MR.ICON_EXTERNAL), label);

    renderJiraButton(link);
    return link;
  }

  Object.assign(MR, {
    buildJiraButton,
    renderJiraButton
  });
})();
