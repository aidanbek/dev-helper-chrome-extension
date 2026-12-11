(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;

  const OBSERVE = { childList: true, subtree: true, characterData: true };

  function pick(values, names) {
    const result = {};
    for (const name of names) if (name in values) result[name] = values[name];
    return result;
  }

  function mountFeature({ feature, use = {}, onSettings, onUse, render, observe = true }) {
    const storage = DevHelper.storage;
    let settings = null;
    const shared = {};
    let scheduled = false;

    function sync() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        render();
      });
    }

    storage.getFeature(feature.id, feature.defaults).then((values) => {
      settings = values;
      if (onSettings) onSettings(settings, values, true);
      sync();
    });

    for (const [id, defaults] of Object.entries(use)) {
      storage.getFeature(id, defaults).then((values) => {
        shared[id] = values;
        if (onUse) onUse(id, values, values, true);
        sync();
      });
    }

    try {
      storage.onFeatureChanged(feature.id, (changes) => {
        settings = { ...(settings || feature.defaults), ...changes };
        if (onSettings) onSettings(settings, changes, false);
        sync();
      });
      for (const [id, defaults] of Object.entries(use)) {
        storage.onFeatureChanged(id, (changes) => {
          const relevant = pick(changes, Object.keys(defaults));
          if (!Object.keys(relevant).length) return;
          shared[id] = { ...(shared[id] || defaults), ...relevant };
          if (onUse) onUse(id, shared[id], relevant, false);
          sync();
        });
      }
    } catch (e) { /* storage недоступен — работаем на загруженных настройках */ }

    if (observe) new MutationObserver(sync).observe(document.documentElement, OBSERVE);

    return { sync };
  }

  DevHelper.mountFeature = mountFeature;
})();
