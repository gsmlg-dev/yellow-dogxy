const U2 = require('uglify-js');
const ShexpUtils = require('./shexp_utils');
const Conditions = require('./conditions');
const RuleList = require('./rule_list');
const {AttachedCache, Revision} = require('./utils');

class ProfileCycleError extends Error {
  constructor(profileName) {
    super(`Circular reference to profile ${profileName}`);
    this.name = 'ProfileCycleError';
    this.profileName = profileName;
    this.reason = 'circularReference';
  }
}

class AST_Raw extends U2.AST_SymbolRef {
  constructor(raw) {
    super({name: raw});
    this.aborts = () => false;
  }
}

const BUILTIN_RULE_SPECS = [
  ['local', 'LocalCondition'],
  ['privateNetwork', 'PrivateNetworkCondition']
];

function builtinRulesList(profile) {
  const builtin = profile.builtinRules;
  if (!builtin) { return []; }
  const result = [];
  for (const [key, conditionType] of BUILTIN_RULE_SPECS) {
    const entry = builtin[key];
    if (entry?.enabled && entry.profileName) {
      result.push({
        condition: {conditionType},
        profileName: entry.profileName,
        builtin: key
      });
    }
  }
  return result;
}

module.exports = (exports = {
  ProfileCycleError,
  defaultBuiltinRules() {
    return {
      local: {enabled: true, profileName: 'direct'},
      privateNetwork: {enabled: true, profileName: 'direct'}
    };
  },
  builtinProfiles: {
    '+direct': {
      name: 'direct',
      profileType: 'DirectProfile',
      color: '#aaaaaa',
      builtin: true
    },
    '+system': {
      name: 'system',
      profileType: 'SystemProfile',
      color: '#000000',
      builtin: true
    }
  },

  schemes: [
    {scheme: 'http', prop: 'proxyForHttp'},
    {scheme: 'https', prop: 'proxyForHttps'},
    {scheme: 'ftp', prop: 'proxyForFtp'},
    {scheme: '', prop: 'fallbackProxy'}
  ],

  pacProtocols: {
    'http': 'PROXY',
    'https': 'HTTPS',
    'socks4': 'SOCKS',
    'socks5': 'SOCKS5'
  },

  formatByType: {
    'SwitchyRuleListProfile': 'Switchy',
    'AutoProxyRuleListProfile': 'AutoProxy'
  },

  ruleListFormats: [
    'Switchy',
    'AutoProxy'
  ],

  parseHostPort(str, scheme) {
    const sep = str.lastIndexOf(':');
    if (sep < 0) { return; }
    const port = parseInt(str.substr(sep + 1)) || 80;
    const host = str.substr(0, sep);
    if (!host) { return; }
    return {
      scheme,
      host,
      port
    };
  },

  pacResult(proxy) {
    if (proxy) {
      if (proxy.scheme === 'socks5') {
        return `SOCKS5 ${proxy.host}:${proxy.port}; SOCKS ${proxy.host}:${proxy.port}`;
      } else {
        return `${exports.pacProtocols[proxy.scheme]} ${proxy.host}:${proxy.port}`;
      }
    } else {
      return 'DIRECT';
    }
  },

  isFileUrl(url) { return !!(url?.substr(0, 5).toUpperCase() === 'FILE:'); },

  nameAsKey(profileName) {
    if (typeof profileName !== 'string') {
      profileName = profileName.name;
    }
    return '+' + profileName;
  },
  byName(profileName, options) {
    if (typeof profileName === 'string') {
      const key = exports.nameAsKey(profileName);
      profileName = exports.builtinProfiles[key] != null ? exports.builtinProfiles[key] : options[key];
    }
    return profileName;
  },
  byKey(key, options) {
    if (typeof key === 'string') {
      key = exports.builtinProfiles[key] != null ? exports.builtinProfiles[key] : options[key];
    }
    return key;
  },

  each(options, callback) {
    let key, profile;
    const charCodePlus = '+'.charCodeAt(0);
    for (key in options) {
      profile = options[key];
      if (key.charCodeAt(0) === charCodePlus) {
        callback(key, profile);
      }
    }
    return (() => {
      const result = [];
      for (key in exports.builtinProfiles) {
        profile = exports.builtinProfiles[key];
        if (key.charCodeAt(0) === charCodePlus) {
          result.push(callback(key, profile));
        } else {
          result.push(undefined);
        }
      }
      return result;
    })();
  },

  profileResult(profileName) {
    let key = exports.nameAsKey(profileName);
    if (key === '+direct') {
      key = exports.pacResult();
    }
    return new U2.AST_String({value: key});
  },

  isIncludable(profile) {
    let {
      includable
    } = exports._handler(profile);
    if (typeof includable === 'function') {
      includable = includable.call(exports, profile);
    }
    return !!includable;
  },
  isInclusive(profile) { return !!exports._handler(profile).inclusive; },

  updateUrl(profile) {
    return exports._handler(profile).updateUrl?.call(exports, profile);
  },
  updateContentTypeHints(profile) {
    return exports._handler(profile).updateContentTypeHints?.call(exports, profile);
  },
  update(profile, data) {
    return exports._handler(profile).update.call(exports, profile, data);
  },

  tag(profile) { return exports._profileCache.tag(profile); },
  create(profile, opt_profileType) {
    if (typeof profile === 'string') {
      profile = {
        name: profile,
        profileType: opt_profileType
      };
    } else if (opt_profileType) {
      profile.profileType = opt_profileType;
    }
    const {
      create
    } = exports._handler(profile);
    if (!create) { return profile; }
    create.call(exports, profile);
    return profile;
  },
  updateRevision(profile, revision) {
    if (revision == null) { revision = Revision.fromTime(); }
    return profile.revision = revision;
  },
  replaceRef(profile, fromName, toName) {
    if (!exports.isInclusive(profile)) { return false; }
    const handler = exports._handler(profile);
    return handler.replaceRef.call(exports, profile, fromName, toName);
  },
  analyze(profile) {
    const cache = exports._profileCache.get(profile, {});
    if (!Object.prototype.hasOwnProperty.call(cache, 'analyzed')) {
      const {
        analyze
      } = exports._handler(profile);
      const result = analyze?.call(exports, profile);
      cache.analyzed = result;
    }
    return cache;
  },
  dropCache(profile) {
    return exports._profileCache.drop(profile);
  },
  directReferenceSet(profile) {
    if (!exports.isInclusive(profile)) { return {}; }
    const cache = exports._profileCache.get(profile, {});
    if (cache.directReferenceSet) { return cache.directReferenceSet; }
    const handler = exports._handler(profile);
    return cache.directReferenceSet = handler.directReferenceSet.call(exports, profile);
  },
  
  profileNotFound(name, action) {
    if ((action == null)) {
      throw new Error(`Profile ${name} does not exist!`);
    }
    if (typeof action === 'function') {
      action = action(name);
    }
    if ((typeof action === 'object') && action.profileType) {
      return action;
    }
    switch (action) {
      case 'ignore':
        return null;
        break;
      case 'dumb':
        return exports.create({
          name,
          profileType: 'VirtualProfile',
          defaultProfileName: 'direct'
        });
        break;
    }
    throw action;
  },

  allReferenceSet(profile, options, opt_args) {
    const result = opt_args?.out || {};
    const active = new Set();
    const visit = candidate => {
      const key = exports.nameAsKey(candidate);
      // An ancestor is a cycle, but a completed branch may be shared.
      if (active.has(key)) { throw new ProfileCycleError(result[key]); }
      if (key in result) { return; }
      const current = exports.byName(candidate, options) ||
        exports.profileNotFound(candidate, opt_args?.profileNotFound);
      if (!current) { return; }
      result[key] = current.name;
      active.add(key);
      for (const name of Object.values(exports.directReferenceSet(current))) {
        visit(name);
      }
      active.delete(key);
    };
    visit(profile);
    return result;
  },
  assertNoCycles(options) {
    const out = {};
    exports.each(options, (key, profile) => {
      exports.allReferenceSet(profile, options, {out, profileNotFound: 'ignore'});
    });
  },
  referencedBySet(profile, options, opt_args) {
    const profileKey = exports.nameAsKey(profile);
    if (opt_args == null) { opt_args = {}; }
    const has_out = (opt_args.out != null);
    const result = opt_args.out != null ? opt_args.out : (opt_args.out = {});
    exports.each(options, function(key, prof) {
      if (!(key in result) && exports.directReferenceSet(prof)[profileKey]) {
        result[key] = prof.name;
        return exports.referencedBySet(prof, options, opt_args);
      }
    });
    if (!has_out) { delete opt_args.out; }
    return result;
  },
  validResultProfilesFor(profile, options) {
    profile = exports.byName(profile, options);
    if (!exports.isInclusive(profile)) { return []; }
    const profileKey = exports.nameAsKey(profile);
    const ref = exports.referencedBySet(profile, options);
    ref[profileKey] = profileKey;
    const result = [];
    exports.each(options, function(key, prof) {
      if (!ref[key] && exports.isIncludable(prof)) {
        return result.push(prof);
      }
    });
    return result;
  },
  match(profile, request, opt_profileType) {
    if (opt_profileType == null) { opt_profileType = profile.profileType; }
    const cache = exports.analyze(profile);
    const {
      match
    } = exports._handler(opt_profileType);
    return match?.call(exports, profile, request, cache);
  },
  compile(profile, opt_profileType) {
    if (opt_profileType == null) { opt_profileType = profile.profileType; }
    const cache = exports.analyze(profile);
    if (cache.compiled) { return cache.compiled; }
    const handler = exports._handler(opt_profileType);
    return cache.compiled = handler.compile.call(exports, profile, cache);
  },

  _profileCache: new AttachedCache(profile => profile.revision),

  _handler(profileType) {
    if (typeof profileType !== 'string') {
      ({
        profileType
      } = profileType);
    }

    let handler = profileType;
    while (typeof handler === 'string') {
      handler = exports._profileTypes[handler];
    }
    if ((handler == null)) {
      throw new Error(`Unknown profile type: ${profileType}`);
    }
    return handler;
  },

  _profileTypes: {
    // These functions are .call()-ed with `this` set to module.exports.
    'SystemProfile': {
      compile(profile) {
        throw new Error("SystemProfile cannot be used in PAC scripts");
      }
    },
    'DirectProfile': {
      includable: true,
      compile(profile) {
        return new U2.AST_String({value: this.pacResult()});
      }
    },
    'FixedProfile': {
      includable: true,
      create(profile) {
        return profile.bypassList != null ? profile.bypassList : (profile.bypassList = [
          {
            conditionType: 'BypassCondition',
            pattern: '127.0.0.1'
          },
          {
            conditionType: 'BypassCondition',
            pattern: '[::1]'
          },
          {
            conditionType: 'BypassCondition',
            pattern: 'localhost'
          }
        ]);
      },
      match(profile, request) {
        if (profile.bypassList) {
          for (var cond of Array.from(profile.bypassList)) {
            if (Conditions.match(cond, request)) {
              return [this.pacResult(), cond, {scheme: 'direct'}, undefined];
            }
          }
        }
        for (var s of Array.from(this.schemes)) {
          if ((s.scheme === request.scheme) && profile[s.prop]) {
            return [
              this.pacResult(profile[s.prop]),
              s.scheme,
              profile[s.prop],
              profile.auth?.[s.prop] != null ? profile.auth?.[s.prop] : profile.auth?.['all']
            ];
          }
        }
        return [
          this.pacResult(profile.fallbackProxy),
          '',
          profile.fallbackProxy,
          profile.auth?.fallbackProxy != null ? profile.auth?.fallbackProxy : profile.auth?.['all']
        ];
      },
      compile(profile) {
        if ((!profile.bypassList || !profile.fallbackProxy) &&
            !profile.proxyForHttp && !profile.proxyForHttps &&
            !profile.proxyForFtp) {
          return new U2.AST_String({value:
            this.pacResult(profile.fallbackProxy)
          });
        }
        const body = [
          new U2.AST_Directive({value: 'use strict'})
        ];
        if (profile.bypassList && profile.bypassList.length) {
          let condition;
          let conditions = null;
          for (var cond of Array.from(profile.bypassList)) {
            condition = Conditions.compile(cond);
            if (conditions != null) {
              conditions = new U2.AST_Binary({
                left: conditions,
                operator: '||',
                right: condition
              });
            } else {
              conditions = condition;
            }
          }
          body.push(new U2.AST_If({
            condition: conditions,
            body: new U2.AST_Return({value: new U2.AST_String({value: this.pacResult()})})
          })
          );
        }
        if (!profile.proxyForHttp && !profile.proxyForHttps &&
            !profile.proxyForFtp) {
          body.push(new U2.AST_Return({value:
            new U2.AST_String({value: this.pacResult(profile.fallbackProxy)})
          })
          );
        } else {
          body.push(new U2.AST_Switch({
            expression: new U2.AST_SymbolRef({name: 'scheme'}),
            body: (() => {
              const result = [];
              for (var s of Array.from(this.schemes)) {
                if (!s.scheme || profile[s.prop]) {
                  var ret = [new U2.AST_Return({value:
                    new U2.AST_String({value: this.pacResult(profile[s.prop])})})
                  ];
                  if (s.scheme) {
                    result.push(new U2.AST_Case({
                      expression: new U2.AST_String({value: s.scheme}),
                      body: ret
                    }));
                  } else {
                    result.push(new U2.AST_Default({body: ret}));
                  }
                }
              }
              return result;
            })()
          })
          );
        }
        return new U2.AST_Function({
          argnames: [
            new U2.AST_SymbolFunarg({name: 'url'}),
            new U2.AST_SymbolFunarg({name: 'host'}),
            new U2.AST_SymbolFunarg({name: 'scheme'})
          ],
          body
        });
      }
    },
    'PacProfile': {
      includable(profile) { return !this.isFileUrl(profile.pacUrl); },
      create(profile) {
        return profile.pacScript != null ? profile.pacScript : (profile.pacScript = `\
function FindProxyForURL(url, host) {
  return "DIRECT";
}\
`);
      },
      compile(profile) {
        return new U2.AST_Call({args: [new U2.AST_This], expression:
          new U2.AST_Dot({property: 'call', expression: new U2.AST_Function({
            argnames: [],
            body: [
              // https://github.com/gsmlg-dev/yellow-dogxy/issues/390
              // 1. Add \n after PAC to terminate line comment in PAC (// ...)
              // 2. Add another \n with knowledge that the first can be escaped
              //    by trailing backslash in PAC. (// ... \)
              // 3. Add a multiline-comment block /* ... */ to terminate any
              //    potential unclosed multiline-comment block. (/* ...)
              // 4. And finally, a semicolon to terminate the final statement.
              // Wait a moment. Do we really need to go this far? I don't know.

              // TODO(catus): Remove the hack needed to insert raw code.
              new AST_Raw(';\n' + profile.pacScript + '\n\n/* End of PAC */;'),
              new U2.AST_Return({value:
                new U2.AST_SymbolRef({name: 'FindProxyForURL'})
              })
            ]
          })
          })
        });
      },
      updateUrl(profile) {
        if (this.isFileUrl(profile.pacUrl)) {
          return undefined;
        } else {
          return profile.pacUrl;
        }
      },
      updateContentTypeHints() { return [
        '!text/html',
        '!application/xhtml+xml',
        'application/x-ns-proxy-autoconfig',
        'application/x-javascript-config'
      ]; },
      update(profile, data) {
        if (profile.pacScript === data) { return false; }
        profile.pacScript = data;
        return true;
      }
    },
    'AutoDetectProfile': 'PacProfile',
    'SwitchProfile': {
      includable: true,
      inclusive: true,
      create(profile) {
        if (profile.defaultProfileName == null) { profile.defaultProfileName = 'direct'; }
        if (profile.profileType === 'SwitchProfile' && profile.builtinRules == null) {
          profile.builtinRules = exports.defaultBuiltinRules();
        }
        return profile.rules != null ? profile.rules : (profile.rules = []);
      },
      directReferenceSet(profile) {
        const refs = {};
        refs[exports.nameAsKey(profile.defaultProfileName)] =
          profile.defaultProfileName;
        for (var rule of Array.from(profile.rules || [])) {
          refs[exports.nameAsKey(rule.profileName)] = rule.profileName;
        }
        for (var builtin of builtinRulesList(profile)) {
          refs[exports.nameAsKey(builtin.profileName)] = builtin.profileName;
        }
        return refs;
      },
      analyze(profile) {
        const rules = profile.rules || [];
        const builtins = builtinRulesList(profile);
        return builtins.length ? rules.concat(builtins) : rules;
      },
      replaceRef(profile, fromName, toName) {
        let changed = false;
        if (profile.defaultProfileName === fromName) {
          profile.defaultProfileName = toName;
          changed = true;
        }
        for (var rule of Array.from(profile.rules || [])) {
          if (rule.profileName === fromName) {
            rule.profileName = toName;
            changed = true;
          }
        }
        if (profile.builtinRules) {
          for (const [key] of BUILTIN_RULE_SPECS) {
            const entry = profile.builtinRules[key];
            if (entry && entry.profileName === fromName) {
              entry.profileName = toName;
              changed = true;
            }
          }
        }
        return changed;
      },
      match(profile, request, cache) {
        for (var rule of Array.from(cache.analyzed)) {
          if (Conditions.match(rule.condition, request)) {
            return rule;
          }
        }
        return [exports.nameAsKey(profile.defaultProfileName), null];
      },
      compile(profile, cache) {
        const rules = cache.analyzed;
        if (rules.length === 0) {
          return this.profileResult(profile.defaultProfileName);
        }
        const body = [
          new U2.AST_Directive({value: 'use strict'})
        ];
        for (var rule of Array.from(rules)) {
          body.push(new U2.AST_If({
            condition: Conditions.compile(rule.condition),
            body: new U2.AST_Return({value:
              this.profileResult(rule.profileName)
            })
          })
          );
        }
        body.push(new U2.AST_Return({value:
          this.profileResult(profile.defaultProfileName)
        })
        );
        return new U2.AST_Function({
          argnames: [
            new U2.AST_SymbolFunarg({name: 'url'}),
            new U2.AST_SymbolFunarg({name: 'host'}),
            new U2.AST_SymbolFunarg({name: 'scheme'})
          ],
          body
        });
      }
    },
    'VirtualProfile': 'SwitchProfile',
    'RuleListProfile': {
      includable: true,
      inclusive: true,
      create(profile) {
        if (profile.profileType == null) { profile.profileType = 'RuleListProfile'; }
        if (profile.format == null) { profile.format = exports.formatByType[profile.profileType] != null ? exports.formatByType[profile.profileType] : 'Switchy'; }
        if (profile.defaultProfileName == null) { profile.defaultProfileName = 'direct'; }
        if (profile.matchProfileName == null) { profile.matchProfileName = 'direct'; }
        return profile.ruleList != null ? profile.ruleList : (profile.ruleList = '');
      },
      directReferenceSet(profile) {
        let refs;
        if (profile.ruleList != null) {
          const format = profile.format || exports.formatByType[profile.profileType];
          refs = RuleList[format]?.directReferenceSet?.(profile);
          if (refs) { return refs; }
        }
        refs = {};
        for (var name of [profile.matchProfileName, profile.defaultProfileName]) {
          refs[exports.nameAsKey(name)] = name;
        }
        return refs;
      },
      replaceRef(profile, fromName, toName) {
        let changed = false;
        if (profile.defaultProfileName === fromName) {
          profile.defaultProfileName = toName;
          changed = true;
        }
        if (profile.matchProfileName === fromName) {
          profile.matchProfileName = toName;
          changed = true;
        }
        return changed;
      },
      analyze(profile) {
        const format = profile.format != null ? profile.format : exports.formatByType[profile.profileType];
        const formatHandler = RuleList[format];
        if (!formatHandler) {
          throw new Error(`Unsupported rule list format ${format}!`);
        }
        let ruleList = profile.ruleList?.trim() || '';
        if (formatHandler.preprocess != null) {
          ruleList = formatHandler.preprocess(ruleList);
        }
        return formatHandler.parse(ruleList, profile.matchProfileName,
          profile.defaultProfileName);
      },
      match(profile, request) {
        let result;
        return result = exports.match(profile, request, 'SwitchProfile');
      },
      compile(profile) {
        return exports.compile(profile, 'SwitchProfile');
      },
      updateUrl(profile) { return profile.sourceUrl; },
      updateContentTypeHints() { return [
        '!text/html',
        '!application/xhtml+xml',
        'text/plain',
        '*'
      ]; },
      update(profile, data) {
        data = data.trim();
        const original = profile.format != null ? profile.format : exports.formatByType[profile.profileType];
        profile.profileType = 'RuleListProfile';
        let format = original;
        if (RuleList[format].detect?.(data) === false) {
          // Wrong data for the current format.
          format = null;
        }
        for (var formatName of Object.keys(RuleList || {})) {
          var result = RuleList[formatName].detect?.(data);
          if ((result === true) || ((result !== false) && (format == null))) {
            profile.format = (format = formatName);
          }
        }
        if (format == null) { format = original; }
        const formatHandler = RuleList[format];
        if (formatHandler.preprocess != null) {
          data = formatHandler.preprocess(data);
        }
        if (profile.ruleList === data) { return false; }
        profile.ruleList = data;
        return true;
      }
    },
    'SwitchyRuleListProfile': 'RuleListProfile',
    'AutoProxyRuleListProfile': 'RuleListProfile'
  }
});
