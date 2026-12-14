const appendLog = function(text) {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage['log'] = (localStorage['log'] || '') + text;
    } catch (error) {}
  }
  if ((typeof chrome !== 'undefined') && (chrome.storage?.local != null)) {
    chrome.storage.local.get('yellowdogxy.log', function(items) {
      if (chrome.runtime.lastError) { return; }
      const prev = items['yellowdogxy.log'] || '';
      let next = prev + text;
      if (next.length > 400000) {
        next = next.slice(-300000);
      }
      return chrome.storage.local.set({'yellowdogxy.log': next});
  });
  }
};

self.onerror = function(message, url, line, col, err) {
  if (err?.stack) {
    appendLog(err.stack + '\n\n');
  } else {
    appendLog(`${url}:${line}:${col}:\t${message}\n\n`);
  }
};
