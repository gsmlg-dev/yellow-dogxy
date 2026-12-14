angular.module('yellowdogxy').constant('builtinProfiles',
  YellowDogxyPac.Profiles.builtinProfiles);

const profileColors = [
  '#9ce', '#9d9', '#fa8', '#fe9', '#d497ee', '#47b', '#5b5', '#d63', '#ca0'
];
const colors = [].concat(profileColors);
const profileColorPalette = ((() => {
  const result = [];
  while (colors.length) {
    result.push(colors.splice(0, 3));
  }
  return result;
})());

angular.module('yellowdogxy').constant('profileColors', profileColors);
angular.module('yellowdogxy').constant('profileColorPalette', profileColorPalette);

const attachedPrefix = '__ruleListOf_';
angular.module('yellowdogxy').constant('getAttachedName', name => attachedPrefix + name);
angular.module('yellowdogxy').constant('getParentName', function(name) {
  if (name.indexOf(attachedPrefix) === 0) {
    return name.substr(attachedPrefix.length);
  } else {
    return undefined;
  }
});

const charCodeUnderscore = '_'.charCodeAt(0);
angular.module('yellowdogxy').constant('charCodeUnderscore', charCodeUnderscore);
angular.module('yellowdogxy').constant('isProfileNameHidden', name => // Hide profiles beginning with underscore.
name.charCodeAt(0) === charCodeUnderscore);
angular.module('yellowdogxy').constant('isProfileNameReserved', name => // Reserve profile names beginning with double-underscore.
name.charCodeAt(0) === charCodeUnderscore && name.charCodeAt(1) === charCodeUnderscore);

angular.module('yellowdogxy').config(function($stateProvider, $urlRouterProvider,
  $httpProvider, $animateProvider, $compileProvider) {
  $compileProvider.aHrefSanitizationWhitelist(
    /^\s*(https?|ftp|mailto|chrome-extension|moz-extension):/);
  $compileProvider.imgSrcSanitizationWhitelist(
    /^\s*(https?|local|data|chrome-extension|moz-extension):/);
  $animateProvider.classNameFilter(/angular-animate/);

  $urlRouterProvider.otherwise('/about');
  
  $urlRouterProvider.otherwise(function($injector, $location) {
    if ($location.path() === '') {
      return $injector.get('yellowdogxyTarget').lastUrl() || '/about';
    } else {
      return '/about';
    }
  });
  
  return $stateProvider
    .state('ui', {
      url: '/ui',
      templateUrl: 'partials/ui.html'
    }
      //controller: 'UiCtrl'
    ).state('general', {
      url: '/general',
      templateUrl: 'partials/general.html'
    }
      //controller: 'GeneralCtrl'
    ).state('io', {
      url: '/io',
      templateUrl: 'partials/io.html',
      controller: 'IoCtrl'
    }
    ).state('profile', {
      url: '/profile/*name',
      templateUrl: 'partials/profile.html',
      controller: 'ProfileCtrl'
    }
    ).state('about', {
      url: '/about',
      templateUrl: 'partials/about.html',
      controller: 'AboutCtrl'
    }
    );
});

angular.module('yellowdogxy').factory('$exceptionHandler', $log => (function(exception, cause) {
  const message = (exception && exception.message) || String(exception || '');
  if (message.indexOf('form_invalid') >= 0) { return; }
  if (message === 'transition aborted') { return; }
  if (exception.message === 'transition superseded') { return; }
  if (exception.message === 'transition prevented') { return; }
  if (exception.message === 'transition failed') { return; }
  return $log.error(exception, cause);
}));

angular.module('yellowdogxy').factory('yellowdogxyDebug', function($window, $rootScope,
  $injector) {
  const yellowdogxyDebug = $window.YellowDogxyDebug != null ? $window.YellowDogxyDebug : {};

  if (yellowdogxyDebug.downloadLog == null) { yellowdogxyDebug.downloadLog = function() {
    let left;
    const downloadFile = (left = $injector.get('downloadFile')) != null ? left : saveAs;
    return chrome.storage.local.get('yellowdogxy.log', function(items) {
      let text = items['yellowdogxy.log'] != null ? items['yellowdogxy.log'] : '';
      if (!text && (typeof localStorage !== 'undefined')) {
        text = localStorage['log'] || '';
      }
      const blob = new Blob([text], {type: "text/plain;charset=utf-8"});
      return downloadFile(blob, `YellowDogxyLog_${Date.now()}.txt`);
    });
  }; }

  if (yellowdogxyDebug.reportIssue == null) { yellowdogxyDebug.reportIssue = function() {
    $window.open(
      'https://github.com/gsmlg-dev/yellow-dogxy/issues/new?title=&body=');
  }; }

  if (yellowdogxyDebug.resetOptions == null) { yellowdogxyDebug.resetOptions = () => $rootScope.resetOptions(); }

  return yellowdogxyDebug;
});

angular.module('yellowdogxy').factory('downloadFile', function() {
  if (globalThis.browser?.downloads?.download != null) {
    return function(blob, filename) {
      const url = URL.createObjectURL(blob);
      if (filename) {
        return browser.downloads.download({url, filename});
      } else {
        return browser.downloads.download({url});
      }
    };
  } else {
    return function(blob, filename) {
      const noAutoBom = true;
      return saveAs(blob, filename, noAutoBom);
    };
  }
});
