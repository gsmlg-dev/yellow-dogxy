const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  YellowDogxyPac
} = YellowDogxyTarget;
const {
  Promise
} = YellowDogxyTarget;
const {
  chromeApiPromisify
} = require('../chrome_api');
const ProxyImpl = require('./proxy_impl');

class SettingsProxyImpl extends ProxyImpl {
  static initClass() {
    this.prototype.features = ['fullUrlHttp', 'pacScript', 'watchProxyChange'];
  
    this.prototype._proxyChangeWatchers = null;
  }
  constructor(log) {
    super(log);
    this._proxyChangeWatchers = [];
    if (chrome?.proxy?.settings?.onChange != null) {
      chrome.proxy.settings.onChange.addListener(details => {
        if (this._proxyChangeWatchers.length === 0) {
          return this._pendingProxyChange = details;
        } else {
          return this._proxyChangeListener(details);
        }
      });
    }
  }
  static isSupported() { return (chrome?.proxy?.settings != null); }
  applyProfile(profile, meta, options) {
    if (meta == null) { meta = profile; }
    if (profile.profileType === 'SystemProfile') {
      // Clear proxy settings, returning proxy control to Chromium.
      return chromeApiPromisify(chrome.proxy.settings, 'clear')({}).then(() => {
        chrome.proxy.settings.get({}, this._proxyChangeListener.bind(this));
      });
    }
    let config = {};
    if (profile.profileType === 'DirectProfile') {
      config['mode'] = 'direct';
    } else if (profile.profileType === 'PacProfile') {
      config['mode'] = 'pac_script';

      config['pacScript'] =
        !profile.pacScript || YellowDogxyPac.Profiles.isFileUrl(profile.pacUrl) ?{
          url: profile.pacUrl,
          mandatory: true
        }
        :{
          data: YellowDogxyPac.PacGenerator.ascii(profile.pacScript),
          mandatory: true
        };
    } else if (profile.profileType === 'FixedProfile') {
      config = this._fixedProfileConfig(profile);
    } else {
      config['mode'] = 'pac_script';
      config['pacScript'] = {
        mandatory: true,
        data: this.getProfilePacScript(profile, meta, options)
      };
    }
    return this.setProxyAuth(profile, options).then(() => chromeApiPromisify(chrome.proxy.settings, 'set')({value: config})).then(() => {
      chrome.proxy.settings.get({}, this._proxyChangeListener.bind(this));
    });
  }
  _fixedProfileConfig(profile) {
    let protocol;
    const config = {};
    config['mode'] = 'fixed_servers';
    const rules = {};
    const protocols = ['proxyForHttp', 'proxyForHttps', 'proxyForFtp'];
    let protocolProxySet = false;
    for (protocol of Array.from(protocols)) {
      if (profile[protocol] != null) {
        rules[protocol] = profile[protocol];
        protocolProxySet = true;
      }
    }

    if (profile.fallbackProxy) {
      if (profile.fallbackProxy.scheme === 'http') {
        // Chromium does not allow HTTP proxies in 'fallbackProxy'.
        if (!protocolProxySet) {
          // Use 'singleProxy' if no proxy is configured for other protocols.
          rules['singleProxy'] = profile.fallbackProxy;
        } else {
          // Try to set the proxies of all possible protocols.
          for (protocol of Array.from(protocols)) {
            if (rules[protocol] == null) { rules[protocol] = JSON.parse(JSON.stringify(profile.fallbackProxy)); }
          }
        }
      } else {
        rules['fallbackProxy'] = profile.fallbackProxy;
      }
    } else if (!protocolProxySet) {
      config['mode'] = 'direct';
    }

    if (config['mode'] !== 'direct') {
      let bypassList;
      rules['bypassList'] = (bypassList = []);
      for (var condition of Array.from(profile.bypassList)) {
        bypassList.push(this._formatBypassItem(condition));
      }
      config['rules'] = rules;
    }
    return config;
  }
  _formatBypassItem(condition) {
    const str = YellowDogxyPac.Conditions.str(condition);
    const i = str.indexOf(' ');
    return str.substr(i + 1);
  }
  _proxyChangeListener(details) {
    return (Array.from(this._proxyChangeWatchers != null ? this._proxyChangeWatchers : [])).map((watcher) =>
      watcher(details));
  }
  watchProxyChange(callback) {
    if (this._proxyChangeWatchers == null) { this._proxyChangeWatchers = []; }
    this._proxyChangeWatchers.push(callback);
    if (this._pendingProxyChange != null) {
      const pending = this._pendingProxyChange;
      this._pendingProxyChange = null;
      callback(pending);
    }
  }
  parseExternalProfile(details, options) {
    let profile, prop;
    let pattern;
    if (details.name) {
      return details;
    }
    switch (details.value.mode) {
      case 'system':
        return YellowDogxyPac.Profiles.byName('system');
      case 'direct':
        return YellowDogxyPac.Profiles.byName('direct');
      case 'auto_detect':
        return YellowDogxyPac.Profiles.create({
          profileType: 'PacProfile',
          name: '',
          pacUrl: 'http://wpad/wpad.dat'
        });
      case 'pac_script':
        var {
          url
        } = details.value.pacScript;
        if (url) {
          profile = null;
          YellowDogxyPac.Profiles.each(options, function(key, p) {
            if ((p.profileType === 'PacProfile') && (p.pacUrl === url)) {
              return profile = p;
            }
          });
          return profile != null ? profile : YellowDogxyPac.Profiles.create({
            profileType: 'PacProfile',
            name: '',
            pacUrl: url
          });
        } else { return (function() {
          profile = null;
          let script = details.value.pacScript.data;
          YellowDogxyPac.Profiles.each(options, function(key, p) {
            if ((p.profileType === 'PacProfile') && (p.pacScript === script)) {
              return profile = p;
            }
          });
          if (profile) { return profile; }
          // Try to parse the prefix used by this class.
          script = script.trim();
          const magic = '/*YellowDogxyProfile*';
          if (script.substr(0, magic.length) === magic) {
            const end = script.indexOf('*/');
            if (end > 0) {
              const i = magic.length;
              const tokens = script.substring(magic.length, end).split('*');
              let [profileName, revision] = Array.from(tokens);
              try {
                profileName = JSON.parse(profileName);
              } catch (_) {
                profileName = null;
              }
              if (profileName && revision) {
                profile = YellowDogxyPac.Profiles.byName(profileName, options);
                if (YellowDogxyPac.Revision.compare(profile.revision, revision) === 0) {
                  return profile;
                }
              }
            }
          }
          return YellowDogxyPac.Profiles.create({
            profileType: 'PacProfile',
            name: '',
            pacScript: script
          });
        })(); }
      case 'fixed_servers':
        var props = ['proxyForHttp', 'proxyForHttps', 'proxyForFtp',
          'fallbackProxy', 'singleProxy'];
        var proxies = {};
        for (prop of Array.from(props)) {
          var result = YellowDogxyPac.Profiles.pacResult(details.value.rules[prop]);
          if ((prop === 'singleProxy') && (details.value.rules[prop] != null)) {
            proxies['fallbackProxy'] = result;
          } else {
            proxies[prop] = result;
          }
        }
        var bypassSet = {};
        var bypassCount = 0;
        if (details.value.rules.bypassList) {
          for (pattern of Array.from(details.value.rules.bypassList)) {
            bypassSet[pattern] = true;
            bypassCount++;
          }
        }
        if (bypassSet['<local>']) {
          for (var host of Array.from(YellowDogxyPac.Conditions.localHosts)) {
            if (bypassSet[host]) {
              delete bypassSet[host];
              bypassCount--;
            }
          }
        }
        profile = null;
        YellowDogxyPac.Profiles.each(options, (key, p) => {
          if (p.profileType !== 'FixedProfile') { return; }
          if (p.bypassList.length !== bypassCount) { return; }
          for (var condition of Array.from(p.bypassList)) {
            if (!bypassSet[condition.pattern]) { return; }
          }
          const {
            rules
          } = this._fixedProfileConfig(p);
          if (rules['singleProxy']) {
            rules['fallbackProxy'] = rules['singleProxy'];
            delete rules['singleProxy'];
          }
          if (rules == null) { return; }
          for (prop of Array.from(props)) {
            if (rules[prop] || proxies[prop]) {
              if (YellowDogxyPac.Profiles.pacResult(rules[prop]) !== proxies[prop]) {
                return;
              }
            }
          }
          return profile = p;
        });
        if (profile) {
          return profile;
        } else {
          profile = YellowDogxyPac.Profiles.create({
            profileType: 'FixedProfile',
            name: ''
          });
          for (prop of Array.from(props)) {
            if (details.value.rules[prop]) {
              if (prop === 'singleProxy') {
                profile['fallbackProxy'] = details.value.rules[prop];
              } else {
                profile[prop] = details.value.rules[prop];
              }
            }
          }
          profile.bypassList =
            (() => {
            const result1 = [];
            for (pattern of Object.keys(bypassSet || {})) {
              result1.push({conditionType: 'BypassCondition', pattern});
            }
            return result1;
          })();
          return profile;
        }
    }
  }
}
SettingsProxyImpl.initClass();

module.exports = SettingsProxyImpl;
