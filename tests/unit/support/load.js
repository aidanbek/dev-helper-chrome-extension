const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../../..');

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createStorageArea(name, listeners) {
  const data = new Map();

  function pick(query) {
    const result = {};
    if (query == null) {
      for (const [key, value] of data) result[key] = clone(value);
      return result;
    }
    if (typeof query === 'string') query = [query];
    if (Array.isArray(query)) {
      for (const key of query) if (data.has(key)) result[key] = clone(data.get(key));
      return result;
    }
    for (const [key, fallback] of Object.entries(query)) {
      result[key] = data.has(key) ? clone(data.get(key)) : clone(fallback);
    }
    return result;
  }

  function notify(changes) {
    if (Object.keys(changes).length) listeners.forEach((listener) => listener(changes, name));
  }

  function withCallback(value, callback) {
    if (typeof callback === 'function') {
      queueMicrotask(() => callback(value));
      return undefined;
    }
    return Promise.resolve(value);
  }

  return {
    data,
    get(query, callback) {
      return withCallback(pick(query), callback);
    },
    set(items, callback) {
      const changes = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: clone(data.get(key)), newValue: clone(value) };
        data.set(key, clone(value));
      }
      notify(changes);
      return withCallback(undefined, callback);
    },
    remove(keys, callback) {
      const changes = {};
      for (const key of typeof keys === 'string' ? [keys] : keys) {
        if (!data.has(key)) continue;
        changes[key] = { oldValue: clone(data.get(key)) };
        data.delete(key);
      }
      notify(changes);
      return withCallback(undefined, callback);
    }
  };
}

function createChrome({ grantedHosts = [], version = '0.0.0-test' } = {}) {
  const listeners = [];
  return {
    runtime: {
      lastError: undefined,
      getManifest: () => ({ version })
    },
    storage: {
      sync: createStorageArea('sync', listeners),
      local: createStorageArea('local', listeners),
      onChanged: {
        addListener: (listener) => listeners.push(listener),
        removeListener: (listener) => listeners.splice(listeners.indexOf(listener), 1)
      }
    },
    permissions: {
      contains: async ({ origins }) => origins.every((origin) => grantedHosts.some((host) => origin === '*://' + host + '/*'))
    }
  };
}

function load(files, { url = 'https://example.com/', chrome = createChrome(), globals = {} } = {}) {
  const context = vm.createContext({
    console,
    URL,
    TextEncoder,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    location: new URL(url),
    chrome,
    ...globals
  });
  context.globalThis = context;
  const base = ['common/core.js', 'common/text.js'];
  for (const file of [...base, ...files.filter((name) => !base.includes(name))]) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.runInContext(source, context, { filename: file });
  }
  return { DevHelper: context.DevHelper, chrome, context };
}

function plain(value) {
  return clone(value);
}

module.exports = { load, createChrome, plain, ROOT };
