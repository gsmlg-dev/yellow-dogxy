let j;
let i;
const module = angular.module('yellowdogxyPopup', ['yellowdogxyTarget', 'yellowdogxyDecoration',
  'ui.bootstrap', 'ui.validate']);

module.filter('tr', yellowdogxyTarget => yellowdogxyTarget.getMessage);
module.filter('dispName', yellowdogxyTarget => (function(name) {
  if (typeof name === 'object') {
    ({
      name
    } = name);
  }
  return yellowdogxyTarget.getMessage('profile_' + name) || name;
}));

const moveUp = function(activeIndex, items) {
  const i = activeIndex - 1;
  if (i >= 0) {
    return items.eq(i)[0]?.focus();
  }
};
const moveDown = (activeIndex, items) => items.eq(activeIndex + 1)[0]?.focus();
const shortcutKeys = {
  38: moveUp, // Up
  40: moveDown, // Down
  74: moveDown, // j
  75: moveUp, // k
  48: '+direct', // 0
  83: '+system', // s
  191: 'help', // /
  63: 'help', // ?
  69: 'external', // e
  65: 'addRule', // a
  43: 'addRule', // +
  61: 'addRule', // =
  84: 'tempRule', // t
  79: 'option', // o
  82: 'requestInfo' // r
};

for (j = 1, i = j; j <= 9; j++, i = j) {
  shortcutKeys[48 + i] = i;
}

const customProfiles = (function() {
  let _customProfiles = null;
  return () => _customProfiles != null ? _customProfiles : (_customProfiles = jQuery('.custom-profile:not(.ng-hide) > a'));
})();

jQuery(document).on('keydown', function(e) {
  const handler = shortcutKeys[e.keyCode];
  if (!handler) { return; }
  if ((e.target.tagName === 'INPUT') || (e.target.tagName === 'TEXTAREA')) { return; }
  switch (typeof handler) {
    case 'string':
      switch (handler) {
        case 'help':
          var showHelp = function(element, key) {
            if (typeof element === 'string') {
              element = jQuery(`a[data-shortcut='${element}']`);
            }
            let span = jQuery('.shortcut-help', element);
            if (span.length === 0) {
              span = jQuery('<span/>').addClass('shortcut-help');
            }
            span.text(key);
            return element.find('.glyphicon').after(span);
          };
          var keys = {
            '+direct': '0',
            '+system': 'S',
            'external': 'E',
            'addRule': 'A',
            'tempRule': 'T',
            'option': 'O',
            'requestInfo': 'R'
          };
          for (var shortcut in keys) {
            var key = keys[shortcut];
            showHelp(shortcut, key);
          }
          customProfiles().each(function(i, el) {
            if (i <= 8) {
              return showHelp(jQuery(el), i + 1);
            }
          });
          break;
        default:
          jQuery(`a[data-shortcut='${handler}']`)[0]?.click();
      }
      break;
    case 'number':
      customProfiles().eq(handler - 1)?.click();
      break;
    case 'function':
      var items = jQuery('.popup-menu-nav > li:not(.ng-hide) > a');
      i = items.index(jQuery(e.target).closest('a'));
      if (i === -1) {
        i = items.index(jQuery('.popup-menu-nav > li.active > a'));
      }
      handler(i, items);
      break;
  }

  return false;
});

module.controller('PopupCtrl', function($scope, $window, $q, yellowdogxyTarget,
  profileIcons, profileOrder, dispNameFilter, getVirtualTarget) {

  $scope.closePopup = () => $window.close();

  $scope.openManage = function() {
    yellowdogxyTarget.openManage();
    return $window.close();
  };

  let refreshOnProfileChange = false;
  const refresh = function() {
    if (refreshOnProfileChange) {
      return yellowdogxyTarget.refreshActivePage().then(() => $window.close());
    } else {
      return $window.close();
    }
  };
  $scope.profileIcons = profileIcons;
  $scope.dispNameFilter = dispNameFilter;
  $scope.isActive = function(profileName) {
    if ($scope.isSystemProfile) {
      return profileName === 'system';
    } else {
      return $scope.currentProfileName === profileName;
    }
  };
  $scope.isEffective = profileName => $scope.isSystemProfile && ($scope.currentProfileName === profileName);
  $scope.getIcon = function(profile, normal) {
    if (!profile) { return; }
    if (!normal && $scope.isEffective(profile.name)) {
      return 'glyphicon-ok';
    } else {
      return undefined;
    }
  };
  $scope.getProfileTitle = function(profile, normal) {
    let desc = '';
    while (profile) {
      ({
        desc
      } = profile);
      profile = getVirtualTarget(profile, $scope.availableProfiles);
    }
    return desc || profile?.name || '';
  };
  $scope.openOptions = hash => yellowdogxyTarget.openOptions(hash).then(() => $window.close());
  $scope.openConditionHelp = function() {
    const pname = encodeURIComponent($scope.currentProfileName);
    return $scope.openOptions(`#/profile/${pname}?help=condition`);
  };

  $scope.applyProfile = function(profile) {
    let apply;
    const next = function() {
      if (profile.profileType === 'SwitchProfile') {
        return yellowdogxyTarget.state('web.switchGuide').then(function(switchGuide) {
          if (switchGuide === 'showOnFirstUse') {
            return $scope.openOptions(`#/profile/${profile.name}`);
          }
        });
      }
    };
    if (!refreshOnProfileChange) {
      yellowdogxyTarget.applyProfileNoReply(profile.name);
      apply = next();
    } else {
      apply = yellowdogxyTarget.applyProfile(profile.name).then(() => yellowdogxyTarget.refreshActivePage()).then(next);
    }

    if (apply) {
      return apply.then(() => $window.close());
    } else {
      return $window.close();
    }
  };

  $scope.tempRuleMenu = {open: false};
  $scope.nameExternal = {open: false};
  $scope.addTempRule = function(domain, profileName) {
    $scope.tempRuleMenu.open = false;
    return yellowdogxyTarget.addTempRule(domain, profileName).then(function() {
      yellowdogxyTarget.state('lastProfileNameForCondition', profileName);
      return refresh();
    });
  };

  $scope.setDefaultProfile = (profileName, defaultProfileName) => yellowdogxyTarget.setDefaultProfile(profileName, defaultProfileName).then(() => refresh());
  
  $scope.addCondition = (condition, profileName) => yellowdogxyTarget.addCondition(condition, profileName).then(function() {
    yellowdogxyTarget.state('lastProfileNameForCondition', profileName);
    return refresh();
  });

  $scope.addConditionForDomains = function(domains, profileName) {
    const conditions = [];
    for (var domain of Object.keys(domains || {})) {
      var enabled = domains[domain];
      if (enabled) {
        conditions.push({
          conditionType: 'HostWildcardCondition',
          pattern: domain
        });
      }
    }
    return yellowdogxyTarget.addCondition(conditions, profileName).then(function() {
      yellowdogxyTarget.state('lastProfileNameForCondition', profileName);
      return refresh();
    });
  };
  
  $scope.validateProfileName = {
    conflict: '!$value || !availableProfiles["+" + $value]',
    hidden: '!$value || $value[0] != "_"'
  };

  $scope.saveExternal = function() {
    if (!$scope.externalProfile) { return; }
    $scope.nameExternal.open = false;
    const {
      name
    } = $scope.externalProfile;
    if (name) {
      return yellowdogxyTarget.addProfile($scope.externalProfile).then(() => yellowdogxyTarget.applyProfile(name).then(() => refresh()));
    }
  };

  $scope.returnToMenu = function() {
    if (location.hash.indexOf('!') >= 0) {
      location.href = 'popup/index.html';
      return;
    }
    $scope.showConditionForm = false;
    return $scope.showRequestInfo = false;
  };

  let preselectedProfileNameForCondition = 'direct';

  if ($window.location.hash === '#!requestInfo') {
    $scope.showRequestInfo = true;
  } else if ($window.location.hash === '#!external') {
    $scope.nameExternal = {open: true};
  }

  yellowdogxyTarget.state([
    'availableProfiles', 'currentProfileName', 'isSystemProfile',
    'validResultProfiles', 'refreshOnProfileChange', 'externalProfile',
    'proxyNotControllable', 'lastProfileNameForCondition'
  ]).then(function(...args) {
    let availableProfiles, currentProfileName, externalProfile, isSystemProfile, lastProfileNameForCondition, profile, proxyNotControllable, validResultProfiles;
    let refresh;
    [availableProfiles, currentProfileName, isSystemProfile,
    validResultProfiles, refresh, externalProfile,
    proxyNotControllable, lastProfileNameForCondition] = Array.from(args[0]);
    $scope.proxyNotControllable = proxyNotControllable;
    if (proxyNotControllable) { return; }
    $scope.availableProfiles = availableProfiles;
    $scope.currentProfile = availableProfiles['+' + currentProfileName];
    $scope.currentProfileName = currentProfileName;
    $scope.isSystemProfile = isSystemProfile;
    $scope.externalProfile = externalProfile;
    refreshOnProfileChange = refresh;

    const charCodeUnderscore = '_'.charCodeAt(0);
    const profilesByNames = function(names) {
      const profiles = [];
      for (var name of Array.from(names)) {
        var shown = ((name.charCodeAt(0) !== charCodeUnderscore) ||
                 (name.charCodeAt(1) !== charCodeUnderscore));
        if (shown) {
          profiles.push(availableProfiles['+' + name]);
        }
      }
      return profiles;
    };

    $scope.validResultProfiles = profilesByNames(validResultProfiles);

    if (lastProfileNameForCondition) {
      for (profile of Array.from($scope.validResultProfiles)) {
        if (profile.name === lastProfileNameForCondition) {
          preselectedProfileNameForCondition = lastProfileNameForCondition;
        }
      }
    }

    $scope.builtinProfiles = [];
    $scope.customProfiles = [];
    for (var key of Object.keys(availableProfiles || {})) {
      profile = availableProfiles[key];
      if (profile.builtin) {
        $scope.builtinProfiles.push(profile);
      } else if (profile.name.charCodeAt(0) !== charCodeUnderscore) {
        $scope.customProfiles.push(profile);
      }
      if (profile.validResultProfiles) {
        profile.validResultProfiles =
          profilesByNames(profile.validResultProfiles);
      }
    }

    return $scope.customProfiles.sort(profileOrder);
  });

  $scope.domainsForCondition = {};
  $scope.requestInfoProvided = null;
  yellowdogxyTarget.setRequestInfoCallback(function(info) {
    let domain;
    info.domains = [];
    for (domain of Object.keys(info.summary || {})) {
      var domainInfo = info.summary[domain];
      domainInfo.domain = domain;
      info.domains.push(domainInfo);
    }
    info.domains.sort((a, b) => b.errorCount - a.errorCount);
    return $scope.$apply(function() {
      $scope.requestInfo = info;
      if ($scope.requestInfoProvided == null) { $scope.requestInfoProvided = (info?.domains.length > 0); }
      for (domain of Array.from(info.domains)) {
        if ($scope.domainsForCondition[domain.domain] == null) { $scope.domainsForCondition[domain.domain] = true; }
      }
      return $scope.profileForDomains != null ? $scope.profileForDomains : ($scope.profileForDomains = preselectedProfileNameForCondition);
    });
  });

  $q.all([
    yellowdogxyTarget.state('currentProfileCanAddRule'),
    yellowdogxyTarget.getActivePageInfo(),
  ]).then(function(...args) {
    const [canAddRule, info] = Array.from(args[0]);
    $scope.currentProfileCanAddRule = canAddRule;
    if (info) {
      $scope.currentTempRuleProfile = info.tempRuleProfileName;
      if ($scope.currentTempRuleProfile) {
        preselectedProfileNameForCondition = $scope.currentTempRuleProfile;
      }
      $scope.currentDomain = info.domain;
      if ($window.location.hash === '#!addRule') {
        return $scope.prepareConditionForm();
      }
    }
  });

  return $scope.prepareConditionForm = function() {
    let conditionSuggestion;
    let {
      currentDomain
    } = $scope;
    let currentDomainEscaped = currentDomain.replace(/\./g, '\\.');
    let domainLooksLikeIp = false;
    if (currentDomain.indexOf(':') >= 0) {
      domainLooksLikeIp = true;
      if (currentDomain[0] !== '[') {
        currentDomain = '[' + currentDomain + ']';
        currentDomainEscaped = currentDomain.replace(/\./g, '\\.')
          .replace(/\[/g, '\\[').replace(/\]/g, '\\]');
      }
    } else if (currentDomain[currentDomain.length - 1] >= 0) {
      domainLooksLikeIp = true;
    }

    if (domainLooksLikeIp) {
      conditionSuggestion = {
        'HostWildcardCondition': currentDomain,
        'HostRegexCondition': '^' + currentDomainEscaped + '$',
        'UrlWildcardCondition': '*://' + currentDomain + '/*',
        'UrlRegexCondition': '://' + currentDomainEscaped + '(:\\d+)?/',
        'KeywordCondition': currentDomain
      };
    } else {
      conditionSuggestion = {
        'HostWildcardCondition': '*.' + currentDomain,
        'HostRegexCondition': '(^|\\.)' + currentDomainEscaped + '$',
        'UrlWildcardCondition': '*://*.' + currentDomain + '/*',
        'UrlRegexCondition':
          '://([^/.]+\\.)*' + currentDomainEscaped + '(:\\d+)?/',
        'KeywordCondition': currentDomain
      };
    }

    $scope.rule = {
      condition: {
        conditionType: 'HostWildcardCondition',
        pattern: conditionSuggestion['HostWildcardCondition']
      },
      profileName: preselectedProfileNameForCondition
    };
    $scope.$watch('rule.condition.conditionType', type => $scope.rule.condition.pattern = conditionSuggestion[type]);

    return $scope.showConditionForm = true;
  };
});
