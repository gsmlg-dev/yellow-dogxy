angular.module('yellowdogxy').controller('FixedProfileCtrl', function($scope, $modal,
  trFilter) {
  let scheme;
  $scope.urlSchemes = ['', 'http', 'https', 'ftp'];
  $scope.urlSchemeDefault = 'fallbackProxy';
  const proxyProperties = {
    '': 'fallbackProxy',
    'http': 'proxyForHttp',
    'https': 'proxyForHttps',
    'ftp': 'proxyForFtp'
  };
  $scope.schemeDisp = {
    '': null,
    'http': 'http://',
    'https': 'https://',
    'ftp': 'ftp://'
  };

  const defaultPort = {
    'http': 80,
    'https': 443,
    'socks4': 1080,
    'socks5': 1080
  };

  $scope.showAdvanced = false;

  $scope.optionsForScheme = {};
  for (scheme of Array.from($scope.urlSchemes)) {
    var defaultLabel =
      scheme ?
        trFilter('options_protocol_useDefault')
      :
        trFilter('options_protocol_direct');
    $scope.optionsForScheme[scheme] = [
      {label: defaultLabel, value: undefined},
      {label: 'HTTP', value: 'http'},
      {label: 'HTTPS', value: 'https'},
      {label: 'SOCKS4', value: 'socks4'},
      {label: 'SOCKS5', value: 'socks5'},
    ];
  }

  $scope.proxyEditors = {};

  const socks5AuthSupported = (globalThis.browser?.proxy?.register != null);
  $scope.authSupported = {
    "http": true,
    "https": true,
    "socks5": socks5AuthSupported,
  };
  $scope.isProxyAuthActive = scheme => $scope.profile.auth?.[proxyProperties[scheme]] != null;
  $scope.editProxyAuth = function(scheme) {
    const prop = proxyProperties[scheme];
    const proxy = $scope.profile[prop];
    const scope = $scope.$new('isolate');
    scope.proxy = proxy;
    const auth = $scope.profile.auth?.[prop];
    scope.auth = auth && angular.copy(auth);
    scope.authSupported = $scope.authSupported[proxy.scheme];
    scope.protocolDisp = proxy.scheme;
    return $modal.open({
      templateUrl: 'partials/fixed_auth_edit.html',
      scope,
      size: scope.authSupported ? 'sm' : 'lg'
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

  const onProxyChange = function(proxyEditors, oldProxyEditors) {
    if (!proxyEditors) { return; }
    return (() => {
      const result = [];
      for (scheme of Array.from($scope.urlSchemes)) {
        var proxy = proxyEditors[scheme];
        if ($scope.profile.auth && !$scope.authSupported[proxy.scheme]) {
          delete $scope.profile.auth[proxyProperties[scheme]];
        }
        if (!proxy.scheme) {
          if (!scheme) {
            proxyEditors[scheme] = {};
          }
          delete $scope.profile[proxyProperties[scheme]];
          continue;
        } else if (!oldProxyEditors[scheme].scheme) {
          if (proxy.scheme === proxyEditors[''].scheme) {
            if (proxy.port == null) { proxy.port = proxyEditors[''].port; }
          }
          if (proxy.port == null) { proxy.port = defaultPort[proxy.scheme]; }
          if (proxy.host == null) { proxy.host = proxyEditors[''].host != null ? proxyEditors[''].host : 'example.com'; }
        }
        result.push($scope.profile[proxyProperties[scheme]] != null ? $scope.profile[proxyProperties[scheme]] : ($scope.profile[proxyProperties[scheme]] = proxy));
      }
      return result;
    })();
  };
  for (scheme of Array.from($scope.urlSchemes)) {
    ((scheme => $scope.$watch((() => $scope.profile[proxyProperties[scheme]]), function(proxy) {
      if (scheme && proxy) {
        $scope.showAdvanced = true;
      }
      return $scope.proxyEditors[scheme] = proxy != null ? proxy : {};
  })))(scheme);
  }
  $scope.$watch('proxyEditors', onProxyChange, true);

  const onBypassListChange = list => $scope.bypassList = (Array.from(list).map((item) => item.pattern)).join('\n');

  $scope.$watch('profile.bypassList', onBypassListChange, true);

  return $scope.$watch('bypassList', function(bypassList, oldList) {
    if ((bypassList == null) || (bypassList === oldList)) { return; }
    return $scope.profile.bypassList =
      Array.from(bypassList.split(/\r?\n/)).filter((entry) => entry).map((entry) => ({
        conditionType: "BypassCondition",
        pattern: entry
      }));
  });
});
