(function () {
  var items = {};
  try {
    var i;
    for (i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (!key) continue;
      var raw = localStorage.getItem(key);
      if (key === 'log') {
        items['yellowdogxy.log'] = raw;
        continue;
      }
      if (key === 'logLastError') {
        items['yellowdogxy.logLastError'] = raw;
        continue;
      }
      if (key === 'config' || key === 'profiles') {
        items[key] = raw;
        continue;
      }
      if (key.indexOf('yellowdogxy.local.') === 0) {
        try {
          items[key] = JSON.parse(raw);
        } catch (e) {
          items[key] = raw;
        }
      }
    }
  } catch (e) {}
  chrome.runtime.sendMessage({method: 'migrateLocalStorage', items: items});
})();
