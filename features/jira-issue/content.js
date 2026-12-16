// Фича «Задачи Jira»: под рядом кнопок со статусом задачи — предупреждение о метках и блок кнопок
// Telegram, «Залить на stage» и «Pipeline ветки».
(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const feature = DevHelper.getFeature('jiraIssue');
  const log = DevHelper.log;

  const BLOCK_CLASS = 'dhj-block';
  const BTN_CLASS = 'dhj-btn';
  const NOTE_CLASS = 'dhj-note';
  const WARNING_CLASS = 'dhj-labels-warning';
  const WARNING_LINE_CLASS = 'dhj-labels-warning-line';
  const OWN_SELECTOR = '.' + BLOCK_CLASS + ', .' + WARNING_CLASS;
  // Вариант в списке меток — атрибут, а не класс: React перезаписывает className, чужие атрибуты не трогает
  const REQUIRED_OPTION_ATTR = 'data-dhj-required-option';
  const WARNING_TEXT = '⚠ Нет обязательной метки';
  const EXCLUDE_TEXT = '⛔ Не для релиза: метка ';
  const CONFLICT_TEXT = '⚠ Проверьте метки: есть и обязательная метка, и метка не для релиза';
  // Обязательные метки и поле MR — общие с фичей «Релизы Jira», задаются в разделе «Jira»
  const jira = DevHelper.getFeature('jira');
  const { isRequired, hasRequired, parseRequired, parseTypes, isExemptType } = DevHelper.labelFilter;
  const EMPTY_VALUES = ['none', 'нет', 'отсутствует'];
  const VERSION_LINK = 'a[href*="/versions/"], a[href*="fixVersion"]';

  // Кнопки блока в порядке показа. telegram открывает чат Telegram с текстом по шаблону из настроек;
  // stage и pipeline открывают MR из поля задачи с меткой, дальше — фича «Merge requests»
  const BUTTONS = [
    {
      kind: 'telegram'
    },
    {
      kind: 'stage',
      label: 'Залить на stage',
      hash: DevHelper.STAGE_HASH,
      hint: 'Открыть MR в GitLab: если он апрувнут, без конфликтов и не Draft — откроется форма MR на stage'
    },
    {
      kind: 'pipeline',
      label: 'Pipeline ветки',
      hash: DevHelper.PIPELINE_HASH,
      hint: 'Открыть последний pipeline исходной ветки MR в GitLab — запустить preview-окружение'
    }
  ];

  // Разметка Jira Cloud: кнопка статуса и заголовки полей в правой колонке задачи
  const STATUS_ANCHOR = '[data-testid="ref-spotlight-target-status-spotlight"]';
  const STATUS_BUTTON = '[data-testid="issue-field-status.ui.status-view.status-button.status-button"]';
  const STATUS_TEXT = '[data-testid="issue-field-status.ui.status-view.status-button.status-button--text"]';
  const FIELD_HEADING = '[data-component-selector="jira-issue-field-heading-field-heading-title"]';
  // Ключ задачи: последняя крошка над названием; фолбэк — адрес /browse/KEY или ?selectedIssue=KEY
  const CURRENT_ISSUE = '[data-testid="issue.views.issue-base.foundation.breadcrumbs.current-issue.item"]';
  const KEY_RE = /\/browse\/([A-Z][A-Z0-9_]*-\d+)(?:[/?#]|$)/i;
  const SELECTED_RE = /^([A-Z][A-Z0-9_]*-\d+)$/i;

  const normalize = DevHelper.normalize;

  // «готово к тесту»; фолбэк — aria-label «готово к тесту - Change status»
  function statusOf(anchor) {
    const text = anchor.querySelector(STATUS_TEXT);
    if (text) return normalize(text.textContent);
    const button = anchor.querySelector(STATUS_BUTTON);
    return normalize(button && (button.getAttribute('aria-label') || '').split(' - ')[0]);
  }

  // Строка поля со значением: поднимаемся от заголовка, пока в предке нет заголовков других полей
  function fieldContainer(heading) {
    let el = heading;
    while (el.parentElement && el.parentElement.querySelectorAll(FIELD_HEADING).length === 1) el = el.parentElement;
    return el;
  }

  // Поле ищем в той же задаче, что и статус: ближайший предок статуса, где есть заголовок с таким названием.
  // Выше предка с другим статусом не поднимаемся — там уже другая задача (например, страница под модальным окном)
  function findField(anchor, name) {
    for (let el = anchor.parentElement; el; el = el.parentElement) {
      if (el.querySelectorAll(STATUS_ANCHOR).length > 1) break;
      const heading = Array.from(el.querySelectorAll(FIELD_HEADING)).find((h) => normalize(h.textContent) === name);
      if (heading) return fieldContainer(heading);
    }
    return null;
  }

  // Ключ задачи в верхнем регистре или null, если не нашли.
  // Крошку ищем, как и поле, в той же задаче: страница под модальным окном — другая задача
  function issueKeyOf(anchor) {
    for (let el = anchor.parentElement; el; el = el.parentElement) {
      if (el.querySelectorAll(STATUS_ANCHOR).length > 1) break;
      const link = el.querySelector(CURRENT_ISSUE + ' a[href], a' + CURRENT_ISSUE + '[href]');
      const m = link && (link.getAttribute('href') || '').match(KEY_RE);
      if (m) return m[1].toUpperCase();
    }
    const selected = new URLSearchParams(location.search).get('selectedIssue') || '';
    const m = selected.match(SELECTED_RE) || location.pathname.match(KEY_RE);
    return m ? m[1].toUpperCase() : null;
  }

  function projectOf(anchor) {
    const key = issueKeyOf(anchor);
    return key ? key.slice(0, key.lastIndexOf('-')) : null;
  }

  const typeByKey = new Map();
  const typeRequests = new Set();

  async function loadType(key) {
    typeRequests.add(key);
    try {
      const issue = await DevHelper.jiraApi.getJson('/rest/api/3/issue/' + encodeURIComponent(key) + '?fields=issuetype');
      const type = issue && issue.fields && issue.fields.issuetype;
      typeByKey.set(key, (type && type.name) || null);
    } catch (e) {
      typeByKey.set(key, null);
      log('не удалось загрузить тип задачи:', e && e.message);
    }
    typeRequests.delete(key);
    sync();
  }

  function exemptState(anchor) {
    const types = parseTypes(exemptValue);
    if (!types.length) return false;
    const key = issueKeyOf(anchor);
    if (!key) return false;
    if (!typeByKey.has(key)) {
      if (!typeRequests.has(key)) loadType(key);
      return 'loading';
    }
    return isExemptType(typeByKey.get(key), types);
  }

  // Ссылки на MR из поля: и из <a href>, и из текста (поле может быть текстовым).
  function mrUrlsIn(field) {
    const urls = new Set();
    field.querySelectorAll('a[href]').forEach((a) => DevHelper.mrLinks.find(a.href).forEach((url) => urls.add(url)));
    DevHelper.mrLinks.find(field.textContent).forEach((url) => urls.add(url));
    return Array.from(urls);
  }

  // Выпадающий список редактора меток («Recent labels» и подсказки) рендерится внутри поля — это не метки задачи
  const LABELS_MENU = '[role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [id*="listbox"]';
  const LABEL_OPTION = '[role="option"], [role="menuitem"]';

  // Метки задачи: тексты листовых элементов поля без заголовка (чипы меток — ссылки с текстом метки).
  // null — поля нет на странице, метки неизвестны
  function valuesIn(field) {
    return Array.from(field.querySelectorAll('*'))
      .filter((el) => !el.children.length && !el.closest(FIELD_HEADING) && !el.closest(LABELS_MENU))
      .map((el) => normalize(el.textContent))
      .filter(Boolean);
  }

  function labelsOf(anchor, fieldName) {
    const field = findField(anchor, normalize(fieldName));
    return field ? valuesIn(field) : null;
  }

  function hasFixVersion(anchor) {
    const current = settings || feature.defaults;
    const field = findField(anchor, normalize(current.fixVersionsField || feature.defaults.fixVersionsField));
    if (!field) return false;
    if (field.querySelector(VERSION_LINK)) return true;
    return valuesIn(field).some((value) => !EMPTY_VALUES.includes(value));
  }

  const CHAT_RE = /^[a-z][a-z0-9_]{3,}$/i;
  const MR_PLACEHOLDERS = ['{projects}', '{paths}', '{mrs}'];

  function telegramChat() {
    const value = ((settings || feature.defaults).tgChat || '').trim()
      .replace(/^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\//i, '')
      .replace(/^@/, '')
      .replace(/[/?#].*$/, '');
    return CHAT_RE.test(value) ? value : '';
  }

  function telegramTemplate() {
    return ((settings || feature.defaults).tgTemplate || '').trim();
  }

  function telegramLabel() {
    return ((settings || feature.defaults).tgLabel || '').trim() || feature.defaults.tgLabel;
  }

  function telegramWanted(anchor) {
    const current = settings || feature.defaults;
    if (!current.tgButton || !telegramChat() || !telegramTemplate()) return false;
    const status = normalize(current.tgStatus || '');
    return !status || statusOf(anchor) === status;
  }

  // Какие кнопки нужны в задаче: telegram и stage — по статусу, pipeline — по меткам
  function kindsFor(anchor) {
    const current = settings || feature.defaults;
    const kinds = [];
    if (telegramWanted(anchor)) kinds.push('telegram');
    if (current.stageButton && statusOf(anchor) === normalize(current.stageStatus || feature.defaults.stageStatus)) {
      kinds.push('stage');
    }
    const wanted = current.pipelineButton ? parseRequired(current.pipelineLabels) : [];
    if (wanted.length) {
      const labels = labelsOf(anchor, current.labelsField || feature.defaults.labelsField);
      if (labels && labels.some((label) => wanted.includes(label))) kinds.push('pipeline');
    }
    return kinds;
  }

  // Обязательные метки из настроек; предупреждение выключено или задача не из заданных проектов — как будто их нет.
  // Проект задачи не узнали, а проекты заданы — тоже не показываем: лучше промолчать, чем предупредить не там
  function projectApplies(anchor) {
    const projects = parseRequired((settings || feature.defaults).labelsProjects).map((key) => key.toUpperCase());
    return !projects.length || projects.includes(projectOf(anchor));
  }

  function warningApplies(anchor) {
    return !!(settings || feature.defaults).labelsWarning && projectApplies(anchor);
  }

  function requiredLabels() {
    return DevHelper.mrLabels.projectLabels(DevHelper.mrLabels.parseRules(mrRulesValue));
  }

  function activeRequired(anchor) {
    return warningApplies(anchor) && !exemptState(anchor) ? requiredLabels() : [];
  }

  // Поля нет на странице (свёрнуто в «More fields») — метки неизвестны, зря не предупреждаем
  function warningOf(anchor) {
    if (!warningApplies(anchor)) return null;
    const exempt = exemptState(anchor);
    if (exempt === 'loading') return null;
    const required = exempt ? [] : requiredLabels();
    const excluded = parseRequired(excludedValue);
    if (!required.length && !excluded.length) return null;
    const labels = labelsOf(anchor, (settings || feature.defaults).labelsField || feature.defaults.labelsField);
    if (!labels) return null;
    const notRelease = labels.filter((label) => isRequired(label, excluded));
    if (notRelease.length) {
      if (!hasFixVersion(anchor)) return null;
      if (hasRequired(labels, required)) {
        return { kind: 'conflict', text: CONFLICT_TEXT + ' (' + notRelease.join(', ') + ')' };
      }
      return { kind: 'exclude', text: EXCLUDE_TEXT + notRelease.join(', ') + ' — уберите задачу из релиза (Fix versions)' };
    }
    if (required.length && !hasRequired(labels, required)) return { kind: 'missing', text: WARNING_TEXT };
    return null;
  }

  function quoted(labels) {
    return labels.map((label) => '«' + label + '»').join(', ');
  }

  function mrLabelLines(anchor) {
    const current = settings || feature.defaults;
    if (!current.mrLabelsWarning || !projectApplies(anchor)) return [];
    const rules = DevHelper.mrLabels.parseRules(mrRulesValue);
    if (!rules.length || exemptState(anchor)) return [];
    const labels = labelsOf(anchor, current.labelsField || feature.defaults.labelsField);
    const field = findField(anchor, normalize(mrFieldValue || jira.defaults.mrField));
    if (!labels || !field) return [];
    const result = DevHelper.mrLabels.check({ urls: mrUrlsIn(field), labels, rules });
    const lines = result.missing.map(({ label, refs }) => ({
      kind: 'missing',
      text: '⚠ Нет метки «' + label + '» для MR ' + refs.join(', ')
    }));
    if (result.mrProjects.length) {
      lines.push({ kind: 'missing', text: '⚠ MR из нескольких проектов: ' + quoted(result.mrProjects) });
    }
    if (result.labelProjects.length) {
      lines.push({ kind: 'missing', text: '⚠ Несколько меток проектов: ' + quoted(result.labelProjects) });
    }
    result.extra.forEach((label) => {
      lines.push({ kind: 'hint', text: 'Метка «' + label + '»: в задаче нет MR из этого проекта' });
    });
    return lines;
  }

  function warningLines(anchor) {
    const spec = warningOf(anchor);
    return (spec ? [spec] : []).concat(mrLabelLines(anchor));
  }

  function warningKind(lines) {
    if (lines.some((line) => line.kind === 'exclude')) return 'exclude';
    return lines.every((line) => line.kind === 'hint') ? 'hint' : 'warning';
  }

  // Выделяем обязательные метки в выпадающем списке редактора поля. Пишем только при изменении
  function markRequiredOptions(anchor) {
    const name = (settings || feature.defaults).labelsField || feature.defaults.labelsField;
    const field = findField(anchor, normalize(name));
    if (!field) return;
    const required = activeRequired(anchor);
    field.querySelectorAll(LABEL_OPTION).forEach((option) => {
      const wanted = isRequired(option.textContent, required);
      if (option.hasAttribute(REQUIRED_OPTION_ATTR) !== wanted) option.toggleAttribute(REQUIRED_OPTION_ATTR, wanted);
    });
  }

  function unique(values) {
    return Array.from(new Set(values.filter(Boolean)));
  }

  // url — MR, который можно открывать; note — строка рядом с кнопками: какой MR или что мешает
  function describe(anchor, kinds) {
    const fieldName = mrFieldValue || jira.defaults.mrField;
    const field = findField(anchor, normalize(fieldName));
    const key = issueKeyOf(anchor);
    if (!field) return { note: 'В задаче нет поля «' + fieldName + '»', key, urls: [] };

    const urls = mrUrlsIn(field);
    if (!urls.length) return { note: 'В поле «' + fieldName + '» нет ссылки на MR', key, urls };
    if (urls.length > 1) {
      if (kinds.every((kind) => kind === 'telegram')) {
        return { note: 'MR ' + urls.map(DevHelper.mrLinks.ref).join(', '), key, urls };
      }
      return {
        note: 'В поле «' + fieldName + '» несколько MR (' + urls.length + ') — оставьте одну ссылку',
        error: true,
        key,
        urls
      };
    }
    return { url: urls[0], note: 'MR ' + DevHelper.mrLinks.ref(urls[0]), key, urls };
  }

  function telegramText(template, info) {
    const paths = unique(info.urls.map(DevHelper.mrLinks.project));
    const values = {
      '{projects}': unique(paths.map((path) => path.split('/').pop())).join(' '),
      '{paths}': paths.join(' '),
      '{key}': info.key || '',
      '{mrs}': info.urls.join(' ')
    };
    return template.replace(/\{(?:projects|paths|key|mrs)\}/g, (placeholder) => values[placeholder]);
  }

  function telegramBlocker(template, info) {
    if (MR_PLACEHOLDERS.some((placeholder) => template.includes(placeholder)) && !info.urls.length) return info.note;
    if (template.includes('{key}') && !info.key) return 'Не нашёл ключ задачи';
    return '';
  }

  function openApp(uri) {
    const link = document.createElement('a');
    link.href = uri;
    link.click();
  }

  // Ряд кнопок со статусом (статус, Agents, …): ближайший предок — горизонтальный flex с несколькими детьми.
  // Блок встаёт сразу под ним; не нашли ряд — под самим статусом
  const ROW_SEARCH_DEPTH = 6;

  function statusRow(anchor) {
    let el = anchor.parentElement;
    for (let i = 0; el && i < ROW_SEARCH_DEPTH; i++, el = el.parentElement) {
      const style = getComputedStyle(el);
      const flex = style.display === 'flex' || style.display === 'inline-flex';
      if (flex && style.flexDirection.startsWith('row') && el.children.length > 1) return el;
    }
    return anchor;
  }

  // Ссылка, а не кнопка: работают средний клик и «открыть в новой вкладке»
  function buildButton(spec) {
    const btn = document.createElement('a');
    btn.className = BTN_CLASS;
    btn.dataset.kind = spec.kind;
    btn.target = '_blank';
    btn.rel = 'noopener noreferrer';
    btn.setAttribute('role', 'button');
    btn.textContent = spec.label || '';
    btn.addEventListener('click', (event) => {
      if (!btn.hasAttribute('href')) {
        event.preventDefault();
        return;
      }
      if (spec.kind !== 'telegram' || !btn.dataset.app) return;
      event.preventDefault();
      openApp(btn.dataset.app);
    });
    return btn;
  }

  function target(spec, info) {
    if (spec.kind !== 'telegram') {
      return info.url ? { url: info.url + spec.hash, hint: spec.hint } : { url: '', hint: info.note };
    }
    const template = telegramTemplate();
    const blocker = telegramBlocker(template, info);
    if (blocker) return { url: '', hint: blocker };
    const chat = telegramChat();
    const message = telegramText(template, info);
    const text = encodeURIComponent(message);
    return {
      url: 'https://t.me/' + chat + '?text=' + text,
      app: 'tg://resolve?domain=' + chat + '&text=' + text,
      hint: 'Открыть чат с @' + chat + ' в Telegram с текстом «' + message + '» — останется отправить'
    };
  }

  function renderButton(btn, spec, info) {
    const { url, app, hint } = target(spec, info);
    if (app) {
      if (btn.dataset.app !== app) btn.dataset.app = app;
    } else if ('app' in btn.dataset) {
      delete btn.dataset.app;
    }
    if (url) {
      if (btn.getAttribute('href') !== url) btn.setAttribute('href', url);
    } else if (btn.hasAttribute('href')) {
      btn.removeAttribute('href');
    }
    const label = spec.kind === 'telegram' ? telegramLabel() : spec.label;
    if (btn.textContent !== label) btn.textContent = label;
    btn.classList.toggle('dhj-disabled', !url);
    btn.setAttribute('aria-disabled', String(!url));
    if (btn.title !== hint) btn.title = hint;
  }

  function buttonOf(block, kind) {
    return block.querySelector('.' + BTN_CLASS + '[data-kind="' + kind + '"]');
  }

  // Пишем только при изменении: иначе наш же MutationObserver зациклил бы sync.
  // Кнопки добавляем и убираем по месту: метки и статус меняются без перерисовки задачи
  function render(block, kinds, info) {
    const note = block.querySelector('.' + NOTE_CLASS);
    BUTTONS.forEach((spec, index) => {
      let btn = buttonOf(block, spec.kind);
      if (!kinds.includes(spec.kind)) {
        if (btn) btn.remove();
        return;
      }
      if (!btn) {
        btn = buildButton(spec);
        const next = BUTTONS.slice(index + 1).map((later) => buttonOf(block, later.kind)).find(Boolean);
        (next || note).before(btn);
      }
      renderButton(btn, spec, info);
    });

    if (note.textContent !== info.note) note.textContent = info.note;
    note.classList.toggle('dhj-error', !!info.error);
  }

  function build() {
    const block = document.createElement('div');
    block.className = BLOCK_CLASS;
    const note = document.createElement('span');
    note.className = NOTE_CLASS;
    block.append(note);
    return block;
  }

  // Наш элемент с классом сразу под рядом со статусом: предупреждение, затем блок кнопок
  function ownAfter(place, className) {
    for (let el = place.nextElementSibling; el && el.matches(OWN_SELECTOR); el = el.nextElementSibling) {
      if (el.classList.contains(className)) return el;
    }
    return null;
  }

  function renderWarning(place, lines) {
    let warning = ownAfter(place, WARNING_CLASS);
    if (!warning) {
      warning = document.createElement('div');
      warning.className = WARNING_CLASS;
      place.insertAdjacentElement('afterend', warning);
    }
    const kind = warningKind(lines);
    if (warning.dataset.kind !== kind) warning.dataset.kind = kind;
    const signature = JSON.stringify(lines);
    if (warning.dataset.signature !== signature) {
      warning.dataset.signature = signature;
      warning.replaceChildren(...lines.map((line) => {
        const row = document.createElement('div');
        row.className = WARNING_LINE_CLASS;
        row.dataset.kind = line.kind;
        row.textContent = line.text;
        return row;
      }));
    }
    return warning;
  }

  function mount() {
    // Блоки, которые стали не нужны (сменили статус, поставили метку, закрыли задачу), в конце удаляем
    const stale = new Set(document.querySelectorAll(OWN_SELECTOR));

    document.querySelectorAll(STATUS_ANCHOR).forEach((anchor) => {
      markRequiredOptions(anchor);
      const kinds = kindsFor(anchor);
      const lines = warningLines(anchor);
      if (!kinds.length && !lines.length) return;
      const place = statusRow(anchor);
      const warning = lines.length ? renderWarning(place, lines) : null;
      if (warning) stale.delete(warning);
      if (!kinds.length) return;
      let block = ownAfter(place, BLOCK_CLASS);
      if (!block) {
        block = build();
        (warning || place).insertAdjacentElement('afterend', block);
        log('блок кнопок задачи вставлен');
      }
      stale.delete(block);
      render(block, kinds, describe(anchor, kinds));
    });

    stale.forEach((el) => el.remove());
  }

  function unmount() {
    document.querySelectorAll(OWN_SELECTOR).forEach((el) => el.remove());
    document.querySelectorAll('[' + REQUIRED_OPTION_ATTR + ']').forEach((el) => el.removeAttribute(REQUIRED_OPTION_ATTR));
  }

  // ---------- жизненный цикл ----------

  // До загрузки настроек ничего не вставляем — иначе у выключенной фичи мелькнёт кнопка
  let settings = null;
  let excludedValue = '';
  let exemptValue = '';
  let mrFieldValue = '';
  let mrRulesValue = [];

  function active() {
    return !!settings && settings.enabled
      && (settings.tgButton || settings.stageButton || settings.pipelineButton || settings.labelsWarning
        || settings.mrLabelsWarning);
  }

  // Jira — SPA: задачи открываются модальным окном и перерисовываются без перезагрузки страницы.
  // characterData — смена статуса правит текст кнопки статуса
  const { sync } = DevHelper.mountFeature({
    feature,
    use: { [jira.id]: jira.defaults },
    onSettings(values) {
      settings = values;
    },
    onUse(id, values) {
      excludedValue = values.excludedLabels;
      exemptValue = values.exemptTypes;
      mrFieldValue = values.mrField;
      mrRulesValue = values.mrLabelRules;
    },
    render() {
      if (active()) mount();
      else unmount();
    }
  });

  log('Задачи Jira: загружен на', location.pathname);
})();
