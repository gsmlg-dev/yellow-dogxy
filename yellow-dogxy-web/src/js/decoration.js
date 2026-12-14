const orderForType = {
  'FixedProfile': -2000,
  'PacProfile': -1000,
  'VirtualProfile': 1000,
  'SwitchProfile': 2000,
  'RuleListProfile': 3000
};

angular.module('yellowdogxyDecoration', []).value('profileIcons', {
  'DirectProfile': 'glyphicon-transfer',
  'SystemProfile': 'glyphicon-off',
  'AutoDetectProfile': 'glyphicon-file',
  'FixedProfile': 'glyphicon-globe',
  'PacProfile': 'glyphicon-file',
  'VirtualProfile': 'glyphicon-question-sign',
  'RuleListProfile': 'glyphicon-list',
  'SwitchProfile': 'glyphicon-retweet'
}).constant('profileOrder', function(a, b) {
  const diff = (orderForType[a.profileType] | 0) - (orderForType[b.profileType] | 0);
  if (diff !== 0) { return diff; }
  if (a.name === b.name) {
    return 0;
  } else if (a.name < b.name) {
    return -1;
  } else {
    return 1;
  }
}).constant('getVirtualTarget', function(profile, options) {
  if (profile?.profileType === 'VirtualProfile') {
    return options?.['+' + profile.defaultProfileName];
  }
}).directive('yellowdogxyProfileIcon', (profileIcons, getVirtualTarget) => ({
  restrict: 'A',

  template: `\
<span ng-style="{color: color || getColor(profile)}"
  ng-class="{'virtual-profile-icon': isVirtual(profile)}"
  class="glyphicon {{icon || getIcon(profile)}}">
</span>\
`,

  scope: {
    'profile': '=?yellowdogxyProfileIcon',
    'icon': '=?icon',
    'color': '=?color',
    'options': '=options'
  },

  link(scope, element, attrs, ngModel) {
    scope.profileIcons = profileIcons;
    scope.isVirtual = profile => profile?.profileType === 'VirtualProfile';
    scope.getIcon = function(profile) {
      let left;
      let type = profile?.profileType;
      type = (left = getVirtualTarget(profile, scope.options)?.profileType) != null ? left : type;
      return profileIcons[type];
    };
    return scope.getColor = function(profile) {
      let color = undefined;
      while (profile) {
        ({
          color
        } = profile);
        profile = getVirtualTarget(profile, scope.options);
      }
      return color;
    };
  }
})).directive('yellowdogxyProfileInline', () => ({
  restrict: 'A',

  template: `\
<span yellowdogxy-profile-icon="profile" options="options"></span>
{{dispName ? dispName(profile) : profile.name}}\
`,

  scope: {
    'profile': '=yellowdogxyProfileInline',
    'dispName': '=?dispName',
    'options': '=options'
  }
})).directive('yellowdogxyHtml', $compile => ({
  restrict: 'A',

  link(scope, element, attrs, ngModel) {
    const locals = {
      $profile(profile = 'profile', dispName = 'dispNameFilter',
        options = 'options') {
        return `\
<span class="profile-inline" yellowdogxy-profile-inline="${profile}"
  disp-name="${dispName}" options="${options}"></span>\
`;
      }
    };
    const getHtml = () => scope.$eval(attrs.yellowdogxyHtml, locals);
    return scope.$watch(getHtml, function(html) {
      element.html(html);
      return $compile(element.contents())(scope);
  });
  }
})).directive('yellowdogxyProfileSelect', ($timeout, profileIcons) => ({
  restrict: 'A',
  templateUrl: 'partials/profile_select.html',
  require: '?ngModel',

  scope: {
    'profiles': '&yellowdogxyProfileSelect',
    'defaultText': '@?defaultText',
    'dispName': '=?dispName',
    'options': '=options'
  },

  link(scope, element, attrs, ngModel) {
    scope.profileIcons = profileIcons;
    scope.currentProfiles = [];
    scope.dispProfiles = undefined;
    const updateView = function() {
      scope.profileIcon = '';
      return (() => {
        const result = [];
        for (var profile of Array.from(scope.currentProfiles)) {
          if (profile.name === scope.profileName) {
            scope.selectedProfile = profile;
            scope.profileIcon = profileIcons[profile.profileType];
            break;
          } else {
            result.push(undefined);
          }
        }
        return result;
      })();
    };
    scope.$watch(scope.profiles, (function(profiles) {
      scope.currentProfiles = profiles || [];
      if (scope.dispProfiles != null) {
        scope.dispProfiles = currentProfiles;
      }
      return updateView();
    }), true);

    scope.toggled = function(open) {
      if (open && (scope.dispProfiles == null)) {
        scope.dispProfiles = scope.currentProfiles;
        return scope.toggled = undefined;
      }
    };

    if (ngModel) {
      ngModel.$render = function() {
        scope.profileName = ngModel.$viewValue;
        return updateView();
      };
    }

    scope.setProfileName = function(name) {
      if (ngModel) {
        ngModel.$setViewValue(name);
        return ngModel.$render();
      }
    };

    return scope.getName = function(profile) {
      if (profile) {
        return scope.dispName(profile) || profile.name;
      }
    };
  }
}));
