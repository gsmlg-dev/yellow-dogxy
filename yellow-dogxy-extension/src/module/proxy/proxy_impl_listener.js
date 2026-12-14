const YellowDogxyTarget = require('yellow-dogxy-target');
// The browser only accepts native promises as onRequest return values.
// DO NOT USE Bluebird Promises here!
const NativePromise = typeof Promise !== 'undefined' && Promise !== null ? Promise : null;
const ProxyImpl = require('./proxy_impl');

class ListenerProxyImpl extends ProxyImpl {
  static initClass() {
    this.prototype.features = ['fullUrl', 'socks5Auth'];
  }
  static isSupported() { return (typeof Promise !== 'undefined' && Promise !== null) && (globalThis.browser?.proxy?.onRequest != null); }
  constructor() {
    super(...arguments);
    this._optionsReady = new NativePromise(resolve => {
      return this._optionsReadyCallback = resolve;
    });
    // We want to register listeners early so that it can start blocking requests
    // when starting the browser & extension, returning correct results later.
    this._initRequestListeners();
  }
  _initRequestListeners() {
    browser.proxy.onRequest.addListener(this.onRequest.bind(this),
      {urls: ["<all_urls>"]});
    return browser.proxy.onError.addListener(this.onError.bind(this));
  }
  watchProxyChange(callback) { return null; }
  applyProfile(profile, state, options) {
    this._options = options;
    this._profile = profile;
    this._optionsReadyCallback?.();
    this._optionsReadyCallback = null;
    return this.setProxyAuth(profile, options);
  }
  onRequest(requestDetails) {
    // The browser only recognizes native promises return values, not Bluebird.
    return NativePromise.resolve(this._optionsReady.then(() => {
      let next;
      const request = YellowDogxyPac.Conditions.requestFromUrl(requestDetails.url);
      let profile = this._profile;
      while (profile) {
        var result = YellowDogxyPac.Profiles.match(profile, request);
        if (!result) {
          switch (profile.profileType) {
            case 'DirectProfile':
              return {type: 'direct'};
              break;
            case 'SystemProfile':
              // Returning undefined means using the default proxy from previous.
              // https://hg.mozilla.org/mozilla-central/rev/9f0ee2f582a2#l1.337
              return undefined;
              break;
            default:
              throw new Error('Unsupported profile: ' + profile.profileType);
          }
        }
        if (Array.isArray(result)) {
          var proxy = result[2];
          var auth = result[3];
          if (proxy) { return this.proxyInfo(proxy, auth); }
          next = result[0];
        } else if (result.profileName) {
          next = YellowDogxyPac.Profiles.nameAsKey(result.profileName);
        } else {
          break;
        }
        profile = YellowDogxyPac.Profiles.byKey(next, this._options);
      }

      throw new Error('Profile not found: ' + next);
    }));
  }
  onError(error) {
    return this.log.error(error);
  }
  proxyInfo(proxy, auth) {
    const proxyInfo = {
      type: proxy.scheme,
      host: proxy.host,
      port: proxy.port
    };
    if (proxyInfo.type === 'socks5') {
      // MOZ: SOCKS5 proxies should be specified as "type": "socks".
      // https://developer.mozilla.org/en-US/Add-ons/WebExtensions/API/proxy/ProxyInfo
      proxyInfo.type = 'socks';
      if (auth) {
        // Username & password here are only available for SOCKS5.
        // https://developer.mozilla.org/en-US/Add-ons/WebExtensions/API/proxy/ProxyInfo
        // HTTP proxy auth must be handled via webRequest.onAuthRequired.
        proxyInfo.username = auth.username;
        proxyInfo.password = auth.password;
      }
    }
    if (proxyInfo.type === 'socks') {
      // Enable SOCKS remote DNS.
      // TODO(catus): Maybe allow the users to configure this?
      proxyInfo.proxyDNS = true;
    }

    // TODO(catus): Maybe allow proxyDNS for socks4? Server may support SOCKS4a.
    // It cannot default to true though, since SOCKS4 servers that does not have
    // the SOCKS4a extension may simply refuse to work.

    return [proxyInfo];
  }
}
ListenerProxyImpl.initClass();

module.exports = ListenerProxyImpl;
