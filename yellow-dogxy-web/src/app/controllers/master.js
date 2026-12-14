angular.module('yellowdogxy').controller('MasterCtrl', function($scope, $rootScope, $window,
  $q, $modal, $state, profileColors, profileIcons, yellowdogxyTarget,
  $timeout, $location, $filter, getAttachedName, isProfileNameReserved,
  isProfileNameHidden, dispNameFilter, downloadFile) {

  if ((globalThis.browser?.proxy?.register != null) || (globalThis.browser?.proxy?.registerProxyScript != null)) {
    $scope.isExperimental = true;
    $scope.pacProfilesUnsupported = true;
  }

  const tr = $filter('tr');

  $rootScope.options = null;

  yellowdogxyTarget.addOptionsChangeCallback(function(newOptions) {
    $rootScope.options = angular.copy(newOptions);
    $rootScope.optionsOld = angular.copy(newOptions);

    yellowdogxyTarget.state('syncOptions').then(syncOptions => $scope.syncOptions = syncOptions);

    return $timeout(function() {
      $rootScope.optionsDirty = false;
      return showFirstRun();
    });
  });
  
  $rootScope.revertOptions = () => $window.location.reload();

  $rootScope.exportScript = function(name) {
    const getProfileName =
      name ?
        $q.when(name)
      :
        yellowdogxyTarget.state('currentProfileName');
          
    return getProfileName.then(function(profileName) {
      if (!profileName) { return; }
      const profile = $rootScope.profileByName(profileName);
      if (['DirectProfile', 'SystemProfile'].includes(profile.profileType)) { return; }
      let missingProfile = null;
      const profileNotFound = function(name) {
        missingProfile = name;
        return 'dumb';
      };
      const ast = YellowDogxyPac.PacGenerator.script($rootScope.options, profileName,
        {profileNotFound});
      let pac = ast.print_to_string({beautify: true, comments: true});
      pac = YellowDogxyPac.PacGenerator.ascii(pac);
      const blob = new Blob([pac], {type: "text/plain;charset=utf-8"});
      const fileName = profileName.replace(/\W+/g, '_');
      downloadFile(blob, `YellowDogxyProfile_${fileName}.pac`);
      if (missingProfile) {
        return $timeout(() => $rootScope.showAlert({
          type: 'error',
          message: tr('options_profileNotFound', [missingProfile])
        }));
      }
    });
  };

  const diff = jsondiffpatch.create({
    objectHash(obj) { return JSON.stringify(obj); },
    textDiff: { minLength: 1 / 0
  }
  });

  $rootScope.showAlert = alert => $timeout(function() {
    $scope.alert = alert;
    $scope.alertShown = true;
    $scope.alertShownAt = Date.now();
    $timeout($rootScope.hideAlert, 3000);
  });

  $rootScope.hideAlert = () => $timeout(function() {
    if ((Date.now() - $scope.alertShownAt) >= 1000) {
      return $scope.alertShown = false;
    }
  });

  const checkFormValid = function() {
    const fields = angular.element('.ng-invalid');
    if (fields.length > 0) {
      fields[0].focus();
      $rootScope.showAlert({
        type: 'error',
        i18n: 'options_formInvalid'
      });
      return false;
    }
    return true;
  };

  $rootScope.applyOptions = function() {
    if (!checkFormValid()) { return; }
    if ($rootScope.$broadcast('yellowdogxyApplyOptions').defaultPrevented) { return; }
    const plainOptions = angular.fromJson(angular.toJson($rootScope.options));
    const patch = diff.diff($rootScope.optionsOld, plainOptions);
    return yellowdogxyTarget.optionsPatch(patch).then(() => $rootScope.showAlert({
      type: 'success',
      i18n: 'options_saveSuccess'
    }));
  };

  $rootScope.resetOptions = options => yellowdogxyTarget.resetOptions(options).then(() => $rootScope.showAlert({
    type: 'success',
    i18n: 'options_resetSuccess'
  })).catch(function(err) {
    $rootScope.showAlert({
      type: 'error',
      message: err
    });
    return $q.reject(err);
  });

  $rootScope.profileByName = name => YellowDogxyPac.Profiles.byName(name, $rootScope.options);

  $rootScope.systemProfile = $rootScope.profileByName('system');
  $rootScope.externalProfile = {
    color: '#49afcd',
    name: tr('popup_externalProfile'),
    profileType: 'FixedProfile',
    fallbackProxy: {host: "127.0.0.1", port: 42, scheme: "http"}
  };

  $rootScope.applyOptionsConfirm = function() {
    // A rejected promise here is reported on the extension's error page.
    // The invalid form is already focused and explained by checkFormValid.
    if (!checkFormValid()) { return $q(function() {}); }
    if (!$rootScope.optionsDirty) { return $q.when(true); }
    return $modal.open({templateUrl: 'partials/apply_options_confirm.html'}).result
      .then(() => $rootScope.applyOptions());
  };

  $rootScope.newProfile = function() {
    const scope = $rootScope.$new('isolate');
    scope.options = $rootScope.options;
    scope.isProfileNameReserved = isProfileNameReserved;
    scope.isProfileNameHidden = isProfileNameHidden;
    scope.profileByName = $rootScope.profileByName;
    scope.validateProfileName = {
      conflict: '!$value || !profileByName($value)',
      reserved: '!$value || !isProfileNameReserved($value)'
    };
    scope.profileIcons = profileIcons;
    scope.dispNameFilter = dispNameFilter;
    scope.options = $scope.options;
    scope.pacProfilesUnsupported = $scope.pacProfilesUnsupported;
    return $modal.open({
      templateUrl: 'partials/new_profile.html',
      scope
    }).result.then(function(profile) {
      profile = YellowDogxyPac.Profiles.create(profile);
      const choice = Math.floor(Math.random() * profileColors.length);
      if (profile.color == null) { profile.color = profileColors[choice]; }
      YellowDogxyPac.Profiles.updateRevision(profile);
      $rootScope.options[YellowDogxyPac.Profiles.nameAsKey(profile)] = profile;
      return $state.go('profile', {name: profile.name});
    });
  };

  $rootScope.replaceProfile = (fromName, toName) => $rootScope.applyOptionsConfirm().then(function() {
    const scope = $rootScope.$new('isolate');
    scope.options = $rootScope.options;
    scope.fromName = fromName;
    scope.toName = toName;
    scope.profileByName = $rootScope.profileByName;
    scope.dispNameFilter = dispNameFilter;
    scope.options = $scope.options;
    scope.profileSelect = model => `\
<div yellowdogxy-profile-select="options | profiles:profile"
ng-model="${model}" options="options"
disp-name="dispNameFilter" style="display: inline-block;">
</div>\
`;
    return $modal.open({
      templateUrl: 'partials/replace_profile.html',
      scope
    }).result.then(({fromName, toName}) => yellowdogxyTarget.replaceRef(fromName, toName).then(() => $rootScope.showAlert({
      type: 'success',
      i18n: 'options_replaceProfileSuccess'
    })).catch(err => $rootScope.showAlert({
      type: 'error',
      message: err
    })));
  });


  $rootScope.renameProfile = fromName => $rootScope.applyOptionsConfirm().then(function() {
    let profile = $rootScope.profileByName(fromName);
    const scope = $rootScope.$new('isolate');
    scope.options = $rootScope.options;
    scope.fromName = fromName;
    scope.isProfileNameReserved = isProfileNameReserved;
    scope.isProfileNameHidden = isProfileNameHidden;
    scope.profileByName = $rootScope.profileByName;
    scope.validateProfileName = {
      conflict: '!$value || $value == fromName || !profileByName($value)',
      reserved: '!$value || !isProfileNameReserved($value)'
    };
    scope.dispNameFilter = $scope.dispNameFilter;
    scope.options = $scope.options;
    return $modal.open({
      templateUrl: 'partials/rename_profile.html',
      scope
    }).result.then(function(toName) {
      if (toName !== fromName) {
        let rename = yellowdogxyTarget.renameProfile(fromName, toName);
        const attachedName = getAttachedName(fromName);
        if ($rootScope.profileByName(attachedName)) {
          const toAttachedName = getAttachedName(toName);
          let defaultProfileName = undefined;
          if ($rootScope.profileByName(toAttachedName)) {
            ({
              defaultProfileName
            } = profile);
            rename = rename.then(function() {
              const toAttachedKey = YellowDogxyPac.Profiles.nameAsKey(toAttachedName);
              profile = $rootScope.profileByName(toName);
              profile.defaultProfileName = 'direct';
              YellowDogxyPac.Profiles.updateRevision(profile);
              delete $rootScope.options[toAttachedKey];
              return $rootScope.applyOptions();
            });
          }
          rename = rename.then(() => yellowdogxyTarget.renameProfile(attachedName, toAttachedName));
          if (defaultProfileName) {
            rename = rename.then(function() {
              profile = $rootScope.profileByName(toName);
              profile.defaultProfileName = defaultProfileName;
              return $rootScope.applyOptions();
            });
          }
        }
        return rename.then(() => $state.go('profile', {name: toName})).catch(err => $rootScope.showAlert({
          type: 'error',
          message: err
        }));
      }
    });
  });

  $scope.updatingProfile = {};

  $rootScope.updateProfile = name => $rootScope.applyOptionsConfirm().then(function() {
    if (name != null) {
      $scope.updatingProfile[name] = true;
    } else {
      YellowDogxyPac.Profiles.each($scope.options, function(key, profile) {
        if (!profile.builtin) {
          return $scope.updatingProfile[profile.name] = true;
        }
      });
    }
      
    return yellowdogxyTarget.updateProfile(name, 'bypass_cache').then(function(results) {
      let success = 0;
      let error = 0;
      for (var profileName of Object.keys(results || {})) {
        var result = results[profileName];
        if (result instanceof Error) {
          error++;
        } else {
          success++;
        }
      }
      if (error === 0) {
        return $rootScope.showAlert({
          type: 'success',
          i18n: 'options_profileDownloadSuccess'
        });
      } else {
        if (error === 1) {
          const singleErr = results[YellowDogxyPac.Profiles.nameAsKey(name)];
          if (singleErr) {
            return $q.reject(singleErr);
          }
        }
        return $q.reject(results);
      }
    }).catch(function(err) {
      let left;
      const message = tr('options_profileDownloadError_' + err.name,
        [(left = err.statusCode != null ? err.statusCode : err.original?.statusCode) != null ? left : '']);
      if (message) {
        return $rootScope.showAlert({
          type: 'error',
          message
        });
      } else {
        return $rootScope.showAlert({
          type: 'error',
          i18n: 'options_profileDownloadError'
        });
      }
    }).finally(function() {
      if (name != null) {
        return $scope.updatingProfile[name] = false;
      } else {
        return $scope.updatingProfile = {};
      }});
  });

  const onOptionChange = function(options, oldOptions) {
    if ((options === oldOptions) || (oldOptions == null)) { return; }
    return $rootScope.optionsDirty = true;
  };
  $rootScope.$watch('options', onOptionChange, true);

  $rootScope.$on('$stateChangeStart', function(event, _, __, fromState) {
    if (!checkFormValid()) {
      return event.preventDefault();
    }
  });

  $rootScope.$on('$stateChangeSuccess', () => yellowdogxyTarget.lastUrl($location.url()));

  $window.onbeforeunload = function() {
    if ($rootScope.optionsDirty) {
      return tr('options_optionsNotSaved');
    } else {
      return null;
    }
  };

  document.addEventListener('click', (() => $rootScope.hideAlert()), false);

  $scope.profileIcons = profileIcons;
  $scope.dispNameFilter = dispNameFilter;

  for (var type of Object.keys(YellowDogxyPac.Profiles.formatByType || {})) {
    $scope.profileIcons[type] = $scope.profileIcons['RuleListProfile'];
  }

  $scope.alertIcons = {
    'success': 'glyphicon-ok',
    'warning': 'glyphicon-warning-sign',
    'error': 'glyphicon-remove',
    'danger': 'glyphicon-danger',
  };

  $scope.alertClassForType = function(type) {
    if (!type) { return ''; }
    if (type === 'error') {
      type = 'danger';
    }
    return 'alert-' + type;
  };

  $scope.downloadIntervals = [15, 60, 180, 360, 720, 1440, -1];
  $scope.downloadIntervalI18n = interval => "options_downloadInterval_" + (interval < 0 ? "never" : interval);

  $scope.openShortcutConfig = yellowdogxyTarget.openShortcutConfig.bind(yellowdogxyTarget);

  let showFirstRunOnce = true;
  var showFirstRun = function() {
    if (!showFirstRunOnce) { return; }
    showFirstRunOnce = false;
    return yellowdogxyTarget.state('firstRun').then(function(firstRun) {
      if (!firstRun) { return; }
      yellowdogxyTarget.state('firstRun', '');

      let profileName = null;
      YellowDogxyPac.Profiles.each($rootScope.options, function(key, profile) {
        if (!profileName && (profile.profileType === 'FixedProfile')) {
          return profileName = profile.name;
        }
      });
      if (!profileName) { return; }

      const scope = $rootScope.$new('isolate');
      scope.upgrade = (firstRun === 'upgrade');
      return $modal.open({
        templateUrl: 'partials/options_welcome.html',
        keyboard: false,
        scope,
        backdrop: 'static',
        backdropClass: 'opacity-half'
      }).result.then(function(r) {
        switch (r) {
          case 'later':
            return;
          case 'show':
            return $state.go('profile', {name: profileName}).then(() => $script('js/options_guide.js'));
        }
      });
    });
  };

  return yellowdogxyTarget.refresh();
});

