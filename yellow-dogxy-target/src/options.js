/* @module yellow-dogxy-target/options */
const Promise = require('bluebird');
const Log = require('./log');
const Storage = require('./storage');
const YellowDogxyPac = require('yellow-dogxy-pac');
const jsondiffpatch = require('jsondiffpatch');

// MV3 stores runtime state, logs and options in the same local storage area.
const isOptionKey = key => key === 'schemaVersion' || key[0] === '-' || key[0] === '+';
const optionsOnly = items => Object.fromEntries(
  Object.entries(items).filter(([key]) => isOptionKey(key)));

function migrateRuleToV3(rule) {
  if (!rule || !rule.condition || typeof rule.profileName !== 'string') { return []; }
  const {Conditions} = YellowDogxyPac;
  const {condition} = rule;
  const emit = nextCondition => [{...rule, condition: nextCondition}];
  switch (condition.conditionType) {
    case 'DomainCondition': {
      const domain = Conditions.normalizeDomain(condition.pattern);
      return Conditions.isValidDomain(domain)
        ? emit({conditionType: 'DomainCondition', pattern: domain})
        : [];
    }
    case 'DomainSuffixCondition': {
      const domain = Conditions.normalizeDomain(condition.pattern, true);
      return Conditions.isValidDomain(domain)
        ? emit({conditionType: 'DomainSuffixCondition', pattern: domain})
        : [];
    }
    case 'IpCondition': {
      const text = condition.prefixLength != null
        ? `${condition.ip}/${condition.prefixLength}`
        : condition.ip;
      const addr = Conditions.parseIp(text);
      return addr
        ? emit({
          conditionType: 'IpCondition',
          ip: Conditions.normalizeIp(addr),
          prefixLength: addr.subnetMask
        })
        : [];
    }
    case 'HostWildcardCondition': {
      const results = [];
      for (const raw of String(condition.pattern || '').split('|')) {
        const part = raw.trim();
        if (!part) { continue; }
        if (part.startsWith('*.') || part.startsWith('**.') || part.startsWith('.')) {
          const domain = Conditions.normalizeDomain(part, true);
          if (Conditions.isValidDomain(domain)) {
            results.push({...rule, condition: {conditionType: 'DomainSuffixCondition', pattern: domain}});
          }
          continue;
        }
        const addr = Conditions.parseIp(part);
        if (addr) {
          results.push({
            ...rule,
            condition: {
              conditionType: 'IpCondition',
              ip: Conditions.normalizeIp(addr),
              prefixLength: addr.subnetMask
            }
          });
          continue;
        }
        const domain = Conditions.normalizeDomain(part);
        if (Conditions.isValidDomain(domain)) {
          results.push({...rule, condition: {conditionType: 'DomainCondition', pattern: domain}});
        }
      }
      return results;
    }
    default:
      return [];
  }
}

function tempConditionForDomain(domain) {
  const {Conditions} = YellowDogxyPac;
  const addr = Conditions.parseIp(domain);
  if (addr) {
    return {
      conditionType: 'IpCondition',
      ip: Conditions.normalizeIp(addr),
      prefixLength: addr.subnetMask
    };
  }
  return {
    conditionType: 'DomainSuffixCondition',
    pattern: Conditions.normalizeDomain(domain, true)
  };
}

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
    if (!isOptionKey(key)) { return; }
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

  constructor(options, _storage, _state, log, sync, proxyImpl, session) {
    this._setOptions = this._setOptions.bind(this);
    this._storage = _storage || new Storage();
    this._state = _state || new Storage();
    this.log = log;
    this.sync = sync;
    if (sync) { sync.isOptionKey = isOptionKey; }
    this.proxyImpl = proxyImpl;
    this._options = {};
    this._session = session;
    this._tempRules = [];
    if (this.log == null) { this.log = Log; }
    if ((options == null)) {
      this.init();
    } else {
      this.ready = this._replaceOptions(options).then(() => this.init());
    }
  }

  /**
   * Attempt to load options from local and remote storage.
   * @param {?{}} args Extra arguments
   * @param {number=3} args.retry Number of retries before giving up.
   * @returns {Promise<YellowDogxyOptions>} The loaded options
   */
  loadOptions({retry = 3} = {}) {
    this._syncWatchStop?.();
    this._syncWatchStop = null;
    this._watchStop?.();
    this._watchStop = null;

    const read = (operation, remaining = retry) => operation().catch(error => {
      if (remaining <= 0 || error instanceof Storage.StorageUnavailableError) { throw error; }
      return read(operation, remaining - 1);
    });
    const pull = this.sync?.enabled ?
      read(() => this.sync.copyTo(this._storage)).catch(error => {
        this.log.error(error);
        // Keep the saved preference for the next worker start. Never push a
        // local snapshot if we could not first reconcile it with the remote.
        this.sync.enabled = false;
        if (error instanceof Storage.StorageUnavailableError) { this.sync = null; }
      }) : Promise.resolve();

    return this.optionsLoaded = pull.then(() => read(() => this._storage.get(null))).then(stored => {
      // The extension's legacy upgrader still needs the original config and profiles.
      return this.upgrade(stored).catch(NoOptionsError, error => {
        if (Object.keys(stored).some(isOptionKey)) { throw error; }
        return this._firstRunOptions();
      });
    }).then(([options, changes]) => {
      return this._storage.apply({changes: optionsOnly(changes)}).return(optionsOnly(options));
    }).tap(options => {
      this._options = options;
      this._watchStop = this._watch();
      if (!this.sync) { return this._state.set({syncOptions: 'unsupported'}); }
      if (this.sync.enabled) {
        this._syncWatchStop = this.sync.watchAndPull(this._storage);
        return this._state.set({syncOptions: 'sync'});
      }
      return this._state.get({'syncOptions': ''}).then(({syncOptions}) => {
        if (syncOptions) { return; }
        return this.sync.storage.get('schemaVersion').then(
          ({schemaVersion}) => this._state.set({syncOptions: schemaVersion ? 'conflict' : 'pristine'}),
          () => this._state.set({syncOptions: 'conflict'}));
      });
    });
  }

  _firstRunOptions() {
    const defaults = this.getDefaultOptions();
    return this._state.get({firstRun: 'new', syncOptions: ''}).tap(({firstRun}) => {
      return this._state.set({firstRun});
    }).then(({syncOptions}) => {
      if (!this.sync || syncOptions === 'conflict') { return [defaults, defaults]; }
      return this.sync.storage.get(null).then(remote => {
        if (!remote.schemaVersion) { return [defaults, defaults]; }
        return this.upgrade(optionsOnly(remote)).then(([options]) => {
          this.sync.enabled = true;
          return this.sync.copyTo(this._storage, options).return([options, {}]);
        });
      }, () => [defaults, defaults]);
    });
  }

  /**
   * Attempt to initialize (or reinitialize) options.
   * @returns {Promise<YellowDogxyOptions>} A promise that is fulfilled on ready.
   */
  init() {
    // An empty rule list is also the marker that this browser session has started.
    let resumed = false;
    this.ready = this.loadOptions().then(() => Promise.join(
      this._state.get({currentProfileName: this.fallbackProfileName, isSystemProfile: false}),
      this._session ? this._session.get('tempRules') : {},
      (state, {tempRules}) => {
        resumed = Array.isArray(tempRules);
        this._tempRules = tempRules || [];
        const startup = !resumed && this._options['-startupProfileName'];
        const current = state.isSystemProfile ? 'system' : state.currentProfileName;
        return this.applyProfile(startup || current || this.fallbackProfileName, {update: false})
          .catch(err => {
            if (!(err instanceof ProfileNotExistError)) { this.log.error(err); }
            return this.applyProfile(this.fallbackProfileName, {update: false});
          });
      }
    )).then(() => this.getAll());

    this.ready.then(() => {
      if (this.sync?.enabled) { this.sync.requestPush(this._options); }

      this._state.get({'firstRun': ''}).then(({firstRun}) => {
        if (firstRun) { return this.onFirstRun(firstRun); }
      });

      if (!resumed && this._options['-downloadInterval'] > 0) {
        return this.updateProfile();
      }
    }).catch(err => this.log.error(err));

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
    if (!Object.keys(options || {}).some(isOptionKey)) {
      return Promise.reject(new NoOptionsError());
    }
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
      const defaults = YellowDogxyPac.Profiles.defaultBuiltinRules();
      for (const key of Object.keys(options)) {
        if (key[0] !== '+') { continue; }
        const profile = options[key];
        if (profile?.profileType !== 'SwitchProfile') { continue; }
        profile.rules = (profile.rules || []).flatMap(migrateRuleToV3);
        const existing = profile.builtinRules || {};
        profile.builtinRules = {
          local: existing.local || {...defaults.local},
          privateNetwork: existing.privateNetwork || {...defaults.privateNetwork}
        };
        YellowDogxyPac.Profiles.updateRevision(profile);
        changes[key] = profile;
      }
      for (const obsolete of ['-showConditionTypes', '-exportLegacyRuleList']) {
        if (obsolete in options) {
          delete options[obsolete];
          changes[obsolete] = undefined;
        }
      }
      version = (changes['schemaVersion'] = (options['schemaVersion'] = 3));
    }
    if (version === 3) {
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

  _replaceOptions(items) {
    const options = optionsOnly(items);
    YellowDogxyPac.Profiles.assertNoCycles(options);
    return this._storage.get(null).then(stored => {
      const obsolete = Object.keys(stored).filter(key => isOptionKey(key) && !(key in options));
      return this._storage.set(options).then(() => this._storage.remove(obsolete));
    });
  }

  /**
   * Reset the options to the given options or initial options.
   * @param {?YellowDogxyOptions} options The options to set. Defaults to initial.
   * @returns {Promise<YellowDogxyOptions>} The options just applied
   */
  reset(options) {
    this.log.method('Options#reset', this, arguments);
    if (options == null) { options = this.getDefaultOptions(); }
    return this.upgrade(this.parseOptions(options)).then(([opt]) => this._replaceOptions(opt))
      .then(() => {
        this._stopSync();
        return this._state.remove(['syncOptions', 'syncedProfiles']);
      }).then(() => this._session?.remove('tempRules')).then(() => this.init());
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
  getAll() { return optionsOnly(this._options); }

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
    
    // jsondiffpatch mutates its input. Validate the candidate before replacing
    // any live rule, keeping the current configuration usable after rejection.
    const delta = optionsOnly(patch);
    const keys = Object.keys(delta);
    const candidate = {...this._options};
    for (const key of keys) {
      if (key in candidate) { candidate[key] = structuredClone(candidate[key]); }
    }
    jsondiffpatch.patch(candidate, delta);
    const changes = {};
    for (const key of keys) {
      if (key[0] === '+' && candidate[key]) {
        YellowDogxyPac.Profiles.allReferenceSet(candidate[key], candidate, {profileNotFound: 'ignore'});
      }
      changes[key] = candidate[key];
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
  applyProfile(name, options = {}) {
    this.log.method('Options#applyProfile', this, arguments);
    return Promise.try(() => {
      const profile = this.profile(name);
      if (!profile) { throw new ProfileNotExistError(name); }

      const rules = (options.tempRules || this._tempRules).filter(rule => this.profile(rule.profileName));
      let effective = profile;
      if (options.proxy !== false && rules.length && YellowDogxyPac.Profiles.isIncludable(profile)) {
        effective = YellowDogxyPac.Profiles.create({
          name: '',
          profileType: 'SwitchProfile',
          defaultProfileName: profile.name,
          color: profile.color,
          rules
        });
        YellowDogxyPac.Profiles.updateRevision(effective);
      }
      const watching = YellowDogxyPac.Profiles.allReferenceSet(effective, this._options,
        {profileNotFound: this._profileNotFound.bind(this)});
      const applied = options.proxy === false ? null :
        this.proxyImpl.applyProfile(effective, profile, this._options);

      // Keep both the popup and rule matching on the last accepted profile until
      // the browser has acknowledged the new settings.
      return Promise.resolve(applied).then(() => {
        this._currentProfileName = profile.name;
        this._isSystem = options.system || profile.profileType === 'SystemProfile';
        this._watchingProfiles = watching;
        this._tempRules = rules;
        this._tempProfileActive = effective !== profile;
        this._tempProfile = this._tempProfileActive ? effective : null;
        this.currentProfileChanged(options.reason);

        return Promise.all([
          this._state.set({
            currentProfileName: profile.name,
            isSystemProfile: this._isSystem,
            currentProfileCanAddRule: profile.rules != null && profile.profileType !== 'VirtualProfile'
          }),
          this._setAvailableProfiles(),
          this._session?.set({tempRules: rules})
        ]);
      }).then(() => {
        if (options.proxy !== false && options.update !== false &&
            this._options['-downloadInterval'] > 0 && this._currentProfileName === profile.name) {
          this.updateProfile(Object.values(watching)).catch(err => this.log.error(err));
        }
      });
    });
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
          const current = YellowDogxyPac.Profiles.byKey(key, this._options);
          if (!current || YellowDogxyPac.Profiles.updateUrl(current) !== url) { return profile; }
          profile = {...current, lastUpdate: new Date().toISOString()};
          if (YellowDogxyPac.Profiles.update(profile, data)) {
            YellowDogxyPac.Profiles.allReferenceSet(profile, this._options, {profileNotFound: 'ignore'});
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
    this.log.method('Options#addTempRule', this, arguments);
    if (!this._currentProfileName) { return Promise.resolve(); }
    const profile = YellowDogxyPac.Profiles.byName(profileName, this._options);
    if (!profile) {
      return Promise.reject(new ProfileNotExistError(profileName));
    }
    if (this.queryTempRule(domain) === profileName) { return Promise.resolve(); }

    const condition = tempConditionForDomain(domain);
    const tag = YellowDogxyPac.Conditions.tag(condition);
    const rule = {
      condition,
      profileName,
      isTempRule: true
    };
    const tempRules = this._tempRules.slice();
    const index = tempRules.findIndex(item => YellowDogxyPac.Conditions.tag(item.condition) === tag);
    tempRules[index < 0 ? tempRules.length : index] = rule;
    return this.applyProfile(this._currentProfileName, {tempRules});
  }

  queryTempRule(domain) {
    const tag = YellowDogxyPac.Conditions.tag(tempConditionForDomain(domain));
    const rule = this._tempRules.find(item => YellowDogxyPac.Conditions.tag(item.condition) === tag);
    return rule?.profileName || null;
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
    const visited = new Set();
    let profile =
      this._tempProfileActive ?
        this._tempProfile
      :
        YellowDogxyPac.Profiles.byName(this._currentProfileName, this._options);
    while (profile) {
      if (visited.has(profile)) {
        return Promise.reject(new YellowDogxyPac.Profiles.ProfileCycleError(profile.name));
      }
      visited.add(profile);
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
          const name = this._revertToProfileName || this._currentProfileName;
          this._revertToProfileName = null;
          return this.applyProfile(name);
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

  _stopSync() {
    this._syncWatchStop?.();
    this._syncWatchStop = null;
    this.sync?.stop();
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
        this._stopSync();
        if (syncOptions === 'sync') {
          return this._state.set({'syncOptions': 'conflict'});
        }
        return;
      }

      if (syncOptions === 'conflict') {
        if (!args?.force) {
          return Promise.reject(new Error(
            `Syncing not enabled due to conflict. Retry with force to overwrite \
local options and enable syncing.`));
        }
        return this.sync.storage.get(null).then(remote => {
          if (!remote.schemaVersion) { throw new NoOptionsError(); }
          return this.upgrade(optionsOnly(remote));
        }).then(([options]) => this._replaceOptions(options))
          .then(() => this._state.remove('syncedProfiles'))
          .then(() => this._session?.remove('tempRules'))
          .then(() => {
            this.sync.enabled = true;
            return this.init();
          });
      }
      if (syncOptions === 'sync') { return; }
      return this._state.set({'syncOptions': 'sync'}).then(() => {
        this.sync.enabled = true;
        this._syncWatchStop?.();
        this.sync.requestPush(this._options);
        this._syncWatchStop = this.sync.watchAndPull(this._storage);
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
    this._stopSync();
    return this._state.set({'syncOptions': 'conflict'}).then(() => this.sync.storage.remove())
      .then(() => this._state.remove('syncedProfiles'))
      .then(() => this._state.set({'syncOptions': 'pristine'}));
  }
}
Options.initClass();

module.exports = Options;
