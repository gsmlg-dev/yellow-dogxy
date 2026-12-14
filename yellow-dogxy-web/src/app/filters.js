angular.module('yellowdogxy').filter('profiles', function(builtinProfiles, profileOrder,
  isProfileNameHidden, isProfileNameReserved) {

  let profile;
  const charCodePlus = '+'.charCodeAt(0);
  const builtinProfileList = ((() => {
    const result = [];
    for (var _ in builtinProfiles) {
      profile = builtinProfiles[_];
      result.push(profile);
    }
    return result;
  })());
  return function(options, filter) {
    let name;
    let result = [];
    for (name in options) {
      var value = options[name];
      if (name.charCodeAt(0) === charCodePlus) {
        result.push(value);
      }
    }
    if ((typeof filter === 'object') || (
      (typeof filter === 'string') && (filter.charCodeAt(0) === charCodePlus))) {
      if (typeof filter === 'string') {
        filter = filter.substr(1);
      }
      result = YellowDogxyPac.Profiles.validResultProfilesFor(filter, options);
    }
    if (filter === 'all') {
      result = result.filter(profile => !isProfileNameHidden(profile.name));
      result = result.concat(builtinProfileList);
    } else {
      result = result.filter(profile => !isProfileNameReserved(profile.name));
    }
    if (filter === 'sorted') {
      result.sort(profileOrder);
    }
    return result;
  };
});

angular.module('yellowdogxy').filter('tr', yellowdogxyTarget => yellowdogxyTarget.getMessage);
angular.module('yellowdogxy').filter('dispName', yellowdogxyTarget => (function(name) {
  if (typeof name === 'object') {
    ({
      name
    } = name);
  }
  return yellowdogxyTarget.getMessage('profile_' + name) || name;
}));
