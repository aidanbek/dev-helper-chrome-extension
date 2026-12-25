// Фича «Merge requests»: метаданные и настройки по умолчанию.
(() => {
  'use strict';

  globalThis.DevHelper.registerFeature({
    id: 'mergeRequests',
    slug: 'merge-requests',
    title: 'Merge requests',
    description:
      'Кнопка «Отправить на ревью» на странице merge request и в списках MR: копирует название и ссылку, ' +
      'по желанию открывает топик в Telegram. Shift+клик инвертирует открытие Telegram. ' +
      'Над списком MR — быстрые фильтры: мои, без моих апрувов, убрать черновики. ' +
      'Кнопка «Открыть задачу в Jira» — по ключу задачи из ветки или названия MR. ' +
      'Апрувнутый MR (апрувы и все треды решены) гасит «Отправить на ревью» ' +
      'и открывает кнопку «Создать MR на stage». ' +
      'Под строкой «… requested to merge … into …» — размер MR: метка S / M / L / XL, файлы (изменено, добавлено, удалено) и строки +/−; ' +
      'у большого MR — вопрос, можно ли его разбить. ' +
      'Кнопки префиксов из настроек (например, blocking или nit) в форме комментария ставят префикс в начало комментария. ' +
      'В панели «Submit your review» у каждого черновика комментария — кнопка удаления. ' +
      'Черновики в диффе и тредах сворачиваются по одному и скрываются все сразу, их цвет — нейтральный. ' +
      'Мерж в защищённую ветку (main, master, production…) — только после подтверждения, её бейдж в шапке MR красный.',
    background: ['features/merge-requests/background.js'],
    // Content script регистрирует background на хостах из настройки hosts, к которым выдан доступ
    content: {
      sitesLabel: 'Адреса GitLab',
      sitesPlaceholder: 'gitlab.com',
      paths: ['/*/-/merge_requests*', '/dashboard/merge_requests*'],
      js: [
        'common/clipboard.js',
        'common/telegram.js',
        'common/rules.js',
        'features/merge-requests/feature.js',
        'features/merge-requests/page.js',
        'features/merge-requests/review-button.js',
        'features/merge-requests/jira-button.js',
        'features/merge-requests/stage.js',
        'features/merge-requests/conflicts.js',
        'features/merge-requests/size.js',
        'features/merge-requests/actions.js',
        'features/merge-requests/list.js',
        'features/merge-requests/list-filters.js',
        'features/merge-requests/comment-prefixes.js',
        'features/merge-requests/drafts.js',
        'features/merge-requests/draft-collapse.js',
        'features/merge-requests/merge-confirm.js',
        'features/merge-requests/content.js'
      ],
      css: ['features/merge-requests/content.css']
    },
    defaults: {
      enabled: true,
      hosts: [],
      myUsername: '',
      template: '{title}\n\n{url}',
      boldTitle: true,
      hotkey: true,
      listButtons: true,
      listFilters: true,
      openTelegram: true,
      telegramApp: true,
      defaultTopicUrl: '',
      rules: [],
      jiraButton: true,
      defaultJiraUrl: '',
      jiraRules: [],
      stageButton: true,
      defaultStageBranch: 'stage',
      stageRules: [],
      sizeBlock: true,
      // Пороги меток S / M / L / XL по изменённым строкам (+ и −)
      sizeThresholds: '100, 400, 1000',
      // Шаблоны путей (по строке или через запятую): эти файлы не входят в размер MR
      sizeIgnore: '',
      // Метки GitLab: MR с ними — массовая правка, большой размер не повод для вопроса
      sizeBulkLabels: '',
      minApprovals: 2,
      commentPrefixButtons: true,
      // color — цвет кнопки (#rrggbb), пусто — обычная серая кнопка GitLab
      commentPrefixes: [],
      commentPrefixBold: true,
      draftDeleteButtons: true,
      draftCollapseButtons: true,
      mergeConfirm: true,
      // Шаблоны через запятую, «*» — любые символы
      protectedBranches: 'main, master, production, prod, release/*'
    },
    // «main, release/*» -> ['main', 'release/*'] без пустых
    branchPatternList(value) {
      return DevHelper.splitList(value, { separator: /[\s,;]+/ });
    },
    // Префиксы комментариев из настройки: [{ name, color }] без пустых, повторов и двоеточий.
    commentPrefixList(value) {
      const items = Array.isArray(value) ? value : [];
      const prefixes = [];
      for (const item of items) {
        const name = String((item && item.name) || '').trim().replace(/:+$/, '');
        if (!name || prefixes.some((p) => p.name.toLowerCase() === name.toLowerCase())) continue;
        const color = /^#[0-9a-f]{6}$/i.test((item && item.color) || '') ? item.color.toLowerCase() : '';
        prefixes.push({ name, color });
      }
      return prefixes;
    },
    // Свой username у каждого — в экспорт «для команды» не попадает
    personal: ['myUsername']
  });
})();
