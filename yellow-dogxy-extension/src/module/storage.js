const {
  chromeApiPromisify
} = require('./chrome_api');
const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  Promise
} = YellowDogxyTarget;

class ChromeStorage extends YellowDogxyTarget.Storage {
  static initClass() {
  
    this.onChangedListenerInstalled = false;
    this.watchers = {};
  }
  static parseStorageErrors(err) {
    if (err?.message) {
      const sustainedPerMinute = 'MAX_SUSTAINED_WRITE_OPERATIONS_PER_MINUTE';
      if (err.message.indexOf('QUOTA_BYTES_PER_ITEM') >= 0) {
        err = new YellowDogxyTarget.Storage.QuotaExceededError();
        err.perItem = true;
      } else if (err.message.indexOf('QUOTA_BYTES') >= 0) {
        err = new YellowDogxyTarget.Storage.QuotaExceededError();
      } else if (err.message.indexOf('MAX_ITEMS') >= 0) {
        err = new YellowDogxyTarget.Storage.QuotaExceededError();
        err.maxItems = true;
      } else if (err.message.indexOf('MAX_WRITE_OPERATIONS_') >= 0) {
        err = new YellowDogxyTarget.Storage.RateLimitExceededError();
        if (err.message.indexOf('MAX_WRITE_OPERATIONS_PER_HOUR') >= 0) {
          err.perHour = true;
        } else if (err.message.indexOf('MAX_WRITE_OPERATIONS_PER_MINUTE') >= 0) {
          err.perMinute = true;
        }
      } else if (err.message.indexOf(sustainedPerMinute) >= 0) {
        err = new YellowDogxyTarget.Storage.RateLimitExceededError();
        err.perMinute = true;
        err.sustained = 10;
      } else if (err.message.indexOf('is not available') >= 0) {
        // This could happen if the storage area is not available. For example,
        // some Chromium-based browsers disable access to the sync storage.
        err = new YellowDogxyTarget.Storage.StorageUnavailableError();
      } else if (err.message.indexOf(
        'Please set webextensions.storage.sync.enabled to true') >= 0) {
        // This happens when sync storage is disabled in flags.
        err = new YellowDogxyTarget.Storage.StorageUnavailableError();
      }
    }

    return Promise.reject(err);
  }

  constructor(areaName) {
    super();
    this.areaName = areaName;
    if (globalThis.browser?.storage?.[this.areaName]) {
      this.storage = browser.storage[this.areaName];
    } else {
      this.storage = {
        get: chromeApiPromisify(chrome.storage[this.areaName], 'get'),
        set: chromeApiPromisify(chrome.storage[this.areaName], 'set'),
        remove: chromeApiPromisify(chrome.storage[this.areaName], 'remove'),
        clear: chromeApiPromisify(chrome.storage[this.areaName], 'clear')
      };
    }
  }

  get(keys) {
    if (keys == null) { keys = null; }
    return Promise.resolve(this.storage.get(keys)).catch(ChromeStorage.parseStorageErrors);
  }

  set(items) {
    if (Object.keys(items).length === 0) {
      return Promise.resolve({});
    }
    return Promise.resolve(this.storage.set(items)).catch(ChromeStorage.parseStorageErrors);
  }

  remove(keys) {
    if ((keys == null)) {
      return Promise.resolve(this.storage.clear());
    }
    if (Array.isArray(keys) && (keys.length === 0)) {
      return Promise.resolve({});
    }
    return Promise.resolve(this.storage.remove(keys))
      .catch(ChromeStorage.parseStorageErrors);
  }

  watch(keys, callback) {
    if (ChromeStorage.watchers[this.areaName] == null) { ChromeStorage.watchers[this.areaName] = {}; }
    const area = ChromeStorage.watchers[this.areaName];
    const watcher = {keys, callback};
    let id = Date.now().toString();
    while (area[id]) {
      id = Date.now().toString();
    }

    if (Array.isArray(keys)) {
      const keyMap = {};
      for (var key of Array.from(keys)) {
        keyMap[key] = true;
      }
      keys = keyMap;
    }
    area[id] = {keys, callback};
    if (!ChromeStorage.onChangedListenerInstalled) {
      chrome.storage.onChanged.addListener(ChromeStorage.onChangedListener);
      ChromeStorage.onChangedListenerInstalled = true;
    }
    return () => delete area[id];
  }

  static onChangedListener(changes, areaName) {
    let change, key;
    if (areaName === 'local') {
      const filtered = {};
      let kept = false;
      for (key of Object.keys(changes || {})) {
        change = changes[key];
        if (key.indexOf('yellowdogxy.') === 0) { continue; }
        if ((key === 'config') || (key === 'profiles')) { continue; }
        filtered[key] = change;
        kept = true;
      }
      if (!kept) { return; }
      changes = filtered;
    }
    let map = null;
    return (() => {
      const result = [];
      for (var _ in ChromeStorage.watchers[areaName]) {
        var watcher = ChromeStorage.watchers[areaName][_];
        var match = watcher.keys === null;
        if (!match) {
          for (key of Object.keys(changes || {})) {
            if (watcher.keys[key]) {
              match = true;
              break;
            }
          }
        }
        if (match) {
          if ((map == null)) {
            map = {};
            for (key of Object.keys(changes || {})) {
              change = changes[key];
              map[key] = change.newValue;
            }
          }
          result.push(watcher.callback(map));
        } else {
          result.push(undefined);
        }
      }
      return result;
    })();
  }
}
ChromeStorage.initClass();

module.exports = ChromeStorage;
