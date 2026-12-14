let Inspect;
const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  YellowDogxyPac
} = YellowDogxyTarget;
const {
  Promise
} = YellowDogxyTarget;

module.exports = (Inspect = (function() {
  Inspect = class Inspect {
    static initClass() {
      this.prototype._enabled = false;
  
      this.prototype.propForMenuItem = {
        'inspectPage': 'pageUrl',
        'inspectFrame': 'frameUrl',
        'inspectLink': 'linkUrl',
        'inspectElement': 'srcUrl'
      };
    }
    constructor(onInspect) {
      this.onInspect = onInspect;
      if ((chrome.contextMenus?.onClicked != null) && !Inspect._clickListenerInstalled) {
        Inspect._clickListenerInstalled = true;
        chrome.contextMenus.onClicked.addListener((info, tab) => {
          if (!this.propForMenuItem[info.menuItemId]) { return; }
          if (!this._enabled) { return; }
          return this.inspect(info, tab);
        });
      }
    }

    _createMenu(props) {
      return chrome.contextMenus.create(props, function() {
        chrome.runtime.lastError;
      });
    }

    enable() {
      if (chrome.contextMenus == null) { return; }
      // We don't need this API. However its presence indicates that Chrome >= 35,
      // which provides the menuItemId we need in contextMenu callback.
      // https://developer.chrome.com/extensions/contextMenus
      if (chrome.i18n.getUILanguage == null) { return; }

      if (this._enabled) { return; }

      const webResource = [
        "http://*/*",
        "https://*/*",
        "ftp://*/*"
      ];

      /* Not so useful...
      chrome.contextMenus.create({
        id: 'inspectPage'
        title: chrome.i18n.getMessage('contextMenu_inspectPage')
        contexts: ['page']
        onclick: @inspect.bind(this)
        documentUrlPatterns: webResource
      })
      */

      this._createMenu({
        id: 'inspectFrame',
        title: chrome.i18n.getMessage('contextMenu_inspectFrame'),
        contexts: ['frame'],
        documentUrlPatterns: webResource
      });

      this._createMenu({
        id: 'inspectLink',
        title: chrome.i18n.getMessage('contextMenu_inspectLink'),
        contexts: ['link'],
        targetUrlPatterns: webResource
      });

      this._createMenu({
        id: 'inspectElement',
        title: chrome.i18n.getMessage('contextMenu_inspectElement'),
        contexts: [
          'image',
          'video',
          'audio'
        ],
        targetUrlPatterns: webResource
      });

      return this._enabled = true;
    }

    disable() {
      if (!this._enabled) { return; }
      for (var menuId of Object.keys(this.propForMenuItem || {})) {
        try { chrome.contextMenus.remove(menuId); } catch (error) {}
      }
      return this._enabled = false;
    }

    inspect(info, tab) {
      if (!info.menuItemId) { return; }
      let url = info[this.propForMenuItem[info.menuItemId]];
      if (!url && (info.menuItemId === 'inspectPage')) {
        ({
          url
        } = tab);
      }
      if (!url) { return; }

      return this.onInspect(url, tab);
    }
  };
  Inspect.initClass();
  return Inspect;
})());
