let SwitchySharp;
const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  YellowDogxyPac
} = YellowDogxyTarget;
const {
  Promise
} = YellowDogxyTarget;
const ChromePort = require('./chrome_port');

module.exports = (SwitchySharp = (function() {
  SwitchySharp = class SwitchySharp {
    static initClass() {
      this.extId = 'dpplabbmogkhghncfbfdeeokoefdjegm';
      this.prototype.port = null;
  
      this.prototype._getOptions = null;
      this.prototype._getOptionsResolver = null;
      this.prototype._monitorTimerId = null;
    }

    monitor(action) {
      if (location.href.substr(0, 4) === 'moz-') { return; }
      if ((typeof port === 'undefined' || port === null) && (this._monitorTimerId == null)) {
        this._monitorTimerId = setInterval(this._connect.bind(this), 5000);
        if (action !== 'reconnect') {
          return this._connect();
        }
      }
    }

    getOptions() {
      if (!this._getOptions) {
        this._getOptions = new Promise(resolve => {
          this._getOptionsResolver = resolve;
          return this.monitor();
        });
      }
      return this._getOptions;
    }

    _onMessage(msg) {
      if (this._monitorTimerId) {
        clearInterval(this._monitorTimerId);
        this._monitorTimerId = null;
      }
      switch (msg?.action) {
        case 'state':
          // State changed.
          YellowDogxyTarget.Log.log(msg);
          if (this._getOptionsResolver) {
            return this.port.postMessage({action: 'getOptions'});
          }
          break;
        case 'options':
          this._getOptionsResolver?.(msg.options);
          return this._getOptionsResolver = null;
      }
    }

    _onDisconnect(msg) {
      this.port = null;
      this._getOptions = null;
      this._getOptionsResolver = null;
      return this.monitor('reconnect');
    }

    _connect() {
      if (!this.port) {
        this.port = new ChromePort(chrome.runtime.connect(SwitchySharp.extId));
        this.port.onDisconnect.addListener(this._onDisconnect.bind(this));
        this.port?.onMessage.addListener(this._onMessage.bind(this));
      }
      try {
        this.port.postMessage({action: 'disable'});
      } catch (_) {
        this.port = null;
      }
      return (this.port != null);
    }
  };
  SwitchySharp.initClass();
  return SwitchySharp;
})());
