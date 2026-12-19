const U2 = require('uglify-js');
const IP = require('ip-address');
const Url = require('url');
const {shExp2RegExp} = require('./shexp_utils');
const {AttachedCache} = require('./utils');

const IPV4_OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_RE = new RegExp(`^${IPV4_OCTET}\\.${IPV4_OCTET}\\.${IPV4_OCTET}\\.${IPV4_OCTET}$`);
const LOOPBACK_IPV4_RE = new RegExp(`^127\\.${IPV4_OCTET}\\.${IPV4_OCTET}\\.${IPV4_OCTET}$`);
const PRIVATE_IPV4_RE = new RegExp(
  `^(?:10\\.${IPV4_OCTET}|172\\.(?:1[6-9]|2\\d|3[01])|192\\.168)\\.${IPV4_OCTET}\\.${IPV4_OCTET}$`
);
const LOOPBACK_V4_SUBNET = new IP.v4.Address('127.0.0.0/8');
const LOOPBACK_V6_SUBNET = new IP.v6.Address('::1/128');
const PRIVATE_V4_SUBNETS = [
  new IP.v4.Address('10.0.0.0/8'),
  new IP.v4.Address('172.16.0.0/12'),
  new IP.v4.Address('192.168.0.0/16')
];
const INVALID_DOMAIN_CHARS = /[\s:/?*@#\\|]/;

function hostEquals(value) {
  return new U2.AST_Binary({
    left: new U2.AST_SymbolRef({name: 'host'}),
    operator: '===',
    right: new U2.AST_String({value})
  });
}

function hostEndsWith(suffix) {
  return new U2.AST_Call({
    expression: new U2.AST_Dot({
      expression: new U2.AST_SymbolRef({name: 'host'}),
      property: 'endsWith'
    }),
    args: [new U2.AST_String({value: suffix})]
  });
}

function binaryOr(nodes) {
  return nodes.reduce((left, right) => new U2.AST_Binary({
    left,
    operator: '||',
    right
  }));
}

module.exports = (exports = {
  requestFromUrl(url) {
    if (typeof url === 'string') {
      const raw = url;
      try {
        url = Url.parse(url);
      } catch (error) {
        return {url: raw, host: '', scheme: 'http'};
      }
    }
    return {
      url: Url.format(url),
      host: url.hostname || '',
      scheme: (url.protocol || 'http:').replace(':', '')
    };
  },

  normalizeDomain(pattern, stripWildcard = false) {
    let domain = String(pattern || '').trim().toLowerCase();
    if (stripWildcard) {
      domain = domain.replace(/^(?:\*+\.|\.)+/, '');
    }
    return domain;
  },

  isValidDomain(pattern, stripWildcard = false) {
    const domain = exports.normalizeDomain(pattern, stripWildcard);
    if (!domain) { return false; }
    if (INVALID_DOMAIN_CHARS.test(domain)) { return false; }
    if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) { return false; }
    return true;
  },

  tag(condition) { return exports._condCache.tag(condition); },
  analyze(condition) { return exports._condCache.get(condition, () => ({
    analyzed: exports._handler(condition.conditionType).analyze.call(
      exports, condition)
  })); },
  match(condition, request) {
    const cache = exports.analyze(condition);
    return exports._handler(condition.conditionType).match.call(exports, condition,
      request, cache);
  },
  compile(condition) {
    const cache = exports.analyze(condition);
    if (cache.compiled) { return cache.compiled; }
    const handler = exports._handler(condition.conditionType);
    return cache.compiled = handler.compile.call(exports, condition, cache);
  },
  str(condition, {abbr} = {abbr: -1}) {
    const handler = exports._handler(condition.conditionType);
    const {str} = handler;
    const typeStr =
      typeof abbr === 'number' ?
        handler.abbrs[(handler.abbrs.length + abbr) % handler.abbrs.length]
      :
        condition.conditionType;
    let result = typeStr + ':';
    const part = str ? str.call(exports, condition) : condition.pattern;
    if (part) { result += ' ' + part; }
    return result;
  },

  colonCharCode: ':'.charCodeAt(0),
  fromStr(str) {
    let conditionType;
    str = str.trim();
    if (!str) { return null; }
    if (str === '*') {
      return {conditionType: 'TrueCondition'};
    }
    let i = str.indexOf(' ');
    if (i < 0) { i = str.length; }
    if (str.charCodeAt(i - 1) === exports.colonCharCode) {
      conditionType = str.substr(0, i - 1);
      str = str.substr(i + 1).trim();
    } else {
      conditionType = '';
    }

    if (conditionType === '') {
      if (str.startsWith('*.') || str.startsWith('.')) {
        const domain = exports.normalizeDomain(str, true);
        if (!exports.isValidDomain(domain)) { return null; }
        return {conditionType: 'DomainSuffixCondition', pattern: domain};
      }
      if (!exports.isValidDomain(str)) { return null; }
      return {conditionType: 'DomainCondition', pattern: exports.normalizeDomain(str)};
    }

    conditionType = exports.typeFromAbbr(conditionType);
    if (!conditionType) { return null; }
    const condition = {conditionType};
    const {fromStr} = exports._handler(condition.conditionType);
    if (fromStr) {
      return fromStr.call(exports, str, condition);
    } else {
      condition.pattern = str;
      return condition;
    }
  },

  _abbrs: null,
  typeFromAbbr(abbr) {
    if (!exports._abbrs) {
      exports._abbrs = {};
      for (var type of Object.keys(exports._conditionTypes || {})) {
        var {abbrs} = exports._conditionTypes[type];
        exports._abbrs[type.toUpperCase()] = type;
        for (var ab of Array.from(abbrs)) {
          exports._abbrs[ab.toUpperCase()] = type;
        }
      }
    }

    return exports._abbrs[abbr.toUpperCase()];
  },

  safeRegex(expr) {
    try {
      return new RegExp(expr);
    } catch (_) {
      return /(?!)/;
    }
  },

  regTest(expr, regexp) {
    if (typeof expr === 'string') {
      expr = new U2.AST_SymbolRef({name: expr});
    }
    return new U2.AST_Call({
      args: [expr],
      expression: new U2.AST_Dot({
        property: 'test',
        expression: new U2.AST_RegExp({value: regexp})
      })
    });
  },

  parseIp(ip) {
    if (!ip || typeof ip !== 'string') { return null; }
    ip = ip.trim();
    if (!ip) { return null; }
    if (ip.charCodeAt(0) === '['.charCodeAt(0)) {
      if (ip.charCodeAt(ip.length - 1) !== ']'.charCodeAt(0)) { return null; }
      ip = ip.substr(1, ip.length - 2);
    }
    let addr = new IP.v4.Address(ip);
    if (!addr.isValid()) {
      addr = new IP.v6.Address(ip);
      if (!addr.isValid()) {
        return null;
      }
    }
    return addr;
  },
  normalizeIp(addr) {
    return (addr.correctForm != null ? addr.correctForm : addr.canonicalForm).call(addr);
  },
  ipv6Max: new IP.v6.Address('::/0').endAddress().canonicalForm(),

  localHosts: ['127.0.0.1', '[::1]', 'localhost'],

  _condCache: new AttachedCache(function(condition) {
    const {tag} = exports._handler(condition.conditionType);
    const result =
      tag ? tag.apply(exports, arguments) : exports.str(condition);

    return condition.conditionType + '$' + result;
  }),

  _handler(conditionType) {
    if (typeof conditionType !== 'string') {
      ({conditionType} = conditionType);
    }
    const handler = exports._conditionTypes[conditionType];

    if (handler == null) {
      throw new Error(`Unknown condition type: ${conditionType}`);
    }
    return handler;
  },

  _conditionTypes: {
    'TrueCondition': {
      abbrs: ['True'],
      analyze() { return null; },
      match() { return true; },
      compile() { return new U2.AST_True(); },
      str() { return ''; },
      fromStr(str, condition) { return condition; }
    },

    'DomainCondition': {
      abbrs: ['D', 'Domain'],
      analyze(condition) {
        return this.normalizeDomain(condition.pattern);
      },
      match(condition, request, cache) {
        if (!cache.analyzed || !request.host) { return false; }
        return request.host.toLowerCase() === cache.analyzed;
      },
      compile(condition, cache) {
        if (!cache.analyzed) { return new U2.AST_False(); }
        return hostEquals(cache.analyzed);
      },
      str(condition) {
        return this.normalizeDomain(condition.pattern);
      },
      fromStr(str, condition) {
        const domain = this.normalizeDomain(str);
        if (!this.isValidDomain(domain)) { return null; }
        condition.pattern = domain;
        return condition;
      }
    },

    'DomainSuffixCondition': {
      abbrs: ['DS', 'DomainSuffix', 'Suffix'],
      analyze(condition) {
        const domain = this.normalizeDomain(condition.pattern, true);
        return {domain, suffix: domain ? '.' + domain : ''};
      },
      match(condition, request, cache) {
        const {domain, suffix} = cache.analyzed;
        if (!domain || !request.host) { return false; }
        const host = request.host.toLowerCase();
        return host === domain || host.endsWith(suffix);
      },
      compile(condition, cache) {
        const {domain, suffix} = cache.analyzed;
        if (!domain) { return new U2.AST_False(); }
        return binaryOr([hostEquals(domain), hostEndsWith(suffix)]);
      },
      str(condition) {
        return this.normalizeDomain(condition.pattern, true);
      },
      fromStr(str, condition) {
        const domain = this.normalizeDomain(str, true);
        if (!this.isValidDomain(domain)) { return null; }
        condition.pattern = domain;
        return condition;
      }
    },

    'LocalCondition': {
      abbrs: ['Localhost', 'Local'],
      analyze() { return null; },
      match(condition, request) {
        const host = (request.host || '').toLowerCase();
        if (!host) { return false; }
        if (host === 'localhost' || host.endsWith('.localhost')) { return true; }
        const addr = this.parseIp(host);
        if (!addr) { return false; }
        return addr.v4 ? addr.isInSubnet(LOOPBACK_V4_SUBNET) : addr.isInSubnet(LOOPBACK_V6_SUBNET);
      },
      compile() {
        const ipv6Loopback = new U2.AST_Binary({
          left: new U2.AST_Binary({
            left: new U2.AST_Call({
              expression: new U2.AST_Dot({
                expression: new U2.AST_SymbolRef({name: 'host'}),
                property: 'indexOf'
              }),
              args: [new U2.AST_String({value: ':'})]
            }),
            operator: '>=',
            right: new U2.AST_Number({value: 0})
          }),
          operator: '&&',
          right: new U2.AST_Binary({
            left: new U2.AST_Binary({
              left: new U2.AST_UnaryPrefix({
                operator: 'typeof',
                expression: new U2.AST_SymbolRef({name: 'isInNetEx'})
              }),
              operator: '===',
              right: new U2.AST_String({value: 'function'})
            }),
            operator: '&&',
            right: new U2.AST_Call({
              expression: new U2.AST_SymbolRef({name: 'isInNetEx'}),
              args: [
                new U2.AST_SymbolRef({name: 'host'}),
                new U2.AST_String({value: '::1/128'})
              ]
            })
          })
        });
        return binaryOr([
          hostEquals('localhost'),
          hostEndsWith('.localhost'),
          hostEquals('::1'),
          this.regTest('host', LOOPBACK_IPV4_RE),
          ipv6Loopback
        ]);
      },
      str() { return ''; },
      fromStr(str, condition) { return condition; }
    },

    'PrivateNetworkCondition': {
      abbrs: ['Lan', 'PrivateNetwork', 'Private'],
      analyze() { return null; },
      match(condition, request) {
        const addr = this.parseIp(request.host);
        if (!addr || !addr.v4) { return false; }
        return PRIVATE_V4_SUBNETS.some(subnet => addr.isInSubnet(subnet));
      },
      compile() {
        return this.regTest('host', PRIVATE_IPV4_RE);
      },
      str() { return ''; },
      fromStr(str, condition) { return condition; }
    },

    'IpCondition': {
      abbrs: ['Cidr', 'Ip'],
      analyze(condition) {
        const cache = {
          addr: null,
          normalized: null
        };
        let {ip} = condition;
        if (ip.charCodeAt(0) === '['.charCodeAt(0)) {
          ip = ip.substr(1, ip.length - 2);
        }
        const addr = condition.prefixLength != null ? ip + '/' + condition.prefixLength : ip;
        cache.addr = this.parseIp(addr);
        if (cache.addr == null) {
          throw new Error(`Invalid IP address ${addr}`);
        }
        cache.normalized = this.normalizeIp(cache.addr);
        const mask = cache.addr.v4 ?
          new IP.v4.Address('255.255.255.255/' + cache.addr.subnetMask)
        :
          new IP.v6.Address(this.ipv6Max + '/' + cache.addr.subnetMask);
        cache.mask = this.normalizeIp(mask.startAddress());
        return cache;
      },
      match(condition, request, cache) {
        const addr = this.parseIp(request.host);
        if (addr == null) { return false; }
        cache = cache.analyzed;
        if (addr.v4 !== cache.addr.v4) { return false; }
        return addr.isInSubnet(cache.addr);
      },
      compile(condition, cache) {
        cache = cache.analyzed;
        // Ensure host is an IP literal before calling isInNet to avoid DNS lookups.
        const hostLooksLikeIp =
          cache.addr.v4 ?
            this.regTest('host', IPV4_RE)
          :
            new U2.AST_Binary({
              left: new U2.AST_Call({
                expression: new U2.AST_Dot({
                  expression: new U2.AST_SymbolRef({name: 'host'}),
                  property: 'indexOf'
                }),
                args: [new U2.AST_String({value: ':'})]
              }),
              operator: '>=',
              right: new U2.AST_Number({value: 0})
            });
        if (cache.addr.subnetMask === 0) {
          return hostLooksLikeIp;
        }
        let hostIsInNet = new U2.AST_Call({
          expression: new U2.AST_SymbolRef({name: 'isInNet'}),
          args: [
            new U2.AST_SymbolRef({name: 'host'}),
            new U2.AST_String({value: cache.normalized}),
            new U2.AST_String({value: cache.mask})
          ]
        });
        if (!cache.addr.v4) {
          const hostIsInNetEx = new U2.AST_Call({
            expression: new U2.AST_SymbolRef({name: 'isInNetEx'}),
            args: [
              new U2.AST_SymbolRef({name: 'host'}),
              new U2.AST_String({value: cache.normalized + cache.addr.subnet})
            ]
          });
          hostIsInNet = new U2.AST_Conditional({
            condition: new U2.AST_Binary({
              left: new U2.AST_UnaryPrefix({
                operator: 'typeof',
                expression: new U2.AST_SymbolRef({name: 'isInNetEx'})
              }),
              operator: '===',
              right: new U2.AST_String({value: 'function'})
            }),
            consequent: hostIsInNetEx,
            alternative: hostIsInNet
          });
        }
        return new U2.AST_Binary({
          left: hostLooksLikeIp,
          operator: '&&',
          right: hostIsInNet
        });
      },
      str(condition) {
        return condition.prefixLength == null ? condition.ip : condition.ip + '/' + condition.prefixLength;
      },
      fromStr(str, condition) {
        const addr = this.parseIp(str);
        if (addr == null) { return null; }
        condition.ip = addr.addressMinusSuffix;
        condition.prefixLength = addr.subnetMask;
        return condition;
      }
    },

    'BypassCondition': {
      abbrs: ['B', 'Bypass'],
      analyze(condition) {
        // See https://developer.chrome.com/extensions/proxy#bypass_list
        let matchPort, serverRegex;
        const cache = {
          host: null,
          ip: null,
          scheme: null,
          url: null,
          normalizedPattern: ''
        };
        let server = condition.pattern;
        if (server === '<local>') {
          cache.host = server;
          return cache;
        }
        let parts = server.split('://');
        if (parts.length > 1) {
          cache.scheme = parts[0];
          cache.normalizedPattern = cache.scheme + '://';
          server = parts[1];
        }

        parts = server.split('/');
        if (parts.length > 1) {
          const addr = this.parseIp(parts[0]);
          const prefixLen = parseInt(parts[1]);
          if (addr && !isNaN(prefixLen)) {
            cache.ip = {
              conditionType: 'IpCondition',
              ip: this.normalizeIp(addr),
              prefixLength: prefixLen
            };
            cache.normalizedPattern += cache.ip.ip + '/' + cache.ip.prefixLength;
            return cache;
          }
        }
        let serverIp = this.parseIp(server);
        if (serverIp == null) {
          const pos = server.lastIndexOf(':');
          if (pos >= 0) {
            matchPort = server.substring(pos + 1);
            server = server.substring(0, pos);
          }
          serverIp = this.parseIp(server);
        }
        if (serverIp != null) {
          server = this.normalizeIp(serverIp);
          if (serverIp.v4) {
            cache.normalizedPattern += server;
          } else {
            cache.normalizedPattern += '[' + server + ']';
          }
        } else {
          if (server.charCodeAt(0) === '.'.charCodeAt(0)) {
            server = '*' + server;
          }
          cache.normalizedPattern += server;
        }

        if (matchPort) {
          cache.port = matchPort;
          cache.normalizedPattern += ':' + cache.port;
          if ((serverIp != null) && !serverIp.v4) {
            server = '[' + server + ']';
          }
          serverRegex = shExp2RegExp(server);
          serverRegex = serverRegex.substring(1, serverRegex.length - 1);
          const scheme = cache.scheme != null ? cache.scheme : '[^:]+';
          cache.url = this.safeRegex('^' + scheme + ':\\/\\/' + serverRegex +
            ':' + matchPort + '\\/');
        } else if (server !== '*') {
          serverRegex = shExp2RegExp(server, {trimAsterisk: true});
          cache.host = this.safeRegex(serverRegex);
        }
        return cache;
      },
      match(condition, request, cache) {
        cache = cache.analyzed;
        if ((cache.scheme != null) && (cache.scheme !== request.scheme)) { return false; }
        if ((cache.ip != null) && !this.match(cache.ip, request)) { return false; }
        if (cache.host != null) {
          if (cache.host === '<local>') {
            return (
              (request.host === '127.0.0.1') ||
              (request.host === '::1') ||
              (request.host.indexOf('.') < 0)
            );
          } else {
            if (!cache.host.test(request.host)) { return false; }
          }
        }
        if ((cache.url != null) && !cache.url.test(request.url)) { return false; }
        return true;
      },
      str(condition) {
        const {analyze} = this._handler(condition);
        const cache = analyze.call(exports, condition);
        if (cache.normalizedPattern) {
          return cache.normalizedPattern;
        } else {
          return condition.pattern;
        }
      },
      compile(condition, cache) {
        cache = cache.analyzed;
        if (cache.url != null) {
          return this.regTest('url', cache.url);
        }
        const conditions = [];
        if (cache.host === '<local>') {
          return binaryOr([
            hostEquals('127.0.0.1'),
            hostEquals('::1'),
            new U2.AST_Binary({
              left: new U2.AST_Call({
                expression: new U2.AST_Dot({
                  expression: new U2.AST_SymbolRef({name: 'host'}),
                  property: 'indexOf'
                }),
                args: [new U2.AST_String({value: '.'})]
              }),
              operator: '<',
              right: new U2.AST_Number({value: 0})
            })
          ]);
        }
        if (cache.scheme != null) {
          conditions.push(new U2.AST_Binary({
            left: new U2.AST_SymbolRef({name: 'scheme'}),
            operator: '===',
            right: new U2.AST_String({value: cache.scheme})
          }));
        }
        if (cache.host != null) {
          conditions.push(this.regTest('host', cache.host));
        } else if (cache.ip != null) {
          conditions.push(this.compile(cache.ip));
        }
        switch (conditions.length) {
          case 0: return new U2.AST_True();
          case 1: return conditions[0];
          case 2: return new U2.AST_Binary({
            left: conditions[0],
            operator: '&&',
            right: conditions[1]
          });
        }
      }
    }
  }
});
