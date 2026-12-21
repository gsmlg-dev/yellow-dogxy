const YellowDogxyTargetCurrent = Object.create(YellowDogxyTargetChromium);
const {
  Promise
} = YellowDogxyTargetCurrent;
Promise.longStackTraces();

YellowDogxyTargetCurrent.Log = Object.create(YellowDogxyTargetCurrent.Log);
const {
  Log
} = YellowDogxyTargetCurrent;

const _appendStoredLog = function(key, content, replace) {
  chrome.storage.local.get(key, function(items) {
    if (chrome.runtime.lastError) { return; }
    const prev = replace ? '' : (items[key] || '');
    let next = prev + content;
    if (next.length > 400000) {
      next = next.slice(-300000);
    }
    const stored = {};
    stored[key] = next;
    return chrome.storage.local.set(stored);
  });
};

Log.log = function(...args) {
  console.log(...Array.from(args || []));
  const content = args.map(Log.str.bind(Log)).join(' ') + '\n';
  return _appendStoredLog('yellowdogxy.log', content, false);
};
Log.error = function(...args) {
  console.error(...Array.from(args || []));
  const content = args.map(Log.str.bind(Log)).join(' ');
  _appendStoredLog('yellowdogxy.logLastError', content, true);
  return _appendStoredLog('yellowdogxy.log', 'ERROR: ' + content + '\n', false);
};

const unhandledPromises = [];
const unhandledPromisesId = [];
let unhandledPromisesNextId = 1;
Promise.onPossiblyUnhandledRejection(function(reason, promise) {
  Log.error(`[${unhandledPromisesNextId}] Unhandled rejection:\n`, reason);
  unhandledPromises.push(promise);
  unhandledPromisesId.push(unhandledPromisesNextId);
  return unhandledPromisesNextId++;
});
Promise.onUnhandledRejectionHandled(function(promise) {
  const index = unhandledPromises.indexOf(promise);
  Log.log(`[${unhandledPromisesId[index]}] Rejection handled!`, promise);
  unhandledPromises.splice(index, 1);
  return unhandledPromisesId.splice(index, 1);
});

const staticActionIcon = {
  16: 'img/icons/icon-16.png',
  24: 'img/icons/icon-24.png',
  32: 'img/icons/icon-32.png'
};
const drawIcon = function() {
  return {path: staticActionIcon};
};

const charCodeUnderscore = '_'.charCodeAt(0);
const isHidden = name => (name.charCodeAt(0) === charCodeUnderscore) &&
  (name.charCodeAt(1) === charCodeUnderscore);

const dispName = name => chrome.i18n.getMessage('profile_' + name) || name;

const actionForUrl = url => options.ready.then(function() {
  const request = YellowDogxyPac.Conditions.requestFromUrl(url);
  return options.matchProfile(request);
}).then(function({profile, results}) {
  let name, realCurrentName;
  let current = options.currentProfile();
  let currentName = dispName(current.name);
  if (current.profileType === 'VirtualProfile') {
    realCurrentName = current.defaultProfileName;
    currentName += ` [${dispName(realCurrentName)}]`;
    current = options.profile(realCurrentName);
  }
  let details = '';
  let direct = false;
  let attached = false;
  const condition2Str = condition => {
    if (condition.conditionType === 'LocalCondition') {
      return chrome.i18n.getMessage('condition_LocalCondition') || 'Localhost';
    }
    if (condition.conditionType === 'PrivateNetworkCondition') {
      return chrome.i18n.getMessage('condition_PrivateNetworkCondition') || 'Private network';
    }
    if (condition.conditionType === 'DomainSuffixCondition') {
      return '*.' + condition.pattern;
    }
    return condition.pattern || YellowDogxyPac.Conditions.str(condition);
  };
  for (var result of Array.from(results)) {
    var condition;
    if (Array.isArray(result)) {
      if ((result[1] == null)) {
        attached = false;
        name = result[0];
        if (name[0] === '+') {
          name = name.substr(1);
        }
        if (isHidden(name)) {
          attached = true;
        } else if (name !== realCurrentName) {
          details += chrome.i18n.getMessage('browserAction_defaultRuleDetails');
          details += ` => ${dispName(name)}\n`;
        }
      } else if (result[1].length === 0) {
        if (result[0] === 'DIRECT') {
          details += chrome.i18n.getMessage('browserAction_directResult');
          details += '\n';
          direct = true;
        } else {
          details += `${result[0]}\n`;
        }
      } else if (typeof result[1] === 'string') {
        details += `${result[1]} => ${result[0]}\n`;
      } else {
        condition = condition2Str(result[1].condition != null ? result[1].condition : result[1]);
        details += `${condition} => `;
        if (result[0] === 'DIRECT') {
          details += chrome.i18n.getMessage('browserAction_directResult');
          details += '\n';
          direct = true;
        } else {
          details += `${result[0]}\n`;
        }
      }
    } else if (result.profileName) {
      if (result.isTempRule) {
        details += chrome.i18n.getMessage('browserAction_tempRulePrefix');
      } else if (attached) {
        details += chrome.i18n.getMessage('browserAction_attachedPrefix');
        attached = false;
      }
      condition = result.source != null ? result.source : condition2Str(result.condition);
      details += `${condition} => ${dispName(result.profileName)}\n`;
    }
  }

  if (!details) {
    details = options.printProfile(current);
  }

  let resultColor = profile.color;
  let profileColor = current.color;

  let icon = null;
  if (direct) {
    resultColor = options.profile('direct').color;
    profileColor = profile.color;
  } else if ((profile.name === current.name) && options.isCurrentProfileStatic()) {
    resultColor = (profileColor = profile.color);
    icon = drawIcon(profile.color);
  } else {
    resultColor = profile.color;
    profileColor = current.color;
  }

  if (icon == null) { icon = drawIcon(resultColor, profileColor); }

  let shortTitle = 'YellowDogxy: ' + currentName; // TODO: I18n.
  if (profile.name !== currentName) {
    shortTitle += ' => ' + profile.name; // TODO: I18n.
  }

  return {
    title: chrome.i18n.getMessage('browserAction_titleWithResult', [
      currentName,
      dispName(profile.name),
      details
    ]),

    shortTitle,
    icon,
    resultColor,
    profileColor
  };
}).catch(() => null);


const proxyImpl = YellowDogxyTargetCurrent.proxy.getProxyImpl(Log);
var options = null;
let state = null;
let sync = null;
let storage = null;

const migration = process.env.BUILD === 'release' ? Promise.resolve() : new Promise(function(resolve) {
  let settled = false;
  let onMigrate = null;
  const finish = function() {
    if (settled) { return; }
    settled = true;
    if (onMigrate != null) {
      chrome.runtime.onMessage.removeListener(onMigrate);
    }
    return resolve();
  };
  setTimeout(finish, 3000);
  if (chrome.offscreen?.createDocument == null) {
    finish();
    return;
  }
  return chrome.storage.local.get('yellowdogxy.local.__mv3Migrated', function(got) {
    if (settled) { return; }
    if (chrome.runtime.lastError || got['yellowdogxy.local.__mv3Migrated']) {
      finish();
      return;
    }
    onMigrate = function(msg) {
      if (msg?.method !== 'migrateLocalStorage') { return; }
      const items = msg.items || {};
      items['yellowdogxy.local.__mv3Migrated'] = true;
      chrome.storage.local.set(items, function() {
        if (chrome.offscreen.closeDocument != null) {
          const closing = chrome.offscreen.closeDocument();
          if (closing?.then != null) {
            return closing.then(finish, finish);
          } else {
            return finish();
          }
        } else {
          return finish();
        }
      });
    };
    chrome.runtime.onMessage.addListener(onMigrate);
    return chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['LOCAL_STORAGE'],
      justification:
        'Copy existing YellowDogxy settings out of localStorage after the Manifest V3 upgrade.'
    }).catch(() => finish());
  });
});

const startup = migration.then(function() {
  storage = new YellowDogxyTargetCurrent.Storage('local');
  state = new YellowDogxyTargetCurrent.PrefixedStorage(storage, 'yellowdogxy.local.');
  return state.set({proxyImplFeatures: proxyImpl.features}).then(() => state.get({'syncOptions': ''}));
}).then(function({syncOptions}) {
  if (chrome?.storage?.sync || globalThis.browser?.storage?.sync) {
    const syncStorage = new YellowDogxyTargetCurrent.Storage('sync');
    sync = new YellowDogxyTargetCurrent.OptionsSync(syncStorage);
    sync.enabled = syncOptions === 'sync';
    sync.transformValue = YellowDogxyTargetCurrent.Options.transformValueForSync;
  }

  const session = chrome.storage.session ? new YellowDogxyTargetCurrent.Storage('session') : null;
  options = new YellowDogxyTargetCurrent.Options(null, storage, state, Log, sync,
    proxyImpl, session);
  if (process.env.BUILD !== 'release') {
    options.externalApi = new YellowDogxyTargetCurrent.ExternalApi(options);
    options.externalApi.listen();

    if (chrome.runtime.id !== YellowDogxyTargetCurrent.SwitchySharp.extId) {
      options.switchySharp = new YellowDogxyTargetCurrent.SwitchySharp();
      options.switchySharp.monitor();
    }
  }

  const tabs = new YellowDogxyTargetCurrent.ChromeTabs(actionForUrl);
  tabs.watch();

  options._inspect = new YellowDogxyTargetCurrent.Inspect(function(url, tab) {
    if (url === tab.url) {
      options.clearBadge();
      tabs.processTab(tab);
      state.remove('inspectUrl');
      return;
    }

    state.set({inspectUrl: url});

    return actionForUrl(url).then(function(action) {
      let urlDisp;
      if (!action) { return; }
      const parsedUrl = YellowDogxyTargetCurrent.Url.parse(url);
      if (parsedUrl.hostname === YellowDogxyTargetCurrent.Url.parse(tab.url).hostname) {
        urlDisp = parsedUrl.path;
      } else {
        urlDisp = parsedUrl.hostname;
      }

      let title = chrome.i18n.getMessage('browserAction_titleInspect', urlDisp) + '\n';
      title += action.title;
      chrome.action.setTitle({title, tabId: tab.id}, function() {
        const message = chrome.runtime.lastError && chrome.runtime.lastError.message;
        if (message && message.indexOf('No tab with id') < 0) {
          console.error(message);
        }
      });
      return tabs.setTabBadge(tab, {
        text: '#',
        color: action.resultColor
      });
    });
  });

  options.setProxyNotControllable(null);
  let timeout = null;

  proxyImpl.watchProxyChange(function(details) {
    if (options.externalApi?.disabled) { return; }
    if (!details) { return; }
    // A successful local switch supersedes any delayed external change.
    if (timeout != null) { clearTimeout(timeout); }
    const notControllableBefore = options.proxyNotControllable();
    let internal = false;
    let noRevert = false;
    switch (details['levelOfControl']) {
      case "controlled_by_other_extensions": case "not_controllable":
        var reason =
          details['levelOfControl'] === 'not_controllable' ?
            'policy'
          :
            'app';
        options.setProxyNotControllable(reason);
        noRevert = true;
        break;
      default:
        options.setProxyNotControllable(null);
    }

    if (details['levelOfControl'] === 'controlled_by_this_extension') {
      internal = true;
      if (!notControllableBefore) { return; }
    }
    Log.log('external proxy: ', details);

    // Chromium will send chrome.proxy.settings.onChange on extension unload,
    // just after the current extension has lost control of the proxy settings.
    // This is just annoying, and may change the currentProfileName state
    // suprisingly.
    // To workaround this issue, wait for some time before setting the proxy.
    // However this will cause some delay before the settings are processed.
    const parsed = proxyImpl.parseExternalProfile(details, options._options);
    timeout = setTimeout(function() {
      if (parsed) {
        Promise.try(() => options.setExternalProfile(parsed, {noRevert, internal}))
          .catch(error => Log.error(error));
      }
    }, 500);
  });

  let external = false;
  return options.currentProfileChanged = function(reason) {
    let icon, shortTitle, title;

    if (reason === 'external') {
      external = true;
    } else if (reason !== 'clearBadge') {
      external = false;
    }

    let current = options.currentProfile();
    let currentName = '';
    if (current) {
      currentName = dispName(current.name);
      if (current.profileType === 'VirtualProfile') {
        const realCurrentName = current.defaultProfileName;
        currentName += ` [${dispName(realCurrentName)}]`;
        current = options.profile(realCurrentName);
      }
    }

    const details = options.printProfile(current);
    if (currentName) {
      title = chrome.i18n.getMessage('browserAction_titleWithResult', [
        currentName, '', details]);
      shortTitle = 'YellowDogxy: ' + currentName; // TODO: I18n.
    } else {
      title = details;
      shortTitle = 'YellowDogxy: ' + details; // TODO: I18n.
    }

    if (external && (current.profileType !== 'SystemProfile')) {
      const message = chrome.i18n.getMessage('browserAction_titleExternalProxy');
      title = message + '\n' + title;
      shortTitle = 'YellowDogxy-Extern: ' + details; // TODO: I18n.
      options.setBadge();
    }

    if (!current.name || !YellowDogxyPac.Profiles.isInclusive(current)) {
      icon = drawIcon(current.color);
    } else {
      icon = drawIcon(options.profile('direct').color, current.color);
    }

    return tabs.resetAll({
      icon,
      title,
      shortTitle
    });
  };
});

const ready = startup.then(() => options.ready).then(() => options);
proxyImpl.listenForAuth(ready);
YellowDogxyTargetCurrent.Options.watchQuickSwitch(ready, Log);

const encodeError = function(obj) {
  if (obj instanceof Error) {
    return {
      _error: 'error',
      name: obj.name,
      message: obj.message,
      stack: obj.stack,
      original: obj
    };
  } else {
    return obj;
  }
};

const refreshActivePageIfEnabled = () => state.get({'refreshOnProfileChange': true}).then(function({refreshOnProfileChange}) {
  const refreshed = refreshOnProfileChange;
  if ((refreshed === false) || (refreshed === 'false')) { return; }
  return chrome.tabs.query({active: true, lastFocusedWindow: true}, function(found) {
    const url = found?.[0]?.url;
    if (!url) { return; }
    if (url.substr(0, 6) === 'chrome') { return; }
    if (url.substr(0, 6) === 'about:') { return; }
    if (url.substr(0, 4) === 'moz-') { return; }
    return chrome.tabs.reload(found[0].id, {bypassCache: true}, function() {
      const message = chrome.runtime.lastError && chrome.runtime.lastError.message;
      if (message && message.indexOf('No tab with id') < 0) {
        console.error(message);
      }
    });
  });
});

chrome.runtime.onMessage.addListener(function(request, sender, respond) {
  if (!request || !request.method) { return; }
  if (request.method === 'migrateLocalStorage') { return; }
  startup.then(() => options.ready).then(function() {
    let method, target;
    if (request.method === 'getState') {
      target = state;
      method = state.get;
    } else {
      target = options;
      method = target[request.method];
    }
    if (typeof method !== 'function') {
      Log.error(`No such method ${request.method}!`);
      respond({
        error: {
          reason: 'noSuchMethod'
        }
      });
      return;
    }

    return Promise.resolve().then(() => method.apply(target, request.args)).then(function(result) {
      if (request.refreshActivePage) { refreshActivePageIfEnabled(); }
      if (request.noReply) { return; }
      if (request.method === 'updateProfile') {
        for (var key of Object.keys(result || {})) {
          var value = result[key];
          result[key] = encodeError(value);
        }
      }
      return respond({result});
    });
  }).catch(function(error) {
    Log.error(request.method + ' ==>', error);
    if (!request.noReply) { respond({error: encodeError(error)}); }
  });

  // Wait for my response!
  if (!request.noReply) { return true; }
});
