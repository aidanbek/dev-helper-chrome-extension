(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;
  const log = DevHelper.log;

  // Ряд кнопок встаёт между строкой «X requested to merge … into …» и вкладками MR.
  // Липкий дубль шапки (#js-merge-sticky-header) пропускаем.
  function findHeaderAnchor() {
    const candidates = document.querySelectorAll(
      '.merge-request-details .merge-request-tabs-container, .merge-request-tabs-holder, .merge-request-tabs-container'
    );
    for (const el of candidates) {
      if (!el.closest('#js-merge-sticky-header')) return el;
    }
    return null;
  }

  function ensureActions(anchor) {
    let actions = document.getElementById(MR.ACTIONS_ID);
    if (!actions) {
      actions = document.createElement('div');
      actions.id = MR.ACTIONS_ID;
      actions.className = 'glmrh-actions';
    }
    if (actions.nextElementSibling !== anchor) anchor.insertAdjacentElement('beforebegin', actions);
    return actions;
  }

  function removeById(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
  }

  function mount() {
    const showCopy = MR.showOnThisMr();
    const showJira = MR.jiraOnThisMr();
    if (!showCopy) removeById(MR.BTN_ID);
    if (!showJira) removeById(MR.JIRA_BTN_ID);

    let btn = document.getElementById(MR.BTN_ID);
    let jira = document.getElementById(MR.JIRA_BTN_ID);
    const anchor = findHeaderAnchor();

    MR.refreshConflicts(MR.getMrUrl());
    const conflicts = MR.hasConflicts();

    const stageInfo = MR.stageOnThisMr() ? MR.describeStage() : { hidden: true };
    const showStage = !stageInfo.hidden;
    if (!showStage) removeById(MR.STAGE_BTN_ID);

    MR.processStageRequest();
    MR.processPipelineRequest();

    const inHeader = !!anchor && (showCopy || showJira || showStage || conflicts || !!MR.requestNotice);

    if (inHeader) {
      const actions = ensureActions(anchor);

      if (showCopy) {
        if (!btn) btn = MR.buildButton();
        if (btn.parentElement !== actions) {
          btn.classList.remove('glmrh-floating');
          actions.prepend(btn);
          log('кнопка вставлена в шапку MR');
        }
      }
      if (showJira) {
        if (!jira) jira = MR.buildJiraButton();
        if (jira.parentElement !== actions) {
          actions.appendChild(jira);
          log('кнопка Jira вставлена в шапку MR');
        }
      }
      if (showStage) {
        const stage = document.getElementById(MR.STAGE_BTN_ID) || MR.buildStageButton(stageInfo);
        // Последней в ряду (за ней — только уведомление о заливке), даже если Jira включили позже
        const last = actions.lastElementChild;
        const onPlace = last === stage || (last && last.id === MR.REQUEST_NOTICE_ID && last.previousElementSibling === stage);
        if (!onPlace) {
          actions.appendChild(stage);
          log('кнопка «Создать MR на stage» вставлена в шапку MR');
        }
        MR.renderStageButton(stage, stageInfo);
      }
      MR.renderConflictWarning(conflicts ? actions : null, btn);
      MR.renderRequestNotice(actions);
    } else if (showCopy && !btn) {
      // Разметка GitLab не распознана — плавающая кнопка в правом нижнем углу (Jira без шапки не показываем)
      btn = MR.buildButton();
      btn.classList.add('glmrh-floating');
      document.body.appendChild(btn);
      log('шапка MR не найдена, кнопка вставлена плавающей');
    }

    if (!inHeader) {
      MR.renderConflictWarning(null);
      MR.renderRequestNotice(null);
    }

    const actions = document.getElementById(MR.ACTIONS_ID);
    if (actions && !actions.children.length) actions.remove();

    if (btn) {
      // Конфликты известны только на странице MR — в списке их не проверяем
      MR.setBlocked(btn, MR.blockReason(MR.getMrTitle(), MR.getMrUrl()) || (conflicts ? MR.BLOCKED_CONFLICTS : ''));
    }
    if (jira) MR.renderJiraButton(jira);
  }

  function unmount() {
    for (const id of [MR.BTN_ID, MR.JIRA_BTN_ID, MR.STAGE_BTN_ID, MR.CONFLICT_ID, MR.REQUEST_NOTICE_ID, MR.ACTIONS_ID, MR.SIZE_ID]) removeById(id);
  }

  Object.assign(MR, {
    findHeaderAnchor,
    mount,
    removeById,
    unmount
  });
})();
