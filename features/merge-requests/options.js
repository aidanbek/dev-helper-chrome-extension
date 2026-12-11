// Фича «Merge requests»: поведение секции настроек сверх полей data-field — списки правил по проектам.
(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const feature = DevHelper.getFeature('mergeRequests');

  // Списки «путь проекта → значение»: data-rules="<имя>" в options.html, field — настройка в storage,
  // valueType — тип поля справа (ссылка или имя ветки)
  const RULE_LISTS = {
    topics: { field: 'rules', urlPlaceholder: 'https://t.me/c/2001234567/45', valueType: 'url' },
    jira: { field: 'jiraRules', urlPlaceholder: 'https://jira.example.com', valueType: 'url' },
    stage: { field: 'stageRules', urlPlaceholder: 'stage', valueType: 'text' }
  };

  // ---------- префиксы комментариев: имя, цвет, превью кнопки ----------

  const DEFAULT_PREFIX_COLOR = '#1f75cb';

  let prefixRowId = 0;

  function colorCell(column, value) {
    const toggle = document.createElement('div');
    toggle.className = 'checkbox';
    const colored = document.createElement('input');
    colored.type = 'checkbox';
    colored.className = 'prefix-colored';
    colored.id = 'mr-prefix-colored-' + ++prefixRowId;
    colored.checked = !!value;
    const label = document.createElement('label');
    label.htmlFor = colored.id;
    label.textContent = 'цвет';
    toggle.append(colored, label);

    const color = document.createElement('input');
    color.type = 'color';
    color.className = 'prefix-color';
    color.value = value || DEFAULT_PREFIX_COLOR;

    const preview = document.createElement('span');
    preview.className = 'prefix-preview';

    return { nodes: [toggle, color, preview], colored, color, preview, read: () => (colored.checked ? color.value : '') };
  }

  function renderPrefixPreview({ name, color }) {
    const text = name.input.value.trim().replace(/:+$/, '');
    const colored = color.colored.checked;
    color.color.disabled = !colored;
    color.preview.textContent = text || 'префикс';
    color.preview.classList.toggle('empty', !text);
    color.preview.style.setProperty('--prefix-color', colored ? color.color.value : '');
    color.preview.classList.toggle('colored', colored);
  }

  let ruleEditors = {};
  let prefixEditor = null;

  DevHelper.registerFeature({
    id: feature.id,
    options: {
      init(root) {
        root.querySelector('[data-action="reset-template"]').addEventListener('click', () => {
          root.querySelector('[data-field="template"]').value = feature.defaults.template;
        });
        ruleEditors = {};
        for (const [name, { urlPlaceholder, valueType }] of Object.entries(RULE_LISTS)) {
          ruleEditors[name] = DevHelper.listEditor(root.querySelector('[data-rules="' + name + '"]'), {
            columns: [
              { key: 'project', placeholder: 'group/subgroup/project' },
              { key: 'url', type: valueType, spellcheck: false, placeholder: urlPlaceholder }
            ],
            removeTitle: 'Удалить правило',
            keep: (rule) => rule.project && rule.url
          });
        }
        root.querySelectorAll('[data-add-rule]').forEach((button) => {
          button.addEventListener('click', () => ruleEditors[button.dataset.addRule].add());
        });
        prefixEditor = DevHelper.listEditor(root.querySelector('[data-prefixes]'), {
          columns: [
            { key: 'name', className: 'prefix-name', placeholder: 'nit', spellcheck: false },
            { key: 'color', render: colorCell }
          ],
          rowClass: 'row prefix-row',
          removeTitle: 'Удалить префикс',
          onRow: renderPrefixPreview
        });
        root.querySelector('[data-add-prefix]').addEventListener('click', () => prefixEditor.add());
      },

      load(root, values) {
        for (const [name, { field }] of Object.entries(RULE_LISTS)) ruleEditors[name].set(values[field]);
        prefixEditor.set(feature.commentPrefixList(values.commentPrefixes));
      },

      collect(root) {
        const values = {};
        for (const [name, { field }] of Object.entries(RULE_LISTS)) values[field] = ruleEditors[name].values();

        values.commentPrefixes = feature.commentPrefixList(prefixEditor.values());

        // Числовое поле приходит строкой; пустое или кривое — порог по умолчанию
        const approvals = parseInt(root.querySelector('[data-field="minApprovals"]').value, 10);
        values.minApprovals = Number.isFinite(approvals) && approvals >= 0
          ? approvals
          : feature.defaults.minApprovals;
        return values;
      }
    }
  });
})();
