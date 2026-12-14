angular.module('yellowdogxy').directive('inputGroupClear', $timeout => ({
  restrict: 'A',
  templateUrl: 'partials/input_group_clear.html',

  scope: {
    'model': '=model',
    'type': '@type',
    'ngPattern': '=?ngPattern',
    'placeholder': '@placeholder',
    'controller': '=?controller'
  },

  link(scope, element, attrs) {
    scope.catchAll = new RegExp('');
    $timeout(() => scope.controller = element.find('input').controller('ngModel'));

    scope.oldModel = '';
    scope.controller = scope.input;
    scope.modelChange = function() {
      if (scope.model) {
        return scope.oldModel = '';
      }
    };
    return scope.toggleClear = function() {
      let ref;
      return [scope.model, scope.oldModel] = Array.from(ref = [scope.oldModel, scope.model]), ref;
    };
  }
}));
angular.module('yellowdogxy').directive('yellowdogxyUpload', () => ({
  restrict: 'A',

  scope: {
    success: '&yellowdogxyUpload',
    error: '&yellowdogxyError'
  },

  link(scope, element, attrs) {
    const input = element[0];
    return element.on('change', function() {
      if ((input.files.length > 0) && (input.files[0].name.length > 0)) {
        const reader = new FileReader();
        reader.addEventListener('load', e => scope.$apply(() => scope.success({'$content': e.target.result})));
        reader.addEventListener('error', e => scope.$apply(() => scope.error({'$error': e.target.error})));
        reader.readAsText(input.files[0]);
        return input.value = '';
      }
    });
  }
}));
angular.module('yellowdogxy').directive('yellowdogxyIp2str', () => ({
  restrict: 'A',

  // Run post-link after input directive (0) and ngModel (1).
  priority: 2,

  require: 'ngModel',

  link(scope, element, attr, ngModel) {
    ngModel.$parsers.push(function(value) {
      if (value) {
        return YellowDogxyPac.Conditions.fromStr('Ip: ' + value);
      } else {
        return ({conditionType: 'IpCondition', ip: '0.0.0.0', prefixLength: 0});
      }
    });
    return ngModel.$formatters.push(function(value) {
      if (value?.ip) {
        return YellowDogxyPac.Conditions.str(value).split(' ', 2)[1];
      } else {
        return '';
      }
    });
  }
}));
