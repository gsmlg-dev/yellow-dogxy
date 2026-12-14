const Storage = require('./storage');
const Promise = require('bluebird');

class BrowserStorage extends Storage {
  constructor(storage, prefix = '') {
    super();
    this.storage = storage;
    this.prefix = prefix;
    this.proto = Object.getPrototypeOf(this.storage);
  }

  get(keys) {
    let key;
    let map = {};
    if (typeof keys === 'string') {
      map[keys] = undefined;
    } else if (Array.isArray(keys)) {
      for (key of Array.from(keys)) {
        map[key] = undefined;
      }
    } else if (typeof keys === 'object') {
      map = keys;
    }
    for (key of Object.keys(map || {})) {
      var value;
      try {
        value = JSON.parse(this.proto.getItem.call(this.storage, this.prefix + key));
      } catch (error) {}
      if (value != null) { map[key] = value; }
      if (typeof map[key] === 'undefined') {
        delete map[key];
      }
    }
    return Promise.resolve(map);
  }

  set(items) {
    for (var key of Object.keys(items || {})) {
      var value = items[key];
      value = JSON.stringify(value);
      this.proto.setItem.call(this.storage, this.prefix + key, value);
    }
    return Promise.resolve(items);
  }

  remove(keys) {
    let key;
    if ((keys == null)) {
      if (!this.prefix) {
        this.proto.clear.call(this.storage);
      } else {
        let index = 0;
        while (true) {
          key = this.proto.key.call(index);
          if (key === null) { break; }
          if (this.key.substr(0, this.prefix.length) === this.prefix) {
            this.proto.removeItem.call(this.storage, this.prefix + keys);
          } else {
            index++;
          }
        }
      }
    }
    if (typeof keys === 'string') {
      this.proto.removeItem.call(this.storage, this.prefix + keys);
    }
    for (key of Array.from(keys)) {
      this.proto.removeItem.call(this.storage, this.prefix + key);
    }

    return Promise.resolve();
  }
}

module.exports = BrowserStorage;
