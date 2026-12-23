const chai = require('chai');
const should = chai.should();

describe('Profiles', function() {
  const Profiles = require('../src/profiles');
  const Conditions = require('../src/conditions');
  const U2 = require('uglify-js');
  const ruleListResult = (profileName, source) => ({
    profileName,
    source
  });
  const testProfile = function(profile, request, expected, expectedCompiled) {
    let msg;
    const o_request = request;
    if (typeof request === 'string') {
      request = Conditions.requestFromUrl(request);
    }
    if (expectedCompiled == null) { expectedCompiled = expected[0] != null ? expected[0] : Profiles.nameAsKey(expected.profileName); }

    const compiled = Profiles.compile(profile);
    let compileResult = eval('(' + compiled.print_to_string() + ')');
    if (typeof compileResult === 'function') {
      compileResult = compileResult(request.url, request.host, request.scheme);
    }

    if (expected != null) {
      const matchResult = Profiles.match(profile, request);
      try {
        if (expected.source != null) {
          chai.assert.equal(matchResult.profileName, expected.profileName);
          chai.assert.equal(matchResult.source, expected.source);
        } else {
          chai.assert.deepEqual(matchResult, expected);
        }
      } catch (_) {
        const printResult = JSON.stringify(matchResult);
        msg = (`expect profile to return ${JSON.stringify(expected)} ` +
                `instead of ${printResult} for request ${o_request}`);
        chai.assert(false, msg);
      }
    }

    if (compileResult !== expectedCompiled) {
      msg = (`expect COMPILED profile to return ${expectedCompiled} ` +
              `instead of ${compileResult} for request ${o_request}`);
      chai.assert(false, msg);
    }

    return expected;
  };

  describe('#pacResult', function() {
    it('should return DIRECT for no proxy', () => Profiles.pacResult().should.equal("DIRECT"));
    it('should return a valid PAC result for a proxy', function() {
      const proxy = {scheme: "http", host: "127.0.0.1", port: 8888};
      return Profiles.pacResult(proxy).should.equal("PROXY 127.0.0.1:8888");
    });
    return it('should return special compatible result for SOCKS5', function() {
      const proxy = {scheme: "socks5", host: "127.0.0.1", port: 8888};
      const compatibleResult = "SOCKS5 127.0.0.1:8888; SOCKS 127.0.0.1:8888";
      return Profiles.pacResult(proxy).should.equal(compatibleResult);
    });
  });
  describe('#byName', function() {
    it('should get profiles from builtin profiles', function() {
      const profile = Profiles.byName('direct');
      profile.should.be.an('object');
      return profile.profileType.should.equal('DirectProfile');
    });
    return it('should get profiles from given options', function() {
      let profile = {};
      profile = Profiles.byName('profile', {"+profile": profile});
      return profile.should.equal(profile);
    });
  });
  describe('#allReferenceSet', function() {
    const profile = Profiles.create('test', 'VirtualProfile');
    profile.defaultProfileName = 'bogus';
    it('should reject a switch rule that refers to its own profile', function() {
      const auto = Profiles.create('auto', 'SwitchProfile');
      auto.rules.push({profileName: 'auto', condition: {conditionType: 'TrueCondition'}});
      const options = {'+auto': auto};
      const generate = () => require('../src/pac_generator').script(options, 'auto');
      generate.should.throw(Profiles.ProfileCycleError, /auto/);
      Profiles.referencedBySet(auto, options).should.eql({'+auto': 'auto'});
      Profiles.validResultProfilesFor(auto, options).map(p => p.name).should.eql(['direct']);
    });
    it('should reject indirect cycles introduced by a subscribed rule list', function() {
      const auto = Profiles.create('auto', 'SwitchProfile');
      auto.defaultProfileName = 'list';
      const list = Profiles.create('list', 'RuleListProfile');
      const options = {'+auto': auto, '+list': list};
      const candidate = {...list, ruleList: '[YellowDogxy Conditions]\n  @with result  \nexample.com +auto\n* +direct'};
      const check = () => Profiles.allReferenceSet(candidate, options, {profileNotFound: 'ignore'});
      check.should.throw(Profiles.ProfileCycleError, /list/);
      options['+list'] = candidate;
      (() => Profiles.assertNoCycles(options)).should.throw(Profiles.ProfileCycleError, /auto/);
      Profiles.validResultProfilesFor(auto, options).map(p => p.name).should.eql(['direct']);
    });
    it('should allow shared descendants and ignore missing profiles during cycle checks', function() {
      const auto = Profiles.create('auto', 'SwitchProfile');
      auto.defaultProfileName = 'left';
      auto.rules.push({profileName: 'right', condition: {conditionType: 'TrueCondition'}});
      const left = Profiles.create('left', 'VirtualProfile');
      const right = Profiles.create('right', 'VirtualProfile');
      left.defaultProfileName = right.defaultProfileName = 'shared';
      const shared = Profiles.create('shared', 'VirtualProfile');
      shared.defaultProfileName = 'missing';
      const options = {'+auto': auto, '+left': left, '+right': right, '+shared': shared};
      Profiles.assertNoCycles(options);
      Profiles.allReferenceSet(auto, options, {profileNotFound: 'ignore'}).should.eql({
        '+auto': 'auto', '+left': 'left', '+right': 'right', '+shared': 'shared', '+direct': 'direct'
      });
      Profiles.referencedBySet(shared, options).should.eql({
        '+left': 'left', '+right': 'right', '+auto': 'auto'
      });
    });
    it('should throw if referenced profile does not exist', function() {
      const getAllReferenceSet = () => Profiles.allReferenceSet(profile, {});
      return getAllReferenceSet.should.throw(Error);
    });
    return it('should process a dumb profile for each missing profile if requested', function() {
      profile.defaultProfileName = 'bogus';
      const refs = Profiles.allReferenceSet(profile, {}, {profileNotFound: 'dumb'});
      return refs['+bogus'].should.equal('bogus');
    });
  });

  describe('SystemProfile', function() {
    it('should be builtin with the name "system"', function() {
      const profile = Profiles.byName('system');
      profile.should.be.an('object');
      return profile.profileType.should.equal('SystemProfile');
    });
    it('should not match request to profiles', function() {
      const profile = Profiles.byName('system');
      return should.not.exist(Profiles.match(profile, {}));
    });
    return it('should throw when trying to compile', function() {
      const profile = Profiles.byName('system');
      return should.throw(() => Profiles.compile(profile));
    });
  });
  describe('DirectProfile', function() {
    it('should be builtin with the name "direct"', function() {
      const profile = Profiles.byName('direct');
      profile.should.be.an('object');
      return profile.profileType.should.equal('DirectProfile');
    });
    return it('should return "DIRECT" when compiled', function() {
      const profile = Profiles.byName('direct');
      return testProfile(profile, {}, null, 'DIRECT');
    });
  });
  describe('FixedProfile', function() {
    it('bypasses local, private, link-local and fake IP addresses by default', function() {
      const proxy = Profiles.create('proxy', 'FixedProfile');
      proxy.fallbackProxy = {scheme: 'http', host: 'proxy.example.com', port: 8080};
      const route = host => Profiles.match(proxy, {scheme: 'http', host})[0];
      for (const host of [
        '127.0.0.1', '::1', 'localhost', '192.168.1.1', '172.16.0.1', '172.31.255.255', '10.1.2.3',
        '169.254.0.1', '198.18.0.0', '198.19.255.255', 'fc00::1', 'fdff::1', 'fe80::1', 'febf::1'
      ]) {
        route(host).should.equal('DIRECT', host);
      }
      for (const host of [
        'example.org', '192.168.example.org', '172.15.255.255', '172.32.0.0', '169.255.0.1',
        '198.17.255.255', '198.20.0.0', 'fbff::1', 'fe00::1', 'fec0::1', '2001:db8::1'
      ]) {
        route(host).should.equal('PROXY proxy.example.com:8080', host);
      }
    });

    it('keeps bypass entries independent and respects empty or custom lists', function() {
      const first = Profiles.create('first', 'FixedProfile');
      const second = Profiles.create('second', 'FixedProfile');
      first.bypassList[0].pattern = 'changed';
      second.bypassList[0].pattern.should.equal('127.0.0.1');
      for (const patterns of [[], ['custom.test']]) {
        const bypassList = patterns.map(pattern => ({conditionType: 'BypassCondition', pattern}));
        const proxy = Profiles.create({profileType: 'FixedProfile', bypassList});
        proxy.bypassList.map(entry => entry.pattern).should.eql(patterns);
      }
    });

    const profile = {
      profileType: 'FixedProfile',
      bypassList: [{
        conditionType: 'BypassCondition',
        pattern: '<local>'
      }],
      proxyForHttp: {
        scheme: 'socks4',
        host: '127.0.0.1',
        port: 1234
      },
      proxyForHttps: {
        scheme: 'http',
        host: '127.0.0.1',
        port: 2345
      },
      fallbackProxy: {
        scheme: 'socks4',
        host: '127.0.0.1',
        port: 3456
      },
      auth: {
        proxyForHttps: {
          username: 'test',
          password: 'cheesecake'
        }
      }
    };
    it('should use protocol-specific proxies if suitable', () => testProfile(profile, 'https://www.example.com/', ['PROXY 127.0.0.1:2345',
      'https', profile.proxyForHttps, profile.auth.proxyForHttps]));
    it('should use fallback proxies for other protocols', () => testProfile(profile, 'ftp://www.example.com/',
      ['SOCKS 127.0.0.1:3456', '', profile.fallbackProxy, undefined]));
    it('should not return authentication if not provided for protocol', () => testProfile(profile, 'http://www.example.com/',
      ['SOCKS 127.0.0.1:1234', 'http', profile.proxyForHttp, undefined]));
    return it('should not use any proxy for requests matching the bypassList', () => testProfile(profile, 'ftp://localhost/',
      ['DIRECT', profile.bypassList[0], {scheme: 'direct'}, undefined]));
});
  describe('PacProfile', function() {
    const profile = Profiles.create('test', 'PacProfile');
    profile.pacScript = `\
function FindProxyForURL(url, host) {
  return "PROXY " + host + ":8080";
}\
`;
    it('should return the result of the pac script', () => testProfile(profile, 'ftp://www.example.com:9999/abc', null,
      'PROXY www.example.com:8080'));
    it('should not fail for PAC with trailing comments', function() {
      let p = Profiles.create('test', 'PacProfile');
      p.pacScript = profile.pacScript + `\
// This is a trailing line comment.\
`;
      testProfile(p, 'ftp://www.example.com:9999/abc', null,
        'PROXY www.example.com:8080');
      p = Profiles.create('test', 'PacProfile');
      p.pacScript = profile.pacScript + `\
/* This is a multiline comment which is not properly closed.\
`;
      return testProfile(p, 'ftp://www.example.com:9999/abc', null,
        'PROXY www.example.com:8080');
    });
    it('should return includable for non-file pacUrl', () => Profiles.isIncludable(profile).should.be.true);
    return it('should return not includable for file: pacUrl', function() {
      const p = Profiles.create('test', 'PacProfile');
      p.pacUrl = 'file:///proxy.pac';
      return Profiles.isIncludable(p).should.be.false;
    });
  });
  describe('SwitchProfile', function() {
    const profile = Profiles.create('test', 'SwitchProfile');
    profile.rules = [
      {
        condition: {
          conditionType: 'DomainCondition',
          pattern: 'company.abc.example.com'
        },
        profileName: 'company'
      },
      {
        condition: {
          conditionType: 'DomainSuffixCondition',
          pattern: 'example.com'
        },
        profileName: 'example'
      },
      {
        condition: {
          conditionType: 'DomainSuffixCondition',
          pattern: 'abc.example.com'
        },
        profileName: 'abc'
      }
    ];
    profile.defaultProfileName = 'default';
    it('should initialize enabled local and privateNetwork built-in rules defaulting to direct', function() {
      profile.builtinRules.should.eql({
        local: {enabled: true, profileName: 'direct'},
        privateNetwork: {enabled: true, profileName: 'direct'}
      });
      testProfile(profile, 'http://localhost:3000/', {
        condition: {conditionType: 'LocalCondition'},
        profileName: 'direct',
        builtin: 'local'
      }, 'DIRECT');
      return testProfile(profile, 'http://192.168.1.1/', {
        condition: {conditionType: 'PrivateNetworkCondition'},
        profileName: 'direct',
        builtin: 'privateNetwork'
      }, 'DIRECT');
    });
    it('should match requests based on rules', () => testProfile(profile, 'http://company.abc.example.com:998/abc',
      profile.rules[0]));
    it('should respect the order of rules', function() {
      testProfile(profile, 'http://abc.example.com:9999/abc',
        profile.rules[1]);
      return testProfile(profile, 'http://www.example.com:9999/abc',
        profile.rules[1]);
    });
    it('should return defaultProfileName when no rules match', () => testProfile(profile, 'http://www.example.org:9999/abc',
      ['+default', null]));
    it('should calculate directly referenced profiles including enabled builtin rules', function() {
      const set = Profiles.directReferenceSet(profile);
      return set.should.eql({
        '+company': 'company',
        '+example': 'example',
        '+abc': 'abc',
        '+default': 'default',
        '+direct': 'direct'
      });
    });
    it('should update builtin rule targets on replaceRef and ignore disabled builtin targets in references', function() {
      const custom = Profiles.create('custom', 'SwitchProfile');
      custom.defaultProfileName = 'default';
      custom.builtinRules = {
        local: {enabled: true, profileName: 'office'},
        privateNetwork: {enabled: false, profileName: 'unused'}
      };
      Profiles.directReferenceSet(custom).should.eql({
        '+default': 'default',
        '+office': 'office'
      });
      Profiles.replaceRef(custom, 'office', 'corp').should.be.true;
      Profiles.dropCache(custom);
      custom.builtinRules.local.profileName.should.equal('corp');
      return Profiles.directReferenceSet(custom).should.eql({
        '+default': 'default',
        '+corp': 'corp'
      });
    });
    it('should clear the reference cache on profile revision change', function() {
      profile.revision = 'a';
      Profiles.directReferenceSet(profile);
      profile.defaultProfileName = 'abc';
      profile.revision = 'b';
      const newSet = Profiles.directReferenceSet(profile);
      return newSet.should.eql({
        '+company': 'company',
        '+example': 'example',
        '+abc': 'abc',
        '+direct': 'direct'
      });
    });
    return it('should clear the reference cache if explicitly requested', function() {
      profile.revision = 'a';
      Profiles.directReferenceSet(profile);
      profile.defaultProfileName = 'abc';
      Profiles.dropCache(profile);
      const newSet = Profiles.directReferenceSet(profile);
      return newSet.should.eql({
        '+company': 'company',
        '+example': 'example',
        '+abc': 'abc',
        '+direct': 'direct'
      });
    });
  });
  describe('VirtualProfile', function() {
    const profile = Profiles.create('test', 'VirtualProfile');
    profile.defaultProfileName = 'default';
    it('should not receive switch built-in rules', () => should.not.exist(profile.builtinRules));
    return it('should always return defaultProfileName', () => testProfile(profile, 'http://www.example.com/abc',
      ['+default', null]));
  });
  return describe('RulelistProfile', function() {
    let profile = Profiles.create('test', 'AutoProxyRuleListProfile');
    profile.defaultProfileName = 'default';
    profile.matchProfileName = 'example';
    profile.ruleList = '||example.com';
    profile.revision = 'a';
    it('should calulate directly referenced profiles correctly', function() {
      const set = Profiles.directReferenceSet(profile);
      return set.should.eql({
        '+example': 'example',
        '+default': 'default'
      });
    });
    it('should calulate referenced profiles for rule list with results', function() {
      const set = Profiles.directReferenceSet({
        profileType: 'RuleListProfile',
        format: 'Switchy',
        matchProfileName: 'ignored',
        defaultProfileName: 'alsoIgnored',
        ruleList: `\
[YellowDogxy Conditions]
@with result
!*.example.org
*.example.com +ABC
* +DEF\
`
      });
      return set.should.eql({
        '+ABC': 'ABC',
        '+DEF': 'DEF'
      });
    });
    it('should match requests based on the rule list', function() {
      testProfile(profile, 'http://www.example.com/',
        ruleListResult('example', '||example.com'));
      return testProfile(profile, 'http://www.example.org/', ['+default', null]);
    });
    it('should update rule list on update', function() {
      Profiles.update(profile, '||example.org');
      profile.revision = 'b';
      testProfile(profile, 'http://www.example.com/', ['+default', null]);
      return testProfile(profile, 'http://www.example.org/',
        ruleListResult('example', '||example.org'));
    });
    it('should not fail when ruleList is not provided', function() {
      const p = {
        profileType: 'RuleListProfile',
        format: 'Switchy',
        matchProfileName: 'match',
        defaultProfileName: 'default'
      };
      Profiles.directReferenceSet(p).should.be.an('object');
      return testProfile(p, 'http://localhost/example.com', ['+default', null]);
    });
    return it('should switch to AutoProxy format on update if detected', function() {
      profile = Profiles.create('test2', 'RuleListProfile');
      profile.format = 'Switchy';
      profile.defaultProfileName = 'default';
      profile.matchProfileName = 'example';

      profile.format.should.equal('Switchy');
      Profiles.update(profile, '[AutoProxy]\n||example.org');
      profile.format.should.equal('AutoProxy');

      testProfile(profile, 'http://www.example.com/',
        ['+default', null]);
      return testProfile(profile, 'http://www.example.org/',
        ruleListResult('example', '||example.org'));
    });
  });
});
