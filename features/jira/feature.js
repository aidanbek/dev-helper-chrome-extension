// Группа «Jira»: общие настройки фич «Задачи Jira» и «Релизы Jira».
(() => {
  'use strict';

  globalThis.DevHelper.registerFeature({
    id: 'jira',
    slug: 'jira',
    kind: 'group',
    title: 'Jira',
    description:
      'Общие настройки фич «Задачи Jira» и «Релизы Jira»: адреса Jira, поле со ссылкой на MR, ' +
      'метки не для релиза, типы задач без обязательных меток и метки проектов GitLab — они же обязательные метки.',
    content: {
      sitesLabel: 'Адреса Jira',
      sitesPlaceholder: 'example.atlassian.net'
    },
    defaults: {
      hosts: [],
      mrField: 'Merge Request',
      excludedLabels: '',
      exemptTypes: '',
      mrLabelRules: []
    }
  });
})();
