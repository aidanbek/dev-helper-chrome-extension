// ---------- «Переходы» ----------
// Работают без доступа к сайтам: адрес страницы или ссылки приходит в событии контекстного меню,
// а горячая клавиша выдаёт activeTab — адрес активной вкладки становится доступен.
(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;

  const REDIRECTS_FEATURE = DevHelper.getFeature('redirects');
  const REDIRECTS_PREFIX = REDIRECTS_FEATURE.id + '.';
  // Пункт меню: redirect-<page|link>-<номер правила>
  const REDIRECT_MENU_RE = /^redirect-(page|link)-(\d+)$/;

  function getRedirectSettings() {
    return DevHelper.storage.getFeature(REDIRECTS_FEATURE.id, REDIRECTS_FEATURE.defaults);
  }

  function createMenu(properties) {
    return new Promise((resolve) => {
      chrome.contextMenus.create(properties, () => {
        if (chrome.runtime.lastError) {
          DevHelper.log('не удалось добавить пункт меню:', chrome.runtime.lastError.message);
        }
        resolve();
      });
    });
  }

  // Пункт на каждое правило — виден только на страницах и ссылках, подходящих под его шаблон.
  // Несколько пунктов Chrome сам собирает в подменю с названием расширения
  async function syncRedirectMenus() {
    await chrome.contextMenus.removeAll();
    const settings = await getRedirectSettings();
    if (!settings.enabled || !settings.contextMenu) return;

    const rules = settings.rules || [];
    for (let i = 0; i < rules.length; i++) {
      const patterns = DevHelper.redirects.urlPatterns(rules[i]);
      if (!patterns.length) continue;
      const title = DevHelper.redirects.titleOf(rules[i]);

      // Отдельные пункты: documentUrlPatterns у пункта ссылки скрыл бы его на страницах каталога
      await createMenu({ id: 'redirect-page-' + i, title, contexts: ['page'], documentUrlPatterns: patterns });
      await createMenu({ id: 'redirect-link-' + i, title, contexts: ['link'], targetUrlPatterns: patterns });
    }
  }

  let redirectMenusQueue = Promise.resolve();
  function scheduleRedirectMenus() {
    redirectMenusQueue = redirectMenusQueue.then(syncRedirectMenus).catch((e) => {
      DevHelper.log('не удалось обновить контекстное меню:', e && e.message);
    });
    return redirectMenusQueue;
  }

  async function openNextTo(url, tab) {
    const properties = { url };
    if (tab && tab.id != null && tab.id !== chrome.tabs.TAB_ID_NONE) {
      properties.index = tab.index + 1;
      properties.openerTabId = tab.id;
    }
    await chrome.tabs.create(properties);
  }

  // Match pattern пункта шире правила — если правило на деле не подошло, ничего не открываем
  async function openByRule(index, pageUrl, tab) {
    const { rules } = await getRedirectSettings();
    const rule = (rules || [])[index];
    const url = rule && DevHelper.redirects.apply(rule, pageUrl);
    if (!url) {
      DevHelper.log('правило перехода не подошло к', pageUrl);
      return;
    }
    await openNextTo(url, tab);
  }

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    const match = REDIRECT_MENU_RE.exec(String(info.menuItemId));
    if (!match) return;
    const pageUrl = match[1] === 'link' ? info.linkUrl : info.pageUrl;
    openByRule(Number(match[2]), pageUrl, tab).catch((e) => {
      DevHelper.log('не удалось открыть переход:', e && e.message);
    });
  });

  async function openRedirectFromHotkey(tab) {
    if (!tab || !tab.url) return;
    const { enabled, hotkey, rules } = await getRedirectSettings();
    if (!enabled || !hotkey) return;
    const [first] = DevHelper.redirects.resolveAll(rules, tab.url);
    if (first) await openNextTo(first.url, tab);
    else DevHelper.log('нет правила перехода для', tab.url);
  }

  const afterMigrations = () => DevHelper.migrations.ensure().then(scheduleRedirectMenus);
  chrome.runtime.onInstalled.addListener(afterMigrations);
  chrome.runtime.onStartup.addListener(afterMigrations);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    if (Object.keys(changes).some((key) => key.startsWith(REDIRECTS_PREFIX))) scheduleRedirectMenus();
  });

  DevHelper.onCommand('open-redirect', openRedirectFromHotkey);

  DevHelper.redirectsBackground = { openByRule, openRedirectFromHotkey, scheduleRedirectMenus };
})();
