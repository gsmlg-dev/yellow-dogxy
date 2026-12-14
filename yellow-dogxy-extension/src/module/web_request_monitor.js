let WebRequestMonitor;
const Heap = require('heap');
const Url = require('url');

module.exports = (WebRequestMonitor = (function() {
  WebRequestMonitor = class WebRequestMonitor {
    static initClass() {
  
      this.prototype._callbacks = null;
      this.prototype.watching = false;
      this.prototype.timer = null;
  
      this.prototype._requests = null;
      this.prototype._recentRequests = null;
  
      this.prototype.eventCategory = {
        start: 'ongoing',
        ongoing: 'ongoing',
        timeout: 'error',
        error: 'error',
        timeoutAbort: 'error',
        done: 'done'
      };
  
      this.prototype.tabsWatching = false;
      this.prototype._tabCallbacks = null;
    }
    constructor(getSummaryId) {
      this.getSummaryId = getSummaryId;
      this._requests = {};
      this._recentRequests = new Heap((a, b) => a._startTime - b._startTime);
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
      chrome.webRequest.onHeadersReceived.addListener(
        this._requestHeadersReceived.bind(this),
        {urls: ['<all_urls>']}
      );
      chrome.webRequest.onBeforeRedirect.addListener(
        this._requestRedirected.bind(this),
        {urls: ['<all_urls>']}
      );
      chrome.webRequest.onCompleted.addListener(
        this._requestDone.bind(this),
        {urls: ['<all_urls>']}
      );
      chrome.webRequest.onErrorOccurred.addListener(
        this._requestError.bind(this),
        {urls: ['<all_urls>']}
      );
      return this.watching = true;
    }

    _requestStart(req) {
      if (req.tabId < 0) { return; }
      req._startTime = Date.now();
      this._requests[req.requestId] = req;
      this._recentRequests.push(req);
      if (this.timer == null) { this.timer = setInterval(this._tick.bind(this), 1000); }
      return Array.from(this._callbacks).map((callback) =>
        callback('start', req));
    }

    _tick() {
      const now = Date.now();
      return (() => {
        let req;
        const result = [];
        while (req = this._recentRequests.peek()) {
          var reqInfo = this._requests[req.requestId];
          if (reqInfo && !reqInfo.noTimeout) {
            if ((now - req._startTime) < 5000) {
              break;
            } else {
              reqInfo.timeoutCalled = true;
              for (var callback of Array.from(this._callbacks)) {
                callback('timeout', reqInfo);
              }
            }
          }
          result.push(this._recentRequests.pop());
        }
        return result;
      })();
    }

    _requestHeadersReceived(req) {
      const reqInfo = this._requests[req.requestId];
      if (!reqInfo) { return; }
      reqInfo.noTimeout = true;
      if (reqInfo.timeoutCalled) {
        return Array.from(this._callbacks).map((callback) =>
          callback('ongoing', req));
      }
    }

    _requestRedirected(req) {
      const url = req.redirectUrl;
      if (!url) { return; }
      if ((url.indexOf('data:') === 0) || (url.indexOf('about:') === 0)) {
        return this._requestDone(req);
      }
    }

    _requestError(req) {
      let callback;
      const reqInfo = this._requests[req.requestId];
      delete this._requests[req.requestId];

      if (req.tabId < 0) { return; }
      if (req.error === 'net::ERR_INCOMPLETE_CHUNKED_ENCODING') { return; }
      if (req.error.indexOf('BLOCKED') >= 0) { return; }
      if (req.error.indexOf('net::ERR_FILE_') === 0) { return; }
      // Blocked by other extensions in Firefox.
      if (req.error.indexOf('NS_ERROR_ABORT') === 0) { return; }
      if (req.url.indexOf('file:') === 0) { return; }
      if (req.url.indexOf('chrome') === 0) { return; }
      if (req.url.indexOf('about:') === 0) { return; }
      if (req.url.indexOf('moz-') === 0) { return; }
      // Some ad-blocking extensions may redirect requests to 127.0.0.1.
      if (req.url.indexOf('://127.0.0.1') > 0) { return; }
      if (!reqInfo) { return; }
      if (req.error === 'net::ERR_ABORTED') {
        if (reqInfo.timeoutCalled && !reqInfo.noTimeout) {
          for (callback of Array.from(this._callbacks)) {
            callback('timeoutAbort', req);
          }
        }
        return;
      }
      return (() => {
        const result = [];
        for (callback of Array.from(this._callbacks)) {
          result.push(callback('error', req));
        }
        return result;
      })();
    }

    _requestDone(req) {
      for (var callback of Array.from(this._callbacks)) {
        callback('done', req);
      }
      return delete this._requests[req.requestId];
    }

    watchTabs(callback) {
      this._tabCallbacks.push(callback);
      if (this.tabsWatching) { return; }
      this.watch(this.setTabRequestInfo.bind(this));
      this.tabsWatching = true;
      chrome.tabs.onCreated.addListener(tab => {
        if (!tab.id) { return; }
        return this.tabInfo[tab.id] = this._newTabInfo();
      });
      chrome.tabs.onRemoved.addListener(tab => {
        return delete this.tabInfo[tab.id];
    });
      chrome.tabs.onReplaced?.addListener((added, removed) => {
        if (this.tabInfo[added] == null) { this.tabInfo[added] = this._newTabInfo(); }
        return delete this.tabInfo[removed];
    });
      chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
        const info = this.tabInfo[tab.id] != null ? this.tabInfo[tab.id] : (this.tabInfo[tab.id] = this._newTabInfo());
        if (!info) { return; }
        return (() => {
          const result = [];
          for (callback of Array.from(this._tabCallbacks)) {
            result.push(callback(tab.id, info, null, 'updated'));
          }
          return result;
        })();
      });
      return chrome.tabs.query({}, tabs => {
        return Array.from(tabs).map((tab) =>
          this.tabInfo[tab.id] != null ? this.tabInfo[tab.id] : (this.tabInfo[tab.id] = this._newTabInfo()));
      });
    }

    _newTabInfo() { return {
      requests: {},
      requestCount: 0,
      requestStatus: {},

      ongoingCount: 0,
      errorCount: 0,
      doneCount: 0,

      summary: {}
    }; }

    setTabRequestInfo(status, req) {
      const info = this.tabInfo[req.tabId];
      if (info) {
        let oldStatus;
        if ((status === 'start') && (req.type === 'main_frame')) {
          if (req.url.indexOf('chrome://errorpage/') !== 0) {
            const object = this._newTabInfo();
            for (var key of Object.keys(object || {})) {
              var value = object[key];
              info[key] = value;
            }
          }
        }
        if (info.requestCount > 1000) { return; }
        info.requests[req.requestId] = req;
        if (oldStatus = info.requestStatus[req.requestId]) {
          info[this.eventCategory[oldStatus] + 'Count']--;
        } else {
          if (status === 'timeoutAbort') { return; }
          info.requestCount++;
        }
        info.requestStatus[req.requestId] = status;
        info[this.eventCategory[status] + 'Count']++;
        const id = this.getSummaryId?.(req);
        if (id != null) {
          let summaryItem;
          if (this.eventCategory[status] === 'error') {
            if (this.eventCategory[oldStatus] !== 'error') {
              summaryItem = info.summary[id];
              if ((summaryItem == null)) {
                summaryItem = (info.summary[id] = {errorCount: 0});
              }
              summaryItem.errorCount++;
            }
          } else if (this.eventCategory[oldStatus] === 'error') {
            summaryItem = info.summary[id];
            if (summaryItem != null) { summaryItem.errorCount--; }
          }
        }
        return Array.from(this._tabCallbacks).map((callback) =>
          callback(req.tabId, info, req, status));
      }
    }
  };
  WebRequestMonitor.initClass();
  return WebRequestMonitor;
})());
