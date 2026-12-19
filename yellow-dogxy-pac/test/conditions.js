const chai = require('chai');
const should = chai.should();

describe('Conditions', function() {
  const Conditions = require('../src/conditions');
  const U2 = require('uglify-js');
  const testCond = function(condition, request, should_match) {
    const o_request = request;
    should_match = !!should_match;
    if (typeof request === 'string') {
      request = Conditions.requestFromUrl(request);
    }

    const matchResult = Conditions.match(condition, request);
    const condExpr = Conditions.compile(condition);
    let testFunc = new U2.AST_Function({
      argnames: [
        new U2.AST_SymbolFunarg({name: 'url'}),
        new U2.AST_SymbolFunarg({name: 'host'}),
        new U2.AST_SymbolFunarg({name: 'scheme'})
      ],
      body: [
        new U2.AST_Return({value: condExpr})
      ]
    });
    testFunc = eval('(' + testFunc.print_to_string() + ')');
    const compileResult = testFunc(request.url, request.host, request.scheme);

    const friendlyError = function(compiled) {
      const printCond = JSON.stringify(condition);
      const printCompiled = compiled ? 'COMPILED ' : '';
      const printMatch = should_match ? 'to match' : 'not to match';
      const msg = (`expect ${printCompiled}condition ${printCond} ` +
             `${printMatch} request ${o_request}`);
      return chai.assert(false, msg);
    };

    if (matchResult !== should_match) {
      friendlyError();
    }

    if (compileResult !== should_match) {
      friendlyError('compiled');
    }

    return matchResult;
  };

  describe('TrueCondition', () => it('should always return true', () => testCond({conditionType: 'TrueCondition'}, {}, 'match')));

  describe('DomainCondition', function() {
    const cond = {conditionType: 'DomainCondition', pattern: 'example.com'};
    it('should match the exact host only', function() {
      testCond(cond, 'https://example.com/path', 'match');
      testCond(cond, 'https://EXAMPLE.COM/', 'match');
      testCond(cond, 'https://www.example.com/', !'match');
      testCond(cond, 'https://notexample.com/', !'match');
      return testCond(cond, 'https://example.net/example.com', !'match');
    });
    it('should validate domain patterns', function() {
      Conditions.isValidDomain('example.com').should.be.true;
      Conditions.isValidDomain('localhost').should.be.true;
      Conditions.isValidDomain('*.example.com').should.be.false;
      Conditions.isValidDomain('https://example.com').should.be.false;
      Conditions.isValidDomain('example.com/path').should.be.false;
      Conditions.isValidDomain('a..b.com').should.be.false;
      return Conditions.isValidDomain('  ').should.be.false;
    });
  });

  describe('DomainSuffixCondition', function() {
    const cond = {conditionType: 'DomainSuffixCondition', pattern: 'example.com'};
    it('should match the root domain and all subdomains', function() {
      testCond(cond, 'https://example.com/', 'match');
      testCond(cond, 'https://www.example.com/', 'match');
      testCond(cond, 'https://a.b.example.com/test', 'match');
      testCond(cond, 'https://notexample.com/', !'match');
      return testCond(cond, 'https://example.com.evil.org/', !'match');
    });
    it('should normalize leading wildcards or dots', function() {
      const wildcardCond = {conditionType: 'DomainSuffixCondition', pattern: '*.openai.com'};
      testCond(wildcardCond, 'https://openai.com/', 'match');
      testCond(wildcardCond, 'https://api.openai.com/', 'match');
      testCond(wildcardCond, 'https://notopenai.com/', !'match');
      Conditions.normalizeDomain('*.openai.com', true).should.equal('openai.com');
      Conditions.normalizeDomain('.openai.com', true).should.equal('openai.com');
      Conditions.isValidDomain('*.openai.com', true).should.be.true;
      return Conditions.isValidDomain('foo.*.com', true).should.be.false;
    });
  });

  describe('LocalCondition', function() {
    const cond = {conditionType: 'LocalCondition'};
    it('should match localhost, *.localhost, 127.0.0.0/8, and ::1', function() {
      testCond(cond, 'http://localhost:3000/', 'match');
      testCond(cond, 'http://app.localhost:8080/', 'match');
      testCond(cond, 'http://127.0.0.1/', 'match');
      testCond(cond, 'http://127.10.20.30:8080/', 'match');
      testCond(cond, 'http://[::1]:8080/', 'match');
      testCond(cond, 'http://notlocalhost/', !'match');
      testCond(cond, 'http://127.0.0.256/', !'match');
      testCond(cond, 'http://128.0.0.1/', !'match');
      return testCond(cond, 'https://example.com/', !'match');
    });
  });

  describe('PrivateNetworkCondition', function() {
    const cond = {conditionType: 'PrivateNetworkCondition'};
    it('should match 10.0.0.0/8, 172.16.0.0/12, and 192.168.0.0/16 only', function() {
      testCond(cond, 'http://10.0.0.1/', 'match');
      testCond(cond, 'http://10.255.255.254/', 'match');
      testCond(cond, 'http://172.16.0.1/', 'match');
      testCond(cond, 'http://172.31.255.254/', 'match');
      testCond(cond, 'http://192.168.0.1/', 'match');
      testCond(cond, 'http://192.168.100.50:8080/', 'match');
      testCond(cond, 'http://172.15.255.255/', !'match');
      testCond(cond, 'http://172.32.0.1/', !'match');
      testCond(cond, 'http://192.167.1.1/', !'match');
      testCond(cond, 'http://192.168.1.256/', !'match');
      testCond(cond, 'http://192.168.com/', !'match');
      testCond(cond, 'http://8.8.8.8/', !'match');
      return testCond(cond, 'https://example.com/', !'match');
    });
  });

  describe('BypassCondition', function() {
    it('should correctly support patterns containing hosts', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '.example.com'
      };
      testCond(cond, 'http://www.example.com/', 'match');
      testCond(cond, 'http://example.com/', !'match');
      return testCond(cond, 'http://example.net/', !'match');
    });
    it('should match the scheme specified in the pattern', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: 'http://*.example.com'
      };
      testCond(cond, 'http://www.example.com/', 'match');
      return testCond(cond, 'https://www.example.com/', !'match');
    });
    it('should match the port specified in the pattern', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '*.example.com:8080'
      };
      testCond(cond, 'http://www.example.com:8080/', 'match');
      return testCond(cond, 'http://www.example.com/', !'match');
    });
    it('should correctly support patterns using IPv4 literals', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '127.0.0.1:8080'
      };
      testCond(cond, 'http://127.0.0.1:8080/', 'match');
      return testCond(cond, 'http://127.0.0.1/', !'match');
    });
    it('should correctly support IPv6 canonicalization', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '[0:0::1]:8080'
      };
      testCond(cond, 'http://[::1]:8080/', 'match');
      return testCond(cond, 'http://[::1]/', !'match');
    });
    it('should parse IPv4 CIDR notation', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '192.168.1.1/16'
      };
      const request = Conditions.requestFromUrl('http://192.168.4.4/');
      Conditions.match(cond, request).should.be.true;
      const compiled = Conditions.compile(cond).print_to_string();
      return compiled.should.contain('isInNet(host,"192.168.1.1","255.255.0.0")');
    });
    return it('should match <local>', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '<local>'
      };
      testCond(cond, 'http://localhost:8080/', 'match');
      testCond(cond, 'http://intranet:8080/', 'match');
      return testCond(cond, 'http://example.com/', !'match');
    });
  });

  describe('IpCondition', function() {
    it('should support IPv4 subnet', function() {
      const cond = {
        conditionType: 'IpCondition',
        ip: '192.168.1.1',
        prefixLength: 16
      };
      const request = Conditions.requestFromUrl('http://192.168.4.4/');
      Conditions.match(cond, request).should.be.true;
      const compiled = Conditions.compile(cond).print_to_string();
      return compiled.should.contain('isInNet(host,"192.168.1.1","255.255.0.0")');
    });
    it('should support IPv6 subnet', function() {
      const cond = {
        conditionType: 'IpCondition',
        ip: 'fefe:13::abc',
        prefixLength: 33
      };
      const request = Conditions.requestFromUrl('http://[fefe:13::def]/');
      Conditions.match(cond, request).should.be.true;
      const compiled = Conditions.compile(cond).print_to_string();
      compiled.should.contain('isInNet(host,"fefe:13::abc","ffff:ffff:8000::")');
      return compiled.should.contain('isInNetEx(host,"fefe:13::abc/33")');
    });
    it('should support IPv6 subnet with zero prefixLength', function() {
      const cond = {
        conditionType: 'IpCondition',
        ip: '::',
        prefixLength: 0
      };
      const request = Conditions.requestFromUrl('http://[fefe:13::def]/');
      Conditions.match(cond, request).should.be.true;
      const compiled = Conditions.compile(cond).print_to_string();
      return compiled.indexOf('indexOf(').should.be.above(0);
    });
    it('should not match domain name to IP subnet', function() {
      const cond = {
        conditionType: 'IpCondition',
        ip: '::',
        prefixLength: 0
      };
      const request = Conditions.requestFromUrl('http://www.example.com/');
      return Conditions.match(cond, request).should.be.false;
    });
    return it('should not pass domain name to isInNet function', function() {
      const ipToCompiledFunc = function(ip, prefixLen) {
        const cond = {
          conditionType: 'IpCondition',
          ip,
          prefixLength: prefixLen
        };
        const dummyIsInNet = new U2.AST_Function({
          argnames: [],
          body: [new U2.AST_Return({value: new U2.AST_True()})]
        });
        const testFunc = new U2.AST_Function({
          argnames: [
            new U2.AST_SymbolFunarg({name: 'url'}),
            new U2.AST_SymbolFunarg({name: 'host'}),
            new U2.AST_SymbolFunarg({name: 'scheme'})
          ],
          body: [
            new U2.AST_Var({definitions: [
              new U2.AST_VarDef({
                name: new U2.AST_SymbolVar({name: 'isInNet'}),
                value: dummyIsInNet
              })
            ]}),
            new U2.AST_Return({value: Conditions.compile(cond)})
          ]
        });
        return eval('(' + testFunc.print_to_string() + ')');
      };

      let compiledFunc = ipToCompiledFunc('0.0.0.0', 0);
      compiledFunc(null, 'www.example.com').should.equal(false);
      compiledFunc(null, 'node42').should.equal(false);
      compiledFunc(null, '2001:db8::1').should.equal(false);
      compiledFunc(null, '256.1.2.3').should.equal(false);
      compiledFunc(null, '127.0.0.1').should.equal(true);
      compiledFunc = ipToCompiledFunc('192.168.1.1', 16);
      compiledFunc(null, 'www.example.com').should.equal(false);
      compiledFunc(null, '127.0.0.1').should.equal(true);
      compiledFunc = ipToCompiledFunc('::', 0);
      compiledFunc(null, 'www.example.com').should.equal(false);
      compiledFunc(null, '127.0.0.1').should.equal(false);
      return compiledFunc(null, '::1').should.equal(true);
    });
  });

  describe('#typeFromAbbr', function() {
    it('should resolve supported condition abbreviations and reject removed types', function() {
      Conditions.typeFromAbbr('D').should.equal('DomainCondition');
      Conditions.typeFromAbbr('Domain').should.equal('DomainCondition');
      Conditions.typeFromAbbr('Suffix').should.equal('DomainSuffixCondition');
      Conditions.typeFromAbbr('DomainSuffix').should.equal('DomainSuffixCondition');
      Conditions.typeFromAbbr('Ip').should.equal('IpCondition');
      Conditions.typeFromAbbr('Cidr').should.equal('IpCondition');
      Conditions.typeFromAbbr('Local').should.equal('LocalCondition');
      Conditions.typeFromAbbr('Private').should.equal('PrivateNetworkCondition');
      Conditions.typeFromAbbr('Lan').should.equal('PrivateNetworkCondition');
      should.not.exist(Conditions.typeFromAbbr('UrlRegex'));
      should.not.exist(Conditions.typeFromAbbr('HostRegex'));
      should.not.exist(Conditions.typeFromAbbr('Keyword'));
      return should.not.exist(Conditions.typeFromAbbr('Time'));
    });
  });

  describe('#str and #fromStr', function() {
    it('should encode & decode DomainCondition, DomainSuffixCondition, IpCondition, LocalCondition, and PrivateNetworkCondition', function() {
      const samples = [
        {cond: {conditionType: 'DomainCondition', pattern: 'internal.example.com'}, str: 'Domain: internal.example.com'},
        {cond: {conditionType: 'DomainSuffixCondition', pattern: 'example.com'}, str: 'Suffix: example.com'},
        {cond: {conditionType: 'IpCondition', ip: '192.168.0.0', prefixLength: 16}, str: 'Ip: 192.168.0.0/16'},
        {cond: {conditionType: 'LocalCondition'}, str: 'Local:'},
        {cond: {conditionType: 'PrivateNetworkCondition'}, str: 'Private:'},
        {cond: {conditionType: 'TrueCondition'}, str: 'True:'}
      ];
      for (const {cond, str} of samples) {
        Conditions.str(cond).should.equal(str);
        Conditions.fromStr(str).should.eql(cond);
      }
    });

    it('should decode unprefixed domain, *.domain, and * shorthand', function() {
      Conditions.fromStr('example.com').should.eql({conditionType: 'DomainCondition', pattern: 'example.com'});
      Conditions.fromStr('*.example.com').should.eql({conditionType: 'DomainSuffixCondition', pattern: 'example.com'});
      Conditions.fromStr('.example.com').should.eql({conditionType: 'DomainSuffixCondition', pattern: 'example.com'});
      Conditions.fromStr('*').should.eql({conditionType: 'TrueCondition'});
      should.not.exist(Conditions.fromStr('Ip: invalid-ip'));
      return should.not.exist(Conditions.fromStr('UrlRegex: ^https://'));
    });

    it('should assume full match for IpCondition without prefixLength', function() {
      Conditions.fromStr('Ip: 127.0.0.1').should.eql({
        conditionType: 'IpCondition',
        ip: '127.0.0.1',
        prefixLength: 32
      });
      return Conditions.fromStr('Ip: ::1').should.eql({
        conditionType: 'IpCondition',
        ip: '::1',
        prefixLength: 128
      });
    });

    it('should encode & decode BypassCondition correctly', function() {
      const cond = {conditionType: 'BypassCondition', pattern: 'http://[::1]:8080'};
      Conditions.str(cond).should.equal('Bypass: http://[::1]:8080');
      return Conditions.fromStr('Bypass: http://[::1]:8080').should.eql(cond);
    });
  });
});
