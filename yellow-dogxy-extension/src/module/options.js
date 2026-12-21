const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  YellowDogxyPac
} = YellowDogxyTarget;
const {
  Promise
} = YellowDogxyTarget;
const querystring = require('querystring');
const WebRequestMonitor = require('./web_request_monitor');
const ChromePort = require('./chrome_port');
const fetchUrl = require('./fetch_url');
const {callChrome} = require('./chrome_api');
const Url = require('url');

const alarmHandlers = {};
const pendingAlarms = [];
let tabRequestInfoConnected = null;
if ((typeof chrome !== 'undefined') && (chrome.alarms?.onAlarm != null)) {
  chrome.alarms.onAlarm.addListener(function(alarm) {
    if (alarmHandlers[alarm.name]) {
      return alarmHandlers[alarm.name]();
    } else {
      return pendingAlarms.push(alarm);
    }
  });
}
if ((typeof chrome !== 'undefined') && (chrome.runtime?.onConnect != null)) {
  chrome.runtime.onConnect.addListener(rawPort => tabRequestInfoConnected?.(rawPort));
}

const replayAlarms = function() {
  const queued = pendingAlarms.splice(0, pendingAlarms.length);
  for (var alarm of Array.from(queued)) {
    alarmHandlers[alarm.name]?.();
  }
};

class ChromeOptions extends YellowDogxyTarget.Options {
  static initClass() {
    this.prototype._inspect = null;
  
    this.prototype.fetchUrl = fetchUrl;
  
    this.prototype._proxyNotControllable = null;
  
    this.prototype._badgeTitle = null;
  
    this.prototype._quickSwitchCanEnable = false;
  
    this.prototype._requestMonitor = null;
    this.prototype._monitorWebRequests = false;
    this.prototype._tabRequestInfoPorts = null;
  }

  updateProfile(...args) {
    return super.updateProfile(...Array.from(args || [])).then(function(results) {
      let error = false;
      for (var profileName of Object.keys(results || {})) {
        var result = results[profileName];
        if (result instanceof Error) {
          error = true;
          break;
        }
      }
      if (error) {} 
        // TODO(catus): Find a better way to notify the user.
        /*
        @setBadge(
          text: '!'
          color: '#faa732'
          title: chrome.i18n.getMessage('browserAction_titleDownloadFail')
        )
        */
      return results;
    });
  }
  proxyNotControllable() { return this._proxyNotControllable; }
  setProxyNotControllable(reason, badge) {
    this._proxyNotControllable = reason;
    if (reason) {
      this._state.set({'proxyNotControllable': reason});
      return this.setBadge(badge);
    } else {
      this._state.remove(['proxyNotControllable']);
      return this.clearBadge();
    }
  }
  setBadge(options) {
    if (!options) {
      options =
        this._proxyNotControllable ?{
          text: '=',
          color: '#da4f49'
        }
        :{
          text: '?',
          color: '#49afcd'
        };
    }
    chrome.action.setBadgeText({text: options.text});
    chrome.action.setBadgeBackgroundColor({color: options.color});
    if (options.title) {
      this._badgeTitle = options.title;
      return chrome.action.setTitle({title: options.title});
    } else {
      return this._badgeTitle = null;
    }
  }
  clearBadge() {
    if (this.externalApi?.disabled) { return; }
    if (this._badgeTitle) {
      this.currentProfileChanged('clearBadge');
    }
    if (this._proxyNotControllable) {
      this.setBadge();
    } else {
      chrome.action.setBadgeText?.({text: ''});
    }
  }
  static watchQuickSwitch(ready, log) {
    // Register synchronously. The click itself can be what starts the worker.
    const run = handler => ready.then(handler).catch(error => log.error(error));
    chrome.action.onClicked?.addListener(tab => run(options => options.quickSwitch(tab)));
    chrome.contextMenus?.onClicked.addListener(info => {
      if (info.menuItemId !== 'enableQuickSwitch') { return; }
      return run(options => options._setOptions({'-enableQuickSwitch': info.checked}).then(() => {
        if (info.checked && !options._quickSwitchCanEnable) {
          return chrome.tabs.create({url: chrome.runtime.getURL('options.html#/ui')});
        }
      }));
    });
  }

  setQuickSwitch(quickSwitch, canEnable) {
    this._quickSwitchCanEnable = canEnable;
    chrome.action.setPopup?.({popup: quickSwitch ? '' : 'popup/index.html'});
    chrome.contextMenus?.update('enableQuickSwitch', {checked: !!quickSwitch});
    return Promise.resolve();
  }

  quickSwitch(tab) {
    this.clearBadge();
    const profiles = this._options['-quickSwitchProfiles'];
    if (!this._options['-enableQuickSwitch'] || profiles.length < 2) {
      return chrome.tabs.create({url: 'popup/index.html'});
    }
    const index = (profiles.indexOf(this._currentProfileName) + 1) % profiles.length;
    return this.applyProfile(profiles[index]).then(() => {
      if (!this._options['-refreshOnProfileChange'] || !tab.url) { return; }
      if (/^(chrome|about:|moz-)/.test(tab.url)) { return; }
      return callChrome(chrome.tabs, 'reload', [tab.id]);
    });
  }

  setInspect(settings) {
    if (this._inspect) {
      if (settings.showMenu) {
        this._inspect.enable();
      } else {
        this._inspect.disable();
      }
    }
    return Promise.resolve();
  }
  setMonitorWebRequests(enabled) {
    this._monitorWebRequests = enabled;
    if (enabled && (this._requestMonitor == null)) {
      this._tabRequestInfoPorts = {};
      const domainForReq = req => YellowDogxyPac.baseDomainForUrl(req.url);
      const isAlreadyMatched = req => {
        if (!req.url) { return false; }
        let profile = this.currentProfile();
        const seen = new Set();
        while (profile?.profileType === 'VirtualProfile' && !seen.has(profile.name)) {
          seen.add(profile.name);
          profile = this.profile(profile.defaultProfileName);
        }
        if (profile?.profileType !== 'SwitchProfile') { return false; }
        const request = YellowDogxyPac.Conditions.requestFromUrl(req.url);
        if (this._tempRules?.some(rule => YellowDogxyPac.Conditions.match(rule.condition, request))) {
          return true;
        }
        const matched = YellowDogxyPac.Profiles.match(profile, request);
        return matched != null && !Array.isArray(matched);
      };
      this._requestMonitor = new WebRequestMonitor(domainForReq, isAlreadyMatched);
      this._requestMonitor.watchTabs((tabId, info) => {
        if (!this._monitorWebRequests) { return; }
        if (info.errorCount > 0) {
          info.badgeSet = true;
          const badge = {text: info.errorCount.toString(), color: '#f0ad4e'};
          callChrome(chrome.action, 'setBadgeText', [{text: badge.text, tabId}]);
          callChrome(chrome.action, 'setBadgeBackgroundColor', [{
            color: badge.color,
            tabId
          }]);
        } else if (info.badgeSet) {
          info.badgeSet = false;
          callChrome(chrome.action, 'setBadgeText', [{text: '', tabId}]);
        }
        return this._tabRequestInfoPorts[tabId]?.postMessage({
          errorCount: info.errorCount,
          summary: info.summary
        });
      });

      return tabRequestInfoConnected = rawPort => {
        if (rawPort.name !== 'tabRequestInfo') { return; }
        if (!this._monitorWebRequests) { return; }
        let tabId = null;
        const port = new ChromePort(rawPort);
        port.onMessage.addListener(msg => {
          ({
            tabId
          } = msg);
          this._tabRequestInfoPorts[tabId] = port;
          const info = this._requestMonitor.tabInfo[tabId];
          if (info) {
            return port.postMessage({
              errorCount: info.errorCount,
              summary: info.summary
            });
          }
        });
        return port.onDisconnect.addListener(() => {
          if (tabId != null) { return delete this._tabRequestInfoPorts[tabId]; }
        });
      };
    }
  }

  schedule(name, periodInMinutes, callback) {
    name = 'yellowdogxy.' + name;
    if (periodInMinutes < 0) {
      delete alarmHandlers[name];
      chrome.alarms.clear(name);
    } else {
      alarmHandlers[name] = callback;
      replayAlarms();
      // Recreating an existing alarm on each worker wake postpones its next run.
      return chrome.alarms.get(name).then(alarm => {
        if (alarmHandlers[name] === callback && alarm?.periodInMinutes !== periodInMinutes) {
          return chrome.alarms.create(name, {periodInMinutes});
        }
      });
    }
    return Promise.resolve();
  }

  printFixedProfile(profile) {
    if (profile.profileType !== 'FixedProfile') { return; }
    let result = '';
    for (var scheme of Array.from(YellowDogxyPac.Profiles.schemes)) {
      if (profile[scheme.prop]) {
        var pacResult = YellowDogxyPac.Profiles.pacResult(profile[scheme.prop]);
        if (scheme.scheme) {
          result += `${scheme.scheme}: ${pacResult}\n`;
        } else {
          result += `${pacResult}\n`;
        }
      }
    }
    if (!result) { result = chrome.i18n.getMessage(
      'browserAction_profileDetails_DirectProfile'); }
    return result;
  }

  printProfile(profile) {
    let type = profile.profileType;
    if (type.indexOf('RuleListProfile') >= 0) {
      type = 'RuleListProfile';
    }

    if (type === 'FixedProfile') {
      return this.printFixedProfile(profile);
    } else if ((type === 'PacProfile') && profile.pacUrl) {
      return profile.pacUrl;
    } else {
      return chrome.i18n.getMessage('browserAction_profileDetails_' + type) || null;
    }
  }

  upgrade(options, changes) {
    return super.upgrade(options).catch(err => {
      if (options?.['schemaVersion']) { return Promise.reject(err); }
      let getOldOptions = process.env.BUILD !== 'release' && this.switchySharp ?
        this.switchySharp.getOptions().timeout(1000)
      :
        Promise.reject();

      getOldOptions = getOldOptions.catch(function() {
        if (options?.['config']) {
          return Promise.resolve(options);
        } else if ((typeof localStorage !== 'undefined') && localStorage['config']) {
          return Promise.resolve(localStorage);
        } else {
          return new Promise((resolve, reject) => chrome.storage.local.get(['config', 'profiles'], function(items) {
            if (chrome.runtime.lastError || (items?.config == null)) {
              return reject(new YellowDogxyTarget.Options.NoOptionsError());
            } else {
              return resolve(items);
            }
          }));
        }
      });

      return getOldOptions.then(oldOptions => {
        let upgraded;
        const i18n = {
          upgrade_profile_auto: chrome.i18n.getMessage('upgrade_profile_auto')
        };
        try {
          // Upgrade from SwitchySharp.
          upgraded = require('./upgrade')(oldOptions, i18n);
        } catch (ex) {
          this.log.error(ex);
          return Promise.reject(ex);
        }
        if ((typeof localStorage !== 'undefined') && localStorage['config']) {
          Object.getPrototypeOf(localStorage).clear.call(localStorage);
        }
        chrome.storage.local.remove(['config', 'profiles']);
        this._state.set({'firstRun': 'upgrade'});
        return this && ChromeOptions.prototype.__proto__.upgrade.call(this, upgraded, upgraded);
      });
    });
  }

  onFirstRun(reason) {
    return chrome.tabs.create({url: chrome.runtime.getURL('options.html')});
  }

  getPageInfo({tabId, url}) {
    const errorCount = this._requestMonitor?.tabInfo[tabId]?.errorCount;
    const result = errorCount ? {errorCount} : null;
    const getBadge = new Promise(function(resolve, reject) {
      if ((chrome.action.getBadgeText == null)) {
        resolve('');
        return;
      }
      return chrome.action.getBadgeText({tabId}, result => resolve(result));
    });

    const getInspectUrl = this._state.get({inspectUrl: ''});
    return Promise.join(getBadge, getInspectUrl, (badge, {inspectUrl}) => {
      if ((badge === '#') && inspectUrl) {
        url = inspectUrl;
      } else {
        this.clearBadge();
      }
      if (!url) { return result; }
      if (url.substr(0, 6) === 'chrome') {
        const errorPagePrefix = 'chrome://errorpage/';
        if (url.substr(0, errorPagePrefix.length) === errorPagePrefix) {
          url = querystring.parse(url.substr(url.indexOf('?') + 1)).lasturl;
          if (!url) { return result; }
        } else {
          return result;
        }
      }
      if (url.substr(0, 6) === 'about:') { return result; }
      if (url.substr(0, 4) === 'moz-') { return result; }
      const hostname = Url.parse(url).hostname;
      const domain = YellowDogxyPac.getBaseDomain(hostname);

      return {
        url,
        hostname,
        domain,
        tempRuleProfileName: this.queryTempRule(domain),
        errorCount
      };
  });
  }
}
ChromeOptions.initClass();

module.exports = ChromeOptions;
