/* @module yellow-dogxy-target/storage */
const Promise = require('bluebird');
const Log = require('./log');

class Storage {
  static initClass() {
    /**
     * Any operation that fails due to rate limiting should reject with an instance
     * of RateLimitExceededError, when implemented in derived classes of Storage.
     */
    let QuotaExceededError, RateLimitExceededError, StorageUnavailableError;
    this.RateLimitExceededError =
      (RateLimitExceededError = class RateLimitExceededError extends Error {
        constructor() { super(...arguments); }
      });
  
    /**
     * Any operation that fails due to storage quota should reject with an instance
     * of QuotaExceededError, when implemented in derived classes of Storage.
     */
    this.QuotaExceededError =
      (QuotaExceededError = class QuotaExceededError extends Error {
        constructor() { super(...arguments); }
      });
  
    /**
     * If this storage is not available for some reason, all operations should
     * reject with an instance of StorageUnavailableError, when implemented in
     * derived classes of Storage.
     * This error is considered fatal and unrecoverable in the current environment.
     * Further access to this storage should be avoided until restart.
     */
    this.StorageUnavailableError =
      (StorageUnavailableError = class StorageUnavailableError extends Error {
        constructor() { super(...arguments); }
      });
  }

  /**
   * A set of operations to be performed on a Storage.
   * @typedef WriteOperations
   * @type {object}
   * @property {Object.<string, {}>} set - A map from keys to new values of the
   * items to set
   * @property {{}[]} remove - An array of keys to remove
   */

  /**
   * Calculate the actual operations against storage that should be performed to
   * replay the changes on a storage.
   * @param {Object.<string, {}>} changes The changes to apply
   * @param {?{}} args Extra arguments
   * @param {Object.<string, {}>?} args.base The original items in the storage.
   * @param {function(key, newVal, oldVal)} args.merge A function that merges
   * the newVal and oldVal. oldVal is provided only if args.base is present.
   * Otherwise it will be equal to newVal (i.e. merge(key, newVal, newVal)).
   * @returns {WriteOperations} The operations that should be performed.
   */
  static operationsForChanges(changes, {base, merge} = {}) {
    const set = {};
    const remove = [];
    for (var key in changes) {
      var newVal = changes[key];
      var oldVal = (base != null) ? base[key] : newVal;
      if (merge) {
        newVal = merge(key, newVal, oldVal);
      }
      if ((base != null) && (newVal === oldVal)) { continue; }
      if (typeof newVal === 'undefined') {
        if ((typeof oldVal !== 'undefined') || (base == null)) {
          remove.push(key);
        }
      } else {
        set[key] = newVal;
      }
    }
    return {set, remove};
  }

  /**
   * Get the requested values by keys from the storage.
   * @param {(string|string[]|null|Object.<string,{}>)} keys The keys to retrive,
   * or null for all.
   * @returns {Promise<(Object.<string, {}>)>} A map from keys to values
   */
  get(keys) {
    let key;
    Log.method('Storage#get', this, arguments);
    if (!this._items) { return Promise.resolve({}); }
    if ((keys == null)) {
      keys = this._items;
    }
    const map = {};
    if (typeof keys === 'string') {
      map[keys] = this._items[keys];
    } else if (Array.isArray(keys)) {
      for (key of Array.from(keys)) {
        map[key] = this._items[key];
      }
    } else if (typeof keys === 'object') {
      for (key in keys) {
        var value = keys[key];
        map[key] = this._items[key] != null ? this._items[key] : value;
      }
    }
    return Promise.resolve(map);
  }

  /**
   * Set multiple values by keys in the storage.
   * @param {(string|Object.<string,{}>)} items A map from key to value to set.
   * @returns {Promise<(Object.<string, {}>)>} A map of key-value pairs just set.
   */
  set(items) {
    Log.method('Storage#set', this, arguments);
    if (this._items == null) { this._items = {}; }
    for (var key in items) {
      var value = items[key];
      this._items[key] = value;
    }
    return Promise.resolve(items);
  }
  
  /**
   * Remove items by keys from the storage.
   * @param {(string|string[]|null)} keys The keys to remove, or null for all.
   * @returns {Promise} A promise that fulfills on successful removal.
   */
  remove(keys) {
    Log.method('Storage#remove', this, arguments);
    if (this._items != null) {
      if ((keys == null)) {
        this._items = {};
      } else if (Array.isArray(keys)) {
        for (var key of Array.from(keys)) {
          delete this._items[key];
        }
      } else {
        delete this._items[keys];
      }
    }
    return Promise.resolve();
  }
  
  /**
   * @callback watchCallback
   * @param {Object.<string, {}>} map A map of key-value pairs just changed.
   */

  /**
   * Watch for any changes to the storage.
   * @param {(string|string[]|null)} keys The keys to watch, or null for all.
   * @param {watchCallback} callback Called everytime something changes.
   * @returns {function} Calling the returned function will stop watching.
   */
  watch(keys, callback) {
    Log.method('Storage#watch', this, arguments);
    return () => null;
  }
  
  /**
   * Apply WriteOperations to the storage.
   * @param {WriteOperations|{changes: Object.<string,{}>}} operations The
   * operations to apply, or the changes to be applied. If changes is provided,
   * the operations are calculated by Storage.operationsForChanges, with extra
   * fields passed through as the second argument.
   * @returns {Promise} A promise that fulfills on operation success.
   */
  apply(operations) {
    if ('changes' in operations) {
      operations = Storage.operationsForChanges(operations.changes, operations);
    }
    return this.set(operations.set).then(() => this.remove(operations.remove)).return(operations);
  }
}
Storage.initClass();

module.exports = Storage;
