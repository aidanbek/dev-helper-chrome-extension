// Фича «Переходы»: список правил и проверка ссылки в настройках.
(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const feature = DevHelper.getFeature('redirects');

  const CHECK_HINT = 'Вставьте адрес — здесь появятся ссылки по текущим правилам (без сохранения).';

  let editor = null;

  function renderCheck(root) {
    const value = root.querySelector('#redirects-check').value.trim();
    const result = root.querySelector('[data-check-result]');
    result.textContent = '';
    result.classList.remove('error');
    if (!value) {
      result.textContent = CHECK_HINT;
      return;
    }

    const found = DevHelper.redirects.resolveAll(editor.values(), value);
    if (!found.length) {
      result.textContent = 'Ни одно правило не подошло.';
      result.classList.add('error');
      return;
    }
    for (const { title, url } of found) {
      const line = document.createElement('div');
      line.textContent = title + ' → ' + url;
      result.append(line);
    }
  }

  // Кривой шаблон или ссылку подсвечиваем сразу — иначе правило молча не сработает
  function validateRow({ page: { input: page }, target: { input: target } }) {
    const compiled = DevHelper.redirects.compilePage(page.value);
    page.classList.toggle('invalid', !!page.value.trim() && !compiled);
    target.classList.toggle('invalid', !!target.value.trim() &&
      !DevHelper.redirects.isValidTarget(target.value, compiled ? compiled.names : null));
  }

  DevHelper.registerFeature({
    id: feature.id,
    options: {
      init(root) {
        editor = DevHelper.listEditor(root.querySelector('[data-rules="redirects"]'), {
          columns: [
            { key: 'title', spellcheck: false, placeholder: 'Открыть в админке', title: 'Текст пункта в контекстном меню' },
            {
              key: 'page',
              className: 'project',
              spellcheck: false,
              placeholder: '{env}.example.com/product/*-{id:num}',
              title: 'Хост и путь страницы: {имя} — сегмент, {имя:num} — число, * — любые символы внутри сегмента'
            },
            {
              key: 'target',
              className: 'url',
              spellcheck: false,
              placeholder: 'https://{env}-admin.example.com/products/{id}',
              title: 'Ссылка с переменными из шаблона страницы'
            }
          ],
          removeTitle: 'Удалить правило',
          keep: (rule) => rule.page && rule.target,
          onRow: validateRow,
          onChange: () => renderCheck(root)
        });
        root.querySelector('[data-add-rule]').addEventListener('click', () => editor.add());
        root.querySelector('#redirects-check').addEventListener('input', () => renderCheck(root));
      },

      load(root, values) {
        editor.set(values.rules);
        renderCheck(root);
      },

      collect() {
        return { rules: editor.values() };
      }
    }
  });
})();
