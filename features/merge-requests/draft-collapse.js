(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;

  const NOTE_SELECTOR = '.draft-note';
  const ACTIONS_SELECTOR = '.note-actions';
  const COUNT_SELECTOR = '[data-testid="reviewer-drawer-drafts-count-badge"]';
  const TOGGLE_CLASS = 'glmrh-draft-toggle';
  const TOGGLE_ALL_CLASS = 'glmrh-drafts-toggle-all';
  const COLLAPSED_ATTR = 'data-glmrh-draft-collapsed';
  const HIDDEN_ATTR = 'data-glmrh-drafts-hidden';
  const PANEL_LINK_SELECTOR = '.pending-review-item [data-testid="preview-item-header"]';
  const BTN_CLASS = 'btn btn-default btn-md gl-button btn-icon ';

  let hidden = false;
  const collapsedIds = new Set();

  function buildButton(className, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = BTN_CLASS + className;
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
      mountDraftCollapse();
    });
    return btn;
  }

  function show(btn, icon, hint, expanded) {
    if (btn.dataset.icon === icon) return;
    btn.dataset.icon = icon;
    btn.replaceChildren(MR.buildIcon(icon));
    btn.title = hint;
    btn.setAttribute('aria-label', hint);
    btn.setAttribute('aria-expanded', String(expanded));
  }

  function toggleDraft(id) {
    if (!collapsedIds.delete(id)) collapsedIds.add(id);
  }

  function toggleAll() {
    hidden = !hidden;
  }

  function mountToggle(note) {
    const actions = note.querySelector(ACTIONS_SELECTOR);
    if (!actions || !note.id) return;
    let btn = actions.querySelector('.' + TOGGLE_CLASS);
    if (!btn) {
      btn = buildButton('btn-default-tertiary note-action-button ' + TOGGLE_CLASS, () => toggleDraft(note.id));
      actions.append(btn);
    }
    const collapsed = collapsedIds.has(note.id);
    note.toggleAttribute(COLLAPSED_ATTR, collapsed);
    if (collapsed) show(btn, MR.ICON_CHEVRON_RIGHT, 'Развернуть черновик', false);
    else show(btn, MR.ICON_CHEVRON_DOWN, 'Свернуть черновик', true);
  }

  function mountToggleAll() {
    const reviewButtons = Array.from(document.querySelectorAll(COUNT_SELECTOR), (count) => count.closest('button'))
      .filter(Boolean);
    for (const btn of document.querySelectorAll('.' + TOGGLE_ALL_CLASS)) {
      if (!reviewButtons.includes(btn.previousElementSibling)) btn.remove();
    }
    for (const reviewButton of reviewButtons) {
      let btn = reviewButton.nextElementSibling;
      if (!btn || !btn.classList.contains(TOGGLE_ALL_CLASS)) {
        btn = buildButton(TOGGLE_ALL_CLASS, toggleAll);
        reviewButton.after(btn);
      }
      if (hidden) show(btn, MR.ICON_EYE, 'Показать черновики', false);
      else show(btn, MR.ICON_EYE_SLASH, 'Скрыть все черновики', true);
    }
  }

  function mountDraftCollapse() {
    document.documentElement.toggleAttribute(HIDDEN_ATTR, hidden);
    document.querySelectorAll(NOTE_SELECTOR).forEach(mountToggle);
    mountToggleAll();
  }

  function unmountDraftCollapse() {
    document.documentElement.removeAttribute(HIDDEN_ATTR);
    document.querySelectorAll('.' + TOGGLE_CLASS + ', .' + TOGGLE_ALL_CLASS).forEach((btn) => btn.remove());
    document.querySelectorAll('[' + COLLAPSED_ATTR + ']').forEach((note) => note.removeAttribute(COLLAPSED_ATTR));
  }

  document.addEventListener('click', (event) => {
    if (!document.documentElement.hasAttribute(HIDDEN_ATTR)) return;
    if (!(event.target instanceof Element) || !event.target.closest(PANEL_LINK_SELECTOR)) return;
    hidden = false;
    mountDraftCollapse();
  }, true);

  Object.assign(MR, {
    mountDraftCollapse,
    unmountDraftCollapse
  });
})();
