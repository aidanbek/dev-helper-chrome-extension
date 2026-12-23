(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;
  const log = DevHelper.log;

  const DRAFT_ITEM_SELECTOR = '.pending-review-item';
  const DRAFT_LINK_SELECTOR = '[data-testid="preview-item-header"]';
  const DRAFT_BTN_CLASS = 'glmrh-draft-delete';
  const DRAFT_ARMED_CLASS = 'glmrh-draft-armed';
  const RESET_DELAY = 4000;
  const HINT = 'Удалить этот черновик комментария';

  const ERRORS = {
    failed: 'GitLab не удалил черновик',
    unsupported: 'Черновик не найден в данных страницы: обновите страницу, а если не поможет — версия GitLab не поддерживается',
    unavailable: 'Расширение недоступно: обновите страницу'
  };

  function show(btn, text, hint) {
    btn.querySelector('.gl-button-text').textContent = text;
    btn.title = hint;
    btn.setAttribute('aria-label', hint);
  }

  function reset(btn) {
    clearTimeout(btn._glmrhReset);
    btn.disabled = false;
    btn.classList.remove(DRAFT_ARMED_CLASS);
    show(btn, '', HINT);
  }

  function resetLater(btn) {
    clearTimeout(btn._glmrhReset);
    btn._glmrhReset = setTimeout(() => reset(btn), RESET_DELAY);
  }

  async function request(type, token) {
    try {
      return await chrome.runtime.sendMessage({ type, token });
    } catch (e) {
      return 'unavailable';
    }
  }

  async function deleteDraft(btn, item) {
    clearTimeout(btn._glmrhReset);
    btn.disabled = true;
    show(btn, 'Удаляю…', HINT);
    item.dataset.glmrhDraft = crypto.randomUUID();
    const status = await request('mergeRequests.deleteDraft', item.dataset.glmrhDraft);
    delete item.dataset.glmrhDraft;
    if (status === 'deleted') return;

    log('черновик комментария не удалён:', status);
    reset(btn);
    show(btn, 'Не удалось', ERRORS[status] || ERRORS.unavailable);
    resetLater(btn);
  }

  function buildDeleteButton(item) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gl-button btn btn-sm btn-default btn-default-tertiary ' + DRAFT_BTN_CLASS;
    const text = document.createElement('span');
    text.className = 'gl-button-text';
    btn.append(MR.buildIcon(MR.ICON_REMOVE), text);
    reset(btn);

    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.detail > 1) return;
      if (btn.classList.contains(DRAFT_ARMED_CLASS)) {
        deleteDraft(btn, item);
        return;
      }
      btn.classList.add(DRAFT_ARMED_CLASS);
      show(btn, 'Удалить?', 'Нажмите ещё раз, чтобы удалить черновик: отменить удаление нельзя');
      resetLater(btn);
    });
    return btn;
  }

  async function revealDraft(item) {
    const token = crypto.randomUUID();
    item.dataset.glmrhDraftReveal = token;
    const status = await request('mergeRequests.revealDraft', token);
    if (item.dataset.glmrhDraftReveal === token) delete item.dataset.glmrhDraftReveal;
    log('переход к черновику:', status);
  }

  document.addEventListener('click', (event) => {
    if (!MR.enabled || !MR.isMrPage()) return;
    const link = event.target instanceof Element && event.target.closest(DRAFT_LINK_SELECTOR);
    const item = link && link.closest(DRAFT_ITEM_SELECTOR);
    if (item) revealDraft(item);
  });

  function mountDraftButtons() {
    for (const item of document.querySelectorAll(DRAFT_ITEM_SELECTOR)) {
      if (!item.querySelector('.' + DRAFT_BTN_CLASS)) item.append(buildDeleteButton(item));
    }
  }

  function unmountDraftButtons() {
    document.querySelectorAll('.' + DRAFT_BTN_CLASS).forEach((btn) => btn.remove());
  }

  Object.assign(MR, {
    mountDraftButtons,
    unmountDraftButtons
  });
})();
