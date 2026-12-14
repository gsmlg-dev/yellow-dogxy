let ExternalApi;
const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  YellowDogxyPac
} = YellowDogxyTarget;
const {
  Promise
} = YellowDogxyTarget;
const ChromePort = require('./chrome_port');

module.exports = (ExternalApi = (function() {
  ExternalApi = class ExternalApi {
    static initClass() {
      this.prototype.knownExts =
        {'padekgcemlokbadohgkifijomclgjgif': 32};
      this.prototype.disabled = false;
  
      this.prototype._previousProfileName = null;
    }
    constructor(options) {
      this.options = options;
    }
    listen() {
      if (!chrome.runtime.onConnectExternal) { return; }
      return chrome.runtime.onConnectExternal.addListener(rawPort => {
        const port = new ChromePort(rawPort);
        port.onMessage.addListener(msg => this.onMessage(msg, port));
        return port.onDisconnect.addListener(this.reenable.bind(this));
      });
    }

    reenable() {
      if (!this.disabled) { return; }

      this.options.setProxyNotControllable(null);
      chrome.action.setPopup?.({popup: 'popup/index.html'});
      this.options.reloadQuickSwitch();
      this.disabled = false;
      this.options.clearBadge();
      return this.options.applyProfile(this._previousProfileName);
    }

    checkPerm(port, level) {
      const perm = this.knownExts[port.sender.id] || 0;
      if (perm < level) {
        port.postMessage({action: 'error', error: 'permission'});
        return false;
      } else {
        return true;
      }
    }

    onMessage(msg, port) {
      this.options.log.log(`${port.sender.id} -> ${msg.action}`, msg);
      switch (msg.action) {
        case 'disable':
          if (!this.checkPerm(port, 16)) { return; }
          if (this.disabled) { return; }
          this.disabled = true;
          this._previousProfileName = this.options.currentProfile()?.name || 'system';
          this.options.applyProfile('system').then(() => {
            let reason = 'disabled';
            if (this.knownExts[port.sender.id] >= 32) {
              reason = 'upgrade';
            }
            return this.options.setProxyNotControllable(reason, {text: 'X', color: '#5ab432'});
        });
          chrome.action.setPopup?.({popup: 'popup/index.html'});
          return port.postMessage({action: 'state', state: 'disabled'});
        case 'enable':
          this.reenable();
          return port.postMessage({action: 'state', state: 'enabled'});
        case 'getOptions':
          if (!this.checkPerm(port, 8)) { return; }
          return port.postMessage({action: 'options', options: this.options.getAll()});
        default:
          return port.postMessage({
            action: 'error',
            error: 'noSuchAction',
            action_name: msg.action
          });
      }
    }
  };
  ExternalApi.initClass();
  return ExternalApi;
})());
