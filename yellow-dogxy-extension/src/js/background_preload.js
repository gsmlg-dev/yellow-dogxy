self.UglifyJS_NoUnsafeEval = true;

if (process.env.BUILD !== 'release') {
  require('./debug');
}

if (chrome.contextMenus != null) {
  const createMenu = props => chrome.contextMenus.create(props, function() {
    chrome.runtime.lastError;
  });

  if (chrome.i18n.getUILanguage != null) {
    createMenu({
      id: 'enableQuickSwitch',
      title: chrome.i18n.getMessage('contextMenu_enableQuickSwitch'),
      type: 'checkbox',
      checked: false,
      contexts: ['action']
    });
  }

  if (process.env.BUILD !== 'release') {
    chrome.contextMenus.onClicked.addListener(function(info) {
      if (info.menuItemId === 'reportIssues') self.YellowDogxyDebug.reportIssue();
      if (info.menuItemId === 'popupErrorLog') self.YellowDogxyDebug.downloadLog();
    });
    createMenu({
      id: 'reportIssues',
      title: chrome.i18n.getMessage('popup_reportIssues'),
      contexts: ['action']
    });
    createMenu({
      id: 'popupErrorLog',
      title: chrome.i18n.getMessage('popup_errorLog'),
      contexts: ['action']
    });
  }
}
