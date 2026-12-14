angular.module('yellowdogxy').controller('AboutCtrl', function($scope, $rootScope,
  $modal, yellowdogxyDebug) {

  $scope.downloadLog = yellowdogxyDebug.downloadLog;
  $scope.reportIssue = yellowdogxyDebug.reportIssue;

  $scope.showResetOptionsModal = () => $modal.open({templateUrl: 'partials/reset_options_confirm.html'}).result
    .then(() => yellowdogxyDebug.resetOptions());

  try {
    return $scope.version = yellowdogxyDebug.getProjectVersion();
  } catch (_) {
    return $scope.version = '?.?.?';
  }
});
