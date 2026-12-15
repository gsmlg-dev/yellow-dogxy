const {
  Buffer
} = require('buffer');
const Conditions = require('./conditions');

const strStartsWith = (str, prefix) => str.substr(0, prefix.length) === prefix;

module.exports = (exports = {
  'AutoProxy': {
    magicPrefix: 'W0F1dG9Qcm94', // Detect base-64 encoded "[AutoProxy".
    detect(text) {
      if (strStartsWith(text, exports['AutoProxy'].magicPrefix)) {
        return true;
      } else if (strStartsWith(text, '[AutoProxy')) {
        return true;
      }
    },
    preprocess(text) {
      if (strStartsWith(text, exports['AutoProxy'].magicPrefix)) {
        text = Buffer.from(text, 'base64').toString('utf8');
      }
      return text;
    },
    parse(text, matchProfileName, defaultProfileName) {
      const normal_rules = [];
      const exclusive_rules = [];
      for (var line of Array.from(text.split(/\n|\r/))) {
        line = line.trim();
        if ((line.length === 0) || (line[0] === '!') || (line[0] === '[')) { continue; }
        var source = line;
        var profile = matchProfileName;
        var list = normal_rules;
        if ((line[0] === '@') && (line[1] === '@')) {
          profile = defaultProfileName;
          list = exclusive_rules;
          line = line.substring(2);
        }
        var cond =
          line[0] === '/' ?{
            conditionType: 'UrlRegexCondition',
            pattern: line.substring(1, line.length - 1)
          }
          : line[0] === '|' ?
            line[1] === '|' ?{
              conditionType: 'HostWildcardCondition',
              pattern: "*." + line.substring(2)
            }
            :{
              conditionType: 'UrlWildcardCondition',
              pattern: line.substring(1) + "*"
            }
          : line.indexOf('*') < 0 ?{
            conditionType: 'KeywordCondition',
            pattern: line
          }
          :{
            conditionType: 'UrlWildcardCondition',
            pattern: 'http://*' + line + '*'
          };
        list.push({condition: cond, profileName: profile, source});
      }
      // Exclusive rules have higher priority, so they come first.
      return exclusive_rules.concat(normal_rules);
    }
  },

  'Switchy': {
    listPrefix: '[YellowDogxy Conditions',
    specialLineStart: "[;#@!",

    detect(text) {
      if (strStartsWith(text, exports['Switchy'].listPrefix)) {
        return true;
      }
    },

    parse(text, matchProfileName, defaultProfileName) {
      const switchy = exports['Switchy'];
      const parser = switchy.getParser(text);
      return switchy[parser](text, matchProfileName, defaultProfileName);
    },

    directReferenceSet({ruleList, matchProfileName, defaultProfileName}) {
      const text = ruleList.trim();
      const switchy = exports['Switchy'];
      if (switchy.getParser(text) !== 'parseRules' || !/@with /i.test(text)) { return; }
      const {rules, withResult, exclusiveProfile} = switchy._parseRules(text,
        matchProfileName, defaultProfileName, {source: false});
      if (!withResult) { return; }
      const refs = {};
      refs['+' + exclusiveProfile] = exclusiveProfile;
      for (const rule of rules) {
        refs['+' + rule.profileName] = rule.profileName;
      }
      return refs;
    },

    // For the yellowdogxy rule list format, please see the following wiki page:
    // https://github.com/gsmlg-dev/yellow-dogxy/wiki/YellowDogxy-conditions-format
    compose({rules, defaultProfileName}, {withResult, useExclusive} = {}) {
      const eol = '\r\n';
      let ruleList = exports['Switchy'].listPrefix + ']' + eol;
      if (useExclusive == null) { useExclusive = !withResult; }
      if (withResult) {
        ruleList += '@with result' + eol + eol;
      } else {
        ruleList += eol;
      }
      const specialLineStart = exports['Switchy'].specialLineStart + '+';
      for (var rule of Array.from(rules)) {
        if (rule.note) {
          ruleList += '@note ' + rule.note + eol;
        }
        var line = Conditions.str(rule.condition);
        if (useExclusive && (rule.profileName === defaultProfileName)) {
          line = '!' + line;
        } else {
          if (specialLineStart.indexOf(line[0]) >= 0) {
            line = ': ' + line;
          }
          if (withResult) {
            // TODO(catus): What if rule.profileName contains ' +' or new lines?
            line += ' +' + rule.profileName;
          }
        }
        ruleList += line + eol;
      }
      if (withResult) {
        // TODO(catus): Also special chars and sequences in defaultProfileName.
        ruleList += eol + '* +' + defaultProfileName + eol;
      }
      return ruleList;
    },

    getParser(text) {
      const switchy = exports['Switchy'];
      if (strStartsWith(text, switchy.listPrefix)) {
        return 'parseRules';
      }
      return 'parseLegacy';
    },

    conditionFromLegacyWildcard(pattern) {
      if (pattern[0] === '@') {
        pattern = pattern.substring(1);
      } else {
        if ((pattern.indexOf('://') <= 0) && (pattern[0] !== '*')) {
          pattern = '*' + pattern;
        }
        if (pattern[pattern.length - 1] !== '*') {
          pattern += '*';
        }
      }

      const host = Conditions.urlWildcard2HostWildcard(pattern);
      if (host) {
        return {
          conditionType: 'HostWildcardCondition',
          pattern: host
        };
      } else {
        return {
          conditionType: 'UrlWildcardCondition',
          pattern
        };
      }
    },

    parseLegacy(text, matchProfileName, defaultProfileName) {
      const normal_rules = [];
      const exclusive_rules = [];
      let begin = false;
      let section = 'WILDCARD';
      for (var line of Array.from(text.split(/\n|\r/))) {
        line = line.trim();
        if ((line.length === 0) || (line[0] === ';')) { continue; }
        if (!begin) {
          if (line.toUpperCase() === '#BEGIN') {
            begin = true;
          }
          continue;
        }
        if (line.toUpperCase() === '#END') {
          break;
        }
        if ((line[0] === '[') && (line[line.length - 1] === ']')) {
          section = line.substring(1, line.length - 1).toUpperCase();
          continue;
        }
        var source = line;
        var profile = matchProfileName;
        var list = normal_rules;
        if (line[0] === '!') {
          profile = defaultProfileName;
          list = exclusive_rules;
          line = line.substring(1);
        }
        var cond = (() => { switch (section) {
          case 'WILDCARD':
            return exports['Switchy'].conditionFromLegacyWildcard(line);
          case 'REGEXP':
            return {
              conditionType: 'UrlRegexCondition',
              pattern: line
            };
          default:
            return null;
        } })();
        if (cond != null) {
          list.push({condition: cond, profileName: profile, source});
        }
      }
      // Exclusive rules have higher priority, so they come first.
      return exclusive_rules.concat(normal_rules);
    },

    parseRules(text, matchProfileName, defaultProfileName, args) {
      return exports['Switchy']._parseRules(text, matchProfileName, defaultProfileName, args).rules;
    },

    _parseRules(text, matchProfileName, defaultProfileName, args = {}) {
      let error, rule;
      const {strict} = args;
      if (strict) {
        error = function(fields) {
          const err = new Error(fields.message);
          for (var key of Object.keys(fields || {})) {
            var value = fields[key];
            err[key] = value;
          }
          throw err;
        };
      }
      const includeSource = args.source != null ? args.source : true;
      const rules = [];
      const rulesWithDefaultProfile = [];
      let withResult = false;
      let exclusiveProfile = null;
      let noteForNextRule = null;
      let lno = 0;
      for (var line of Array.from(text.split(/\n|\r/))) {
        var iSpace, profile;
        lno++;
        line = line.trim();
        if (line.length === 0) { continue; }
        switch (line[0]) {
          case '[': // Header line: Ignore.
            continue;
            break;
          case ';': // Comment line: Ignore.
            continue;
            break;
          case '@': // Directive line:
            iSpace = line.indexOf(' ');
            if (iSpace < 0) { iSpace = line.length; }
            var directive = line.substr(1, iSpace - 1);
            line = line.substr(iSpace + 1).trim();
            switch (directive.toUpperCase()) {
              case 'WITH':
                var feature = line.toUpperCase();
                if ((feature === 'RESULT') || (feature === 'RESULTS')) {
                  withResult = true;
                }
                break;
              case 'NOTE':
                noteForNextRule = line;
                break;
            }
            continue;
            break;
        }

        var source = null;
        if (strict) { exclusiveProfile = null; }
        if (line[0] === '!') {
          profile = withResult ? null : defaultProfileName;
          source = line;
          line = line.substr(1);
        } else if (withResult) {
          iSpace = line.lastIndexOf(' +');
          if (iSpace < 0) {
            error?.({
              message: "Missing result profile name: " + line,
              reason: 'missingResultProfile',
              source: line,
              sourceLineNo: lno
            });
            continue;
          }
          profile = line.substr(iSpace + 2).trim();
          line = line.substr(0, iSpace).trim();
          if (line === '*') { exclusiveProfile = profile; }
        } else {
          profile = matchProfileName;
        }

        var cond = Conditions.fromStr(line);
        if (!cond) {
          error?.({
            message: "Invalid rule: " + line,
            reason: 'invalidRule',
            source: source != null ? source : line,
            sourceLineNo: lno
          });
          continue;
        }

        rule = {
          condition: cond,
          profileName: profile,
          source: includeSource ? source != null ? source : line : undefined
        };
        if (noteForNextRule != null) {
          rule.note = noteForNextRule;
          noteForNextRule = null;
        }
        rules.push(rule);
        if (!profile) {
          rulesWithDefaultProfile.push(rule);
        }
      }

      if (withResult) {
        if (!exclusiveProfile) {
          if (strict) {
            error?.({
              message: "Missing default rule with catch-all '*' condition",
              reason: 'noDefaultRule'
            });
          }
          exclusiveProfile = defaultProfileName || 'direct';
        }
        for (rule of Array.from(rulesWithDefaultProfile)) {
          rule.profileName = exclusiveProfile;
        }
      }
      return {rules, withResult, exclusiveProfile};
    }
  }
});
