const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  YellowDogxyPac
} = YellowDogxyTarget;

module.exports = function(oldOptions, i18n) {
  let _, rule;
  const config = (() => { try { return JSON.parse(oldOptions['config']); } catch (error) {} })();
  if (config) {
    let color, name;
    const options = typeof changes !== 'undefined' && changes !== null ? changes : {};
    options['schemaVersion'] = 2;
    const boolItems = {
      '-confirmDeletion': 'confirmDeletion',
      '-refreshOnProfileChange': 'refreshTab',
      '-enableQuickSwitch': 'quickSwitch',
      '-revertProxyChanges': 'preventProxyChanges'
    };
    for (var key of Object.keys(boolItems || {})) {
      var oldKey = boolItems[key];
      options[key] = !!config[oldKey];
    }
    options['-downloadInterval'] =
      parseInt(config['ruleListReload']) || 15;

    const auto = YellowDogxyPac.Profiles.create({
      profileType: 'SwitchProfile',
      name: i18n.upgrade_profile_auto,
      color: '#55bb55',
      defaultProfileName: 'direct' // We will set this to rulelist.name soon.
    });
    YellowDogxyPac.Profiles.updateRevision(auto);
    options[YellowDogxyPac.Profiles.nameAsKey(auto.name)] = auto;

    const rulelist = YellowDogxyPac.Profiles.create({
      profileType: 'RuleListProfile',
      name: '__ruleListOf_' + auto.name,
      color: '#dd6633',
      format:
        config['ruleListAutoProxy'] ? 'AutoProxy' : 'Switchy',
      defaultProfileName: 'direct',
      sourceUrl: config['ruleListUrl'] || ''
    });
    options[YellowDogxyPac.Profiles.nameAsKey(rulelist.name)] = rulelist;

    auto.defaultProfileName = rulelist.name;

    const nameMap = {'auto': auto.name, 'direct': 'direct'};
    const oldProfiles = ((() => { try { return JSON.parse(oldOptions['profiles']); } catch (error1) {} })()) || {};
    const colorTranslations = {
      'blue': '#99ccee',
      'green': '#99dd99',
      'red': '#ffaa88',
      'yellow': '#ffee99',
      'purple': '#d497ee',
      '': '#99ccee'
    };

    let seenFixedProfile = false;
    for (_ of Object.keys(oldProfiles || {})) {
      var oldProfile = oldProfiles[_];
      var profile = null;
      switch (oldProfile['proxyMode']) {
        case 'auto':
          profile = YellowDogxyPac.Profiles.create({
            profileType: 'PacProfile'
          });
          var url = oldProfile['proxyConfigUrl'];
          if (url.substr(0, 5) === 'data:') {
            var text = url.substr(url.indexOf(',') + 1);
            var {
              Buffer
            } = require('buffer');
            text = Buffer.from(text, 'base64').toString('utf8');
            profile.pacScript = text;
          } else {
            profile.pacUrl = url;
          }
          break;
        case 'manual':
          seenFixedProfile = true;
          profile = YellowDogxyPac.Profiles.create({
            profileType: 'FixedProfile'
          });
          if (!!oldProfile['useSameProxy']) {
            profile.fallbackProxy = YellowDogxyPac.Profiles.parseHostPort(
              oldProfile['proxyHttp'], 'http');
          } else if (oldProfile['proxySocks']) {
            var protocol =
              oldProfile['socksVersion'] === 5 ?
                'socks5'
              :
                'socks4';
            profile.fallbackProxy = YellowDogxyPac.Profiles.parseHostPort(
              oldProfile['proxySocks'],
              protocol
            );
          } else {
            profile.proxyForHttp = YellowDogxyPac.Profiles.parseHostPort(
              oldProfile['proxyHttp'], 'http');
            profile.proxyForHttps = YellowDogxyPac.Profiles.parseHostPort(
              oldProfile['proxyHttps'], 'http');
            profile.proxyForFtp = YellowDogxyPac.Profiles.parseHostPort(
              oldProfile['proxyFtp'], 'http');
          }
          if (oldProfile['proxyExceptions'] != null) {
            var haslocalPattern = false;
            profile.bypassList = [];
            oldProfile['proxyExceptions'].split(';').forEach(function(line) {
              line = line.trim();
              if (!line) { return; }
              if (line === '<local>') { haslocalPattern = true; }
              return profile.bypassList.push({
                conditionType: 'BypassCondition',
                pattern: line
              });
            });
            if (haslocalPattern) {
              profile.bypassList = profile.bypassList.filter(cond => YellowDogxyPac.Conditions.localHosts.indexOf(cond.pattern) < 0);
            }
          }
          break;
      }
      if (profile) {
        color = oldProfile['color'];
        profile.color = colorTranslations[color] != null ? colorTranslations[color] : colorTranslations[''];
        name = oldProfile['name'] != null ? oldProfile['name'] : oldProfile['id'];
        name = name.trim();
        if (name[0] === '_') {
          name = 'p' + name;
        }
        profile.name = name;
        var num = 1;
        while (YellowDogxyPac.Profiles.byName(profile.name, options)) {
          profile.name = name + num;
          num++;
        }
        nameMap[oldProfile['id']] = profile.name;
        YellowDogxyPac.Profiles.updateRevision(profile);
        options[YellowDogxyPac.Profiles.nameAsKey(profile.name)] = profile;
      }
    }

    if (!seenFixedProfile) {
      const exampleFixedProfileName = 'Example Profile';
      options[YellowDogxyPac.Profiles.nameAsKey(exampleFixedProfileName)] = {
        bypassList: [
          {
            pattern: "127.0.0.1",
            conditionType: "BypassCondition"
          },
          {
            pattern: "::1",
            conditionType: "BypassCondition"
          },
          {
            pattern: "localhost",
            conditionType: "BypassCondition"
          }
        ],
        profileType: "FixedProfile",
        name: exampleFixedProfileName,
        color: "#99ccee",
        fallbackProxy: {
          port: 8080,
          scheme: "http",
          host: "proxy.example.com"
        }
      };
    }

    const startupId = config['startupProfileId'];
    options['-startupProfileName'] = nameMap[startupId] || '';

    const quickSwitch = (() => { try { return JSON.parse(oldOptions['quickSwitchProfiles']); } catch (error2) {} })();
    options['-quickSwitchProfiles'] = (quickSwitch == null) ? [] :
      quickSwitch.map(p => nameMap[p]);

    if (config['ruleListProfileId']) {
      rulelist.matchProfileName =
        nameMap[config['ruleListProfileId']] || 'direct';
    }

    const defaultRule = (() => { try { return JSON.parse(oldOptions['defaultRule']); } catch (error3) {} })();
    if (defaultRule) {
      rulelist.defaultProfileName =
        nameMap[defaultRule.profileId] || 'direct';
      if (!config.ruleListEnabled) {
        auto.defaultProfileName = rulelist.defaultProfileName;
      }
    }
    YellowDogxyPac.Profiles.updateRevision(rulelist);

    const rules = (() => { try { return JSON.parse(oldOptions['rules']); } catch (error4) {} })();
    if (rules) {
      const conditionFromRule = function(rule) {
        switch (rule['patternType']) {
          case 'wildcard':
            var pattern = rule['urlPattern'];
            return YellowDogxyPac.RuleList['Switchy'].conditionFromLegacyWildcard(pattern);
          default:
            return {
              conditionType: 'UrlRegexCondition',
              pattern: rule['urlPattern']
            };
        }
      };
      auto.rules = (() => {
        const result = [];
        for (_ of Object.keys(rules || {})) {
          rule = rules[_];
          result.push({
            profileName: nameMap[rule['profileId']] || 'direct',
            condition: conditionFromRule(rule),
            note: rule.name
          });
        }
        return result;
      })();
    }
    return options;
  }
};
