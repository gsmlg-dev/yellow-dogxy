class WebRequestMonitor {
  constructor(getSummaryId, shouldIgnoreRequest) {
    this.getSummaryId = getSummaryId;
    this.shouldIgnoreRequest = shouldIgnoreRequest;
    this.watching = false;
    this.tabsWatching = false;
    this._callbacks = [];
    this._tabCallbacks = [];
    this.tabInfo = {};
  }

  watch(callback) {
    this._callbacks.push(callback);
    if (this.watching) { return; }
    if (!chrome.webRequest) {
      console.log('Request monitor disabled! No webRequest permission.');
      return;
    }
    chrome.webRequest.onBeforeRequest.addListener(
      this._requestStart.bind(this),
      {urls: ['<all_urls>']}
    );
    chrome.webRequest.onErrorOccurred.addListener(
      this._requestError.bind(this),
      {urls: ['<all_urls>']}
    );
    this.watching = true;
  }

  _emit(status, req) {
    for (const callback of this._callbacks) {
      callback(status, req);
    }
  }

  _requestStart(req) {
    if (req.tabId < 0 || req.type !== 'main_frame') { return; }
    this._emit('start', req);
  }

  _requestError(req) {
    if (req.tabId < 0) { return; }
    const err = req.error || '';
    const url = req.url || '';
    if (err === 'net::ERR_ABORTED') { return; }
    if (err === 'net::ERR_INCOMPLETE_CHUNKED_ENCODING') { return; }
    if (err.indexOf('BLOCKED') >= 0) { return; }
    if (err.indexOf('net::ERR_FILE_') === 0) { return; }
    // Blocked by other extensions in Firefox.
    if (err.indexOf('NS_ERROR_ABORT') === 0) { return; }
    if (url.indexOf('file:') === 0) { return; }
    if (url.indexOf('chrome') === 0) { return; }
    if (url.indexOf('about:') === 0) { return; }
    if (url.indexOf('moz-') === 0) { return; }
    // Some ad-blocking extensions may redirect requests to 127.0.0.1.
    if (url.indexOf('://127.0.0.1') > 0) { return; }
    if (this.shouldIgnoreRequest?.(req)) { return; }
    this._emit('error', req);
  }

  watchTabs(callback) {
    this._tabCallbacks.push(callback);
    if (this.tabsWatching) { return; }
    this.watch(this.setTabRequestInfo.bind(this));
    this.tabsWatching = true;
    chrome.tabs.onCreated.addListener(tab => {
      if (!tab.id) { return; }
      this.tabInfo[tab.id] = this._newTabInfo();
    });
    chrome.tabs.onRemoved.addListener(tabId => {
      delete this.tabInfo[tabId];
    });
    chrome.tabs.onReplaced?.addListener((added, removed) => {
      if (this.tabInfo[added] == null) { this.tabInfo[added] = this._newTabInfo(); }
      delete this.tabInfo[removed];
    });
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      const id = tab?.id ?? tabId;
      const info = this.tabInfo[id] ?? (this.tabInfo[id] = this._newTabInfo());
      for (const cb of this._tabCallbacks) {
        cb(id, info, null, 'updated');
      }
    });
    return chrome.tabs.query({}, tabs => {
      for (const tab of tabs) {
        if (this.tabInfo[tab.id] == null) {
          this.tabInfo[tab.id] = this._newTabInfo();
        }
      }
    });
  }

  _newTabInfo() {
    return {
      errorCount: 0,
      summary: {}
    };
  }

  setTabRequestInfo(status, req) {
    if (req.tabId < 0) { return; }
    const info = this.tabInfo[req.tabId] ?? (this.tabInfo[req.tabId] = this._newTabInfo());
    if (status === 'start' && req.type === 'main_frame') {
      if ((req.url || '').indexOf('chrome://errorpage/') === 0) { return; }
      info.errorCount = 0;
      info.summary = {};
    } else if (status === 'error') {
      const id = this.getSummaryId?.(req);
      if (id == null) { return; }
      info.errorCount++;
      const summaryItem = info.summary[id] ?? (info.summary[id] = {errorCount: 0});
      summaryItem.errorCount++;
    } else {
      return;
    }
    for (const cb of this._tabCallbacks) {
      cb(req.tabId, info, req, status);
    }
  }
}

module.exports = WebRequestMonitor;
