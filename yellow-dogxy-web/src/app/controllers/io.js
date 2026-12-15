angular.module('yellowdogxy').controller('IoCtrl', function($scope, $rootScope,
  $window, $http, yellowdogxyTarget, downloadFile) {

  yellowdogxyTarget.state('web.restoreOnlineUrl').then(function(url) {
    if (url) {
      return $scope.restoreOnlineUrl = url;
    }
  });

  $scope.exportOptions = () => $rootScope.applyOptionsConfirm().then(function() {
    const plainOptions = angular.fromJson(angular.toJson($rootScope.options));
    const content = JSON.stringify(plainOptions);
    const blob = new Blob([content], {type: "text/plain;charset=utf-8"});
    return downloadFile(blob, "YellowDogxyOptions.bak");
  });

  $scope.importSuccess = () => $rootScope.showAlert({
    type: 'success',
    i18n: 'options_importSuccess',
    message: 'Options imported.'
  });

  $scope.restoreLocal = function(content) {
    $scope.restoringLocal = true;
    return $rootScope.resetOptions(content).then(( () => $scope.importSuccess()), () => $scope.restoreLocalError()).finally(() => $scope.restoringLocal = false);
  };

  $scope.restoreLocalError = () => $rootScope.showAlert({
    type: 'error',
    i18n: 'options_importFormatError',
    message: 'Invalid backup file!'
  });
  $scope.downloadError = () => $rootScope.showAlert({
    type: 'error',
    i18n: 'options_importDownloadError',
    message: 'Error downloading backup file!'
  });
  $scope.triggerFileInput = function() {
    angular.element('#restore-local-file').click();
  };
  $scope.restoreOnline = function() {
    yellowdogxyTarget.state('web.restoreOnlineUrl', $scope.restoreOnlineUrl);
    $scope.restoringOnline = true;
    return $http({
      method: 'GET',
      url: $scope.restoreOnlineUrl,
      cache: false,
      timeout: 10000,
      responseType: "text"
    }).then((result => $rootScope.resetOptions(result.data).then((() => $scope.importSuccess()), () => $scope.restoreLocalError())), $scope.downloadError).finally(() => $scope.restoringOnline = false);
  };

  $scope.enableOptionsSync = function(args) {
    const enable = () => yellowdogxyTarget.setOptionsSync(true, args).finally(() => $window.location.reload());
    if (args?.force) {
      return enable();
    } else {
      return $rootScope.applyOptionsConfirm().then(enable);
    }
  };

  $scope.disableOptionsSync = () => $rootScope.applyOptionsConfirm()
    .then(() => yellowdogxyTarget.setOptionsSync(false))
    .then(() => $window.location.reload());

  return $scope.resetOptionsSync = () => $rootScope.applyOptionsConfirm()
    .then(() => yellowdogxyTarget.resetOptionsSync())
    .then(() => $window.location.reload());
});
