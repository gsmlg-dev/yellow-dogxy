angular.module('yellowdogxy').controller('QuickSwitchCtrl', function($scope, $filter) {
  $scope.sortableOptions = {
    tolerance: 'pointer',
    axis: 'y',
    forceHelperSize: true,
    forcePlaceholderSize: true,
    connectWith: '.cycle-profile-container',
    containment: '#quick-switch-settings'
  };

  return $scope.$watchCollection('options', function(options) {
    if (options == null) { return; }
    return $scope.notCycledProfiles =
      (() => {
      const result = [];
      for (var profile of Array.from($filter('profiles')(options, 'all'))) {
        if (options["-quickSwitchProfiles"].indexOf(profile.name) < 0) {
          result.push(profile.name);
        }
      }
      return result;
    })();
  });
});
