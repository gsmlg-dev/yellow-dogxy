$script.ready('yd-page-info', function() {
  document.querySelector('#js-direct .yd-profile-name').textContent =
    YellowDogxyTargetPopup.getMessage('profile_direct');
  document.querySelector('#js-system .yd-profile-name').textContent =
    YellowDogxyTargetPopup.getMessage('profile_system');
  document.querySelector('#js-addrule-label').textContent =
    YellowDogxyTargetPopup.getMessage('popup_addCondition');
  document.querySelector('#js-option-label').textContent =
    YellowDogxyTargetPopup.getMessage('popup_showOptions');
});
