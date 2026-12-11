'use strict';

importScripts(
  'common/core.js',
  'common/text.js',
  'common/storage.js',
  'common/sites.js',
  'features/merge-requests/feature.js',
  'features/jira-issue/feature.js',
  'features/jira-release/feature.js',
  'features/redirects/feature.js',
  'features/cookies/feature.js'
);

const commandHandlers = {};
DevHelper.onCommand = (command, handler) => {
  commandHandlers[command] = handler;
};

importScripts(...new Set(DevHelper.features.flatMap((feature) => feature.background || [])));

const SCRIPT_PREFIX = 'feature-';

function contentFeatures() {
  return DevHelper.features.filter((feature) => feature.content);
}

// Content scripts фич — только на хостах из настроек, к которым пользователь выдал доступ.
// Включённость фичи здесь не учитываем: content script сам слушает enabled и реагирует без перезагрузки.
async function syncContentScripts() {
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const ours = registered.map((script) => script.id).filter((id) => id.startsWith(SCRIPT_PREFIX));
  if (ours.length) await chrome.scripting.unregisterContentScripts({ ids: ours });

  const scripts = [];
  for (const feature of contentFeatures()) {
    const { hosts } = await DevHelper.storage.getFeature(feature.id, { hosts: [] });
    const allowed = [];
    for (const host of hosts || []) {
      if (await DevHelper.sites.hasAccess(host)) allowed.push(host);
    }
    const matches = DevHelper.sites.matchesFor(feature, allowed);
    if (!matches.length) continue;

    scripts.push({
      id: SCRIPT_PREFIX + feature.id,
      matches,
      js: DevHelper.sites.scriptsFor(feature),
      css: feature.content.css || [],
      runAt: 'document_idle'
    });
  }
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
}

// Обработчики событий приходят параллельно — синхронизируем строго по очереди
let syncQueue = Promise.resolve();
function scheduleSync() {
  syncQueue = syncQueue.then(syncContentScripts).catch((e) => {
    DevHelper.log('не удалось зарегистрировать content scripts:', e && e.message);
  });
  return syncQueue;
}

async function hasAnySites() {
  for (const feature of contentFeatures()) {
    const { hosts } = await DevHelper.storage.getFeature(feature.id, { hosts: [] });
    if (hosts && hosts.length) return true;
  }
  return false;
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // Настройки до разделения на фичи хранились без префикса — переносим при установке/обновлении.
  try {
    await DevHelper.storage.migrateLegacy(DevHelper.features);
  } catch (e) {
    DevHelper.log('не удалось перенести настройки:', e && e.message);
  }
  await scheduleSync();

  // Без добавленного сайта ни одна фича не работает — сразу ведём в настройки, на импорт:
  // так быстрее всего подключить общий файл команды. openOptionsPage не умеет открывать раздел по hash
  if ((reason === 'install' || reason === 'update') && !(await hasAnySites())) {
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#backup') });
  }
});

chrome.runtime.onStartup.addListener(scheduleSync);

// Доступ можно выдать и отозвать и в chrome://extensions, не только на странице настроек
chrome.permissions.onAdded.addListener(scheduleSync);
chrome.permissions.onRemoved.addListener(scheduleSync);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  if (Object.keys(changes).some((key) => key.endsWith('.hosts'))) scheduleSync();
});

// Горячие клавиши из manifest.commands пересылаются во вкладку — их обрабатывает фича.
// Content script дополнительно слушает свои комбинации сам и защищён от двойного срабатывания.
chrome.commands.onCommand.addListener(async (command) => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (commandHandlers[command]) {
      await commandHandlers[command](tab);
      return;
    }
    if (tab && tab.id != null) {
      await chrome.tabs.sendMessage(tab.id, { type: 'command', command });
    }
  } catch (e) {
    // Вкладка без content script — ничего не делаем
  }
});
