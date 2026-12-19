/* @module yellow-dogxy-target/options_sync */
const Promise = require('bluebird');
const Storage = require('./storage');
const Log = require('./log');
const {Revision} = require('yellow-dogxy-pac');
const jsondiffpatch = require('jsondiffpatch');
const {
  TokenBucket
} = require('limiter');
const syncedProfilesKey = 'yellowdogxy.local.syncedProfiles';

class OptionsSync {
  static initClass() {
    this.TokenBucket = TokenBucket;
  
    this.prototype._timeout = null;
    this.prototype._bucket = null;
    this.prototype._waiting = false;
  
    /**
     * The debounce timeout (ms) for requestPush scheduling. See requestPush.
     * @type number
     */
    this.prototype.debounce = 1000;
  
    /**
     * The throttling timeout (ms) for watchAndPull. See watchAndPull.
     * @type number
     */
    this.prototype.pullThrottle = 1000;
  
    /**
     * The remote storage of syncing.
     * @type Storage
     */
    this.prototype.storage = null;
  
    /**
     * Merge newVal and oldVal of a given key. The default implementation choose
     * between newVal and oldVal based on the following rules:
     * 1. Choose oldVal if syncOptions is 'disabled' in either oldVal or newVal.
     * 2. Choose oldVal if it has a revision newer than or equal to that of newVal.
     * 3. Choose oldVal if it deeply equals newVal.
     * 4. Otherwise, choose newVal.
     *
     * @param {string} key The key of the item
     * @param {} newVal The new value
     * @param {} oldVal The old value
     * @returns {} The merged result
     */
    this.prototype.merge = (function() {
      const diff = jsondiffpatch.create({
        objectHash(obj) { return JSON.stringify(obj); },
        textDiff: { minLength: 1 / 0
      }
      });
      return function(key, newVal, oldVal) {
        if (newVal === oldVal) { return oldVal; }
        if ((oldVal?.syncOptions === 'disabled') || (newVal?.syncOptions === 'disabled')) {
          return oldVal;
        }
        if ((oldVal?.revision != null) && (newVal?.revision != null)) {
          const result = Revision.compare(oldVal.revision, newVal.revision);
          if (result >= 0) { return oldVal; }
        }
        if (diff.diff(oldVal, newVal) == null) { return oldVal; }
        return newVal;
      };
    })();
  
    /**
     * Whether syncing is enabled or not. See requestPush for the effect.
     * @type boolean
     */
    this.prototype.enabled = true;
  }

  constructor(storage, _bucket) {
    this.storage = storage;
    this._bucket = _bucket;
    this._pending = {};
    this._syncedProfiles = {};
    if (this._bucket == null) { this._bucket = new TokenBucket(10, 10, 'minute', null); }
    if (this._bucket.clear == null) { this._bucket.clear = () => {
      return this._bucket.tryRemoveTokens(this._bucket.content);
    }; }
  }

  /**
   * Transform storage values for syncing. The default implementation applies no
   * transformation, but the behavior can be altered by assigning to this field.
   * Note: Transformation is applied before merging.
   * @param {{}} value The value to transform
   * @param {{}} key The key of the item
   * @returns {{}} The transformed value
   */
  transformValue(v) { return v; }

  isOptionKey(key) { return !key.startsWith('yellowdogxy.'); }

  stop() {
    this.enabled = false;
    clearTimeout(this._timeout);
    this._pending = {};
    this._syncedProfiles = {};
  }

  /**
   * Request pushing the changes to remote storage. The changes are cached first,
   * and then the actual write operations are scheduled if enabled is true.
   * The actual operation is delayed and debounced, combining continuous writes
   * in a short period into a single write operation.
   * @param {Object.<string, {}>} changes A map from keys to values.
   */
  requestPush(changes) {
    if (this._timeout != null) { clearTimeout(this._timeout); }
    for (var key of Object.keys(changes || {})) {
      if (!this.isOptionKey(key)) { continue; }
      var value = changes[key];
      if (typeof value !== 'undefined') {
        value = this.transformValue(value, key);
        if (typeof value === 'undefined') { continue; }
      }
      this._pending[key] = value;
    }
    if (!this.enabled) { return; }
    return this._timeout = setTimeout(this._doPush.bind(this), this.debounce);
  }

  /**
   * Returning the pending changes not written to the remote storage.
   * @returns {Object.<string, {}>} The pending changes.
   */
  pendingChanges() { return this._pending; }

  _doPush() {
    this._timeout = null;
    if (this._waiting || !this.enabled) { return; }
    // limiter.removeTokens uses process.nextTick, unavailable in MV3 workers.
    const bucket = this._bucket;
    if (!bucket.tryRemoveTokens(1)) {
      const delay = Math.ceil((1 - bucket.content) * bucket.interval / bucket.tokensPerInterval);
      this._timeout = setTimeout(() => this._doPush(), delay);
      return;
    }
    this._waiting = true;
    return this.storage.get(null).then(base => {
      if (!this.enabled) { return {set: {}, remove: []}; }
      const changes = this._pending;
      this._pending = {};
      return Storage.operationsForChanges(changes, {base, merge: this.merge});
    }).finally(() => { this._waiting = false; }).then(({set, remove}) => {
      const written = set;
      const doSet = Object.keys(set).length ? this.storage.set(set).return(1) : Promise.resolve(0);
      return doSet.then(cost => {
        set = {};
        if (remove.length > 0) {
          if (this._bucket.tryRemoveTokens(cost)) {
            Log.log('OptionsSync::remove', remove);
            return this.storage.remove(remove);
          } else {
            return Promise.reject('bucket');
          }
        }
      }).then(() => this._remember(written, remove)).catch(e => {
        // Re-submit the changes for syncing, but with lower priority.
        let key, value;
        for (key of Object.keys(set || {})) {
          value = set[key];
          if (!(key in this._pending)) {
            this._pending[key] = value;
          }
        }
        for (key of Array.from(remove)) {
          if (!(key in this._pending)) {
            this._pending[key] = undefined;
          }
        }

        if (e === 'bucket') {
          return this._doPush();
        } else if (e instanceof Storage.RateLimitExceededError) {
          Log.log('OptionsSync::rateLimitExceeded');
          // Try to clear the @_bucket to wait more time before retrying.
          this._bucket.clear();
          this.requestPush({});
          return;
        } else if (e instanceof Storage.QuotaExceededError) {
          // For now, we just disable syncing for all changed profiles.
          // TODO(catus): Remove the largest profile each time and retry.
          let valuesAffected = 0;
          for (key of Object.keys(set || {})) {
            value = set[key];
            if ((key[0] === '+') && (value.syncOptions !== 'disabled')) {
              value.syncOptions = 'disabled';
              value.syncError = {reason: 'quotaPerItem'};
              valuesAffected++;
            }
          }
          if (valuesAffected > 0) {
            this.requestPush({});
          } else {
            this._pending = {};
          }
          return;
        } else {
          return Promise.reject(e);
        }
      });
    });
  }

  _logOperations(text, operations) {
    if (Object.keys(operations.set).length) {
      Log.log(text + '::set', operations.set);
    }
    if (operations.remove.length) {
      return Log.log(text + '::remove', operations.remove);
    }
  }

  _version(value, key) {
    if (value == null) { return; }
    // Built-in examples and some imported profiles do not have a revision.
    return value.revision ?? JSON.stringify(this.transformValue(value, key));
  }

  _remember(items, removed = []) {
    if (!this._local || !this.enabled) { return; }
    const next = {...this._syncedProfiles};
    for (const key of Object.keys(items)) {
      if (key[0] !== '+') { continue; }
      const value = items[key];
      if (value == null) {
        delete next[key];
      } else {
        next[key] = this._version(value, key);
      }
    }
    for (const key of removed) { delete next[key]; }
    if (JSON.stringify(next) === JSON.stringify(this._syncedProfiles)) { return; }
    this._syncedProfiles = next;
    return this._local.set({[syncedProfilesKey]: next});
  }

  _pull(local, base, remote) {
    // Clearing the whole remote copy must not also clear this device.
    if ('schemaVersion' in remote && remote.schemaVersion === undefined) { return; }
    const changes = {};
    for (const key of Object.keys(remote)) {
      if (!this.isOptionKey(key)) { continue; }
      if (key[0] === '+') {
        const previous = this._syncedProfiles[key];
        const current = key in this._pending ? this._pending[key] : base[key];
        // An unchanged or missing remote copy must not undo an offline edit.
        if (this._version(current, key) !== previous &&
            (remote[key] === undefined || this._version(remote[key], key) === previous)) {
          if (current === undefined) { this._pending[key] = undefined; }
          continue;
        }
        if (remote[key] === undefined) { delete this._pending[key]; }
      }
      changes[key] = remote[key];
    }
    return local.apply({changes, base, merge: this.merge}).then(operations => {
      this._logOperations('OptionsSync::pull', operations);
      return this._remember(remote);
    });
  }

  /**
   * Pull the remote storage for changes, and write them to local.
   * @param {Storage} local The local storage to be written to
   * @param {Object} [snapshot] Remote settings already read during first run.
   * @returns {Promise} Resolves after applying the remote snapshot.
   */
  copyTo(local, snapshot) {
    return Promise.join(local.get(null), snapshot ?? this.storage.get(null), (base, changes) => {
      for (const items of [base, changes]) {
        if ('schemaVersion' in items && ![1, 2, 3].includes(items.schemaVersion)) {
          throw new Error('Unsupported options schema');
        }
      }
      this._local = local;
      this._syncedProfiles = base[syncedProfilesKey] || {};
      if (!Object.keys(changes).some(key => this.isOptionKey(key))) { return; }
      for (const key of Object.keys(this._syncedProfiles)) {
        if (key[0] === '+' && !(key in changes)) { changes[key] = undefined; }
      }
      return this._pull(local, base, changes);
    });
  }

  /**
   * Watch the remote storage for changes, and write them to local.
   * The actual writing is throttled by pullThrottle with initial delay.
   * @param {Storage} local The local storage to be written to
   * @returns {function} Calling the returned function will stop watching.
   */
  watchAndPull(local) {
    this._local = local;
    let pullScheduled = null;
    let pull = {};
    const doPull = () => {
      return local.get(null).then(base => {
        const changes = pull;
        pull = {};
        pullScheduled = null;
        return this._pull(local, base, changes);
      });
    };

    const stop = this.storage.watch(null, changes => {
      for (var key of Object.keys(changes || {})) {
        var value = changes[key];
        pull[key] = value;
      }
      if (pullScheduled != null) { return; }
      return pullScheduled = setTimeout(doPull, this.pullThrottle);
    });
    return () => {
      clearTimeout(pullScheduled);
      stop();
    };
  }
}
OptionsSync.initClass();

module.exports = OptionsSync;
