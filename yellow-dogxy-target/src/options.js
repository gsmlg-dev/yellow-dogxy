/* @module yellow-dogxy-target/options */
const Promise = require('bluebird');
const Log = require('./log');
const Storage = require('./storage');
const YellowDogxyPac = require('yellow-dogxy-pac');
const jsondiffpatch = require('jsondiffpatch');

class ProfileNotExistError extends Error {
  constructor(profileName) {
    super(`Profile ${profileName} does not exist!`);
    this.profileName = profileName;
    this.name = 'ProfileNotExistError';
  }
}

class NoOptionsError extends Error {
  constructor() {
    super(...arguments);
    this.name = 'NoOptionsError';
  }
}

class Options {
  static initClass() {
    /**
     * The entire set of options including profiles and other settings.
     * @typedef YellowDogxyOptions
     * @type {object}
     */
  
    /**
     * All the options, in a map from key to value.
     * @type YellowDogxyOptions
     */
    this.prototype._options = null;
    this.prototype._storage = null;
    this.prototype._state = null;
    this.prototype._currentProfileName = null;
    this.prototype._revertToProfileName = null;
    this.prototype._watchingProfiles = {};
    this.prototype._tempProfile = null;
    this.prototype._tempProfileActive = false;
    this.prototype.fallbackProfileName = 'system';
    this.prototype._isSystem = false;
    this.prototype.debugStr = 'Options';
  
    this.prototype.ready = null;
  
    this.ProfileNotExistError = ProfileNotExistError;
    this.NoOptionsError = NoOptionsError;
  }

  /**
   * Transform options values (especially profiles) for syncing.
   * @param {{}} value The value to transform
   * @param {{}} key The key of the options
   * @returns {{}} The transformed value
   */
  static transformValueForSync(value, key) {
    if (key[0] === '+') {
      if (YellowDogxyPac.Profiles.updateUrl(value)) {
        const profile = {};
        for (var k in value) {
          var v = value[k];
          if ((k === 'lastUpdate') || (k === 'ruleList') || (k === 'pacScript')) { continue; }
          profile[k] = v;
        }
        value = profile;
      }
    }
    return value;
  }

  constructor(options, _storage, _state, log, sync, proxyImpl) {
    this._setOptions = this._setOptions.bind(this);
    this._storage = _storage;
    this._state = _state;
    this.log = log;
    this.sync = sync;
    this.proxyImpl = proxyImpl;
    this._options = {};
    this._tempProfileRules = {};
    this._tempProfileRulesByProfile = {};
    if (this._storage == null) { this._storage = Storage(); }
    if (this._state == null) { this._state = Storage(); }
    if (this.log == null) { this.log = Log; }
    if ((options == null)) {
      this.init();
    } else {
      this.ready = this._storage.remove().then(() => {
        return this._storage.set(options);
      }).then(() => {
        return this.init();
      });
    }
  }

  /**
   * Attempt to load options from local and remote storage.
   * @param {?{}} args Extra arguments
   * @param {number=3} args.retry Number of retries before giving up.
   * @returns {Promise<YellowDogxyOptions>} The loaded options
   */
  loadOptions({retry} = {}) {
    if (retry == null) { retry = 3; }
    this._syncWatchStop?.();
    this._syncWatchStop = null;
    this._watchStop?.();
    this._watchStop = null;

    const loadRaw = (() => {
      if (typeof options !== 'undefined' && options !== null) { return Promise.resolve(options); } else {
      if (!this.sync?.enabled) {
        if ((this.sync == null)) {
          this._state.set({'syncOptions': 'unsupported'});
        }
        return this._storage.get(null);
      } else {
        this._state.set({'syncOptions': 'sync'});
        this._syncWatchStop = this.sync.watchAndPull(this._storage);
        return this.sync.copyTo(this._storage).catch(Storage.StorageUnavailableError, () => {
          console.error('Warning: Sync storage is not available in this ' +
            'browser! Disabling options sync.');
          this._syncWatchStop?.();
          this._syncWatchStop = null;
          this.sync = null;
          return this._state.set({'syncOptions': 'unsupported'});
        }).then(() => {
          return this._storage.get(null);
        });
      }
    }
    })();

    return this.optionsLoaded = loadRaw.then(options => {
      return this.upgrade(options);
    }).then((...args) => {
      const [options, changes] = Array.from(args[0]);
      return this._storage.apply({changes}).return(options);
    }).tap(options => {
      this._options = options;
      this._watchStop = this._watch();
      // Try to set syncOptions to some value if not initialized.
      return this._state.get({'syncOptions': ''}).then(({syncOptions}) => {
        if (syncOptions) { return; }
        this._state.set({'syncOptions': 'conflict'});
        return this.sync.storage.get('schemaVersion').then(({schemaVersion}) => {
          if (!schemaVersion) { return this._state.set({'syncOptions': 'pristine'}); }
      });
    });
    }).catch(e => {
      if (!(retry > 0)) { return Promise.reject(e); }

      const getFallbackOptions = Promise.resolve().then(() => {
        if (e instanceof NoOptionsError) {
          this._state.get({
            'firstRun': 'new',
            'web.switchGuide': 'showOnFirstUse'
          }).then(items => this._state.set(items));
          if (this.sync == null) { return null; }
          return this._state.get({'syncOptions': ''}).then(({syncOptions}) => {
            if (syncOptions === 'conflict') { return; }
            // Try to fetch options from sync storage.
            return this.sync.storage.get(null).then(options => {
              if (!options['schemaVersion']) {
                this._state.set({'syncOptions': 'pristine'});
                return null;
              } else {
                this._state.set({'syncOptions': 'sync'});
                this.sync.enabled = true;
                this.log.log('Options#loadOptions::fromSync', options);
                return options;
              }
            }).catch(() => null);
          });
        } else {
          this.log.error(e.stack);
          // Some serious error happened when loading options. Disable syncing
          // and use fallback options.
          this._state.remove(['syncOptions']);
          return null;
        }
      });

      return getFallbackOptions.then(options => {
        let prevEnabled;
        if (options == null) { options = this.parseOptions(this.getDefaultOptions()); }
        if (this.sync != null) {
          prevEnabled = this.sync.enabled;
          this.sync.enabled = false;
        }
        return this._storage.remove().then(() => {
          return this._storage.set(options);
        }).then(() => {
          if (this.sync != null) { this.sync.enabled = prevEnabled; }
          return this.loadOptions({retry: retry - 1});
        });
      });
    });
  }

  /**
   * Attempt to initialize (or reinitialize) options.
   * @returns {Promise<YellowDogxyOptions>} A promise that is fulfilled on ready.
   */
  init() {
    this.ready = this.loadOptions().then(() => {
      if (this._options['-startupProfileName']) {
        return this.applyProfile(this._options['-startupProfileName']);
      } else {
        return this._state.get({
          'currentProfileName': this.fallbackProfileName,
          'isSystemProfile': false
        }).then(st => {
          if (st['isSystemProfile']) {
            return this.applyProfile('system');
          } else {
            return this.applyProfile(st['currentProfileName'] || this.fallbackProfileName);
          }
      });
      }
    }).catch(err => {
      if (!(err instanceof ProfileNotExistError)) {
        this.log.error(err);
      }
      return this.applyProfile(this.fallbackProfileName);
    }).catch(err => {
      return this.log.error(err);
    }).then(() => this.getAll());

    this.ready.then(() => {
      if (this.sync?.enabled) { this.sync.requestPush(this._options); }

      this._state.get({'firstRun': ''}).then(({firstRun}) => {
        if (firstRun) { return this.onFirstRun(firstRun); }
      });

      if (this._options['-downloadInterval'] > 0) {
        return this.updateProfile();
      }
    });

    return this.ready;
  }

  toString() { return "<Options>"; }

  /**
   * Return a localized, human-readable description of the given profile.
   * In base class, this method is not implemented and will always return null.
   * @param {?{}} profile The profile to print
   * @returns {string} Description of the profile with details
   */
  printProfile(profile) { return null; }

  /**
   * Upgrade options from previous versions.
   * For now, this method only supports schemaVersion 1 and 2. If so, it upgrades
   * the options to version 2 (the latest version). Otherwise it rejects.
   * It is recommended for the derived classes to call super() two times in the
   * beginning and in the end of the implementation to check the schemaVersion
   * and to apply future upgrades, respectively.
   * Example: super(options).catch -> super(doCustomUpgrades(options), changes)
   * @param {?YellowDogxyOptions} options The legacy options to upgrade
   * @param {{}={}} changes Previous pending changes to be applied. Default to
   * an empty dictionary. Please provide this argument when calling super().
   * @returns {Promise<[YellowDogxyOptions, {}]>} The new options and the changes.
   */
  upgrade(options, changes) {
    if (changes == null) { changes = {}; }
    let version = options?.['schemaVersion'];
    if (version === 1) {
      let autoDetectUsed = false;
      YellowDogxyPac.Profiles.each(options, function(key, profile) {
        if (!autoDetectUsed) {
          const refs = YellowDogxyPac.Profiles.directReferenceSet(profile);
          if (refs['+auto_detect']) {
            return autoDetectUsed = true;
          }
        }
      });
      if (autoDetectUsed) {
        options['+auto_detect'] = YellowDogxyPac.Profiles.create({
          name: 'auto_detect',
          profileType: 'PacProfile',
          pacUrl: 'http://wpad/wpad.dat',
          color: '#00cccc'
        });
      }
      version = (changes['schemaVersion'] = (options['schemaVersion'] = 2));
    }
    if (version === 2) {
      // Current schemaVersion.
      return Promise.resolve([options, changes]);
    } else {
      return Promise.reject(new Error(`Invalid schemaVerion ${version}!`));
    }
  }

  /**
   * Parse options in various formats (including JSON & base64).
   * @param {YellowDogxyOptions|string} options The options to parse
   * @returns {Promise<YellowDogxyOptions>} The parsed options.
   */
  parseOptions(options) {
    if (typeof options === 'string') {
      if (options[0] !== '{') {
        try {
          const {
            Buffer
          } = require('buffer');
          options = Buffer.from(options, 'base64').toString('utf8');
        } catch (_) {
          options = null;
        }
      }
      options = (() => { try { return JSON.parse(options); } catch (error) {} })();
    }
    if (!options) {
      return (() => { throw new Error('Invalid options!'); })();
    }

    return options;
  }

  /**
   * Reset the options to the given options or initial options.
   * @param {?YellowDogxyOptions} options The options to set. Defaults to initial.
   * @returns {Promise<YellowDogxyOptions>} The options just applied
   */
  reset(options) {
    this.log.method('Options#reset', this, arguments);
    if (options == null) { options = this.getDefaultOptions(); }
    return this.upgrade(this.parseOptions(options)).then((...args) => {
      // Disable syncing when resetting to avoid affecting sync storage.
      const [opt] = Array.from(args[0]);
      if (this.sync != null) { this.sync.enabled = false; }
      this._state.remove(['syncOptions']);
      return this._storage.remove().then(() => {
        return this._storage.set(opt);
      }).then(() => {
        return this.init();
      });
    });
  }

  /**
   * Called on the first initialization of options.
   * @param {reason} reason The value of 'firstRun' in state.
   */
  onFirstRun(reason) { return null; }

  /**
   * Return the default options used initially and on resets.
   * @returns {?YellowDogxyOptions} The default options.
   */
  getDefaultOptions() { return require('./default_options')(); }

  /**
   * Return all options.
   * @returns {?YellowDogxyOptions} The options.
   */
  getAll() { return this._options; }

  /**
   * Get profile by name.
   * @returns {?{}} The profile, or undefined if no such profile.
   */
  profile(name) { return YellowDogxyPac.Profiles.byName(name, this._options); }

  /**
   * Apply the patch to the current options.
   * @param {jsondiffpatch} patch The patch to apply
   * @returns {Promise<YellowDogxyOptions>} The updated options
   */
  patch(patch) {
    if (!patch) { return; }
    this.log.method('Options#patch', this, arguments);
    
    this._options = jsondiffpatch.patch(this._options, patch);
    // Only set the keys whose values have changed.
    const changes = {};
    for (var key of Object.keys(patch || {})) {
      var delta = patch[key];
      if ((delta.length === 3) && (delta[1] === 0) && (delta[2] === 0)) {
        // [previousValue, 0, 0] indicates that the key was removed.
        changes[key] = undefined;
      } else {
        changes[key] = this._options[key];
      }
    }

    return this._setOptions(changes);
  }

  _setOptions(changes, args) {
    let key;
    const removed = [];
    const checkRev = args?.checkRevision != null ? args?.checkRevision : false;
    let profilesChanged = false;
    let currentProfileAffected = false;
    for (key of Object.keys(changes || {})) {
      var value = changes[key];
      if (typeof value === 'undefined') {
        delete this._options[key];
        removed.push(key);
        if (key[0] === '+') {
          profilesChanged = true;
          if (key === ('+' + this._currentProfileName)) {
            currentProfileAffected = 'removed';
          }
        }
      } else {
        if (key[0] === '+') {
          if (checkRev && this._options[key]) {
            var result = YellowDogxyPac.Revision.compare(this._options[key].revision,
              value.revision);
            if (result >= 0) { continue; }
          }
          profilesChanged = true;
        }
        this._options[key] = value;
      }
      if (!currentProfileAffected && this._watchingProfiles[key]) {
        currentProfileAffected = 'changed';
      }
    }
    switch (currentProfileAffected) {
      case 'removed':
        this.applyProfile(this.fallbackProfileName);
        break;
      case 'changed':
        this.applyProfile(this._currentProfileName, {update: false});
        break;
      default:
        if (profilesChanged) { this._setAvailableProfiles(); }
    }
    if (args?.persist != null ? args?.persist : true) {
      if (this.sync?.enabled) { this.sync?.requestPush(changes); }
      for (key of Array.from(removed)) {
        delete changes[key];
      }
      return this._storage.set(changes).then(() => {
        this._storage.remove(removed);
        return this._options;
      });
    }
  }

  _watch() {
    const handler = changes => {
      if (changes) {
        this._setOptions(changes, {checkRevision: true, persist: false});
      } else {
        // Initial update.
        changes = this._options;
      }

      const refresh = changes['-refreshOnProfileChange'];
      if (refresh != null) {
        this._state.set({'refreshOnProfileChange': refresh});
      }

      if (Object.prototype.hasOwnProperty.call(changes, '-showExternalProfile')) {
        let showExternal = changes['-showExternalProfile'];
        if ((showExternal == null)) {
          showExternal = true;
          this._setOptions({'-showExternalProfile': true}, {persist: true});
        }
        this._state.set({'showExternalProfile': showExternal});
      }

      let quickSwitchProfiles = changes['-quickSwitchProfiles'];
      quickSwitchProfiles = this._cleanUpQuickSwitchProfiles(quickSwitchProfiles);
      if ((changes['-enableQuickSwitch'] != null) || (quickSwitchProfiles != null)) {
        this.reloadQuickSwitch();
      }
      if (changes['-downloadInterval'] != null) {
        this.schedule('updateProfile', this._options['-downloadInterval'], () => {
          return this.updateProfile();
        });
      }
      if ((changes['-showInspectMenu'] != null) || (changes === this._options)) {
        let showMenu = this._options['-showInspectMenu'];
        if ((showMenu == null)) {
          showMenu = true;
          this._setOptions({'-showInspectMenu': true}, {persist: true});
        }
        this.setInspect({showMenu});
      }
      if ((changes['-monitorWebRequests'] != null) || (changes === this._options)) {
        let monitorWebRequests = this._options['-monitorWebRequests'];
        if ((monitorWebRequests == null)) {
          monitorWebRequests = true;
          this._setOptions({'-monitorWebRequests': true}, {persist: true});
        }
        return this.setMonitorWebRequests(monitorWebRequests);
      }
    };

    handler();
    return this._storage.watch(null, handler);
  }

  _cleanUpQuickSwitchProfiles(quickSwitchProfiles) {
    if (quickSwitchProfiles == null) { return; }
    const seenQuickSwitchProfile = {};
    const validQuickSwitchProfiles = quickSwitchProfiles.filter(name => {
      if (!name) { return false; }
      const key = YellowDogxyPac.Profiles.nameAsKey(name);
      if (seenQuickSwitchProfile[key]) { return false; }
      if (!YellowDogxyPac.Profiles.byName(name, this._options)) { return false; }
      seenQuickSwitchProfile[key] = true;
      return true;
    });
    if (validQuickSwitchProfiles.length !== quickSwitchProfiles.length) {
      this._setOptions(
        {'-quickSwitchProfiles': validQuickSwitchProfiles}, {persist: true});
    }
    return validQuickSwitchProfiles;
  }

  /**
   * Reload the quick switch according to settings.
   * @returns {Promise} A promise which is fulfilled when the quick switch is set
   */
  reloadQuickSwitch() {
    let profiles = this._options['-quickSwitchProfiles'];
    if (profiles.length < 2) { profiles = null; }
    if (this._options['-enableQuickSwitch']) {
      return this.setQuickSwitch(profiles, !!profiles);
    } else {
      return this.setQuickSwitch(null, !!profiles);
    }
  }

  /**
   * Apply the settings related to element proxy inspection.
   * In base class, this method is not implemented and will not do anything.
   * @param {{}} settings
   * @param {boolean} settings.showMenu Whether to show the menu or not
   * @returns {Promise} A promise which is fulfilled when the settings apply
   */
  setInspect() { return Promise.resolve(); }

  /**
   * Apply the settings related to web request monitoring.
   * In base class, this method is not implemented and will not do anything.
   * @param {boolean} enabled Whether network shall be monitored or not
   * @returns {Promise} A promise which is fulfilled when the settings apply
   */
  setMonitorWebRequests() { return Promise.resolve(); }

  /**
   * @callback watchCallback
   * @param {Object.<string, {}>} changes A map from keys to values.
   */

  /**
   * Watch for any changes to the options
   * @param {watchCallback} callback Called everytime the value of a key changes
   * @returns {function} Calling the returned function will stop watching.
   */
  watch(callback) { return this._storage.watch(null, callback); }

  _profileNotFound(name) {
    this.log.error(`Profile ${name} not found! Things may go very, very wrong.`);
    return YellowDogxyPac.Profiles.create({
      name,
      profileType: 'VirtualProfile',
      defaultProfileName: 'direct'
    });
  }

  /**
   * Get PAC script for profile.
   * @param {?string|Object} profile The name of the profile, or the profile.
   * @param {bool=false} compress Compress the script if true.
   * @returns {string} The compiled
   */
  pacForProfile(profile, compress = false) {
    let ast = YellowDogxyPac.PacGenerator.script(this._options, profile,
      {profileNotFound: this._profileNotFound.bind(this)});
    if (compress) {
      ast = YellowDogxyPac.PacGenerator.compress(ast);
    }
    return Promise.resolve(YellowDogxyPac.PacGenerator.ascii(ast.print_to_string()));
  }

  _setAvailableProfiles() {
    let results;
    const profile = this._currentProfileName ? this.currentProfile() : null;
    const profiles = {};
    const currentIncludable = profile && YellowDogxyPac.Profiles.isIncludable(profile);
    let allReferenceSet = null;
    if (!profile || !YellowDogxyPac.Profiles.isInclusive(profile)) {
      results = [];
    }
    YellowDogxyPac.Profiles.each(this._options, (key, p) => {
      profiles[key] = {
        name: p.name,
        profileType: p.profileType,
        color: p.color,
        desc: this.printProfile(p),
        builtin: p.builtin ? true : undefined
      };
      if (p.profileType === 'VirtualProfile') {
        profiles[key].defaultProfileName = p.defaultProfileName;
        if ((allReferenceSet == null)) {
          allReferenceSet =
            profile ?
              YellowDogxyPac.Profiles.allReferenceSet(profile, this._options,
                {profileNotFound: this._profileNotFound.bind(this)})
            :
              {};
        }
        if (allReferenceSet[key]) {
          profiles[key].validResultProfiles =
            YellowDogxyPac.Profiles.validResultProfilesFor(p, this._options)
              .map(result => result.name);
        }
      }
      if (currentIncludable && YellowDogxyPac.Profiles.isIncludable(p)) {
        return results?.push(p.name);
      }
    });
    if (profile && YellowDogxyPac.Profiles.isInclusive(profile)) {
      results = YellowDogxyPac.Profiles.validResultProfilesFor(profile, this._options);
      results = results.map(profile => profile.name);
    }
    return this._state.set({
      'availableProfiles': profiles,
      'validResultProfiles': results
    });
  }

  /**
   * Apply the profile by name.
   * @param {?string} name The name of the profile, or null for default.
   * @param {?{}} options Some options
   * @param {bool=true} options.proxy Set proxy for the applied profile if true
   * @param {bool=true} options.update Try to update this profile and referenced
   * profiles after the proxy is set.
   * @param {bool=false} options.system Whether options is in system mode.
   * @param {{}=undefined} options.reason will be passed to currentProfileChanged
   * @returns {Promise} A promise which is fulfilled when the profile is applied.
   */
  applyProfile(name, options) {
    let applyProxy, key;
    this.log.method('Options#applyProfile', this, arguments);
    const profile = YellowDogxyPac.Profiles.byName(name, this._options);
    if (!profile) {
      return Promise.reject(new ProfileNotExistError(name));
    }

    this._currentProfileName = profile.name;
    this._isSystem = options?.system || (profile.profileType === 'SystemProfile');
    this._watchingProfiles = YellowDogxyPac.Profiles.allReferenceSet(profile, this._options,
      {profileNotFound: this._profileNotFound.bind(this)});

    this._state.set({
      'currentProfileName': this._currentProfileName,
      'isSystemProfile': this._isSystem,
      'currentProfileCanAddRule':
        (profile.rules != null) && (profile.profileType !== 'VirtualProfile')
    });
    this._setAvailableProfiles();

    this.currentProfileChanged(options?.reason);
    if ((options != null) && (options.proxy === false)) {
      return Promise.resolve();
    }
    this._tempProfileActive = false;
    if ((this._tempProfile != null) && YellowDogxyPac.Profiles.isIncludable(profile)) {
      this._tempProfileActive = true;
      if (this._tempProfile.defaultProfileName !== profile.name) {
        this._tempProfile.defaultProfileName = profile.name;
        this._tempProfile.color = profile.color;
        YellowDogxyPac.Profiles.updateRevision(this._tempProfile);
      }

      const removedKeys = [];
      for (key of Object.keys(this._tempProfileRulesByProfile || {})) {
        var list = this._tempProfileRulesByProfile[key];
        if (!YellowDogxyPac.Profiles.byKey(key, this._options)) {
          removedKeys.push(key);
          for (var rule of Array.from(list)) {
            rule.profileName = null;
            this._tempProfile.rules.splice(this._tempProfile.rules.indexOf(rule), 1);
          }
        }
      }
      if (removedKeys.length > 0) {
        for (key of Array.from(removedKeys)) {
          delete this._tempProfileRulesByProfile[key];
        }
        YellowDogxyPac.Profiles.updateRevision(this._tempProfile);
      }

      this._watchingProfiles = YellowDogxyPac.Profiles.allReferenceSet(this._tempProfile,
        this._options, {profileNotFound: this._profileNotFound.bind(this)});

      applyProxy = this.proxyImpl.applyProfile(this._tempProfile, profile, this._options);
    } else {
      applyProxy = this.proxyImpl.applyProfile(profile, profile, this._options);
    }

    if ((options != null) && (options.update === false)) { return applyProxy; }

    applyProxy.then(() => {
      if (!(this._options['-downloadInterval'] > 0)) { return; }
      if (this._currentProfileName !== profile.name) { return; }
      const updateProfiles = [];
      for (key in this._watchingProfiles) {
        name = this._watchingProfiles[key];
        updateProfiles.push(name);
      }
      if (updateProfiles.length > 0) {
        return this.updateProfile(updateProfiles);
      }
    });
    return applyProxy;
  }

  /**
   * Get the current applied profile.
   * @returns {{}} The current profile
   */
  currentProfile() {
    if (this._currentProfileName) {
      return YellowDogxyPac.Profiles.byName(this._currentProfileName, this._options);
    } else {
      return this._externalProfile;
    }
  }

  /**
   * Return true if in system mode.
   * @returns {boolean} True if system mode is activated
   */
  isSystem() { return this._isSystem; }

  /**
   * Called when current profile has changed.
   * In base class, this method is not implemented and will not do anything.
   */
  currentProfileChanged() { return null; }

  /**
   * Set or disable the quick switch profiles.
   * In base class, this method is not implemented and will not do anything.
   * @param {string[]|null} quickSwitch The profile names, or null to disable
   * @param {boolean} canEnable Whether user can enable quick switch or not.
   * @returns {Promise} A promise which is fulfilled when the quick switch is set
   */
  setQuickSwitch(quickSwitch, canEnable) {
    return Promise.resolve();
  }

  /**
   * Schedule a task that runs every periodInMinutes.
   * In base class, this method is not implemented and will not do anything.
   * @param {string} name The name of the schedule. If there is a previous
   * schedule with the same name, it will be replaced by the new one.
   * @param {number} periodInMinutes The interval of the schedule
   * @param {function} callback The callback to call when the task runs
   * @returns {Promise} A promise which is fulfilled when the schedule is set
   */
  schedule(name, periodInMinutes, callback) {
    return Promise.resolve();
  }

  /**
   * Return true if the match result of current profile does not change with URLs
   * @returns {bool} Whether @match always return the same result for requests
   */
  isCurrentProfileStatic() {
    if (!this._currentProfileName) { return true; }
    if (this._tempProfileActive) { return false; }
    const currentProfile = this.currentProfile();
    if (YellowDogxyPac.Profiles.isInclusive(currentProfile)) { return false; }
    return true;
  }

  /**
   * Update the profile by name.
   * @param {(string|string[]|null)} name The name of the profiles,
   * or null for all.
   * @param {?bool} opt_bypass_cache Do not read from the cache if true
   * @returns {Promise<Object.<string,({}|Error)>>} A map from keys to updated
   * profiles or errors.
   * A value is an error if `value instanceof Error`. Otherwise the value is an
   * updated profile.
   */
  updateProfile(name, opt_bypass_cache) {
    this.log.method('Options#updateProfile', this, arguments);
    const results = {};
    YellowDogxyPac.Profiles.each(this._options, (key, profile) => {
      if (name != null) {
        if (Array.isArray(name)) {
          if (!(name.indexOf(profile.name) >= 0)) { return; }
        } else {
          if (profile.name !== name) { return; }
        }
      }
      const url = YellowDogxyPac.Profiles.updateUrl(profile);
      if (url) {
        const type_hints = YellowDogxyPac.Profiles.updateContentTypeHints(profile);
        const fetchResult = this.fetchUrl(url, opt_bypass_cache, type_hints);
        return results[key] = fetchResult.then(data => {
          // Errors and unsuccessful response codes shoud have been already
          // rejected by fetchUrl and will not end up here.
          // So empty data indicates success without any update (e.g. 304).
          if (!data) { return profile; }
          profile = YellowDogxyPac.Profiles.byKey(key, this._options);
          profile.lastUpdate = new Date().toISOString();
          if (YellowDogxyPac.Profiles.update(profile, data)) {
            YellowDogxyPac.Profiles.dropCache(profile);
            const changes = {};
            changes[key] = profile;
            return this._setOptions(changes).return(profile);
          } else {
            return profile;
          }
        }).catch(function(reason) {
          if (reason instanceof Error) { return reason; } else { return new Error(reason); }
        });
      }
    });

    return Promise.props(results);
  }

  /**
   * Make an HTTP GET request to fetch the content of the url.
   * In base class, this method is not implemented and will always reject.
   * @param {string} url The name of the profiles,
   * @param {?bool} opt_bypass_cache Do not read from the cache if true
   * @param {?string} opt_type_hints MIME type hints for downloaded content.
   * @returns {Promise<String>} The text content fetched from the url
   */
  fetchUrl(url, opt_bypass_cache, opt_type_hints) {
    return Promise.reject(new Error('not implemented'));
  }

  _replaceRefChanges(fromName, toName, changes) {
    if (changes == null) { changes = {}; }

    YellowDogxyPac.Profiles.each(this._options, function(key, p) {
      if ((p.name === fromName) || (p.name === toName)) { return; }
      if (YellowDogxyPac.Profiles.replaceRef(p, fromName, toName)) {
        YellowDogxyPac.Profiles.updateRevision(p);
        return changes[YellowDogxyPac.Profiles.nameAsKey(p)] = p;
      }
    });

    if (this._options['-startupProfileName'] === fromName) {
      changes['-startupProfileName'] = toName;
    }
    const quickSwitch = this._options['-quickSwitchProfiles'];
    // Change fromName to toName in Quick Switch, but only if it does not contain
    // toName already. Otherwise it may cause duplicates.
    if (quickSwitch.indexOf(toName) < 0) {
      for (let i = 0, end = quickSwitch.length, asc = 0 <= end; asc ? i < end : i > end; asc ? i++ : i--) {
        if (quickSwitch[i] === fromName) {
          quickSwitch[i] = toName;
          changes['-quickSwitchProfiles'] = quickSwitch;
        }
      }
    }

    return changes;
  }

  /**
   * Replace all references of profile fromName to toName.
   * @param {String} fromName The original profile name
   * @param {String} toname The target profile name
   * @returns {Promise<YellowDogxyOptions>} The updated options
   */
  replaceRef(fromName, toName) {
    this.log.method('Options#replaceRef', this, arguments);
    const profile = YellowDogxyPac.Profiles.byName(fromName, this._options);
    if (!profile) {
      return Promise.reject(new ProfileNotExistError(fromName));
    }

    const changes = this._replaceRefChanges(fromName, toName);
    for (var key of Object.keys(changes || {})) {
      var value = changes[key];
      this._options[key] = value;
    }

    const fromKey = YellowDogxyPac.Profiles.nameAsKey(fromName);
    if (this._watchingProfiles[fromKey]) {
      if (this._currentProfileName === fromName) {
        this._currentProfileName = toName;
      }
      this.applyProfile(this._currentProfileName);
    }

    return this._setOptions(changes);
  }

  /**
   * Rename a profile and update references and options
   * @param {String} fromName The original profile name
   * @param {String} toname The target profile name
   * @returns {Promise<YellowDogxyOptions>} The updated options
   */
  renameProfile(fromName, toName) {
    this.log.method('Options#renameProfile', this, arguments);
    if (YellowDogxyPac.Profiles.byName(toName, this._options)) {
      return Promise.reject(new Error(`Target name ${name} already taken!`));
    }
    const profile = YellowDogxyPac.Profiles.byName(fromName, this._options);
    if (!profile) {
      return Promise.reject(new ProfileNotExistError(fromName));
    }

    profile.name = toName;
    const changes = {};
    changes[YellowDogxyPac.Profiles.nameAsKey(profile)] = profile;

    this._replaceRefChanges(fromName, toName, changes);
    for (var key of Object.keys(changes || {})) {
      var value = changes[key];
      this._options[key] = value;
    }

    const fromKey = YellowDogxyPac.Profiles.nameAsKey(fromName);
    changes[fromKey] = undefined;
    delete this._options[fromKey];

    if (this._watchingProfiles[fromKey]) {
      if (this._currentProfileName === fromName) {
        this._currentProfileName = toName;
      }
      this.applyProfile(this._currentProfileName);
    }

    return this._setOptions(changes);
  }

  /**
   * Add a temp rule.
   * @param {String} domain The domain for the temp rule.
   * @param {String} profileName The profile to apply for the domain.
   * @returns {Promise} A promise which is fulfilled when the rule is applied.
   */
  addTempRule(domain, profileName) {
    let key;
    this.log.method('Options#addTempRule', this, arguments);
    if (!this._currentProfileName) { return Promise.resolve(); }
    const profile = YellowDogxyPac.Profiles.byName(profileName, this._options);
    if (!profile) {
      return Promise.reject(new ProfileNotExistError(profileName));
    }
    if ((this._tempProfile == null)) {
      this._tempProfile = YellowDogxyPac.Profiles.create('', 'SwitchProfile');
      const currentProfile = this.currentProfile();
      this._tempProfile.color = currentProfile.color;
      this._tempProfile.defaultProfileName = currentProfile.name;
    }
    
    let changed = false;
    let rule = this._tempProfileRules[domain];
    if (rule && rule.profileName) {
      if (rule.profileName !== profileName) {
        key = YellowDogxyPac.Profiles.nameAsKey(rule.profileName);
        const list = this._tempProfileRulesByProfile[key];
        list.splice(list.indexOf(rule), 1);

        rule.profileName = profileName;
        changed = true;
      }
    } else {
      rule = {
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.' + domain
        },
        profileName,
        isTempRule: true
      };
      this._tempProfile.rules.push(rule);
      this._tempProfileRules[domain] = rule;
      changed = true;
    }

    key = YellowDogxyPac.Profiles.nameAsKey(profileName);
    let rulesByProfile = this._tempProfileRulesByProfile[key];
    if ((rulesByProfile == null)) {
      rulesByProfile = (this._tempProfileRulesByProfile[key] = []);
    }
    rulesByProfile.push(rule);

    if (changed) {
      YellowDogxyPac.Profiles.updateRevision(this._tempProfile);
      return this.applyProfile(this._currentProfileName);
    } else {
      return Promise.resolve();
    }
  }

  /**
   * Find a temp rule by domain.
   * @param {String} domain The domain of the temp rule.
   * @returns {Promise<?String>} The profile name for the domain, or null if such
   * rule does not exist.
   */
  queryTempRule(domain) {
    const rule = this._tempProfileRules[domain];
    if (rule) {
      if (rule.profileName) {
        return rule.profileName;
      } else {
        delete this._tempProfileRules[domain];
      }
    }
    return null;
  }

  /**
   * Add a condition to the current active switch profile.
   * @param {Object.<String,{}>} cond The condition to add
   * @param {string>} profileName The name of the result profile of the rule.
   * @returns {Promise} A promise which is fulfilled when the condition is saved.
   */
  addCondition(condition, profileName) {
    this.log.method('Options#addCondition', this, arguments);
    if (!this._currentProfileName) { return Promise.resolve(); }
    const profile = YellowDogxyPac.Profiles.byName(this._currentProfileName, this._options);
    if ((profile?.rules == null)) {
      return Promise.reject(new Error(
        `Cannot add condition to Profile ${this.profile.name} (${profile.type})`)
      );
    }
    const target = YellowDogxyPac.Profiles.byName(profileName, this._options);
    if ((target == null)) {
      return Promise.reject(new ProfileNotExistError(profileName));
    }
    if (!Array.isArray(condition)) {
      condition = [condition];
    }

    for (var cond of Array.from(condition)) {
      // Try to remove rules with the same condition first.
      var tag = YellowDogxyPac.Conditions.tag(cond);
      for (var i = 0, end = profile.rules.length, asc = 0 <= end; asc ? i < end : i > end; asc ? i++ : i--) {
        if (YellowDogxyPac.Conditions.tag(profile.rules[i].condition) === tag) {
          profile.rules.splice(i, 1);
          break;
        }
      }


      if (this._options['-addConditionsToBottom']) {
        profile.rules.push({
          condition: cond,
          profileName
        });
      } else {
        profile.rules.unshift({
          condition: cond,
          profileName
        });
      }
    }

    YellowDogxyPac.Profiles.updateRevision(profile);
    const changes = {};
    changes[YellowDogxyPac.Profiles.nameAsKey(profile)] = profile;
    return this._setOptions(changes);
  }

  /**
   * Set the defaultProfileName of the profile.
   * @param {string>} profileName The name of the profile to modify.
   * @param {string>} defaultProfileName The defaultProfileName to set.
   * @returns {Promise} A promise which is fulfilled when the profile is saved.
   */
  setDefaultProfile(profileName, defaultProfileName) {
    this.log.method('Options#setDefaultProfile', this, arguments);
    const profile = YellowDogxyPac.Profiles.byName(profileName, this._options);
    if ((profile == null)) {
      return Promise.reject(new ProfileNotExistError(profileName));
    } else if ((profile.defaultProfileName == null)) {
      return Promise.reject(new Error(`Profile ${this.profile.name} ` +
        "(@{profile.type}) does not have defaultProfileName!")
      );
    }
    const target = YellowDogxyPac.Profiles.byName(defaultProfileName, this._options);
    if ((target == null)) {
      return Promise.reject(new ProfileNotExistError(defaultProfileName));
    }

    profile.defaultProfileName = defaultProfileName;
    YellowDogxyPac.Profiles.updateRevision(profile);
    const changes = {};
    changes[YellowDogxyPac.Profiles.nameAsKey(profile)] = profile;
    return this._setOptions(changes);
  }

  /**
   * Add a profile to the options
   * @param {{}} profile The profile to create
   * @returns {Promise<{}>} The saved profile
   */
  addProfile(profile) {
    this.log.method('Options#addProfile', this, arguments);
    if (YellowDogxyPac.Profiles.byName(profile.name, this._options)) {
      return Promise.reject(
        new Error(`Target name ${profile.name} already taken!`));
    } else {
      const changes = {};
      changes[YellowDogxyPac.Profiles.nameAsKey(profile)] = profile;
      return this._setOptions(changes);
    }
  }

  /**
   * Get the matching results of a request
   * @param {{}} request The request to test
   * @returns {Promise<{profile: {}, results: {}[]}>} The last matched profile
   * and the matching details
   */
  matchProfile(request) {
    let lastProfile;
    if (!this._currentProfileName) {
      return Promise.resolve({profile: this._externalProfile, results: []});
    }
    const results = [];
    let profile =
      this._tempProfileActive ?
        this._tempProfile
      :
        YellowDogxyPac.Profiles.byName(this._currentProfileName, this._options);
    while (profile) {
      var next;
      lastProfile = profile;
      var result = YellowDogxyPac.Profiles.match(profile, request);
      if (result == null) { break; }
      results.push(result);
      if (Array.isArray(result)) {
        next = result[0];
      } else if (result.profileName) {
        next = YellowDogxyPac.Profiles.nameAsKey(result.profileName);
      } else {
        break;
      }
      profile = YellowDogxyPac.Profiles.byKey(next, this._options);
    }
    return Promise.resolve({profile: lastProfile, results});
  }

  /**
   * Notify Options that the proxy settings are set externally.
   * @param {{}} profile The external profile
   * @param {?{}} args Extra arguments
   * @param {boolean=false} args.noRevert If true, do not revert changes.
   * @param {boolean=false} args.internal If true, treat the profile change as
   * caused by the options itself instead of external reasons.
   * @returns {Promise} A promise which is fulfilled when the profile is set
   */
  setExternalProfile(profile, args) {
    if (this._options['-revertProxyChanges'] && !this._isSystem) {
      if ((profile.name !== this._currentProfileName) && this._currentProfileName) {
        if (!args?.noRevert) {
          this.applyProfile(this._revertToProfileName);
          this._revertToProfileName = null;
          return;
        } else {
          if (this._revertToProfileName == null) { this._revertToProfileName = this._currentProfileName; }
        }
      }
    }
    const p = YellowDogxyPac.Profiles.byName(profile.name, this._options);
    if (p) {
      if (args?.internal) {
        return this.applyProfile(p.name, {proxy: false});
      } else {
        return this.applyProfile(p.name,
          {proxy: false, system: this._isSystem, reason: 'external'});
      }
    } else {
      this._currentProfileName = null;
      this._externalProfile = profile;
      if (profile.color == null) { profile.color = '#49afcd'; }
      this._state.set({
        'currentProfileName': '',
        'externalProfile': profile,
        'validResultProfiles': [],
        'currentProfileCanAddRule': false
      });
      this.currentProfileChanged('external');
      return;
    }
  }

  /**
   * Switch options syncing on and off.
   * @param {boolean} enabled Whether to enable syncing
   * @param {?{}} args Extra arguments
   * @param {boolean=false} args.force If true, overwrite options when conflict
   * @returns {Promise} A promise which is fulfilled when the syncing is switched
   */
  setOptionsSync(enabled, args) {
    this.log.method('Options#setOptionsSync', this, arguments);
    if ((this.sync == null)) {
      return Promise.reject(new Error('Options syncing is unsupported.'));
    }
    return this._state.get({'syncOptions': ''}).then(({syncOptions}) => {
      if (!enabled) {
        if (syncOptions === 'sync') {
          this._state.set({'syncOptions': 'conflict'});
        }
        this.sync.enabled = false;
        this._syncWatchStop?.();
        this._syncWatchStop = null;
        return;
      }

      if (syncOptions === 'conflict') {
        if (!args?.force) {
          return Promise.reject(new Error(
            `Syncing not enabled due to conflict. Retry with force to overwrite \
local options and enable syncing.`));
        }
      }
      if (syncOptions === 'sync') { return; }
      return this._state.set({'syncOptions': 'sync'}).then(() => {
        if (syncOptions === 'conflict') {
          // Try to re-init options from sync.
          this.sync.enabled = false;
          return this._storage.remove().then(() => {
            this.sync.enabled = true;
            return this.init();
          });
        } else {
          this.sync.enabled = true;
          this._syncWatchStop?.();
          this.sync.requestPush(this._options);
          this._syncWatchStop = this.sync.watchAndPull(this._storage);
          return;
        }
      });
    });
  }

  /**
   * Clear the sync storage, resetting syncing state to pristine.
   * @returns {Promise} A promise which is fulfilled when the syncing is reset.
   */
  resetOptionsSync() {
    this.log.method('Options#resetOptionsSync', this, arguments);
    if ((this.sync == null)) {
      return Promise.reject(new Error('Options syncing is unsupported.'));
    }
    this.sync.enabled = false;
    this._syncWatchStop?.();
    this._syncWatchStop = null;
    this._state.set({'syncOptions': 'conflict'});

    return this.sync.storage.remove().then(() => {
      return this._state.set({'syncOptions': 'pristine'});
    });
  }
}
Options.initClass();

module.exports = Options;
