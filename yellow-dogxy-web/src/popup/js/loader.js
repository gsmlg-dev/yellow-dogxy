window.YellowDogxyPopup = {};
$script(['js/index.js', 'js/profiles.js', 'js/keyboard.js'], 'yd-main');
$script(['js/i18n.js']);
$script('../js/target_popup.js', 'yd-target', function() {
  YellowDogxyTargetPopup.getActivePageInfo(function(err, info) {
    window.YellowDogxyPopup.pageInfo = info;
    $script.done('yd-page-info');
  });
  YellowDogxyTargetPopup.getState([
    'availableProfiles',
    'currentProfileName',
    'validResultProfiles',
    'isSystemProfile',
    'currentProfileCanAddRule',
    'proxyNotControllable',
    'externalProfile',
    'showExternalProfile',
  ], function(err, state) {
    window.YellowDogxyPopup.state = state;
    $script.done('yd-state');
  });
});
