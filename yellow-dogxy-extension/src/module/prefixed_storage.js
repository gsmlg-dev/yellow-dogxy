let PrefixedStorage;
const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  Promise
} = YellowDogxyTarget;

module.exports = (PrefixedStorage = class PrefixedStorage {
  constructor(storage, prefix) {
    this.storage = storage;
    this.prefix = prefix;
  }

  _withPrefix(key) { return this.prefix + key; }

  _strip(key) {
    if (key.substr(0, this.prefix.length) !== this.prefix) { return null; }
    return key.substr(this.prefix.length);
  }

  get(keys) {
    let query, value;
    let key;
    if (typeof keys === 'string') {
      query = this._withPrefix(keys);
    } else if (Array.isArray(keys)) {
      query = ((() => {
        const result = [];
        for (key of Array.from(keys)) {           result.push(this._withPrefix(key));
        }
        return result;
      })());
    } else if (keys != null) {
      query = {};
      for (key of Object.keys(keys || {})) {
        value = keys[key];
        query[this._withPrefix(key)] = value;
      }
    } else {
      query = null;
    }

    return this.storage.get(query).then(items => {
      const map = {};
      if (items != null) {
        for (key of Object.keys(items || {})) {
          value = items[key];
          var bare = this._strip(key);
          if (bare != null) { map[bare] = value; }
        }
      }
      if ((keys != null) && (typeof keys === 'object') && !Array.isArray(keys)) {
        for (key of Object.keys(keys || {})) {
          value = keys[key];
          if (typeof map[key] === 'undefined') {
            map[key] = value;
          }
        }
      }
      return map;
    });
  }

  set(items) {
    const encoded = {};
    for (var key of Object.keys(items || {})) {
      var value = items[key];
      if (typeof value === 'undefined') { continue; }
      encoded[this._withPrefix(key)] = value;
    }
    return this.storage.set(encoded).then(() => items);
  }

  remove(keys) {
    let key;
    if ((keys == null)) {
      return this.storage.get(null).then(items => {
        const prefixed = [];
        if (items != null) {
          for (key of Object.keys(items || {})) {
            if (this._strip(key) != null) { prefixed.push(key); }
          }
        }
        return this.storage.remove(prefixed);
      });
    }
    if (typeof keys === 'string') {
      return this.storage.remove(this._withPrefix(keys));
    }
    return this.storage.remove((() => {
      const result = [];
      for (key of Array.from(keys)) {         result.push(this._withPrefix(key));
      }
      return result;
    })());
  }
});
