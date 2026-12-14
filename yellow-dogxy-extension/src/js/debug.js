self.YellowDogxyDebug = {
  getProjectVersion() {
    return chrome.runtime.getManifest().version;
  },
  getExtensionVersion() {
    return chrome.runtime.getManifest().version;
  },
  downloadLog() {
    return chrome.storage.local.get('yellowdogxy.log', function(items) {
      const text = items['yellowdogxy.log'] || '';
      const filename = `YellowDogxyLog_${Date.now()}.txt`;
      if (chrome.downloads?.download != null) {
        const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
        const url = URL.createObjectURL(blob);
        chrome.downloads.download({url, filename}, function() {
          URL.revokeObjectURL(url);
          chrome.runtime.lastError;
        });
      } else if (typeof saveAs === 'function') {
        saveAs(new Blob([text], {type: 'text/plain;charset=utf-8'}), filename);
      }
    });
  },
  resetOptions() {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    return chrome.storage.local.clear(() => chrome.storage.local.set({'yellowdogxy.local.syncOptions': 'conflict'}, () => chrome.runtime.reload()));
  },
  reportIssue() {
    return chrome.storage.local.get('yellowdogxy.logLastError', function(items) {
      const url = 'https://github.com/gsmlg-dev/yellow-dogxy/issues/new?title=&body=';
      let finalUrl = url;
      try {
        const projectVersion = self.YellowDogxyDebug.getProjectVersion();
        const extensionVersion = self.YellowDogxyDebug.getExtensionVersion();
        const env = {
          extensionVersion,
          projectVersion: extensionVersion,
          userAgent: navigator.userAgent
        };
        let body = chrome.i18n.getMessage('popup_issueTemplate', [
          env.projectVersion, env.userAgent
        ]);
        if (!body) { body = `\
\n\n
<!-- Please write your comment ABOVE this line. -->
YellowDogxy ${env.projectVersion}
${env.userAgent}\
`; }
        finalUrl = url + encodeURIComponent(body);
        const err = items['yellowdogxy.logLastError'];
        if (err) {
          body += `\n\`\`\`\n${err}\n\`\`\``;
          finalUrl = (url + encodeURIComponent(body)).substr(0, 2000);
        }
      } catch (reportErr) {
        finalUrl = url;
      }
      return chrome.tabs.create({url: finalUrl});
    });
  }
};
