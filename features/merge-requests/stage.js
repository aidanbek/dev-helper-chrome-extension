(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;
  const feature = DevHelper.getFeature('mergeRequests');
  const log = DevHelper.log;

  // ---------- апрув MR ----------

  // Всё берём из DOM страницы MR, без запросов: GitLab сам перерисовывает виджет апрувов
  // и счётчик тредов, а MutationObserver подхватывает изменения сразу.
  // Апрувнутый MR гасит «Отправить на ревью» и открывает «Создать MR на stage»

  function textOf(el) {
    return (el && el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  // Сводка виджета апрувов: «Approved by» и аватары одобривших (у пользователя без аватара — identicon).
  // null — виджета нет на странице (он есть только на вкладке Overview)
  function readApprovals() {
    const summary = document.querySelector('[data-testid="approvals-summary-content"], .approvals-summary');
    if (!summary) return null;
    const users = new Set();
    summary.querySelectorAll('img.avatar, .gl-avatar').forEach((el) => {
      const link = el.closest('a[href]');
      users.add(link ? link.getAttribute('href') : el);
    });
    return users.size;
  }

  // Счётчик в шапке MR: «3 open threads» / «3 unresolved threads» / «All threads resolved!», в старых версиях «2/5 threads resolved».
  // Язык интерфейса любой — смотрим только на числа. null — обсуждения ещё не загружены
  function readUnresolved() {
    const counter = document.querySelector('[data-testid="discussions-counter-text"], .discussions-counter');
    if (!counter) {
      // Счётчика нет и когда в MR нет ни одного resolvable-треда — но это ясно, только если обсуждения уже на странице
      return document.querySelector('#notes-list, .main-notes-list') ? 0 : null;
    }
    const text = textOf(counter);
    const ratio = text.match(/(\d+)\s*\/\s*(\d+)/);
    if (ratio) return Math.max(0, Number(ratio[2]) - Number(ratio[1]));
    const count = text.match(/\d+/);
    return count ? Number(count[0]) : 0;
  }

  // На вкладках Changes / Commits виджета апрувов может не быть — помним последнее увиденное по этому MR
  let approvalSeen = { url: '', approvals: null, unresolved: null };

  function readApprovalState(url) {
    if (approvalSeen.url !== url) approvalSeen = { url, approvals: null, unresolved: null };
    const approvals = readApprovals();
    const unresolved = readUnresolved();
    if (approvals !== null) approvalSeen.approvals = approvals;
    if (unresolved !== null) approvalSeen.unresolved = unresolved;
    return approvalSeen;
  }

  function minApprovals() {
    const value = parseInt((MR.settings || feature.defaults).minApprovals, 10);
    return Number.isFinite(value) && value >= 0 ? value : feature.defaults.minApprovals;
  }

  // MR апрувнут: апрувов не меньше порога и нет нерешённых тредов.
  // blockers — что мешает так считать; пока данных нет на странице, MR апрувнутым не считается
  function describeApproval(url) {
    const seen = readApprovalState(url);
    const need = minApprovals();
    const blockers = [];
    if (need > 0 && seen.approvals === null) blockers.push('апрувы не видны — откройте вкладку Overview');
    else if (seen.approvals < need) blockers.push('апрувов ' + seen.approvals + ' из ' + need);
    if (seen.unresolved === null) blockers.push('треды ещё не загрузились — откройте вкладку Overview');
    else if (seen.unresolved) blockers.push('нерешённых тредов: ' + seen.unresolved);
    const known = !(need > 0 && seen.approvals === null) && seen.unresolved !== null;
    return { approved: !blockers.length, known, approvals: seen.approvals, blockers };
  }

  // ---------- кнопка «Создать MR на stage» ----------

  const HINT_STAGE_FORK = 'MR из форка — создайте MR на stage вручную';

  // «X requested to merge <source> into <target>»: цель — второй .ref-container шапки (липкий дубль пропускаем)
  function getTargetBranch() {
    const explicit = MR.firstText(['[data-testid="target-branch"]', '.js-target-branch']);
    if (explicit) return explicit;
    const refs = Array.from(document.querySelectorAll('.ref-container'))
      .filter((el) => !el.closest('#js-merge-sticky-header'));
    return textOf(refs[1]);
  }

  function stageBranchFor(url) {
    const current = MR.settings || feature.defaults;
    return DevHelper.rules.resolve(current.stageRules, current.defaultStageBranch, url);
  }

  // https://gitlab.example.com/group/project/-/merge_requests/new?merge_request[source_branch]=…&merge_request[target_branch]=stage
  function newMrUrl(mrUrl, source, target) {
    const u = new URL(mrUrl);
    const params = new URLSearchParams({
      'merge_request[source_branch]': source,
      'merge_request[target_branch]': target
    });
    return u.origin + '/' + MR.projectPathOf(u.pathname) + '/-/merge_requests/new?' + params;
  }

  // url — можно создавать; иначе reason — что мешает.
  // hidden — кнопку не показываем: ветки в шапке не нашлись или MR и так нацелен в stage.
  // pending — апрувы или треды ещё не прочитаны со страницы, ответ может измениться
  function describeStage() {
    const mrUrl = MR.getMrUrl();
    const target = stageBranchFor(mrUrl);
    const source = MR.getSourceBranch();
    if (!target || !source) return { hidden: true, reason: 'не удалось определить ветки MR' };
    if (getTargetBranch() === target) return { hidden: true, reason: 'MR и так нацелен в ' + target };

    const label = 'Создать MR на ' + target;
    // У MR из форка исходная ветка в шапке — «namespace/project:branch»; двоеточие в имени ветки git не допускает
    if (source.includes(':')) return { label, hint: HINT_STAGE_FORK, reason: HINT_STAGE_FORK };

    const approval = describeApproval(mrUrl);
    const blockers = [];
    if (MR.isDraftTitle(MR.getMrTitle())) blockers.push('MR в статусе Draft');
    if (MR.hasConflicts()) blockers.push('есть конфликты с целевой веткой');
    blockers.push(...approval.blockers);
    if (blockers.length) {
      const reason = blockers.join(', ');
      return { label, hint: 'Пока нельзя: ' + reason, reason, pending: !approval.known };
    }

    return {
      label,
      url: newMrUrl(mrUrl, source, target),
      hint: 'Открыть форму нового MR: ' + source + ' → ' + target
    };
  }

  // Как у Jira: пишем только при изменении, иначе MutationObserver зациклил бы sync
  function renderStageButton(link, info = describeStage()) {
    const { url, hint, label } = info;
    if (url) {
      if (link.getAttribute('href') !== url) link.setAttribute('href', url);
    } else if (link.hasAttribute('href')) {
      link.removeAttribute('href');
    }
    const text = link.querySelector('.gl-button-text');
    if (label && text.textContent !== label) text.textContent = label;
    if (label && link.getAttribute('aria-label') !== label) link.setAttribute('aria-label', label);
    link.classList.toggle('glmrh-disabled', !url);
    link.setAttribute('aria-disabled', String(!url));
    MR.setTooltip(link, hint || '');
  }

  function buildStageButton(info) {
    const link = document.createElement('a');
    link.id = MR.STAGE_BTN_ID;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'gl-button btn btn-md btn-default has-tooltip';
    link.setAttribute('data-placement', 'bottom');
    link.setAttribute('data-container', 'body');

    const label = document.createElement('span');
    label.className = 'gl-button-text';
    link.append(MR.buildIcon(MR.ICON_MERGE_REQUEST), label);

    renderStageButton(link, info);
    return link;
  }

  // ---------- «Залить на stage» из Jira ----------

  // Jira открывает MR с меткой DevHelper.STAGE_HASH. Ждём, пока со страницы прочитаются апрувы и треды,
  // и по условиям «Создать MR на stage» переходим в форму нового MR или пишем в шапке, что мешает
  const STAGE_REQUEST_WAIT = 20 * 1000;
  // Виджет MR дорисовывается частями: конфликты (merge checks) могут появиться чуть позже апрувов —
  // переходим, только если условия выполнены и не поменялись за это время
  const STAGE_REQUEST_SETTLE = 1500;
  const STAGE_REQUEST_POLL = 500;

  let stageRequest = null; // { url, since, readyAt, timer }
  MR.requestNotice = null; // { url, text }

  // Метку сразу убираем из адреса, чтобы обновление страницы не повторило переход
  function takeStageRequest() {
    if (!MR.isMrPage() || location.hash !== DevHelper.STAGE_HASH) return;
    stageRequest = { url: MR.getMrUrl(), since: Date.now(), readyAt: 0, timer: 0 };
    MR.requestNotice = null;
    history.replaceState(history.state, '', location.pathname + location.search);
    log('MR открыт из Jira для заливки на stage');
  }

  // Повторная проверка по таймеру: к концу ожидания DOM может больше не меняться
  function recheckStageRequest(request) {
    if (request.timer) return;
    request.timer = setTimeout(() => {
      request.timer = 0;
      MR.sync();
    }, STAGE_REQUEST_POLL);
  }

  function processStageRequest() {
    const url = MR.getMrUrl();
    if (MR.requestNotice && MR.requestNotice.url !== url) MR.requestNotice = null;
    const request = stageRequest;
    if (!request) return;
    if (request.url !== url) {
      stageRequest = null;
      return;
    }

    const info = describeStage();
    const now = Date.now();
    if (info.url) {
      if (!request.readyAt) request.readyAt = now;
      if (now - request.readyAt >= STAGE_REQUEST_SETTLE) {
        stageRequest = null;
        log('открываю форму MR на stage');
        location.assign(info.url);
        return;
      }
      recheckStageRequest(request);
      return;
    }

    request.readyAt = 0;
    if (info.pending && now - request.since < STAGE_REQUEST_WAIT) {
      recheckStageRequest(request);
      return;
    }
    stageRequest = null;
    MR.requestNotice = { url, text: 'Залить на stage нельзя: ' + info.reason };
    log(MR.requestNotice.text);
  }

  // Причина — текстом прямо в ряду кнопок (не в тултипе): её ждут сразу после перехода из Jira
  function renderRequestNotice(actions) {
    const existing = document.getElementById(MR.REQUEST_NOTICE_ID);
    if (!actions || !MR.requestNotice) {
      if (existing) existing.remove();
      return;
    }
    let notice = existing;
    if (!notice) {
      notice = document.createElement('span');
      notice.id = MR.REQUEST_NOTICE_ID;
      notice.className = 'glmrh-conflict-warning';
      notice.setAttribute('role', 'alert');
      notice.append(MR.buildIcon(MR.ICON_WARNING), document.createElement('span'));
    }
    const text = notice.lastElementChild;
    if (text.textContent !== MR.requestNotice.text) text.textContent = MR.requestNotice.text;
    if (actions.lastElementChild !== notice) actions.appendChild(notice);
  }

  // ---------- «Pipeline ветки» из Jira ----------

  // Jira открывает MR с меткой DevHelper.PIPELINE_HASH: в задаче есть только ссылка на MR, а ветку знает шапка MR.
  // Ждём, пока она появится, и переходим на последний pipeline ветки — там запускают preview-окружение
  const PIPELINE_REQUEST_WAIT = 10 * 1000;

  let pipelineRequest = null; // { url, since, timer }

  // Как у stage: метку сразу убираем, чтобы обновление страницы не повторило переход
  function takePipelineRequest() {
    if (!MR.isMrPage() || location.hash !== DevHelper.PIPELINE_HASH) return;
    pipelineRequest = { url: MR.getMrUrl(), since: Date.now(), timer: 0 };
    MR.requestNotice = null;
    history.replaceState(history.state, '', location.pathname + location.search);
    log('MR открыт из Jira для перехода на pipeline ветки');
  }

  // https://gitlab.example.com/group/project/-/pipelines/feature/PROJ-1/latest — ветка со слешами без кодирования «/»
  function latestPipelineUrl(mrUrl, branch) {
    const u = new URL(mrUrl);
    const ref = branch.split('/').map(encodeURIComponent).join('/');
    return u.origin + '/' + MR.projectPathOf(u.pathname) + '/-/pipelines/' + ref + '/latest';
  }

  function processPipelineRequest() {
    const request = pipelineRequest;
    if (!request) return;
    const url = MR.getMrUrl();
    if (request.url !== url) {
      pipelineRequest = null;
      return;
    }

    const source = MR.getSourceBranch();
    let reason = '';
    if (!source) {
      if (Date.now() - request.since < PIPELINE_REQUEST_WAIT) {
        if (!request.timer) {
          request.timer = setTimeout(() => {
            request.timer = 0;
            MR.sync();
          }, STAGE_REQUEST_POLL);
        }
        return;
      }
      reason = 'не удалось определить исходную ветку MR';
    } else if (source.includes(':')) {
      // «namespace/project:branch» — pipeline ветки в форке, а не в этом проекте
      reason = 'MR из форка — откройте pipeline ветки в форке';
    }

    pipelineRequest = null;
    if (reason) {
      MR.requestNotice = { url, text: 'Открыть pipeline ветки нельзя: ' + reason };
      log(MR.requestNotice.text);
      return;
    }
    log('открываю последний pipeline ветки', source);
    location.replace(latestPipelineUrl(url, source));
  }

  Object.assign(MR, {
    buildStageButton,
    describeApproval,
    describeStage,
    getTargetBranch,
    processPipelineRequest,
    processStageRequest,
    renderRequestNotice,
    renderStageButton,
    takePipelineRequest,
    takeStageRequest,
    textOf
  });
})();
