let ProxyAuth;
const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  YellowDogxyPac
} = YellowDogxyTarget;

module.exports = (ProxyAuth = (function() {
  ProxyAuth = class ProxyAuth {
    static initClass() {
  
      this.prototype.listening = false;
  
      this.prototype._proxies = {};
      this.prototype._fallbacks = [];
      this.prototype._requests = null;
    }
    constructor(log) {
      this._requests = {};
      this.log = log;
    }
    listen(ready) {
      if (this.listening) { return; }
      if (!chrome.webRequest) {
        this.log.error('Proxy auth disabled! No webRequest permission.');
        return;
      }
      if (!chrome.webRequest.onAuthRequired) {
        this.log.error('Proxy auth disabled! onAuthRequired not available.');
        return;
      }
      const addAuthListener = (spec, listener) => {
        chrome.webRequest.onAuthRequired.addListener(
          listener,
          {urls: ['<all_urls>']},
          spec
        );
        return (chrome.runtime.lastError == null);
      };
      let added = false;
      try {
        added = addAuthListener(['asyncBlocking'], (details, respond) => {
          if (details.isProxy && ready) {
            // A 407 can be the first event after service worker suspension.
            ready.then(() => respond(this.authHandler(details)), () => respond({}));
            return;
          }
          respond(this.authHandler(details));
        });
      } catch (err) {
        added = false;
      }
      if (!added) {
        try {
          added = addAuthListener(['blocking'], details => this.authHandler(details));
        } catch (blockingErr) {
          added = false;
        }
        if (!added) {
          this.log.error('Proxy auth disabled! onAuthRequired listener rejected.');
          return;
        }
      }
      chrome.webRequest.onCompleted.addListener(
        this._requestDone.bind(this),
        {urls: ['<all_urls>']}
      );
      chrome.webRequest.onErrorOccurred.addListener(
        this._requestDone.bind(this),
        {urls: ['<all_urls>']}
      );
      return this.listening = true;
    }

    _keyForProxy(proxy) { return `${proxy.host.toLowerCase()}:${proxy.port}`; }
    setProxies(profiles) {
      this._proxies = {};
      this._fallbacks = [];
      return (() => {
        const result = [];
        for (var profile of Array.from(profiles)) {
          if (profile.auth) {var auth;
          
            for (var scheme of Array.from(YellowDogxyPac.Profiles.schemes)) {
              if (profile[scheme.prop]) {
                auth = profile.auth?.[scheme.prop];
                if (!auth) { continue; }
                var proxy = profile[scheme.prop];
                var key = this._keyForProxy(proxy);
                var list = this._proxies[key];
                if ((list == null)) {
                  this._proxies[key] = (list = []);
                }
                list.push({
                  config: proxy,
                  auth,
                  name: profile.name + '.' + scheme.prop
                });
              }
            }

            var fallback = profile.auth?.['all'];
            if (fallback != null) {
              result.push(this._fallbacks.push({
                auth: fallback,
                name: profile.name + '.' + 'all'
              }));
            } else {
              result.push(undefined);
            }
          }
        }
        return result;
      })();
    }
    authHandler(details) {
      let proxy;
      if (!details.isProxy) { return {}; }
      let req = this._requests[details.requestId];
      if ((req == null)) {
        this._requests[details.requestId] = (req = {authTries: 0});
      }

      const key = this._keyForProxy({
        host: details.challenger.host,
        port: details.challenger.port
      });

      const list = this._proxies[key];
      const listLen = (list != null) ? list.length : 0;
      if (req.authTries < listLen) {
        proxy = list[req.authTries];
      } else {
        proxy = this._fallbacks[req.authTries - listLen];
      }
      this.log.log('ProxyAuth', key, req.authTries, proxy?.name);

      if (proxy == null) { return {}; }
      req.authTries++;
      return {authCredentials: proxy.auth};
    }

    _requestDone(details) {
      return delete this._requests[details.requestId];
    }
  };
  ProxyAuth.initClass();
  return ProxyAuth;
})());
