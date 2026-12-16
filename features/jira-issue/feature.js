// Фича «Задачи Jira»: метаданные и настройки по умолчанию.
(() => {
  'use strict';

  globalThis.DevHelper.registerFeature({
    id: 'jiraIssue',
    slug: 'jira-issue',
    title: 'Задачи Jira',
    description:
      'Кнопка Telegram в задаче Jira (например, «Забронировать stage»): открывает чат Telegram с текстом по шаблону — ' +
      'проекты и ссылки MR из поля задачи, ключ задачи; в статусе из настроек или в любом. ' +
      'Кнопка «Залить на stage» в задаче Jira, пока задача в статусе «Тестирование»: открывает MR из поля задачи ' +
      'в GitLab, а там фича «Merge requests» проверяет его и открывает форму MR на stage. ' +
      'Кнопка «Pipeline ветки» в задаче с одной из заданных меток: открывает последний pipeline исходной ветки MR, ' +
      'чтобы запустить preview-окружение. ' +
      'Жёлтое предупреждение в задаче, если у неё нет ни одной обязательной метки, — во всех проектах или только в заданных, ' +
      'кроме типов задач без обязательных меток (например, эпиков и подзадач); ' +
      'красное — если у задачи с заполненным Fix versions метка не для релиза; ' +
      'жёлтое — если метки задачи не сходятся с проектами MR из поля задачи (правила в разделе «Jira»). ' +
      'На странице задачи — метки под названием в строках таблиц (Child work items эпика): все, обязательные — первыми, ' +
      'и фильтр по меткам над таблицей (Shift+клик — исключить метку, режим «ИЛИ / И»).',
    // Content script регистрирует background на хостах группы «Jira», к которым выдан доступ.
    // Задача открывается и отдельной страницей (/browse/KEY), и модальным окном на досках, в бэклоге и поиске
    content: {
      hostsFrom: 'jira',
      paths: ['/browse/*', '/jira/*', '/issues*'],
      js: [
        'common/jira-api.js',
        'common/mr-links.js',
        'common/mr-labels.js',
        'common/label-filter.js',
        'features/jira/feature.js',
        'features/jira-issue/feature.js',
        'features/jira-issue/content.js',
        'features/jira-issue/labels.js'
      ],
      css: ['common/label-filter.css', 'features/jira-issue/content.css']
    },
    defaults: {
      enabled: true,
      tgButton: true,
      tgLabel: 'Забронировать stage',
      tgStatus: 'Тестирование',
      tgChat: '',
      tgTemplate: '/stage_take {projects}',
      stageButton: true,
      stageStatus: 'Тестирование',
      pipelineButton: true,
      pipelineLabels: '',
      labelsField: 'Labels',
      labelsWarning: true,
      // Ключи проектов через запятую или пробел ("PRJ, SHOP"); пусто — все проекты
      labelsProjects: '',
      mrLabelsWarning: true,
      fixVersionsField: 'Fix versions',
      rowLabels: true,
      labelsFilter: true
    }
  });
})();
