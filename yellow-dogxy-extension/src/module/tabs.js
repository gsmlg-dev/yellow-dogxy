class ChromeTabs {
  static initClass() {
    this.prototype._defaultAction = null;
    this.prototype._badgeTab = null;
  }

  constructor(actionForUrl) {
    this.actionForUrl = actionForUrl;
    this._dirtyTabs = {};
  }

  ignoreError() {
    chrome.runtime.lastError;
  }

  watch() {
    chrome.tabs.onUpdated.addListener(this.onUpdated.bind(this));
    return chrome.tabs.onActivated.addListener(info => {
      return chrome.tabs.get(info.tabId, tab => {
        if (chrome.runtime.lastError) { return; }
        if (this._dirtyTabs.hasOwnProperty(info.tabId)) {
          return this.onUpdated(tab.id, {}, tab);
        }
      });
    });
  }

  resetAll(action) {
    this._defaultAction = action;
    chrome.tabs.query({}, tabs => {
      this._dirtyTabs = {};
      return tabs.forEach(tab => {
        this._dirtyTabs[tab.id] = tab.id;
        if (tab.active) { return this.onUpdated(tab.id, {}, tab); }
      });
    });
    if (chrome.action.setPopup != null) {
      chrome.action.setTitle({title: action.title});
    } else {
      chrome.action.setTitle({title: action.shortTitle});
    }
    return this.setIcon(action.icon);
  }

  onUpdated(tabId, changeInfo, tab) {
    if (this._dirtyTabs.hasOwnProperty(tab.id)) {
      delete this._dirtyTabs[tab.id];
    } else if ((changeInfo.url == null)) {
      if ((changeInfo.status != null) && (changeInfo.status !== 'loading')) {
        return;
      }
    }
    return this.processTab(tab, changeInfo);
  }

  processTab(tab, changeInfo) {
    let id;
    if (this._badgeTab) {
      for (id of Object.keys(this._badgeTab || {})) {
        try { chrome.action.setBadgeText?.({text: '', tabId: id}); } catch (error) {}
        this._badgeTab = null;
      }
    }

    if ((tab.url == null) || (tab.url.indexOf("chrome") === 0)) {
      if (this._defaultAction) {
        chrome.action.setTitle({
          title: this._defaultAction.title,
          tabId: tab.id
        });
        this.clearIcon(tab.id);
      }
      return;
    }
    return this.actionForUrl(tab.url).then(action => {
      if (!action) {
        this.clearIcon(tab.id);
        return;
      }
      this.setIcon(action.icon, tab.id);
      if (chrome.action.setPopup != null) {
        return chrome.action.setTitle({title: action.title, tabId: tab.id});
      } else {
        return chrome.action.setTitle({title: action.shortTitle, tabId: tab.id});
      }
    });
  }

  setTabBadge(tab, badge) {
    if (this._badgeTab == null) { this._badgeTab = {}; }
    this._badgeTab[tab.id] = true;
    chrome.action.setBadgeText?.({text: badge.text, tabId: tab.id});
    return chrome.action.setBadgeBackgroundColor?.({
      color: badge.color,
      tabId: tab.id
    });
  }

  setIcon(icon, tabId) {
    if (icon == null) { return; }
    const params = icon.path ? {path: icon.path} : {imageData: icon};
    if (tabId != null) { params.tabId = tabId; }
    return chrome.action.setIcon?.(params, this.ignoreError);
  }

  clearIcon(tabId) {
    if (this._defaultAction?.icon == null) { return; }
    return this.setIcon(this._defaultAction.icon, tabId);
  }
}
ChromeTabs.initClass();

module.exports = ChromeTabs;
