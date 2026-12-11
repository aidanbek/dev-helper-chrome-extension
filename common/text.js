(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;

  const LIST_SEPARATOR = /[\s,]+/;

  function splitList(value, { separator = LIST_SEPARATOR, map } = {}) {
    const items = String(value == null ? '' : value).split(separator).map((item) => item.trim());
    return (map ? items.map(map) : items).filter(Boolean);
  }

  DevHelper.splitList = splitList;
})();
