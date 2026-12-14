angular.module('yellowdogxy').controller('SwitchProfileCtrl', function($scope, $rootScope,
  $location, $timeout, $q, $modal, profileIcons, getAttachedName, yellowdogxyTarget,
  trFilter, downloadFile) {
  // == Rule list ==
  $scope.ruleListFormats = YellowDogxyPac.Profiles.ruleListFormats;

  const exportRuleList = function() {
    let text = YellowDogxyPac.RuleList.Switchy.compose({
      rules: $scope.profile.rules,
      defaultProfileName: $scope.attachedOptions.defaultProfileName
    });

    const eol = '\r\n';
    let info = '\n';
    info += '; Require: YellowDogxy >= 3.0.0' + eol;
    info += `; Date: ${new Date().toLocaleDateString()}` + eol;
    info += `; Usage: ${trFilter('ruleList_usageUrl')}` + eol;

    text = text.replace('\n', info);

    const blob = new Blob([text], {type: "text/plain;charset=utf-8"});
    const fileName = $scope.profile.name.replace(/\W+/g, '_');
    return downloadFile(blob, `YellowDogxyRules_${fileName}.sorl`);
  };

  const exportLegacyRuleList = function() {
    let wildcardRules = '';
    let regexpRules = '';
    for (var rule of Array.from($scope.profile.rules)) {
      var i = '';
      if (rule.profileName === $scope.attachedOptions.defaultProfileName) {
        i = '!';
      }
      switch (rule.condition.conditionType) {
        case 'HostWildcardCondition':
          wildcardRules += i + '@*://' + rule.condition.pattern + '/*' + '\r\n';
          break;
        case 'UrlWildcardCondition':
          wildcardRules += i + '@' + rule.condition.pattern + '\r\n';
          break;
        case 'UrlRegexCondition':
          regexpRules += i + rule.condition.pattern + '\r\n';
          break;
      }
    }

    const text = `\
; Summary: Proxy Switchy! Exported Rule List
; Date: ${new Date().toLocaleDateString()}
; Website: ${trFilter('ruleList_usageUrl')}

#BEGIN

[wildcard]
${wildcardRules}
[regexp]
${regexpRules}
#END\
`;
    const blob = new Blob([text], {type: "text/plain;charset=utf-8"});
    const fileName = $scope.profile.name.replace(/\W+/g, '_');
    return downloadFile(blob, `SwitchyRules_${fileName}.ssrl`);
  };

  // == Condition types ==
  $scope.conditionHelp =
    {show: ($location.search().help === 'condition')};

  $scope.basicConditionTypes = [
    {
      group: 'default',
      types: [
        'HostWildcardCondition',
        'UrlWildcardCondition',
        'UrlRegexCondition',
        'FalseCondition'
      ]
    }
  ];

  $scope.advancedConditionTypes = [
    {
      group: 'host',
      types: [
        'HostWildcardCondition',
        'HostRegexCondition',
        'HostLevelsCondition',
        'IpCondition'
      ]
    },
    {
      group: 'url',
      types: [
        'UrlWildcardCondition',
        'UrlRegexCondition',
        'KeywordCondition'
      ]
    },
    {
      group: 'special',
      types: [
        'WeekdayCondition',
        'TimeCondition',
        'FalseCondition'
      ]
    }
  ];

  const expandGroups = function(groups) {
    const result = [];
    for (var group of Array.from(groups)) {
      for (var type of Array.from(group.types)) {
        result.push({type, group: 'condition_group_' + group.group});
      }
    }
    return result;
  };

  const basicConditionTypesExpanded = expandGroups($scope.basicConditionTypes);
  const advancedConditionTypesExpanded = expandGroups($scope.advancedConditionTypes);

  const basicConditionTypeSet = {};
  for (var type of Array.from(basicConditionTypesExpanded)) {
    basicConditionTypeSet[type.type] = type.type;
  }

  $scope.conditionTypes = basicConditionTypesExpanded;

  $scope.showConditionTypes = 0;
  $scope.hasConditionTypes = 0;
  $scope.hasUrlConditions = false;
  $scope.isUrlConditionType = {
    'UrlWildcardCondition': true,
    'UrlRegexCondition': true
  };

  const updateHasConditionTypes = function() {
    let rule;
    if ($scope.profile?.rules == null) { return; }

    $scope.hasUrlConditions = false;
    for (rule of Array.from($scope.profile.rules)) {
      if ($scope.isUrlConditionType[rule.condition.conditionType]) {
        $scope.hasUrlConditions = true;
        break;
      }
    }

    if ($scope.hasConditionTypes !== 0) { return; }
    return (() => {
      const result = [];
      for (rule of Array.from($scope.profile.rules)) {
      // Convert TrueCondition to a HostWildcardCondition with pattern '*'.
        if (rule.condition.conditionType === 'TrueCondition') {
          rule.condition = {
            conditionType: 'HostWildcardCondition',
            pattern: '*'
          };
        }
        if (!basicConditionTypeSet[rule.condition.conditionType]) {
          $scope.hasConditionTypes = 1;
          $scope.showConditionTypes = 1;
          break;
        } else {
          result.push(undefined);
        }
      }
      return result;
    })();
  };

  $scope.$watch('options["-showConditionTypes"]', function(show) {
    if (!show) { show = 0; }
    if (show > 0) {
      $scope.showConditionTypes = show;
    } else {
      updateHasConditionTypes();
      $scope.showConditionTypes = $scope.hasConditionTypes;
    }

    if ($scope.options['-exportLegacyRuleList']) {
      if ($scope.showConditionTypes > 0) {
        $scope.setExportRuleListHandler(exportRuleList, {warning: true});
      } else {
        $scope.setExportRuleListHandler(exportLegacyRuleList);
      }
    } else {
      $scope.setExportRuleListHandler(exportRuleList);
    }

    if ($scope.showConditionTypes === 0) {
      $scope.conditionTypes = basicConditionTypesExpanded;
      if ($scope.options['-exportLegacyRuleList']) {
        return $scope.setExportRuleListHandler(exportLegacyRuleList);
      }
    } else {
      $scope.conditionTypes = advancedConditionTypesExpanded;
      if (($scope.options["-showConditionTypes"] == null)) {
        $scope.options["-showConditionTypes"] = $scope.showConditionTypes;
      }
      return unwatchRules?.();
    }
  });

  if ($scope.hasConditionTypes === 0) {
    var unwatchRules = $scope.$watch('profile.rules', updateHasConditionTypes, true);
  }

  // == Rules ==
  const rulesReadyDefer = $q.defer();
  const rulesReady = rulesReadyDefer.promise;
  var stopWatchingForRules = $scope.$watch('profile.rules', function(rules) {
    if (!rules) { return; }
    stopWatchingForRules();
    return rulesReadyDefer.resolve(rules);
  });

  $scope.addRule = function() {
    const rule =
      (() => {
      if ($scope.profile.rules.length > 0) {
        const templ = $scope.profile.rules[$scope.profile.rules.length - 1];
        return angular.copy(templ);
      } else {
        return {
          condition: {conditionType: 'HostWildcardCondition', pattern: ''},
          profileName: $scope.attachedOptions.defaultProfileName
        };
      }
    })();
    if (rule.condition.pattern) {
      rule.condition.pattern = '';
    }
    return $scope.profile.rules.push(rule);
  };

  $scope.validateCondition = function(condition, pattern) {
    if (condition.conditionType.indexOf('Regex') >= 0) {
      try {
        new RegExp(pattern);
      } catch (_) {
        return false;
      }
    }
    return true;
  };

  $scope.conditionHasWarning = function(condition) {
    if (condition.conditionType === 'HostWildcardCondition') {
      const {
        pattern
      } = condition;
      return (pattern.indexOf(':') >= 0) || (pattern.indexOf('/') >= 0);
    }
    return false;
  };

  $scope.validateIpCondition = function(condition, input) {
    if (!input) { return false; }
    const ip = YellowDogxyPac.Conditions.parseIp(input);
    return (ip != null);
  };

  $scope.getWeekdayList = YellowDogxyPac.Conditions.getWeekdayList;
  $scope.updateDay = function(condition, i, selected) {
    if (!condition.days) { condition.days = '-------'; }
    const char = selected ? 'SMTWtFs'[i] : '-';
    condition.days = condition.days.substr(0, i) + char +
      condition.days.substr(i + 1);
    delete condition.startDay;
    return delete condition.endDay;
  };

  $scope.removeRule = function(index) {
    const removeForReal = () => $scope.profile.rules.splice(index, 1);
    if ($scope.options['-confirmDeletion']) {
      const scope = $scope.$new('isolate');
      scope.rule = $scope.profile.rules[index];
      scope.ruleProfile = $scope.profileByName(scope.rule.profileName);
      scope.dispNameFilter = $scope.dispNameFilter;
      scope.options = $scope.options;
      return $modal.open({
        templateUrl: 'partials/rule_remove_confirm.html',
        scope
      }).result.then(removeForReal);
    } else {
      return removeForReal();
    }
  };

  $scope.cloneRule = function(index) {
    const rule = angular.copy($scope.profile.rules[index]);
    $scope.profile.rules.splice(index + 1, 0, rule);
    return $timeout(function() {
      const input = angular.element(`.switch-rule-row:nth-child(${index + 2}) input`);
      input[0]?.focus();
      return input[0]?.select();
    });
  };

  $scope.showNotes = false;
  $scope.addNote = function(index) {
    $scope.showNotes = true;
    return unwatchRulesShowNote();
  };
  var unwatchRulesShowNote = $scope.$watch('profile.rules', (function(rules) {
    if (rules && rules.some(rule => !!rule.note)) {
      $scope.showNotes = true;
      return unwatchRulesShowNote();
    }
  }), true);

  $scope.resetRules = function() {
    const scope = $scope.$new('isolate');
    scope.ruleProfile =
      $scope.profileByName($scope.attachedOptions.defaultProfileName);
    scope.dispNameFilter = $scope.dispNameFilter;
    scope.options = $scope.options;
    return $modal.open({
      templateUrl: 'partials/rule_reset_confirm.html',
      scope
    }).result.then(() => Array.from($scope.profile.rules).map((rule) =>
      (rule.profileName = $scope.attachedOptions.defaultProfileName)));
  };

  $scope.sortableOptions = {
    handle: '.sort-bar',
    tolerance: 'pointer',
    axis: 'y',
    forceHelperSize: true,
    forcePlaceholderSize: true,
    containment: 'parent'
  };

  // == Attached ==
  const attachedReadyDefer = $q.defer();
  const attachedReady = attachedReadyDefer.promise;
  $scope.$watch('profile.name', function(name) {
    $scope.attachedName = getAttachedName(name);
    return $scope.attachedKey = YellowDogxyPac.Profiles.nameAsKey($scope.attachedName);
  });

  $scope.$watch('options[attachedKey]', attached => $scope.attached = attached);

  $scope.watchAndUpdateRevision('options[attachedKey]');

  let oldSourceUrl = null;
  let oldLastUpdate = null;
  let oldRuleList = null;
  const onAttachedChange = function(attached, oldAttached) {
    if (!attached || !oldAttached) { return; }
    if (attached.sourceUrl !== oldAttached.sourceUrl) {
      if (attached.lastUpdate) {
        oldSourceUrl = oldAttached.sourceUrl;
        oldLastUpdate = attached.lastUpdate;
        oldRuleList = oldAttached.ruleList;
        return attached.lastUpdate = null;
      } else if (oldSourceUrl && (attached.sourceUrl === oldSourceUrl)) {
        attached.lastUpdate = oldLastUpdate;
        return attached.ruleList = oldRuleList;
      }
    }
  };
  $scope.$watch('options[attachedKey]', onAttachedChange, true);

  $scope.attachedOptions = {enabled: false};
  $scope.$watch('profile.defaultProfileName', function(name) {
    $scope.attachedOptions.enabled = (name === $scope.attachedName);
    if (!$scope.attached || !$scope.attachedOptions.enabled) {
      return $scope.attachedOptions.defaultProfileName = name;
    }
  });

  $scope.$watch('attachedOptions.enabled', function(enabled, oldValue) {
    if (enabled === oldValue) { return; }
    if (enabled) {
      if ($scope.profile.defaultProfileName !== $scope.attachedName) {
        return $scope.profile.defaultProfileName = $scope.attachedName;
      }
    } else {
      if ($scope.profile.defaultProfileName === $scope.attachedName) {
        if ($scope.attached) {
          $scope.profile.defaultProfileName = $scope.attached.defaultProfileName;
          return $scope.attachedOptions.defaultProfileName =
            $scope.attached.defaultProfileName;
        } else {
          $scope.profile.defaultProfileName = 'direct';
          return $scope.attachedOptions.defaultProfileName = 'direct';
        }
      }
    }
  });

  $scope.$watch('attached.defaultProfileName', function(name) {
    if (name && $scope.attachedOptions.enabled) {
      return $scope.attachedOptions.defaultProfileName = name;
    }
  });

  $scope.$watch('attachedOptions.defaultProfileName', function(name) {
    attachedReadyDefer.resolve();
    if ($scope.attached && $scope.attachedOptions.enabled) {
      return $scope.attached.defaultProfileName = name;
    } else {
      return $scope.profile.defaultProfileName = name;
    }
  });

  $scope.attachNew = function() {
    $scope.attached = YellowDogxyPac.Profiles.create({
      name: $scope.attachedName,
      defaultProfileName: $scope.profile.defaultProfileName,
      profileType: 'RuleListProfile',
      color: $scope.profile.color
    });
    YellowDogxyPac.Profiles.updateRevision($scope.attached);
    $scope.options[$scope.attachedKey] = $scope.attached;
    $scope.attachedOptions.enabled = true;
    return $scope.profile.defaultProfileName = $scope.attachedName;
  };

  $scope.removeAttached = function() {
    if (!$scope.attached) { return; }
    const scope = $scope.$new('isolate');
    scope.attached = $scope.attached;
    scope.dispNameFilter = $scope.dispNameFilter;
    scope.options = $scope.options;
    return $modal.open({
      templateUrl: 'partials/delete_attached.html',
      scope
    }).result.then(function() {
      $scope.profile.defaultProfileName = $scope.attached.defaultProfileName;
      return delete $scope.options[$scope.attachedKey];});
  };

  // == Edit source ==
  const stateEditorKey = 'web._profileEditor.' + $scope.profile.name;
  $scope.loadRules = false;
  $scope.editSource = false;
  const parseRules = function(code, {detect, requireResult} = {}) {
    const setError = function(error) {
      if (error.reason) {
        const args = error.args != null ? error.args : [
          error.sourceLineNo,
          error.source
        ];
        const message = trFilter('ruleList_error_' + error.reason, args);
        if (message) { error.message = message; }
      }
      return {error};
    };
    if (detect && !YellowDogxyPac.RuleList.Switchy.detect(code)) {
      return {error: {reason: 'notSwitchy'}};
    }
    const refs = YellowDogxyPac.RuleList.Switchy.directReferenceSet({
      ruleList: code
    });
    if (requireResult && !refs) {
      return setError({reason: 'resultNotEnabled'});
    }
    for (var key of Object.keys(refs || {})) {
      var name = refs[key];
      if (!YellowDogxyPac.Profiles.byKey(key, $scope.options)) {
        return setError({reason: 'unknownProfile', args: [name]});
      }
    }
    try {
      return{ rules: YellowDogxyPac.RuleList.Switchy.parseRules(code, null, null,
        {strict: true, source: false})
    };
    } catch (err) {
      return setError(err);
    }
  };
  const parseSource = function() {
    if (!$scope.source) { return true; }
    const {rules, error} = parseRules($scope.source.code.trim(),
      {requireResult: true});
    if (error) {
      $scope.source.error = error;
      $scope.editSource = true;
      return false;
    } else {
      $scope.source.error = undefined;
    }
    $scope.attachedOptions.defaultProfileName = rules.pop().profileName;
    // Try to merge with existing rules if possible.
    const diff = jsondiffpatch.create({
      objectHash(obj) { return JSON.stringify(obj); },
      textDiff: { minLength: 1 / 0
    }
    });
    const oldRules = angular.fromJson(angular.toJson($scope.profile.rules));
    const patch = diff.diff(oldRules, rules);
    jsondiffpatch.patch($scope.profile.rules, patch);
    return true;
  };
  $scope.toggleSource = () => $q.all([attachedReady, rulesReady]).then(function() {
    $scope.editSource = !$scope.editSource;
    if ($scope.editSource) {
      const args = {
        rules: $scope.profile.rules,
        defaultProfileName: $scope.attachedOptions.defaultProfileName
      };
      const code = YellowDogxyPac.RuleList.Switchy.compose(args, {withResult: true});
      $scope.source = {code};
    } else {
      if (!parseSource()) { return; }
      $scope.source = null;
      $scope.loadRules = true;
    }
    return yellowdogxyTarget.state(stateEditorKey, {editSource: $scope.editSource});
  });

  $rootScope.$on('$stateChangeStart', function(event, _, __, fromState) {
    if ($scope.editSource && $scope.source.touched) {
      const sourceValid = parseSource();
      if (!sourceValid) { return event.preventDefault(); }
    }
  });

  $scope.$on('yellowdogxyApplyOptions', function(event) {
    if ($scope.attached?.ruleList && !$scope.attached.sourceUrl) {
      $scope.attachedRuleListError = undefined;
      const {error} = parseRules($scope.attached.ruleList.trim(), {detect: true});
      if (error) {
        if ((error.reason !== 'resultNotEnabled') && (error.reason !== 'notSwitchy')) {
          $scope.attachedRuleListError = error;
          event.preventDefault();
          angular.element('#attached-rulelist')[0].focus();
        }
      } else {
        $scope.attached.format = 'Switchy';
      }
    }

    if ($scope.editSource && $scope.source.touched) {
      event.preventDefault();
      if (parseSource()) {
        $scope.source.touched = false;
        return $timeout(() => $rootScope.applyOptions());
      }
    }
  });

  return yellowdogxyTarget.state(stateEditorKey).then(function(opts) {
    if (opts?.editSource) {
      return $scope.toggleSource();
    } else {
      $scope.loadRules = true;
      const getState = yellowdogxyTarget.state(['web.switchGuide', 'firstRun']);
      return $q.all([rulesReady, getState]).then(function(...args) {
        const array = args[0], _ = array[0], [switchGuide, firstRun] = Array.from(array[1]);
        if (firstRun || (switchGuide === 'shown')) { return; }
        yellowdogxyTarget.state('web.switchGuide', 'shown');
        if ($scope.profile.rules.length === 0) { return; }
        return $script('js/switch_profile_guide.js');
      });
    }
  });
});
