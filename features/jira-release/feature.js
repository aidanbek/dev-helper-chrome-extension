// Фича «Релизы Jira»: метаданные и настройки по умолчанию.
(() => {
  'use strict';

  globalThis.DevHelper.registerFeature({
    id: 'jiraRelease',
    slug: 'jira-release',
    title: 'Релизы Jira',
    description:
      'Фильтр по меткам над списком задач на странице релиза (Releases → версия): чипы меток задач релиза ' +
      'с числом задач, «без меток», «без обязательных меток» и «не для релиза» (Shift+клик — исключить метку, режим «ИЛИ / И»); ' +
      'метки задач и ссылки на MR в строках списка — клик по метке тоже фильтрует; копирование отфильтрованных задач ' +
      'и ссылка на тот же отбор в поиске Jira; задачи с метками не для релиза (автотесты, инструменты, документация) — ' +
      'отметка в строке и предупреждение над списком; чекбоксы в строках — отметить задачи для себя до перезагрузки страницы.',
    // Релиз — /projects/KEY/versions/ID или /jira/software/(c/)projects/KEY/versions/ID; в Jira-SPA на него
    // переходят без перезагрузки, поэтому скрипт загружается на всех страницах Jira и сам проверяет адрес
    content: {
      sitesLabel: 'Адреса Jira',
      sitesPlaceholder: 'example.atlassian.net',
      paths: ['/browse/*', '/jira/*', '/issues*', '/projects/*'],
      js: [
        'common/core.js',
        'common/text.js',
        'common/storage.js',
        'common/jira-api.js',
        'common/mr-links.js',
        'common/clipboard.js',
        'common/label-filter.js',
        'features/jira-release/feature.js',
        'features/jira-release/content.js'
      ],
      css: ['common/label-filter.css', 'features/jira-release/content.css']
    },
    defaults: {
      enabled: true,
      hosts: [],
      requiredLabels: '',
      excludedLabels: '',
      exemptTypes: '',
      rowLabels: true,
      rowMrLinks: true,
      rowChecklist: true,
      mrField: 'Merge Request'
    }
  });
})();
