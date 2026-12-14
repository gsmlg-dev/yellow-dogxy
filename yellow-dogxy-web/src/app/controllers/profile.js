angular.module('yellowdogxy').controller('ProfileCtrl', function($scope, $stateParams,
  $location, $rootScope, $timeout, $state, $modal, profileColorPalette,
  getAttachedName, getParentName, getVirtualTarget) {
  let unwatch;
  const {
    name
  } = $stateParams;
  const profileTemplates = {
    'FixedProfile': 'profile_fixed.html',
    'PacProfile': 'profile_pac.html',
    'VirtualProfile': 'profile_virtual.html',
    'SwitchProfile': 'profile_switch.html',
    'RuleListProfile': 'profile_rule_list.html'
  };
  $scope.spectrumOptions = {
    localStorageKey: 'spectrum.profileColor',
    palette: profileColorPalette,
    preferredFormat: 'hex',
    showButtons: false,
    showInitial: true,
    showInput: true,
    showPalette: true,
    showSelectionPalette: true,
    maxSelectionSize: 5
  };

  $scope.getProfileColor = function() {
    let color = undefined;
    let {
      profile
    } = $scope;
    while (profile) {
      ({
        color
      } = profile);
      profile = getVirtualTarget(profile, $scope.options);
    }
    return color;
  };

  $scope.deleteProfile = function() {
    const profileName = $scope.profile.name;
    const refs = YellowDogxyPac.Profiles.referencedBySet(profileName, $rootScope.options);

    const scope = $rootScope.$new('isolate');
    scope.profile = $scope.profile;
    scope.dispNameFilter = $scope.dispNameFilter;
    scope.options = $scope.options;

    if (Object.keys(refs).length > 0) {
      let key;
      const refSet = {};
      for (key of Object.keys(refs || {})) {
        var pname = refs[key];
        var parent = getParentName(pname);
        if (parent) {
          key = YellowDogxyPac.Profiles.nameAsKey(parent);
          pname = parent;
        }
        refSet[key] = pname;
      }

      const refProfiles = [];
      for (key of Object.keys(refSet || {})) {
        refProfiles.push(YellowDogxyPac.Profiles.byKey(key, $rootScope.options));
      }
      scope.refs = refProfiles;
      $modal.open({
        templateUrl: 'partials/cannot_delete_profile.html',
        scope
      });
      return;
    } else {
      return $modal.open({
        templateUrl: 'partials/delete_profile.html',
        scope
      }).result.then(function() {
        const attachedName = getAttachedName(profileName);
        delete $rootScope.options[YellowDogxyPac.Profiles.nameAsKey(attachedName)];
        delete $rootScope.options[YellowDogxyPac.Profiles.nameAsKey(profileName)];
        if ($rootScope.options['-startupProfileName'] === profileName) {
          $rootScope.options['-startupProfileName'] = "";
        }
        const quickSwitch = $rootScope.options['-quickSwitchProfiles'];
        for (let i = 0, end = quickSwitch.length, asc = 0 <= end; asc ? i < end : i > end; asc ? i++ : i--) {
          if (profileName === quickSwitch[i]) {
            quickSwitch.splice(i, 1);
            break;
          }
        }
        return $state.go('ui');
      });
    }
  };

  // The watcher should be applied on the calling scope.
  $scope.watchAndUpdateRevision = function(expression) {
    let revisionChanged = false;
    const onChange = function(profile, oldProfile) {
      if ((profile === oldProfile) || !profile || !oldProfile) { return profile; }
      if (revisionChanged && (profile.revision !== oldProfile.revision)) {
        return revisionChanged = false;
      } else {
        YellowDogxyPac.Profiles.updateRevision(profile);
        return revisionChanged = true;
      }
    };
    return this.$watch(expression, onChange, true);
  };

  $scope.exportRuleList = null;
  $scope.exportRuleListOptions = null;
  $scope.setExportRuleListHandler = function(exportRuleList, options) {
    $scope.exportRuleList = exportRuleList;
    return $scope.exportRuleListOptions = options;
  };

  return unwatch = $scope.$watch((() => $scope.options?.['+' + name]), function(profile) {
    if (!profile) {
      if ($scope.options) {
        unwatch();
        $location.path('/');
      } else {
        var unwatch2 = $scope.$watch('options', function() {
          if ($scope.options) {
            unwatch2();
            if (!$scope.options['+' + name]) {
              unwatch();
              return $location.path('/');
            }
          }
        });
      }
      return;
    }
    if (YellowDogxyPac.Profiles.formatByType[profile.profileType]) {
      profile.format = YellowDogxyPac.Profiles.formatByType[profile.profileType];
      profile.profileType = 'RuleListProfile';
    }
    $scope.profile = profile;
    const type = $scope.profile.profileType;
    const templ = profileTemplates[type] != null ? profileTemplates[type] : 'profile_unsupported.html';
    $scope.profileTemplate = 'partials/' + templ;
    $scope.scriptable = true;

    return $scope.watchAndUpdateRevision('profile');
  });
});
