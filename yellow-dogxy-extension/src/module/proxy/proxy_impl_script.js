const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  Promise
} = YellowDogxyTarget;
const ProxyImpl = require('./proxy_impl');

class ScriptProxyImpl extends ProxyImpl {
  static initClass() {
    this.prototype.features = ['socks5Auth'];
    this.prototype._proxyScriptUrl = 'js/proxy_script.min.js';
    this.prototype._proxyScriptDisabled = false;
    this.prototype._proxyScriptInitialized = false;
    this.prototype._proxyScriptState = {};
  }
  static isSupported() {
    return (globalThis.browser?.proxy?.register != null) || (globalThis.browser?.proxy?.registerProxyScript != null);
  }
  watchProxyChange(callback) { return null; }
  applyProfile(profile, state, options) {
    this.log.error(
      'Your browser is outdated! Full-URL based matching, etc. unsupported! ' +
      "Please update your browser ASAP!");
    state = state != null ? state : {};
    this._options = options;
    state.currentProfileName = profile.name;
    if (profile.name === '') {
      state.tempProfile = profile;
    }
    if (profile.profileType === 'SystemProfile') {
      // MOZ: SystemProfile cannot be done now due to lack of "PASS" support.
      // https://bugzilla.mozilla.org/show_bug.cgi?id=1319634
      // In the mean time, let's just unregister the script.
      if (browser.proxy.unregister != null) {
        browser.proxy.unregister();
      } else {
        // Some older browers may not ship with .unregister API.
        // In that case, let's just set an invalid script to unregister it.
        browser.proxy.registerProxyScript('js/yellowdogxy_invalid_proxy_script.js');
      }
      this._proxyScriptDisabled = true;
    } else {
      this._proxyScriptState = state;
      Promise.all([
        browser.runtime.getBrowserInfo(),
        this._initWebextProxyScript(),
      ]).then((...args) => {
        const [info] = Array.from(args[0]);
        if ((info.vendor === 'Mozilla') && (info.buildID < '20170918220054')) {
          // MOZ: Legacy proxy support expects PAC-like string return type.
          // TODO(catus): Remove support for string return type.
          this.log.error(
            'Your browser is outdated! SOCKS5 DNS/Auth unsupported! ' +
            `Please update your browser ASAP! (Current Build ${info.buildID})`);
          this._proxyScriptState.useLegacyStringReturn = true;
        }
        return this._proxyScriptStateChanged();
      });
    }
    return this.setProxyAuth(profile, options);
  }
  _initWebextProxyScript() {
    let promise;
    if (!this._proxyScriptInitialized) {
      browser.proxy.onProxyError.addListener(err => {
        if (err?.message != null) {
          if (err.message.indexOf('Invalid Proxy Rule: DIRECT') >= 0) {
            // DIRECT cannot be parsed in Mozilla earlier due to a bug. Even
            // though it throws, it actually falls back to direct connection
            // so it works.
            // https://bugzilla.mozilla.org/show_bug.cgi?id=1355198
            return;
          }
          if (err.message.indexOf('Return type must be a string') >= 0) {
            // MOZ: Legacy proxy support expects PAC-like string return type.
            // TODO(catus): Remove support for string return type.
            //
            this.log.error(
              'Your browser is outdated! SOCKS5 DNS/Auth unsupported! ' +
              'Please update your browser ASAP!');
            this._proxyScriptState.useLegacyStringReturn = true;
            this._proxyScriptStateChanged();
            return;
          }
        }
        return this.log.error(err);
      });
      browser.runtime.onMessage.addListener(message => {
        if (message.event !== 'proxyScriptLog') { return; }
        if (message.level === 'error') {
          return this.log.error(message);
        } else if (message.level === 'warn') {
          return this.log.error(message);
        } else {
          return this.log.log(message);
        }
      });
    }

    if (!this._proxyScriptInitialized || this._proxyScriptDisabled) {
      promise = new Promise(function(resolve) {
        var onMessage = function(message) {
          if (message.event !== 'proxyScriptLoaded') { return; }
          resolve();
          browser.runtime.onMessage.removeListener(onMessage);
        };
        return browser.runtime.onMessage.addListener(onMessage);
      });
      // The API has been renamed to .register but for some old browsers' sake:
      if (browser.proxy.register != null) {
        browser.proxy.register(this._proxyScriptUrl);
      } else {
        browser.proxy.registerProxyScript(this._proxyScriptUrl);
      }
      this._proxyScriptDisabled = false;
    } else {
      promise = Promise.resolve();
    }
    this._proxyScriptInitialized = true;
    return promise;
  }

  _proxyScriptStateChanged() {
    return browser.runtime.sendMessage({
      event: 'proxyScriptStateChanged',
      state: this._proxyScriptState,
      options: this._options
    }, {
      toProxyScript: true
    });
  }
}
ScriptProxyImpl.initClass();

module.exports = ScriptProxyImpl;
