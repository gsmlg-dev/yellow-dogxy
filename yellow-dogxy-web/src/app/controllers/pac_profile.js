angular.module('yellowdogxy').controller('PacProfileCtrl', function($scope, $modal) {

  // https://github.com/angular/angular.js/blob/master/src/ng/directive/input.js#L13
  $scope.urlRegex = /^(ftp|http|https):\/\/(\w+:{0,1}\w*@)?(\S+)(:[0-9]+)?(\/|\/([\w#!:.?+=&%@!\-\/]))?$/;
  // With the file: scheme added to the pattern:
  $scope.urlWithFile = /^(ftp|http|https|file):\/\/(\w+:{0,1}\w*@)?(\S+)(:[0-9]+)?(\/|\/([\w#!:.?+=&%@!\-\/]))?$/;

  
  $scope.isFileUrl = YellowDogxyPac.Profiles.isFileUrl;
  $scope.pacUrlCtrl = {ctrl: null};

  const set = YellowDogxyPac.Profiles.referencedBySet($scope.profile, $scope.options);
  $scope.referenced = Object.keys(set).length > 0;

  let oldPacUrl = null;
  let oldLastUpdate = null;
  let oldPacScript = null;
  const onProfileChange = function(profile, oldProfile) {
    if (!profile || !oldProfile) { return; }
    if (profile.pacUrl !== oldProfile.pacUrl) {
      if (profile.lastUpdate) {
        oldPacUrl = oldProfile.pacUrl;
        oldLastUpdate = profile.lastUpdate;
        oldPacScript = oldProfile.pacScript;
        profile.lastUpdate = null;
      } else if (oldPacUrl && (profile.pacUrl === oldPacUrl)) {
        profile.lastUpdate = oldLastUpdate;
        profile.pacScript = oldPacScript;
      }
    }
    return $scope.pacUrlIsFile = $scope.isFileUrl(profile.pacUrl);
  };
  $scope.$watch('profile', onProfileChange, true);

  return $scope.editProxyAuth = function(scheme) {
    const prop = 'all';
    const auth = $scope.profile.auth?.[prop];
    const scope = $scope.$new('isolate');
    scope.auth = auth && angular.copy(auth);
    return $modal.open({
      templateUrl: 'partials/fixed_auth_edit.html',
      scope,
      size: 'sm'
    }).result.then(function(auth) {
      if (!auth?.username) {
        if ($scope.profile.auth) {
          return $scope.profile.auth[prop] = undefined;
        }
      } else {
        if ($scope.profile.auth == null) { $scope.profile.auth = {}; }
        return $scope.profile.auth[prop] = auth;
      }
    });
  };
});
