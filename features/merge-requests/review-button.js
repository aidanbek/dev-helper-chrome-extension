(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;
  const feature = DevHelper.getFeature('mergeRequests');

  // ---------- название кнопки ----------

  const LABEL_SHARE = 'Отправить на ревью';
  const LABEL_COPY = 'Скопировать ссылку на MR';
  const HINT_COPY = 'Скопировать название и ссылку MR';
  const HINT_DRAFT = 'MR в статусе Draft — снимите его, чтобы отправить на ревью';
  const LABEL_APPROVED = 'MR апрувнут';
  const HINT_APPROVED = 'MR набрал нужное число апрувов и все треды решены — отправлять на ревью не нужно';

  // Почему кнопка неактивна: Draft — на ревью рано, пока статус не снимут;
  // апрувнут — на ревью уже не нужно, кнопка в состоянии success;
  // конфликты — сначала их разрешить, потом звать на ревью
  const BLOCKED_DRAFT = 'draft';
  const BLOCKED_APPROVED = 'approved';
  const BLOCKED_CONFLICTS = 'conflicts';
  const HINT_CONFLICTS = 'В MR конфликты с целевой веткой — разрешите их перед отправкой на ревью';
  const HINT_CONFLICTS_OTHER = 'В MR конфликты с целевой веткой — автору нужно разрешить их перед мержем';

  // Название зависит от того, что сделает клик: настройка «открывать Telegram»,
  // найден ли топик для проекта этой MR и зажат ли Shift (он инвертирует настройку)
  function describeAction(url, shiftKey) {
    const current = MR.settings || feature.defaults;
    const topicUrl = MR.resolveTopicUrl(current, url);
    const opens = shiftKey ? !current.openTelegram : !!current.openTelegram;

    if (opens && topicUrl) {
      return {
        label: LABEL_SHARE,
        hint: HINT_COPY + ' и открыть топик в Telegram' + (shiftKey ? '' : '. Shift+клик — только скопировать')
      };
    }
    if (opens) {
      return { label: LABEL_COPY, hint: HINT_COPY + '. Топик в Telegram для этого проекта не настроен' };
    }
    return {
      label: LABEL_COPY,
      hint: HINT_COPY + (topicUrl && !shiftKey ? '. Shift+клик — ещё и открыть топик в Telegram' : '')
    };
  }

  // Тултипы GitLab (tooltips.vue) при первом наведении запоминают title у себя и переносят его
  // в data-original-title — дальнейшие правки атрибутов не видны, пока элемент не уберут из DOM.
  // Поэтому при смене текста переставляем элемент на то же место: GitLab сбрасывает запомненный
  // тултип (он следит за удалением узла) и при следующем наведении прочитает новый title
  function setTooltip(btn, text) {
    const tracked = btn.hasAttribute('data-original-title');
    const current = tracked ? btn.getAttribute('data-original-title') : btn.getAttribute('title');
    if (current === text) return;

    btn.title = text;
    if (!tracked) return;
    // При уничтожении тултип возвращает title из data-original-title — кладём туда тоже новый текст
    btn.setAttribute('data-original-title', text);
    if (btn.parentNode) btn.parentNode.insertBefore(btn, btn.nextSibling);
    reshowTooltip(btn);
  }

  // Курсор остался над элементом — после пересоздания тултипа показываем его снова.
  // GitLab подключает тултип на mouseenter асинхронно (Vue), поэтому событие шлём дважды: создать и показать
  function reshowTooltip(btn) {
    if (!btn.matches(':hover')) return;
    const enter = () => {
      if (btn.isConnected && btn.matches(':hover')) btn.dispatchEvent(new MouseEvent('mouseenter'));
    };
    setTimeout(enter, 0);
    setTimeout(enter, 100);
  }

  function renderButton(btn) {
    // Не перебиваем «Скопировано…», пока оно на экране
    if (btn.classList.contains('glmrh-done') || btn.classList.contains('glmrh-error')) return;

    const url = btn.dataset.glmrhUrl || MR.getMrUrl();
    const blocked = btn._glmrhBlocked;
    const action = describeAction(url, shiftHeld && hoveredBtn === btn);
    const label = blocked === BLOCKED_APPROVED ? LABEL_APPROVED : action.label;
    const text = btn.querySelector('.gl-button-text');
    if (text) text.textContent = label;
    btn.setAttribute('aria-label', label);
    setTooltip(btn,
      blocked === BLOCKED_APPROVED ? HINT_APPROVED
        : blocked === BLOCKED_DRAFT ? HINT_DRAFT
          : blocked === BLOCKED_CONFLICTS ? HINT_CONFLICTS
            : action.hint);
  }

  function setBlocked(btn, reason) {
    if (btn._glmrhBlocked === reason) return;
    btn._glmrhBlocked = reason;
    btn.disabled = !!reason;
    btn.classList.toggle('disabled', !!reason);
    btn.classList.toggle('glmrh-success', reason === BLOCKED_APPROVED);
    MR.setIcon(btn, reason === BLOCKED_APPROVED ? 'check' : MR.ICON_COPY);
    renderButton(btn);
  }

  // В списке MR апрувов в разметке нет — там гасим только Draft
  function blockReason(title, url) {
    if (MR.isDraftTitle(title)) return BLOCKED_DRAFT;
    if (url && MR.describeApproval(url).approved) return BLOCKED_APPROVED;
    return '';
  }

  function renderAllButtons() {
    const page = document.getElementById(MR.BTN_ID);
    if (page) renderButton(page);
    const jira = document.getElementById(MR.JIRA_BTN_ID);
    if (jira) MR.renderJiraButton(jira);
    const stage = document.getElementById(MR.STAGE_BTN_ID);
    if (stage) MR.renderStageButton(stage);
    document.querySelectorAll('.' + MR.ROW_BTN_CLASS).forEach(renderButton);
  }

  // Shift меняет название только у кнопки под курсором — иначе шапка мигала бы при наборе текста
  let shiftHeld = false;
  let hoveredBtn = null;

  function trackHover(btn) {
    btn.addEventListener('mouseenter', () => {
      hoveredBtn = btn;
      renderButton(btn);
    });
    btn.addEventListener('mouseleave', () => {
      if (hoveredBtn === btn) hoveredBtn = null;
      renderButton(btn);
    });
  }

  function setShift(value) {
    if (shiftHeld === value) return;
    shiftHeld = value;
    if (hoveredBtn) renderButton(hoveredBtn);
  }

  document.addEventListener('keydown', (event) => { if (event.key === 'Shift') setShift(true); }, true);
  document.addEventListener('keyup', (event) => { if (event.key === 'Shift') setShift(false); }, true);
  window.addEventListener('blur', () => setShift(false));

  function buildData(title, url) {
    const parsed = (() => {
      try {
        return new URL(url, location.origin);
      } catch (e) {
        return null;
      }
    })();
    const pathname = parsed ? parsed.pathname : location.pathname;
    const iidMatch = pathname.match(MR.MR_PATH_RE);
    // branch и author есть только в DOM самой страницы MR
    const onMrPage = MR.isMrPage() && MR.getMrUrl() === url;

    return {
      title,
      url,
      iid: iidMatch ? iidMatch[1] : '',
      project: MR.projectPathOf(pathname),
      branch: onMrPage ? MR.getSourceBranch() : '',
      author: onMrPage ? MR.getAuthor() : ''
    };
  }

  async function handleCopy(btn, event, title, url) {
    if (btn.disabled) return;
    const settings = await MR.getSettings();
    const template = settings.template || feature.defaults.template;
    const data = buildData(title, url);

    const text = MR.renderPlain(template, data);
    const html = settings.boldTitle ? MR.renderHtml(template, data) : null;

    const copied = await DevHelper.clipboard.write(text, html);
    if (!copied) {
      MR.flash(btn, 'Не удалось скопировать', true);
      return;
    }

    // Shift+клик инвертирует настройку «открывать Telegram»
    const shouldOpen = event && event.shiftKey ? !settings.openTelegram : settings.openTelegram;
    const topicUrl = MR.resolveTopicUrl(settings, url);

    if (shouldOpen && topicUrl) {
      DevHelper.telegram.open(topicUrl, settings.telegramApp);
      MR.flash(btn, 'Скопировано, открываю Telegram');
    } else if (shouldOpen && !topicUrl) {
      MR.flash(btn, 'Скопировано (топик не настроен)');
    } else {
      MR.flash(btn, 'Скопировано');
    }
  }

  // Кнопка в стиле GitLab UI (gl-button) — стили берутся у самого GitLab
  function buildButton() {
    const btn = document.createElement('button');
    btn.id = MR.BTN_ID;
    btn.type = 'button';
    btn.className = 'gl-button btn btn-md btn-default glmrh-page-btn has-tooltip';
    btn.setAttribute('data-placement', 'bottom');
    btn.setAttribute('data-container', 'body');

    const label = document.createElement('span');
    label.className = 'gl-button-text';
    btn.append(MR.buildIcon(MR.ICON_COPY), label);

    btn.addEventListener('click', (event) => handleCopy(btn, event, MR.getMrTitle(), MR.getMrUrl()));
    trackHover(btn);
    renderButton(btn);
    return btn;
  }

  Object.assign(MR, {
    BLOCKED_CONFLICTS,
    HINT_CONFLICTS,
    HINT_CONFLICTS_OTHER,
    blockReason,
    buildButton,
    handleCopy,
    renderAllButtons,
    renderButton,
    setBlocked,
    setTooltip,
    trackHover
  });
})();
