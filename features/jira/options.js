(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const feature = DevHelper.getFeature('jira');

  let rulesEditor = null;

  DevHelper.registerFeature({
    id: feature.id,
    options: {
      init(root) {
        rulesEditor = DevHelper.listEditor(root.querySelector('[data-mr-label-rules]'), {
          columns: [
            { key: 'project', placeholder: 'group/subgroup/project', spellcheck: false },
            { key: 'label', className: 'mr-label', placeholder: 'метка проекта', spellcheck: false },
            { key: 'area', className: 'mr-area', placeholder: 'метка области', spellcheck: false }
          ],
          removeTitle: 'Удалить правило',
          keep: (rule) => rule.project && rule.label
        });
        root.querySelector('[data-add-mr-label-rule]').addEventListener('click', () => rulesEditor.add());
      },

      load(root, values) {
        rulesEditor.set(values.mrLabelRules);
      },

      collect() {
        return { mrLabelRules: rulesEditor.values() };
      }
    }
  });
})();
