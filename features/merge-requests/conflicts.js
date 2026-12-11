(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;

  // ---------- предупреждение о конфликтах ----------

  // Кнопка «Resolve conflicts» ведёт на /-/merge_requests/<iid>/conflicts и есть только при конфликтах.
  // Сам виджет GitLab опрашивает сервер, поэтому по DOM конфликт виден сразу и пропадает сразу.
  function domHasConflicts() {
    return !!document.querySelector('a[href*="/-/merge_requests/"][href$="/conflicts"]');
  }

  // Кнопки «Resolve conflicts» нет без прав на push и при свёрнутом списке проверок —
  // тогда спрашиваем widget.json (его же опрашивает виджет MR), не чаще раза в минуту
  const CONFLICTS_TTL = 60 * 1000;
  MR.conflictsState = { url: '', value: null, at: 0, pending: false };

  function refreshConflicts(url) {
    const state = MR.conflictsState;
    if (state.url === url && (state.pending || Date.now() - state.at < CONFLICTS_TTL)) return;

    const next = { url, value: state.url === url ? state.value : null, at: Date.now(), pending: true };
    MR.conflictsState = next;
    fetch(url + '/widget.json', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((data) => {
        if (MR.conflictsState !== next) return;
        next.pending = false;
        next.at = Date.now();
        if (data && typeof data.has_conflicts === 'boolean') next.value = data.has_conflicts;
        MR.sync();
      });
  }

  function hasConflicts() {
    if (!MR.isMrPage()) return false;
    if (domHasConflicts()) return true;
    return MR.conflictsState.url === MR.getMrUrl() && MR.conflictsState.value === true;
  }

  function buildConflictWarning() {
    const warning = document.createElement('span');
    warning.id = MR.CONFLICT_ID;
    warning.className = 'glmrh-conflict-warning has-tooltip';
    warning.setAttribute('role', 'status');
    warning.setAttribute('data-placement', 'bottom');
    warning.setAttribute('data-container', 'body');

    const label = document.createElement('span');
    label.textContent = 'Есть конфликты';
    warning.append(MR.buildIcon(MR.ICON_WARNING), label);
    return warning;
  }

  // Предупреждение в ряду кнопок, только пока конфликты есть: сразу после «Отправить на ревью»,
  // а если её нет (чужой MR) — первым в ряду
  function renderConflictWarning(actions, btn) {
    const existing = document.getElementById(MR.CONFLICT_ID);
    if (!actions) {
      if (existing) existing.remove();
      return;
    }
    const warning = existing || buildConflictWarning();
    // Своя MR — есть кнопка отправки на ревью; на чужой советовать «отправить на ревью» незачем
    const own = !!btn && btn.parentElement === actions;
    MR.setTooltip(warning, own ? MR.HINT_CONFLICTS : MR.HINT_CONFLICTS_OTHER);
    if (own) {
      if (warning.previousElementSibling !== btn) btn.insertAdjacentElement('afterend', warning);
    } else if (actions.firstElementChild !== warning) {
      actions.prepend(warning);
    }
  }

  Object.assign(MR, {
    hasConflicts,
    refreshConflicts,
    renderConflictWarning
  });
})();
