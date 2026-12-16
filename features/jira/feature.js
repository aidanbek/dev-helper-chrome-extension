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
      'обязательные метки, метки не для релиза, типы задач без обязательных меток и метки проектов GitLab.',
    content: {
      sitesLabel: 'Адреса Jira',
      sitesPlaceholder: 'example.atlassian.net'
    },
    defaults: {
      hosts: [],
      mrField: 'Merge Request',
      requiredLabels: '',
      excludedLabels: '',
      exemptTypes: '',
      mrLabelRules: []
    }
  });
})();
