// Фича «Релизы Jira»: фильтр по меткам над списком задач релиза (Releases → версия → Work items),
// метки и ссылки на MR в строках списка, копирование отфильтрованных задач и ссылка на тот же отбор в поиске Jira.
// В строках списка меток и MR нет — берём их из REST API Jira того же сайта.
(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const feature = DevHelper.getFeature('jiraRelease');
  const jira = DevHelper.getFeature('jira');
  const log = DevHelper.log;

  const BAR_CLASS = 'dhr-labels';
  const ROW_LABELS_CLASS = 'dhr-row-labels';
  const ROW_MRS_CLASS = 'dhr-row-mrs';
  const ROW_CHECK_CLASS = 'dhr-row-check';
  const ROW_RELEASE_CLASS = 'dhr-row-release';
  const ALERT_CLASS = 'dhr-release-alert';
  // Наши блоки в строках: в них не ищем ключи задач и название
  const OWN_SELECTOR = [BAR_CLASS, ROW_LABELS_CLASS, ROW_MRS_CLASS, ROW_CHECK_CLASS, ROW_RELEASE_CLASS, ALERT_CLASS]
    .map((name) => '.' + name)
    .join(', ');
  const ROW_RELEASE_TEXT = { exclude: 'не для релиза', conflict: 'проверьте метки' };
  // Атрибут, а не класс: React перезаписывает className строк при перерисовке, чужие атрибуты не трогает
  const HIDDEN_ATTR = 'data-dhr-hidden';
  // Отмеченная в чек-листе строка
  const TICKED_ATTR = 'data-dhr-ticked';
  const normalize = DevHelper.normalize;
  const { escapeHtml } = DevHelper.clipboard;
  const {
    NO_LABELS, NO_REQUIRED, NO_RELEASE, MR_MISMATCH, isRequired, parseRequired, parseTypes, isExemptType, releaseState, setHidden
  } = DevHelper.labelFilter;

  const VERSION_RE = /\/versions\/(\d+)/;
  const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
  const BROWSE_RE = /\/browse\/([A-Z][A-Z0-9_]*-\d+)(?:[/?#]|$)/;

  const PAGE_SIZE = 100;
  const MAX_PAGES = 50;
  // Новые задачи в списке (добавили в релиз без перезагрузки) — перезапрашиваем метки не чаще раза в 10 секунд
  const REFETCH_DELAY = 10000;

  // Сколько держится «Скопировано» на кнопке копирования
  const COPIED_DELAY = 1500;

  // Состояние текущей версии: метки задач, выбранные чипы, загрузка
  let version = null;
  let labelsByKey = null;
  // Ключ → ссылки на MR из поля задачи; mrNote — почему ссылок нет (нет поля с таким названием)
  let mrsByKey = new Map();
  // Ключ → название статуса: по нему находим статус в строке, справа от него — кнопки MR
  let statusByKey = new Map();
  // Ключ → название задачи: копируем и задачи, которых ещё нет на странице (Jira догружает список частями)
  let summaryByKey = new Map();
  let typeByKey = new Map();
  let mrNote = '';
  let mrLoaded = false;
  let checksByKey = new Map();
  // Номер загрузки: ответ устаревшей загрузки (сменили релиз или настройки) не применяем
  let loadSeq = 0;
  let loading = false;
  let error = '';
  let fetchedAt = 0;
  const filter = DevHelper.labelFilter.create(() => sync());
  let copiedUntil = 0;
  // Ключи со ссылками на странице, которых не было в ответе: по каждому перезапрашиваем не больше одного раза
  let checked = new Set();
  // Чек-лист: отмеченные задачи. Только в памяти страницы — перезагрузка и другой релиз сбрасывают
  let ticked = new Set();

  function versionId() {
    const m = location.pathname.match(VERSION_RE);
    return m ? m[1] : null;
  }

  function mrUrlsIn(value) {
    if (value == null) return [];
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return DevHelper.mrLinks.find(text);
  }

  // Все задачи версии с метками, названием и, если нужно, полем MR — постранично
  async function fetchIssues(id, mrFieldId) {
    const labels = new Map();
    const mrs = new Map();
    const statuses = new Map();
    const summaries = new Map();
    const types = new Map();
    let token = '';
    for (let page = 0; page < MAX_PAGES; page++) {
      const fields = mrFieldId ? 'labels,summary,issuetype,status,' + mrFieldId : 'labels,summary,issuetype';
      const data = await DevHelper.jiraApi.search('fixVersion = ' + id, fields, PAGE_SIZE, token);
      (data.issues || []).forEach((issue) => {
        const values = issue.fields || {};
        labels.set(issue.key, values.labels || []);
        summaries.set(issue.key, values.summary || '');
        types.set(issue.key, (values.issuetype && values.issuetype.name) || '');
        if (mrFieldId) {
          mrs.set(issue.key, mrUrlsIn(values[mrFieldId]));
          statuses.set(issue.key, (values.status && values.status.name) || '');
        }
      });
      token = data.nextPageToken;
      if (!token || data.isLast) break;
    }
    return { labels, mrs, statuses, summaries, types };
  }

  async function fetchAll(id) {
    const fieldName = (shared && shared.mrField) || jira.defaults.mrField;
    let mrFieldId = null;
    let note = '';
    const wanted = mrWanted();
    if (wanted) {
      mrFieldId = await DevHelper.jiraApi.fieldId(fieldName);
      if (!mrFieldId) note = 'Нет поля «' + fieldName + '» — ссылки на MR не показаны';
    }
    return { ...(await fetchIssues(id, mrFieldId)), note, mrLoaded: wanted };
  }

  function load(id) {
    const seq = ++loadSeq;
    const current = () => seq === loadSeq && version === id;
    loading = true;
    fetchedAt = Date.now();
    fetchAll(id)
      .then((result) => {
        if (!current()) return;
        labelsByKey = result.labels;
        mrsByKey = result.mrs;
        statusByKey = result.statuses;
        summaryByKey = result.summaries;
        typeByKey = result.types;
        mrNote = result.note;
        mrLoaded = result.mrLoaded;
        error = '';
        log('метки задач релиза загружены:', result.labels.size);
      })
      .catch((e) => {
        if (!current()) return;
        error = (e && e.message) || 'ошибка';
        log('не удалось загрузить метки задач релиза:', error);
      })
      .finally(() => {
        if (!current()) return;
        loading = false;
        sync();
      });
  }

  // Элементы с ключом задачи версии: ссылки /browse/KEY и листовые элементы с текстом ключа
  function keyElements() {
    const found = [];
    const main = document.querySelector('main, [role="main"]') || document.body;
    main.querySelectorAll('*').forEach((el) => {
      if (el.closest(OWN_SELECTOR)) return;
      let key = null;
      if (el.tagName === 'A') {
        const m = (el.getAttribute('href') || '').match(BROWSE_RE);
        if (m) key = m[1];
      } else if (!el.children.length) {
        const text = (el.textContent || '').trim();
        if (KEY_RE.test(text)) key = text;
      }
      if (key && labelsByKey.has(key)) found.push({ el, key });
    });
    return found;
  }

  // Строка задачи — самый высокий предок ключа, в котором нет ключей других задач.
  // Считаем, сколько разных ключей под каждым предком; строке нужен родитель с несколькими задачами
  function findRows() {
    const keysUnder = new Map();
    const items = keyElements();
    items.forEach(({ el, key }) => {
      for (let a = el; a && a !== document.body; a = a.parentElement) {
        let keys = keysUnder.get(a);
        if (!keys) keysUnder.set(a, (keys = new Set()));
        keys.add(key);
      }
    });

    const rows = new Map();
    items.forEach(({ el, key }) => {
      let row = null;
      for (let a = el; a && a !== document.body; a = a.parentElement) {
        if (keysUnder.get(a).size > 1) break;
        row = a;
      }
      if (row && row.parentElement && keysUnder.has(row.parentElement)) rows.set(row, key);
    });
    return rows;
  }

  // Панель встаёт перед списком; таблицу не разрываем — поднимаемся до неё самой
  function listAnchor(rows) {
    let el = rows.keys().next().value.parentElement;
    while (el.parentElement && /^(TABLE|TBODY|THEAD|TFOOT|TR)$/.test(el.tagName)) el = el.parentElement;
    return el;
  }

  // Обязательные метки из настроек: через запятую или пробел, без учёта регистра
  function requiredLabels() {
    return parseRequired(shared && shared.requiredLabels);
  }

  function excludedLabels() {
    return parseRequired(shared && shared.excludedLabels);
  }

  function exemptTypes() {
    return parseTypes(shared && shared.exemptTypes);
  }

  function isExempt(key) {
    return isExemptType(typeByKey.get(key), exemptTypes());
  }

  function mrRules() {
    return DevHelper.mrLabels.parseRules(shared && shared.mrLabelRules);
  }

  function checkWanted() {
    return !!settings.rowMrLabelsCheck && mrRules().length > 0;
  }

  function mrWanted() {
    return !!settings.rowMrLinks || checkWanted();
  }

  function computeChecks() {
    const checks = new Map();
    if (!checkWanted() || !mrLoaded) return checks;
    const rules = mrRules();
    labelsByKey.forEach((labels, key) => {
      if (isExempt(key)) return;
      checks.set(key, DevHelper.mrLabels.check({ urls: mrsByKey.get(key) || [], labels, rules }));
    });
    return checks;
  }

  function isMismatch(key) {
    const result = checksByKey.get(key);
    return !!result && result.mismatch;
  }

  function matches(key, required, excluded) {
    return filter.matches(labelsByKey.get(key), required, excluded, isExempt(key), isMismatch(key));
  }

  // ---------- поиск Jira ----------

  function jqlString(value) {
    return '"' + value.replace(/["\\]/g, '\\$&') + '"';
  }

  // Метки в JQL сравниваются как есть — к обязательным из настроек добавляем их написания из задач релиза
  function labelsJql(list) {
    const variants = new Set(list);
    labelsByKey.forEach((labels) => labels.forEach((label) => {
      if (isRequired(label, list)) variants.add(label);
    }));
    return '(' + Array.from(variants).map(jqlString).join(', ') + ')';
  }

  function exemptTypesJql() {
    const types = exemptTypes();
    const variants = new Set();
    typeByKey.forEach((type) => {
      if (isExemptType(type, types)) variants.add(type);
    });
    return variants.size ? '(' + Array.from(variants).map(jqlString).join(', ') + ')' : '';
  }

  // labels != x и labels not in (…) в JQL не находят задачи без меток — добавляем их явно
  function chipJql(chip, required, excluded, negate) {
    if (chip === NO_LABELS) return negate ? 'labels is not EMPTY' : 'labels is EMPTY';
    if (chip === NO_REQUIRED) {
      const lists = [required, excluded].filter((list) => list.length).map(labelsJql);
      const types = exemptTypesJql();
      if (negate) {
        const any = lists.map((list) => 'labels in ' + list).concat(types ? ['issuetype in ' + types] : []);
        return '(' + any.join(' OR ') + ')';
      }
      const missing = '(labels is EMPTY OR (' + lists.map((list) => 'labels not in ' + list).join(' AND ') + '))';
      return types ? '(' + missing + ' AND issuetype not in ' + types + ')' : missing;
    }
    if (chip === MR_MISMATCH) {
      const keys = Array.from(labelsByKey.keys()).filter(isMismatch);
      if (!keys.length) return negate ? 'issuekey is not EMPTY' : 'issuekey is EMPTY';
      return 'key ' + (negate ? 'not in' : 'in') + ' (' + keys.join(', ') + ')';
    }
    if (chip === NO_RELEASE) {
      const list = labelsJql(excluded);
      return negate ? '(labels is EMPTY OR labels not in ' + list + ')' : 'labels in ' + list;
    }
    return negate ? '(labels is EMPTY OR labels not in (' + jqlString(chip) + '))' : 'labels = ' + jqlString(chip);
  }

  // Тот же отбор, что в фильтре, — для поиска Jira, где видны все задачи и колонки
  function searchUrl(required, excluded) {
    const parts = ['fixVersion = ' + version];
    const included = filter.chipsBy('include').map((chip) => chipJql(chip, required, excluded, false));
    if (included.length) parts.push('(' + included.join(filter.mode === 'and' ? ' AND ' : ' OR ') + ')');
    filter.chipsBy('exclude').forEach((chip) => parts.push(chipJql(chip, required, excluded, true)));
    return location.origin + '/issues/?jql=' + encodeURIComponent(parts.join(' AND ') + ' ORDER BY key');
  }

  // ---------- копирование ----------

  // Задачи релиза под фильтром, а не только строки на странице: Jira показывает список частями.
  // Порядок — как в списке, затем ещё не показанные по ключу
  function matchingKeys() {
    const required = requiredLabels();
    const excluded = excludedLabels();
    const keys = new Set(Array.from(findRows().values()));
    Array.from(labelsByKey.keys())
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .forEach((key) => keys.add(key));
    return Array.from(keys).filter((key) => matches(key, required, excluded));
  }

  // «KEY — название», по строке на задачу; в HTML ключ — ссылка на задачу
  async function copyMatching() {
    const items = matchingKeys().map((key) => ({ key, summary: (summaryByKey.get(key) || '').trim() }));
    if (!items.length) return;
    const line = (item) => (item.summary ? item.key + ' — ' + item.summary : item.key);
    const text = items.map(line).join('\n');
    const html = items
      .map((item) => {
        const link = '<a href="' + escapeHtml(location.origin + '/browse/' + item.key) + '">' + item.key + '</a>';
        return item.summary ? link + ' — ' + escapeHtml(item.summary) : link;
      })
      .join('<br>');
    if (await DevHelper.clipboard.write(text, html)) {
      copiedUntil = Date.now() + COPIED_DELAY;
      setTimeout(sync, COPIED_DELAY);
      sync();
    }
  }

  // Панель фильтра с кнопками копирования и поиска справа
  function buildBar() {
    const actions = document.createElement('div');
    actions.className = 'dhr-actions';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'dhr-action';
    copy.dataset.action = 'copy';
    copy.title = 'Скопировать задачи релиза под фильтром, в том числе ещё не показанные в списке: '
      + '«KEY — название», по строке на задачу';
    copy.addEventListener('click', () => {
      copyMatching().catch((e) => log('не удалось скопировать задачи:', e && e.message));
    });
    const search = document.createElement('a');
    search.className = 'dhr-action';
    search.target = '_blank';
    search.rel = 'noopener noreferrer';
    search.textContent = 'Открыть в поиске';
    search.title = 'Тот же отбор в поиске Jira (JQL)';
    actions.append(copy, search);
    return filter.buildBar(BAR_CLASS, [actions]);
  }

  // Чипы — метки задач релиза (всех, не только показанных в списке)
  function renderBar(bar, chips, shown, total, onPage, required, excluded) {
    filter.renderBar(bar, chips);
    // Счётчики — по всем задачам релиза; в списке Jira их может быть меньше, пока он не догружен
    const parts = [];
    if (filter.size) parts.push('Показано ' + shown + ' из ' + total);
    if (settings.rowChecklist && ticked.size) parts.push('отмечено ' + ticked.size + ' из ' + total);
    if (onPage < total) parts.push('в списке пока ' + onPage + ' из ' + total + ' — счётчики и копирование по всем');
    filter.setStatus(bar, parts.join('; '), false);

    const copy = bar.querySelector('[data-action="copy"]');
    const copyText = Date.now() < copiedUntil ? 'Скопировано: ' + shown : 'Скопировать задачи (' + shown + ')';
    if (copy.textContent !== copyText) copy.textContent = copyText;
    copy.disabled = !shown;

    const search = bar.querySelector('a.dhr-action');
    const href = searchUrl(required, excluded);
    if (search.getAttribute('href') !== href) search.setAttribute('href', href);
  }

  function isHiddenText(el, rowRendered) {
    if (el.closest('[aria-hidden="true"]')) return true;
    if (!rowRendered) return false;
    const rect = el.getBoundingClientRect();
    return rect.width <= 1 || rect.height <= 1;
  }

  const summaries = new WeakMap();

  // Название задачи — листовой элемент строки с самым длинным текстом (ключ, статус, приоритет короче)
  function summaryOf(row) {
    const known = summaries.get(row);
    if (known && row.contains(known)) return known;

    const rowRendered = row.getClientRects().length > 0;
    let best = null;
    let bestLength = 0;
    row.querySelectorAll('*').forEach((el) => {
      if (el.children.length || el.closest(OWN_SELECTOR)) return;
      const length = (el.textContent || '').trim().length;
      if (length > bestLength && !isHiddenText(el, rowRendered)) {
        best = el;
        bestLength = length;
      }
    });
    if (best && rowRendered) summaries.set(row, best);
    return best;
  }

  // Метки задачи в строке — все, по алфавиту, сразу после названия. Обязательные выделены как в чипах.
  // Без меток блок не показываем; пересобираем только при изменении
  function renderRowLabels(row, key, required, excluded, show) {
    let block = row.querySelector('.' + ROW_LABELS_CLASS);
    const labels = show ? labelsByKey.get(key).slice().sort((a, b) => a.localeCompare(b)) : [];
    const check = checksByKey.get(key) || null;
    const marks = check ? check.missing.length + check.mrProjects.length + check.labelProjects.length : 0;
    if (!labels.length && !marks) {
      if (block) block.remove();
      return;
    }

    const summary = summaryOf(row);
    if (!summary) return;
    if (!block) block = buildRowLabels();
    if (summary.nextElementSibling !== block) summary.insertAdjacentElement('afterend', block);

    const signature = JSON.stringify([labels, required, excluded, labels.map(filter.stateOf), check]);
    if (block.dataset.signature === signature) return;
    block.dataset.signature = signature;
    const extra = check ? check.extra : [];
    const chips = labels.map((label) => {
      const chip = filter.buildLabel(label, required, excluded);
      if (extra.includes(normalize(label))) {
        chip.classList.add('dhr-label-extra');
        chip.title = 'В задаче нет MR из проекта с этой меткой. ' + chip.title;
      }
      return chip;
    });
    if (check) chips.push(...mismatchMarks(check));
    block.replaceChildren(...chips);
  }

  function mismatchMark(text, title) {
    const mark = document.createElement('span');
    mark.className = 'dhr-label-missing';
    mark.textContent = text;
    mark.title = title;
    return mark;
  }

  function mismatchMarks(check) {
    const marks = check.missing.map(({ label, refs }) =>
      mismatchMark('+' + label, 'Нет метки «' + label + '» для MR ' + refs.join(', ')));
    if (check.mrProjects.length) {
      marks.push(mismatchMark('несколько проектов', 'MR из нескольких проектов: ' + check.mrProjects.join(', ')));
    }
    if (check.labelProjects.length) {
      marks.push(mismatchMark('несколько меток проектов', 'Несколько меток проектов: ' + check.labelProjects.join(', ')));
    }
    return marks;
  }

  function renderRowRelease(row, key, required, excluded) {
    let badge = row.querySelector('.' + ROW_RELEASE_CLASS);
    const state = releaseState(labelsByKey.get(key), required, excluded, isExempt(key));
    if (!state) {
      if (badge) badge.remove();
      return;
    }
    const summary = summaryOf(row);
    if (!summary) return;
    if (!badge) {
      badge = document.createElement('span');
      badge.className = ROW_RELEASE_CLASS;
      stopRowEvents(badge);
      badge.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    if (summary.previousElementSibling !== badge) summary.insertAdjacentElement('beforebegin', badge);
    if (badge.dataset.state !== state) badge.dataset.state = state;
    const text = ROW_RELEASE_TEXT[state];
    if (badge.textContent !== text) badge.textContent = text;
    const hint = state === 'exclude'
      ? 'У задачи метка не для релиза — уберите задачу из релиза (Fix versions)'
      : 'У задачи и обязательная метка, и метка не для релиза — проверьте метки';
    if (badge.title !== hint) badge.title = hint;
  }

  function releaseCounts(required, excluded) {
    const counts = { exclude: 0, conflict: 0 };
    if (!excluded.length) return counts;
    labelsByKey.forEach((labels, key) => {
      const state = releaseState(labels, required, excluded, isExempt(key));
      if (state) counts[state]++;
    });
    return counts;
  }

  function plural(n, one, few, many) {
    const tens = n % 100;
    const units = n % 10;
    if (tens >= 11 && tens <= 14) return many;
    if (units === 1) return one;
    if (units >= 2 && units <= 4) return few;
    return many;
  }

  function alertText(counts) {
    const parts = [];
    if (counts.exclude) {
      parts.push(counts.exclude + ' ' + plural(counts.exclude, 'задача', 'задачи', 'задач') + ' не для релиза — уберите из релиза');
    }
    if (counts.conflict) {
      parts.push(counts.conflict + ' ' + plural(counts.conflict, 'задача', 'задачи', 'задач')
        + ' с обязательной меткой и меткой не для релиза — проверьте метки');
    }
    return parts.length ? '⚠ ' + parts.join('; ') : '';
  }

  function renderAlert(bar, counts) {
    let alert = bar.previousElementSibling;
    if (!alert || !alert.classList.contains(ALERT_CLASS)) alert = null;
    const text = alertText(counts);
    if (!text) {
      if (alert) alert.remove();
      return;
    }
    if (!alert) {
      alert = document.createElement('button');
      alert.type = 'button';
      alert.className = ALERT_CLASS;
      alert.title = 'Показать только задачи не для релиза';
      alert.addEventListener('click', () => {
        if (filter.stateOf(NO_RELEASE) !== 'include') filter.toggle(NO_RELEASE, false);
      });
      bar.insertAdjacentElement('beforebegin', alert);
    }
    if (alert.textContent !== text) alert.textContent = text;
  }

  // Строка Jira целиком кликабельна (открывает задачу), а над названием Jira показывает тултип у курсора.
  // События мыши наших блоков до строки не доходят: клик не открывает задачу, наведение не вызывает тултип
  const ROW_EVENTS = [
    'pointerdown', 'mousedown', 'mouseup', 'pointerup', 'auxclick',
    'pointerover', 'pointerout', 'mouseover', 'mouseout', 'pointermove', 'mousemove'
  ];

  function stopRowEvents(block) {
    ROW_EVENTS.forEach((type) => block.addEventListener(type, (event) => event.stopPropagation()));
  }

  function buildRowLabels() {
    const block = document.createElement('span');
    block.className = ROW_LABELS_CLASS;
    stopRowEvents(block);
    block.addEventListener('click', filter.onLabelClick);
    return block;
  }

  // Статус задачи в строке: последний листовой элемент с текстом статуса из API (статус — справа),
  // поднятый до обёртки-лозенджа — самого высокого предка с тем же текстом
  function statusOf(row, key) {
    const status = normalize(statusByKey.get(key));
    if (!status) return null;
    let found = null;
    row.querySelectorAll('*').forEach((el) => {
      if (!el.children.length && !el.closest(OWN_SELECTOR) && normalize(el.textContent) === status) found = el;
    });
    while (found && found.parentElement !== row && normalize(found.parentElement.textContent) === status) {
      found = found.parentElement;
    }
    return found;
  }

  // Кнопки MR задачи — справа от статуса. Строки Jira фиксированной высоты: под метками места нет,
  // туда — только если статус не нашёлся
  function renderRowMrs(row, key, show) {
    let block = row.querySelector('.' + ROW_MRS_CLASS);
    const urls = show ? mrsByKey.get(key) || [] : [];
    if (!urls.length) {
      if (block) block.remove();
      return;
    }

    const status = statusOf(row, key);
    const after = status || row.querySelector('.' + ROW_LABELS_CLASS) || summaryOf(row);
    if (!after) return;
    if (!block) block = buildRowMrs();
    block.classList.toggle('dhr-row-mrs-below', !status);
    if (after.nextElementSibling !== block) after.insertAdjacentElement('afterend', block);

    const signature = JSON.stringify(urls);
    if (block.dataset.signature === signature) return;
    block.dataset.signature = signature;
    // Кнопка — ссылка: работают средний клик и «открыть в новой вкладке». Несколько MR различаем номером,
    // какой это MR — в подсказке
    block.replaceChildren(
      ...urls.map((url) => {
        const button = document.createElement('a');
        button.className = 'dhr-row-mr';
        button.href = url;
        button.target = '_blank';
        button.rel = 'noopener noreferrer';
        button.setAttribute('role', 'button');
        button.title = 'Открыть MR ' + DevHelper.mrLinks.ref(url) + ' в новой вкладке';
        button.textContent = urls.length > 1 ? 'Посмотреть MR !' + DevHelper.mrLinks.iid(url) : 'Посмотреть MR';
        return button;
      })
    );
  }

  // Ссылки открываются сами (браузер берёт ближайшую ссылку); клик до строки Jira не доходит
  function buildRowMrs() {
    const block = document.createElement('span');
    block.className = ROW_MRS_CLASS;
    stopRowEvents(block);
    block.addEventListener('click', (event) => event.stopPropagation());
    return block;
  }

  // Чекбокс чек-листа — первым в строке (в таблице — в первой ячейке). Ничего не делает, только отмечает задачу
  function renderRowCheck(row, key, show) {
    let box = row.querySelector('.' + ROW_CHECK_CLASS);
    if (!show) {
      if (box) box.remove();
      row.removeAttribute(TICKED_ATTR);
      return;
    }
    const host = row.tagName === 'TR' ? row.firstElementChild : row;
    if (!host) return;
    if (!box) box = buildRowCheck();
    if (host.firstElementChild !== box) host.insertAdjacentElement('afterbegin', box);
    box.dataset.key = key;
    const on = ticked.has(key);
    if (box.checked !== on) box.checked = on;
    if (row.hasAttribute(TICKED_ATTR) !== on) row.toggleAttribute(TICKED_ATTR, on);
  }

  function buildRowCheck() {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = ROW_CHECK_CLASS;
    box.title = 'Отметить задачу — только для себя, сбрасывается при перезагрузке страницы';
    stopRowEvents(box);
    box.addEventListener('click', (event) => {
      event.stopPropagation();
      const key = box.dataset.key;
      if (box.checked) ticked.add(key);
      else ticked.delete(key);
      sync();
    });
    return box;
  }

  function mount() {
    const id = versionId();
    if (id !== version) {
      unmount();
      version = id;
      labelsByKey = null;
      error = '';
      mrsByKey = new Map();
      statusByKey = new Map();
      summaryByKey = new Map();
      typeByKey = new Map();
      mrNote = '';
      mrLoaded = false;
      checksByKey = new Map();
      filter.reset();
      checked = new Set();
      ticked = new Set();
      if (id) load(id);
    }
    if (!id || !labelsByKey) return;

    const rows = findRows();
    const bars = Array.from(document.querySelectorAll('.' + BAR_CLASS));
    if (!rows.size) {
      document.querySelectorAll('.' + ALERT_CLASS).forEach((alert) => alert.remove());
      bars.forEach((bar) => bar.remove());
      return;
    }

    const anchor = listAnchor(rows);
    let bar = anchor.previousElementSibling;
    if (!bar || !bar.classList.contains(BAR_CLASS)) {
      bar = buildBar();
      anchor.insertAdjacentElement('beforebegin', bar);
      log('фильтр меток релиза вставлен');
    }
    bars.filter((other) => other !== bar).forEach((other) => other.remove());
    document.querySelectorAll('.' + ALERT_CLASS).forEach((alert) => {
      if (alert.nextElementSibling !== bar) alert.remove();
    });

    // Выбранная метка могла пропасть из списка — не оставляем невидимый фильтр
    const required = requiredLabels();
    const excluded = excludedLabels();
    const keys = Array.from(labelsByKey.keys());
    checksByKey = computeChecks();
    const mismatch = checkWanted() && mrLoaded ? keys.map(isMismatch) : null;
    const chips = filter.chipsFor(keys.map((key) => labelsByKey.get(key)), required, excluded, keys.map(isExempt), mismatch);
    filter.retain(new Set(chips.map((chip) => chip.label)));

    const shown = keys.filter((key) => matches(key, required, excluded)).length;
    rows.forEach((key, row) => {
      setHidden(row, HIDDEN_ATTR, !matches(key, required, excluded));
      renderRowLabels(row, key, required, excluded, settings.rowLabels);
      renderRowRelease(row, key, required, excluded);
      renderRowMrs(row, key, settings.rowMrLinks);
      renderRowCheck(row, key, settings.rowChecklist);
    });
    const rowBlocks = [ROW_LABELS_CLASS, ROW_MRS_CLASS, ROW_CHECK_CLASS, ROW_RELEASE_CLASS].map((name) => '.' + name).join(', ');
    // Блоки меток, MR и чекбоксы в строках, которые больше не строки списка
    document.querySelectorAll(rowBlocks).forEach((block) => {
      const row = Array.from(rows.keys()).find((candidate) => candidate.contains(block));
      if (!row) block.remove();
    });
    // Строки, которые больше не строки списка (перерисовка), не должны остаться скрытыми
    document.querySelectorAll('[' + HIDDEN_ATTR + ']').forEach((row) => {
      if (!rows.has(row)) row.removeAttribute(HIDDEN_ATTR);
    });
    document.querySelectorAll('[' + TICKED_ATTR + ']').forEach((row) => {
      if (!rows.has(row)) row.removeAttribute(TICKED_ATTR);
    });

    renderBar(bar, chips, shown, keys.length, new Set(rows.values()).size, required, excluded);
    renderAlert(bar, releaseCounts(required, excluded));
    if (error) filter.setStatus(bar, 'Не удалось обновить метки: ' + error, true);
    else if (mrWanted() && mrNote) filter.setStatus(bar, mrNote, true);
  }

  // Ключи со ссылками, которых нет в загруженных метках: задачу могли добавить в релиз после загрузки.
  // Ссылки на задачи не из релиза тоже попадут сюда — поэтому каждый ключ проверяем один раз
  function newUnknownKeys() {
    const main = document.querySelector('main, [role="main"]') || document.body;
    const keys = new Set();
    main.querySelectorAll('a[href*="/browse/"]').forEach((a) => {
      const m = (a.getAttribute('href') || '').match(BROWSE_RE);
      if (m && !labelsByKey.has(m[1]) && !checked.has(m[1])) keys.add(m[1]);
    });
    return Array.from(keys);
  }

  function unmount() {
    document.querySelectorAll(OWN_SELECTOR).forEach((el) => el.remove());
    document.querySelectorAll('[' + HIDDEN_ATTR + ']').forEach((row) => row.removeAttribute(HIDDEN_ATTR));
    document.querySelectorAll('[' + TICKED_ATTR + ']').forEach((row) => row.removeAttribute(TICKED_ATTR));
  }

  // ---------- жизненный цикл ----------

  let settings = null;
  let shared = null;

  function active() {
    return !!settings && !!shared && settings.enabled;
  }

  // Jira — SPA: на страницу релиза переходят без перезагрузки, список догружается и перерисовывается
  const { sync } = DevHelper.mountFeature({
    feature,
    use: { [jira.id]: jira.defaults },
    onSettings(values, changes, initial) {
      settings = values;
      // Поле MR приходит в том же запросе, что и метки: включили ссылки или сменили поле — загружаем заново
      if (!initial && version && ('rowMrLinks' in changes || 'rowMrLabelsCheck' in changes) && mrWanted() !== mrLoaded) {
        load(version);
      }
    },
    onUse(id, values, changes, initial) {
      shared = values;
      if (initial || !version) return;
      if ('mrField' in changes || ('mrLabelRules' in changes && settings && mrWanted() !== mrLoaded)) load(version);
    },
    render() {
      if (!active()) {
        unmount();
        version = null;
        return;
      }
      mount();
      if (!labelsByKey || loading || Date.now() - fetchedAt < REFETCH_DELAY) return;
      const unknown = newUnknownKeys();
      if (!unknown.length) return;
      unknown.forEach((key) => checked.add(key));
      load(version);
    }
  });
})();
