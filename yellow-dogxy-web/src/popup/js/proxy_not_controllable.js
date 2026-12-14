(function() {
  function closePopup() {
    window.close();
    // If the popup is opened as a tab, the above won't work. Let's reload then.
    document.body.style.opacity = 0;
    setTimeout(function() { history.go(0); }, 300);
  }
  var closeButton = document.getElementById('js-close');
  closeButton.addEventListener('click', closePopup, false);

  var manageButton = document.getElementById('js-manage-ext');
  manageButton.addEventListener('click', function () {
    YellowDogxyTargetPopup.openManage(closePopup);
  }, false);

  var learnMoreButton = document.getElementById('js-nc-learn-more');
  learnMoreButton.addEventListener('click', function () {
    YellowDogxyTargetPopup.openOptions('#!/general', closePopup);
  }, false);

  closeButton.textContent = YellowDogxyTargetPopup.getMessage('dialog_cancel');
  learnMoreButton.textContent = 'Learn More'
    //YellowDogxyTargetPopup.getMessage('popup_proxyNotControllableLearnMore');
  manageButton.textContent = YellowDogxyTargetPopup.getMessage(
    'popup_proxyNotControllableManage');


  YellowDogxyTargetPopup.getState([
    'proxyNotControllable',
  ], function(err, state) {
    var reason = state.proxyNotControllable;
    var messageElement = document.getElementById('js-nc-text');
    var detailsElement = document.getElementById('js-nc-details');
    messageElement.textContent = YellowDogxyTargetPopup.getMessage(
      'popup_proxyNotControllable_' + reason);
    var detailsMessage = YellowDogxyTargetPopup.getMessage(
      'popup_proxyNotControllableDetails_' + reason);
    if (!detailsMessage) detailsMessage = YellowDogxyTargetPopup.getMessage(
      'popup_proxyNotControllableDetails');

    detailsElement.textContent = detailsMessage;
  });
})();
