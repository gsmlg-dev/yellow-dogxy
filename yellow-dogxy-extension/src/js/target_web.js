angular.module('yellowdogxyTarget', []).factory('yellowdogxyTarget', function($q) {
  const decodeError = function(obj) {
    if (obj._error === 'error') {
      const err = new Error(obj.message);
      err.name = obj.name;
      err.stack = obj.stack;
      err.original = obj.original;
      return err;
    } else {
      return obj;
    }
  };
  const callBackgroundNoReply = (method, ...args) => chrome.runtime.sendMessage({
    method,
    args,
    noReply: true
  });
  const callBackground = function(method, ...args) {
    const d = $q['defer']();
    chrome.runtime.sendMessage({
      method,
      args
    }, function(response) {
      if (chrome.runtime.lastError != null) {
        d.reject(chrome.runtime.lastError);
        return;
      }
      if (response.error) {
        return d.reject(decodeError(response.error));
      } else {
        return d.resolve(response.result);
      }
    });
    return d.promise;
  };
  const connectBackground = function(name, message, callback) {
    const port = chrome.runtime.connect({name});
    var onDisconnect = function() {
      port.onDisconnect.removeListener(onDisconnect);
      return port.onMessage.removeListener(callback);
    };
    port.onDisconnect.addListener(onDisconnect);

    port.postMessage(message);
    port.onMessage.addListener(callback);
  };

  const isChromeUrl = url => (url.substr(0, 6) === 'chrome') ||
    (url.substr(0, 4) === 'moz-') || (url.substr(0, 6) === 'about:');

  const optionsChangeCallback = [];
  let requestInfoCallback = null;
  const prefix = 'yellowdogxy.local.';
  const urlParser = document.createElement('a');
  var yellowdogxyTarget = {
    options: null,
    state(name, value) {
      const d = $q['defer']();
      if (arguments.length === 1) {
        const keys = Array.isArray(name) ? name : [name];
        const storageKeys = keys.map(key => prefix + key);
        chrome.storage.local.get(storageKeys, function(items) {
          if (chrome.runtime.lastError != null) {
            d.reject(chrome.runtime.lastError);
            return;
          }
          const read = key => items[prefix + key];
          if (Array.isArray(name)) {
            return d.resolve(name.map(read));
          } else {
            return d.resolve(read(name));
          }
        });
        return d.promise;
      }
      const stored = {};
      stored[prefix + name] = value;
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage[prefix + name] = JSON.stringify(value);
        } catch (error) {}
      }
      chrome.storage.local.set(stored, function() {
        if (chrome.runtime.lastError != null) {
          return d.reject(chrome.runtime.lastError);
        } else {
          return d.resolve(value);
        }
      });
      return d.promise;
    },
    lastUrl(url) {
      const name = 'web.last_url';
      if (url) {
        yellowdogxyTarget.state(name, url);
        return url;
      } else {
        try { return JSON.parse(localStorage[prefix + name]); } catch (error) {}
      }
    },
    addOptionsChangeCallback(callback) {
      return optionsChangeCallback.push(callback);
    },
    refresh(args) {
      return callBackground('getAll').then(function(opt) {
        yellowdogxyTarget.options = opt;
        for (var callback of Array.from(optionsChangeCallback)) {
          callback(yellowdogxyTarget.options);
        }
        return args;
      });
    },
    renameProfile(fromName, toName) {
      return callBackground('renameProfile', fromName, toName).then(yellowdogxyTarget.refresh);
    },
    replaceRef(fromName, toName) {
      return callBackground('replaceRef', fromName, toName).then(yellowdogxyTarget.refresh);
    },
    optionsPatch(patch) {
      return callBackground('patch', patch).then(yellowdogxyTarget.refresh);
    },
    resetOptions(opt) {
      return callBackground('reset', opt).then(yellowdogxyTarget.refresh);
    },
    updateProfile(name, opt_bypass_cache) {
      return callBackground('updateProfile', name, opt_bypass_cache).then(function(results) {
        for (var key of Object.keys(results || {})) {
          var value = results[key];
          results[key] = decodeError(value);
        }
        return results;
      }).then(yellowdogxyTarget.refresh);
    },
    getMessage: chrome.i18n.getMessage.bind(chrome.i18n),
    openOptions(hash) {
      const d = $q['defer']();
      const options_url = chrome.runtime.getURL('options.html');
      chrome.tabs.query({url: options_url}, function(tabs) {
        const url = (() => {
          if (hash) {
          urlParser.href = tabs[0]?.url || options_url;
          urlParser.hash = hash;
          return urlParser.href;
        } else {
          return options_url;
        }
        })();
        if (tabs.length > 0) {
          const props = {active: true};
          if (hash) {
            props.url = url;
          }
          chrome.tabs.update(tabs[0].id, props);
        } else {
          chrome.tabs.create({url});
        }
        return d.resolve();
      });
      return d.promise;
    },
    applyProfile(name) {
      return callBackground('applyProfile', name);
    },
    applyProfileNoReply(name) {
      return callBackgroundNoReply('applyProfile', name);
    },
    addTempRule(domain, profileName) {
      return callBackground('addTempRule', domain, profileName);
    },
    addCondition(condition, profileName) {
      return callBackground('addCondition', condition, profileName);
    },
    addProfile(profile) {
      return callBackground('addProfile', profile).then(yellowdogxyTarget.refresh);
    },
    setDefaultProfile(profileName, defaultProfileName) {
      return callBackground('setDefaultProfile', profileName, defaultProfileName);
    },
    getActivePageInfo() {
      const clearBadge = true;
      const d = $q['defer']();
      chrome.tabs.query({active: true, lastFocusedWindow: true}, function(tabs) {
        if (!tabs[0]?.url) {
          d.resolve(null);
          return;
        }
        const args = {tabId: tabs[0].id, url: tabs[0].url};
        if (tabs[0].id && requestInfoCallback) {
          connectBackground('tabRequestInfo', args,
            requestInfoCallback);
        }
        return d.resolve(callBackground('getPageInfo', args));
      });
      return d.promise.then(function(info) { if (info?.url) { return info; } else { return null; } });
    },
    refreshActivePage() {
      const d = $q['defer']();
      chrome.tabs.query({active: true, lastFocusedWindow: true}, function(tabs) {
        if (tabs[0].url && !isChromeUrl(tabs[0].url)) {
          chrome.tabs.reload(tabs[0].id, {bypassCache: true});
        }
        return d.resolve();
      });
      return d.promise;
    },
    openManage() {
      return chrome.tabs.create({url: 'chrome://extensions/?id=' + chrome.runtime.id});
    },
    openShortcutConfig() {
      return chrome.tabs.create({url: 'chrome://extensions/configureCommands'});
    },
    setOptionsSync(enabled, args) {
      return callBackground('setOptionsSync', enabled, args);
    },
    resetOptionsSync(enabled, args) { return callBackground('resetOptionsSync'); },
    setRequestInfoCallback(callback) {
      return requestInfoCallback = callback;
    }
  };

  return yellowdogxyTarget;
});
