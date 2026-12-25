// Фича «Merge requests»: кнопка копирования на странице MR и в списках MR.
(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;
  const feature = DevHelper.getFeature('mergeRequests');
  const log = DevHelper.log;

  // ---------- жизненный цикл ----------

  // До загрузки настроек ничего не вставляем — иначе у выключенной фичи мелькнёт кнопка
  MR.settings = null;
  MR.enabled = false;
  let listButtonsEnabled = feature.defaults.listButtons;
  let listFiltersEnabled = feature.defaults.listFilters;
  let hotkeyEnabled = feature.defaults.hotkey;
  let jiraButtonEnabled = feature.defaults.jiraButton;
  let stageButtonEnabled = feature.defaults.stageButton;
  let prefixButtonsEnabled = feature.defaults.commentPrefixButtons;
  let draftButtonsEnabled = feature.defaults.draftDeleteButtons;
  let draftCollapseEnabled = feature.defaults.draftCollapseButtons;
  MR.mergeConfirmEnabled = feature.defaults.mergeConfirm;
  let sizeBlockEnabled = feature.defaults.sizeBlock;
  MR.myUsernames = [];

  function showOnThisMr() {
    return MR.enabled && MR.isMrPage() && MR.isOwnMr(MR.getAuthorUsername());
  }

  // Задачу полезно открыть и при ревью чужой MR — фильтр «Только мои MR» не применяем
  function jiraOnThisMr() {
    return MR.enabled && MR.isMrPage() && jiraButtonEnabled;
  }

  // MR на stage создаёт и тот, кто мержит чужую MR, — фильтр «Только мои MR» не применяем
  function stageOnThisMr() {
    return MR.enabled && MR.isMrPage() && stageButtonEnabled;
  }

  // Размер MR важен и автору, и ревьюеру — фильтр «Только мои MR» не применяем
  function sizeOnThisMr() {
    return MR.enabled && MR.isMrPage() && sizeBlockEnabled;
  }

  // Префиксы нужны как раз на ревью чужих MR — фильтр «Только мои MR» не применяем
  function prefixesOnThisMr() {
    return MR.enabled && MR.isMrPage() && prefixButtonsEnabled;
  }

  function draftsOnThisMr() {
    return MR.enabled && MR.isMrPage() && draftButtonsEnabled;
  }

  function draftCollapseOnThisMr() {
    return MR.enabled && MR.isMrPage() && draftCollapseEnabled;
  }

  function applySettings(values) {
    MR.settings = { ...(MR.settings || feature.defaults), ...values };
    if ('enabled' in values) MR.enabled = !!values.enabled;
    if ('hotkey' in values) hotkeyEnabled = !!values.hotkey;
    if ('listButtons' in values) listButtonsEnabled = !!values.listButtons;
    if ('listFilters' in values) listFiltersEnabled = !!values.listFilters;
    if ('jiraButton' in values) jiraButtonEnabled = !!values.jiraButton;
    if ('stageButton' in values) stageButtonEnabled = !!values.stageButton;
    if ('commentPrefixButtons' in values) prefixButtonsEnabled = !!values.commentPrefixButtons;
    if ('draftDeleteButtons' in values) draftButtonsEnabled = !!values.draftDeleteButtons;
    if ('draftCollapseButtons' in values) draftCollapseEnabled = !!values.draftCollapseButtons;
    if ('mergeConfirm' in values) MR.mergeConfirmEnabled = !!values.mergeConfirm;
    if ('sizeBlock' in values) sizeBlockEnabled = !!values.sizeBlock;
    if ('protectedBranches' in values) MR.protectedPatterns = MR.branchPatterns(values.protectedBranches);
    if ('myUsername' in values) {
      MR.myUsernames = MR.parseUsernames(values.myUsername);
      // Фильтр поменялся — перестраиваем кнопки списка с нуля
      MR.unmountListButtons();
    }
  }

  function render() {
    // Предупреждение о конфликтах — на любом MR, даже если обе кнопки скрыты
    if (MR.enabled && MR.isMrPage()) {
      MR.takeStageRequest();
      MR.takePipelineRequest();
      MR.mount();
      MR.mountSize();
      MR.renderProtectedBadges();
      MR.renderProtectedMerge();
    }
    else {
      MR.unmount();
      MR.unmountProtectedBadges();
      MR.closeMergeConfirm();
    }
    if (prefixesOnThisMr()) MR.mountPrefixes();
    else MR.unmountPrefixes();
    if (draftsOnThisMr()) MR.mountDraftButtons();
    else MR.unmountDraftButtons();
    if (draftCollapseOnThisMr()) MR.mountDraftCollapse();
    else MR.unmountDraftCollapse();
    if (MR.enabled && listButtonsEnabled) MR.mountListButtons();
    else MR.unmountListButtons();
    if (MR.enabled && listFiltersEnabled) MR.mountListFilters();
    else MR.unmountListFilters();
  }

  // GitLab перерисовывает шапку и список — держим кнопки на месте.
  // characterData — Vue меняет название MR («Draft: …» после «Mark as ready») правкой текстового узла
  const { sync } = DevHelper.mountFeature({
    feature,
    onSettings(values, changes, initial) {
      applySettings(changes);
      // Telegram, топики, Jira, stage — меняют название и ссылки уже вставленных кнопок
      if (!initial) MR.renderAllButtons();
    },
    render
  });

  // ---------- горячая клавиша Alt+Shift+C ----------

  let lastCopyAt = 0;

  function copyCurrentMr() {
    if (!showOnThisMr()) return;
    // Команда из background и локальный keydown могут прийти оба — не дублируем
    if (Date.now() - lastCopyAt < 700) return;
    lastCopyAt = Date.now();

    MR.mount();
    const btn = document.getElementById(MR.BTN_ID);
    if (btn && !btn.disabled) MR.handleCopy(btn, null, MR.getMrTitle(), MR.getMrUrl());
  }

  document.addEventListener('keydown', (event) => {
    if (!MR.enabled || !hotkeyEnabled) return;
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
    if ((event.code || '') !== 'KeyC') return;
    event.preventDefault();
    copyCurrentMr();
  }, true);

  try {
    chrome.runtime.onMessage.addListener((message) => {
      if (message && message.type === 'command' && message.command === 'copy-mr') copyCurrentMr();
    });
  } catch (e) { /* messaging недоступен — остаётся локальный keydown */ }

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      setTimeout(sync, 50);
      return result;
    };
  }
  window.addEventListener('popstate', () => setTimeout(sync, 50));
  // Вернулись на вкладку — конфликты могли появиться или уйти, пока нас не было
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    MR.conflictsState.at = 0;
    MR.diffsCache.expire();
    MR.labelsCache.expire();
    sync();
  });

  // GitLab дорисовывает содержимое асинхронно — несколько повторных попыток
  [0, 300, 1000, 2500].forEach((delay) => setTimeout(sync, delay));

  log('Merge requests: загружен на', location.pathname, '| MR-страница:', MR.isMrPage());
  sync();

  Object.assign(MR, {
    jiraOnThisMr,
    showOnThisMr,
    sizeOnThisMr,
    stageOnThisMr,
    sync
  });
})();
