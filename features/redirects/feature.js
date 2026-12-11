// Фича «Переходы»: метаданные и настройки по умолчанию.
(() => {
  'use strict';

  globalThis.DevHelper.registerFeature({
    id: 'redirects',
    slug: 'redirects',
    title: 'Переходы',
    description:
      'Переход с текущей страницы на связанную: части адреса (id, slug, окружение) подставляются в ссылку ' +
      'по правилам ниже — например, с товара на сайте в админку. Пункты в контекстном меню страницы и ссылок ' +
      'на такие страницы, а также горячая клавиша. Доступ к сайтам не нужен — адрес страницы или ссылки Chrome передаёт сам.',
    // Без content script: меню и горячую клавишу обрабатывает background
    background: ['common/redirects.js', 'features/redirects/background.js'],
    defaults: {
      enabled: true,
      contextMenu: true,
      hotkey: true,
      rules: []
    }
  });
})();
