self.UglifyJS_NoUnsafeEval = true;

self.YellowDogxyContextMenuQuickSwitchHandler = () => null;

if (chrome.contextMenus != null) {
  chrome.contextMenus.onClicked.addListener(function(info) {
    switch (info.menuItemId) {
      case 'enableQuickSwitch':
        self.YellowDogxyContextMenuQuickSwitchHandler?.(info);
        break;
      case 'reportIssues':
        self.YellowDogxyDebug?.reportIssue?.();
        break;
      case 'popupErrorLog':
        self.YellowDogxyDebug?.downloadLog?.();
        break;
    }
  });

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
