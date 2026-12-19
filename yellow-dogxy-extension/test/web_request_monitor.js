const {expect} = require('chai');
const YellowDogxyPac = require('yellow-dogxy-pac');
const WebRequestMonitor = require('../src/module/web_request_monitor');

describe('WebRequestMonitor', function() {
  const originalChrome = global.chrome;
  let listeners;

  beforeEach(function() {
    listeners = {};
    const makeEvent = name => ({
      addListener(cb) { listeners[name] = cb; }
    });
    global.chrome = {
      webRequest: {
        onBeforeRequest: makeEvent('onBeforeRequest'),
        onErrorOccurred: makeEvent('onErrorOccurred')
      },
      tabs: {
        onCreated: makeEvent('onCreated'),
        onRemoved: makeEvent('onRemoved'),
        onReplaced: makeEvent('onReplaced'),
        onUpdated: makeEvent('onUpdated'),
        query(_query, cb) { cb([{id: 1}]); }
      }
    };
  });

  afterEach(function() {
    global.chrome = originalChrome;
  });

  it('counts only real network errors and ignores aborted, blocked, and non-web requests', function() {
    const monitor = new WebRequestMonitor(req => YellowDogxyPac.baseDomainForUrl(req.url));
    const updates = [];
    monitor.watchTabs((tabId, info) => updates.push({tabId, errorCount: info.errorCount}));

    listeners.onBeforeRequest({tabId: 1, requestId: '1', type: 'xmlhttprequest', url: 'https://slow.example.com/api'});
    listeners.onErrorOccurred({tabId: 1, requestId: '2', url: 'https://canceled.example.com/a', error: 'net::ERR_ABORTED'});
    listeners.onErrorOccurred({tabId: 1, requestId: '3', url: 'https://ads.example.com/a', error: 'net::ERR_BLOCKED_BY_CLIENT'});
    listeners.onErrorOccurred({tabId: 1, requestId: '4', url: 'http://127.0.0.1:8080/a', error: 'net::ERR_CONNECTION_REFUSED'});
    listeners.onErrorOccurred({tabId: 1, requestId: '5', url: 'chrome-extension://abc/a', error: 'net::ERR_FAILED'});
    expect(monitor.tabInfo[1].errorCount).to.equal(0);

    listeners.onErrorOccurred({tabId: 1, requestId: '6', url: 'https://blocked.example.org/app.js', error: 'net::ERR_CONNECTION_TIMED_OUT'});
    listeners.onErrorOccurred({tabId: 1, requestId: '7', url: 'https://cdn.blocked.example.org/a.css', error: 'net::ERR_CONNECTION_RESET'});
    expect(monitor.tabInfo[1].errorCount).to.equal(2);
    expect(monitor.tabInfo[1].summary).to.eql({'example.org': {errorCount: 2}});
    expect(updates.at(-1)).to.eql({tabId: 1, errorCount: 2});
  });

  it('suppresses errors for domains already matched by shouldIgnoreRequest', function() {
    const profile = YellowDogxyPac.Profiles.create('auto switch', 'SwitchProfile');
    profile.rules = [
      {condition: {conditionType: 'DomainSuffixCondition', pattern: 'google-analytics.com'}, profileName: 'proxy'}
    ];
    const shouldIgnore = req => {
      const matched = YellowDogxyPac.Profiles.match(profile, YellowDogxyPac.Conditions.requestFromUrl(req.url));
      return matched != null && !Array.isArray(matched);
    };
    const monitor = new WebRequestMonitor(req => YellowDogxyPac.baseDomainForUrl(req.url), shouldIgnore);
    monitor.watchTabs(() => {});

    listeners.onErrorOccurred({tabId: 1, url: 'https://www.google-analytics.com/g/collect', error: 'net::ERR_CERT_AUTHORITY_INVALID'});
    listeners.onErrorOccurred({tabId: 1, url: 'http://localhost:3000/api', error: 'net::ERR_CONNECTION_REFUSED'});
    expect(monitor.tabInfo[1].errorCount).to.equal(0);

    listeners.onErrorOccurred({tabId: 1, url: 'https://unmatched.example.net/x', error: 'net::ERR_CONNECTION_TIMED_OUT'});
    expect(monitor.tabInfo[1].errorCount).to.equal(1);
    expect(monitor.tabInfo[1].summary).to.eql({'example.net': {errorCount: 1}});
  });

  it('resets tab errors on main_frame navigation except chrome://errorpage/', function() {
    const monitor = new WebRequestMonitor(req => YellowDogxyPac.baseDomainForUrl(req.url));
    const counts = [];
    monitor.watchTabs((_tabId, info) => counts.push(info.errorCount));

    listeners.onErrorOccurred({tabId: 2, url: 'https://blocked.example.org/', error: 'net::ERR_CONNECTION_TIMED_OUT'});
    expect(monitor.tabInfo[2].errorCount).to.equal(1);

    listeners.onBeforeRequest({tabId: 2, type: 'main_frame', url: 'chrome://errorpage/?lasturl=https://blocked.example.org/'});
    expect(monitor.tabInfo[2].errorCount).to.equal(1);

    listeners.onBeforeRequest({tabId: 2, type: 'main_frame', url: 'https://another.example.com/'});
    expect(monitor.tabInfo[2].errorCount).to.equal(0);
    expect(monitor.tabInfo[2].summary).to.eql({});
    expect(counts.at(-1)).to.equal(0);
  });
});
