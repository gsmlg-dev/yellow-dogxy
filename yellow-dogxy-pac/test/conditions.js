const chai = require('chai');
const should = chai.should();
const lolex = require('lolex');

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
      // Try to give friendly assert messages instead of something like
      // "expect true to be false".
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
  describe('FalseCondition', () => it('should always return false', () => testCond({conditionType: 'FalseCondition'}, {}, !'match')));
  describe('UrlRegexCondition', function() {
    const cond = {
      conditionType: 'UrlRegexCondition',
      pattern: 'example\\.com'
    };
    it('should match requests based on regex pattern', () => testCond(cond, 'http://www.example.com/', 'match'));
    it('should not match requests not matching the pattern', () => testCond(cond, 'http://www.example.net/', !'match'));
    it('should support regex meta chars', function() {
      const con = {
        conditionType: 'UrlRegexCondition',
        pattern: 'exam.*\\.com'
      };
      return testCond(con, 'http://www.example.com/', 'match');
    });
    return it('should fallback to not match if pattern is invalid', function() {
      const con = {
        conditionType: 'UrlRegexCondition',
        pattern: ')Invalid('
      };
      return testCond(con, 'http://www.example.com/', !'match');
    });
  });
  describe('UrlWildcardCondition', function() {
    let cond = {
      conditionType: 'UrlWildcardCondition',
      pattern: '*example.com*'
    };
    it('should match requests based on wildcard pattern', () => testCond(cond, 'http://www.example.com/', 'match'));
    it('should not match requests not matching the pattern', () => testCond(cond, 'http://www.example.net/', !'match'));
    it('should support wildcard question marks', function() {
      cond = {
        conditionType: 'UrlWildcardCondition',
        pattern: '*exam???.com*'
      };
      return testCond(cond, 'http://www.example.com/', 'match');
    });
    it('should not support regex meta chars', function() {
      cond = {
        conditionType: 'UrlWildcardCondition',
        pattern: '.*example.com.*'
      };
      return testCond(cond, 'http://example.com/', !'match');
    });
    return it('should support multiple patterns in one condition', function() {
      cond = {
        conditionType: 'UrlWildcardCondition',
        pattern: '*.example.com/*|*.example.net/*'
      };
      testCond(cond, 'http://a.example.com/abc', 'match');
      testCond(cond, 'http://b.example.net/def', 'match');
      return testCond(cond, 'http://c.example.org/ghi', !'match');
    });
  });
  describe('HostRegexCondition', function() {
    const cond = {
      conditionType: 'HostRegexCondition',
      pattern: '.*\\.example\\.com'
    };
    it('should match requests based on regex pattern', () => testCond(cond, 'http://www.example.com/', 'match'));
    it('should not match requests not matching the pattern', () => testCond(cond, 'http://example.com/', !'match'));
    return it('should not match URL parts other than the host', () => testCond(cond, 'http://example.net/www.example.com')
      .should.be.false);
  });

  describe('HostWildcardCondition', function() {
    let cond = {
      conditionType: 'HostWildcardCondition',
      pattern: '*.example.com'
    };
    it('should match requests based on wildcard pattern', () => testCond(cond, 'http://www.example.com/', 'match'));
    it('should also match hostname without the optional level', () => // https://github.com/gsmlg-dev/yellow-dogxy/wiki/Host-wildcard-condition
    testCond(cond, 'http://example.com/', 'match'));
    it('should process patterns like *.*example.com correctly', function() {
      // https://github.com/gsmlg-dev/yellow-dogxy/issues/158
      const con = {
        conditionType: 'HostWildcardCondition',
        pattern: '*.*example.com'
      };
      testCond(con, 'http://example.com/', 'match');
      testCond(con, 'http://www.example.com/', 'match');
      testCond(con, 'http://www.some-example.com/', 'match');
      return testCond(con, 'http://xample.com/', !'match');
    });
    it('should allow override of the magical behavior', function() {
      const con = {
        conditionType: 'HostWildcardCondition',
        pattern: '**.example.com'
      };
      testCond(con, 'http://www.example.com/', 'match');
      return testCond(con, 'http://example.com/', !'match');
    });
    it('should not match URL parts other than the host', () => testCond(cond, 'http://example.net/www.example.com')
      .should.be.false);
    return it('should support multiple patterns in one condition', function() {
      cond = {
        conditionType: 'HostWildcardCondition',
        pattern: '*.example.com|*.example.net'
      };
      testCond(cond, 'http://a.example.com/abc', 'match');
      testCond(cond, 'http://example.net/def', 'match');
      return testCond(cond, 'http://c.example.org/ghi', !'match');
    });
  });

  describe('BypassCondition', function() {
    // See https://developer.chrome.com/extensions/proxy#bypass_list
    it('should correctly support patterns containing hosts', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '.example.com'
      };
      testCond(cond, 'http://www.example.com/', 'match');
      testCond(cond, 'http://example.com/', !'match');
      cond.pattern = '*.example.com';
      testCond(cond, 'http://www.example.com/', 'match');
      testCond(cond, 'http://example.com/', !'match');
      cond.pattern = 'example.com';
      testCond(cond, 'http://example.com/', 'match');
      testCond(cond, 'http://www.example.com/', !'match');
      cond.pattern = '*example.com';
      testCond(cond, 'http://example.com/', 'match');
      testCond(cond, 'http://www.example.com/', 'match');
      return testCond(cond, 'http://anotherexample.com/', 'match');
    });
    it('should match the scheme specified in the pattern', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: 'http://example.com'
      };
      testCond(cond, 'http://example.com/', 'match');
      return testCond(cond, 'https://example.com/', !'match');
    });
    it('should match the port specified in the pattern', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: 'http://example.com:8080'
      };
      testCond(cond, 'http://example.com:8080/', 'match');
      return testCond(cond, 'http://example.com:888/', !'match');
    });
    it('should correctly support patterns using IPv4 literals', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: 'http://127.0.0.1:8080'
      };
      testCond(cond, 'http://127.0.0.1:8080/', 'match');
      return testCond(cond, 'http://127.0.0.2:8080/', !'match');
    });
    it('should correctly support IPv6 canonicalization', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: 'http://[0:0::1]:8080'
      };
      const result = Conditions.analyze(cond);
      testCond(cond, 'http://[::1]:8080/', 'match');
      return testCond(cond, 'http://[1::1]:8080/', !'match');
    });
    it('should correctly support IPv6 canonicalization 2', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '[::1]'
      };
      const result = Conditions.analyze(cond);
      testCond(cond, 'http://[::1]:8080/', 'match');
      return testCond(cond, 'http://[1::1]:8080/', !'match');
    });

    it('should parse IPv4 CIDR notation', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '192.168.0.0/16'
      };
      const result = Conditions.analyze(cond).analyzed;
      should.exist(result.ip);
      return result.ip.should.eql({
        conditionType: 'IpCondition',
        ip: '192.168.0.0',
        prefixLength: 16
      });
    });

    it('should parse IPv6 CIDR notation', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: 'fefe:13::abc/33'
      };
      const result = Conditions.analyze(cond).analyzed;
      should.exist(result.ip);
      return result.ip.should.eql({
        conditionType: 'IpCondition',
        ip: 'fefe:13::abc',
        prefixLength: 33
      });
    });

    it('should parse IPv6 CIDR notation with zero prefixLength', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '::/0'
      };
      const result = Conditions.analyze(cond).analyzed;
      should.exist(result.ip);
      return result.ip.should.eql({
        conditionType: 'IpCondition',
        ip: '::',
        prefixLength: 0
      });
    });

    it('should match 127.0.0.1 when <local> is used', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '<local>'
      };
      return testCond(cond, 'http://127.0.0.1:8080/', 'match');
    });

    it('should match [::1] when <local> is used', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '<local>'
      };
      return testCond(cond, 'http://[::1]:8080/', 'match');
    });

    return it('should match any host without dots when <local> is used', function() {
      const cond = {
        conditionType: 'BypassCondition',
        pattern: '<local>'
      };
      testCond(cond, 'http://localhost:8080/', 'match');
      testCond(cond, 'http://intranet:8080/', 'match');
      testCond(cond, 'http://foobar/', 'match');
      testCond(cond, 'http://example.com/', !'match');

      // Intended, see the corresponding code and comments for the reasoning.
      testCond(cond, 'http://[::ffff:eeee]/', 'match');
      return testCond(cond, 'http://[::1.2.3.4]/', !'match');
    });
  });

  describe('IpCondition', function() {
    // IpCondition requires isInNetEx or isInNet function provided by the PAC
    // runner, which is not available in the unit test. So We can't use testCond
    // here.
    it('should support IPv4 subnet', function() {
      const cond = {
        conditionType: "IpCondition",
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
        conditionType: "IpCondition",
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
        conditionType: "IpCondition",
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
        conditionType: "IpCondition",
        ip: '::',
        prefixLength: 0
      };

      const request = Conditions.requestFromUrl('http://www.example.com/');
      return Conditions.match(cond, request).should.be.false;
    });
    return it('should not pass domain name to isInNet function', function() {
      const ipToCompiledFunc = function(ip, prefixLen) {
        const cond = {
          conditionType: "IpCondition",
          ip,
          prefixLength: prefixLen
        };

        // In this test case, a dummy isInNet function that always returns true
        // is used. We only care about whether it is called or not here.
        const dummyIsInNet = new U2.AST_Function({
          argnames: [],
          body: [
            new U2.AST_Return({value: new U2.AST_True})
          ]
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

      compiledFunc = ipToCompiledFunc('0.0.0.0', 1);
      compiledFunc(null, 'www.example.com').should.equal(false);
      compiledFunc(null, 'node42').should.equal(false);
      compiledFunc(null, '2001:db8::1').should.equal(false);
      compiledFunc(null, '127.0.0.1').should.equal(true);

      compiledFunc = ipToCompiledFunc('::', 0);
      compiledFunc(null, 'www.example.com').should.equal(false);
      compiledFunc(null, '::1').should.equal(true);

      compiledFunc = ipToCompiledFunc('::', 1);
      compiledFunc(null, 'www.example.com').should.equal(false);
      return compiledFunc(null, '::1').should.equal(true);
    });
  });

  describe('KeywordCondition', function() {
    const cond = {
      conditionType: 'KeywordCondition',
      pattern: 'example.com'
    };
    it('should match requests based on substring', function() {
      testCond(cond, 'http://www.example.com/', 'match');
      return testCond(cond, 'http://www.example.net/', !'match');
    });
    return it('should not match HTTPS requests', function() {
      testCond(cond, 'https://example.com/', !'match');
      return testCond(cond, 'https://example.net/', !'match');
    });
  });

  describe('WeekdayCondition', function() {
    let clock = null;
    before(() => clock = lolex.install(0, ['Date']));
    after(() => clock.uninstall());

    const testCondDay = function(cond, day, match) {
      // Feb 2016 Calendar for testing:
      // Su Mo Tu We Th Fr Sa
      // .. 01 02 03 04 05 06
      // 07 08 09 10 11 12 13
      // (...)
      const date = day > 0 ? day : 7;
      clock.setSystemTime(new Date(`2016-02-0${date}T00:00:00Z`).getTime());
      return testCond(cond, `http://weekday-${day}/`, match);
    };

    it('should match requests based on date range', function() {
      const cond = {
        conditionType: 'WeekdayCondition',
        startDay: 3,
        endDay: 5
      };

      testCondDay(cond, 0, !'match');
      testCondDay(cond, 1, !'match');
      testCondDay(cond, 2, !'match');
      testCondDay(cond, 3, 'match');
      testCondDay(cond, 4, 'match');
      testCondDay(cond, 5, 'match');
      return testCondDay(cond, 6, !'match');
    });

    it('should match the day if startDay == endDay', function() {
      const cond = {
        conditionType: 'WeekdayCondition',
        startDay: 3,
        endDay: 3
      };

      testCondDay(cond, 0, !'match');
      testCondDay(cond, 1, !'match');
      testCondDay(cond, 2, !'match');
      testCondDay(cond, 3, 'match');
      testCondDay(cond, 4, !'match');
      testCondDay(cond, 5, !'match');
      return testCondDay(cond, 6, !'match');
    });

    it('should not match anything if startDay > endDay', function() {
      const cond = {
        conditionType: 'WeekdayCondition',
        startDay: 4,
        endDay: 3
      };

      testCondDay(cond, 0, !'match');
      testCondDay(cond, 1, !'match');
      testCondDay(cond, 2, !'match');
      testCondDay(cond, 3, !'match');
      testCondDay(cond, 4, !'match');
      testCondDay(cond, 5, !'match');
      return testCondDay(cond, 6, !'match');
    });

    it('should match according to .days', function() {
      let cond = {
        conditionType: 'WeekdayCondition',
        days: 'SMTWtFs'
      };

      testCondDay(cond, 0, 'match');
      testCondDay(cond, 1, 'match');
      testCondDay(cond, 2, 'match');
      testCondDay(cond, 3, 'match');
      testCondDay(cond, 4, 'match');
      testCondDay(cond, 5, 'match');
      testCondDay(cond, 6, 'match');

      cond = {
        conditionType: 'WeekdayCondition',
        days: 'S-TW-F-'
      };

      testCondDay(cond, 0, 'match');
      testCondDay(cond, 1, !'match');
      testCondDay(cond, 2, 'match');
      testCondDay(cond, 3, 'match');
      testCondDay(cond, 4, !'match');
      testCondDay(cond, 5, 'match');
      return testCondDay(cond, 6, !'match');
    });

    return it('should prefer .days to .startDay and .endDay', function() {
      const cond = {
        conditionType: 'WeekdayCondition',
        days: '--TW---',
        startDay: 0,
        endDay: 0
      };

      testCondDay(cond, 0, !'match');
      testCondDay(cond, 1, !'match');
      testCondDay(cond, 2, 'match');
      testCondDay(cond, 3, 'match');
      testCondDay(cond, 4, !'match');
      testCondDay(cond, 5, !'match');
      return testCondDay(cond, 6, !'match');
    });
  });

  describe('TimeCondition', function() {
    let clock = null;
    before(() => clock = lolex.install(0, ['Date']));
    after(() => clock.uninstall());

    const testCondTime = function(cond, time, match) {
      // This uses RFC2822 format to make it in local time zone.
      // ISO-8601 should be avoided because ES5 says it assumes UTC.
      clock.setSystemTime(new Date(`01 Feb 2016 ${time}`).getTime());
      return testCond(cond, `http://time-${time}/`, match);
    };

    it('should match requests based on hour range', function() {
      const cond = {
        conditionType: 'TimeCondition',
        startHour: 7,
        endHour: 9
      };

      testCondTime(cond, '00:00:00', !'match');
      testCondTime(cond, '06:00:00', !'match');
      testCondTime(cond, '07:00:00', 'match');
      testCondTime(cond, '08:00:00', 'match');
      testCondTime(cond, '09:00:00', 'match');
      testCondTime(cond, '09:59:59', 'match');
      testCondTime(cond, '10:00:00', !'match');
      testCondTime(cond, '19:00:00', !'match');
      return testCondTime(cond, '23:00:00', !'match');
    });

    it('should match the hour if startHour == endHour', function() {
      const cond = {
        conditionType: 'TimeCondition',
        startHour: 7,
        endHour: 7
      };

      testCondTime(cond, '00:00:00', !'match');
      testCondTime(cond, '06:00:00', !'match');
      testCondTime(cond, '07:00:00', 'match');
      testCondTime(cond, '07:00:01', 'match');
      testCondTime(cond, '07:59:59', 'match');
      testCondTime(cond, '08:00:00', !'match');
      return testCondTime(cond, '19:00:00', !'match');
    });

    return it('should not match anything if startHour > endHour', function() {
      const cond = {
        conditionType: 'TimeCondition',
        startHour: 7,
        endHour: 6
      };

      testCondTime(cond, '00:00:00', !'match');
      testCondTime(cond, '06:00:00', !'match');
      testCondTime(cond, '06:59:59', !'match');
      testCondTime(cond, '07:00:00', !'match');
      testCondTime(cond, '08:00:00', !'match');
      testCondTime(cond, '09:00:00', !'match');
      testCondTime(cond, '10:00:00', !'match');
      testCondTime(cond, '19:00:00', !'match');
      return testCondTime(cond, '23:00:00', !'match');
    });
  });

  describe('#typeFromAbbr', () => it('should get condition types by abbrs', function() {
    Conditions.typeFromAbbr('True').should.equal('TrueCondition');
    return Conditions.typeFromAbbr('HR').should.equal('HostRegexCondition');
  }));

  return describe('#str and #fromStr', function() {
    it('should encode & decode TrueCondition correctly', function() {
      const condition =
        {conditionType: 'TrueCondition'};
      const result = Conditions.str(condition);
      result.should.equal('True:');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should encode & decode conditions with pattern correctly', function() {
      const condition = {
        conditionType: 'UrlWildcardCondition',
        pattern: '*://*.example.com/*'
      };
      const result = Conditions.str(condition);
      result.should.equal('UrlWildcard: ' + condition.pattern);
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should encode & decode False while preserving pattern', function() {
      const condition = {
        conditionType: 'FalseCondition',
        pattern: 'a b c'
      };
      const result = Conditions.str(condition);
      result.should.equal('Disabled: a b c');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should encode & decode FalseCondition without any pattern', function() {
      const condition =
        {conditionType: 'FalseCondition'};
      const result = Conditions.str(condition);
      result.should.equal('Disabled:');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should encode & decode HostWildcardCondition using shorthand syntax', function() {
      const condition = {
        conditionType: 'HostWildcardCondition',
        pattern: '*.example.com'
      };
      const result = Conditions.str(condition);
      result.should.equal(condition.pattern);
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should encode & decode HostWildcardCondition ending with colon', function() {
      const condition = {
        conditionType: 'HostWildcardCondition',
        pattern: 'bogus:'
      };
      const result = Conditions.str(condition);
      result.should.equal('HostWildcard: ' + condition.pattern);
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should encode & decode BypassCondition correctly', function() {
      const condition = {
        conditionType: 'BypassCondition',
        pattern: '127.0.0.1/16'
      };
      const result = Conditions.str(condition);
      result.should.equal('Bypass: 127.0.0.1/16');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should retain scheme restrictions when serializing bypass hosts', function() {
      for (const pattern of ['http://example.com', 'http://*.example.com:8080']) {
        const condition = {conditionType: 'BypassCondition', pattern};
        const encoded = Conditions.str(condition);
        encoded.should.equal('Bypass: ' + pattern);
        Conditions.fromStr(encoded).should.eql(condition);
      }
      const condition = {conditionType: 'BypassCondition', pattern: 'http://example.com'};
      testCond(condition, 'https://example.com/', false);
      condition.pattern = 'https://example.com';
      testCond(condition, 'https://example.com/', true);
    });
    it('should add brackets for IPv6 hosts in BypassCondition', function() {
      const condition = {
        conditionType: 'BypassCondition',
        pattern: '::1'
      };
      const result = Conditions.str(condition);
      result.should.equal('Bypass: [::1]');
      const cond = Conditions.fromStr(result);
      cond.conditionType.should.equal('BypassCondition');
      return cond.pattern.should.equal('[::1]');
    });
    it('should add brackets for IPv6 hosts with scheme in BypassCondition', function() {
      const condition = {
        conditionType: 'BypassCondition',
        pattern: 'http://::1'
      };
      const result = Conditions.str(condition);
      result.should.equal('Bypass: http://[::1]');
      const cond = Conditions.fromStr(result);
      cond.conditionType.should.equal('BypassCondition');
      return cond.pattern.should.equal('http://[::1]');
    });
    it('should encode & decode IpCondition correctly', function() {
      const condition = {
        conditionType: 'IpCondition',
        ip: '127.0.0.1',
        prefixLength: 16
      };
      const result = Conditions.str(condition);
      result.should.equal('Ip: 127.0.0.1/16');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should provide sensible fallbacks for invalid IpCondition', function() {
      let cond = Conditions.fromStr('Ip: foo/-233');
      cond.should.eql({
        conditionType: 'IpCondition',
        ip: '0.0.0.0',
        prefixLength: 0
      });

      cond = Conditions.fromStr('Ip: nonsense stuff');
      return cond.should.eql({
        conditionType: 'IpCondition',
        ip: '0.0.0.0',
        prefixLength: 0
      });
    });
    it('should assume full match for IpCondition without prefixLength', function() {
      let cond = Conditions.fromStr('Ip: 127.0.0.1');
      cond.should.eql({
        conditionType: 'IpCondition',
        ip: '127.0.0.1',
        prefixLength: 32
      });

      cond = Conditions.fromStr('Ip: ::1');
      return cond.should.eql({
        conditionType: 'IpCondition',
        ip: '::1',
        prefixLength: 128
      });
    });
    it('should provide sensible fallbacks for invalid IpCondition', function() {
      const cond = Conditions.fromStr('Ip: 0.0.0.0/-233');
      return cond.should.eql({
        conditionType: 'IpCondition',
        ip: '0.0.0.0',
        prefixLength: 0
      });
    });
    it('should encode & decode HostLevelsCondition correctly', function() {
      const condition = {
        conditionType: 'HostLevelsCondition',
        minValue: 4,
        maxValue: 7
      };
      const result = Conditions.str(condition);
      result.should.equal('HostLevels: 4~7');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should provide sensible fallbacks for HostLevels out of range', function() {
      let cond = Conditions.fromStr('HostLevels: A~-1');
      cond.should.eql({
        conditionType: 'HostLevelsCondition',
        minValue: 1,
        maxValue: 1
      });

      cond = Conditions.fromStr('HostLevels: nonsense');
      return cond.should.eql({
        conditionType: 'HostLevelsCondition',
        minValue: 1,
        maxValue: 1
      });
    });
    it('should encode & decode WeekdayCondition correctly', function() {
      const condition = {
        conditionType: 'WeekdayCondition',
        startDay: 3,
        endDay: 6
      };
      const result = Conditions.str(condition);
      result.should.equal('Weekday: 3~6');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should provide sensible fallbacks for Weekday out of range', function() {
      let cond = Conditions.fromStr('Weekday: -1~100');
      cond.should.eql({
        conditionType: 'WeekdayCondition',
        startDay: 0,
        endDay: 0
      });

      cond = Conditions.fromStr('Weekday: nonsense');
      return cond.should.eql({
        conditionType: 'WeekdayCondition',
        startDay: 0,
        endDay: 0
      });
    });
    it('should encode & decode WeekdayCondition with days', function() {
      let condition = {
        conditionType: 'WeekdayCondition',
        days: 'SMTWtFs'
      };
      let result = Conditions.str(condition);
      result.should.equal('Weekday: SMTWtFs');
      let cond = Conditions.fromStr(result);
      cond.should.eql(condition);

      condition = {
        conditionType: 'WeekdayCondition',
        days: 'SM-W-Fs'
      };
      result = Conditions.str(condition);
      result.should.equal('Weekday: SM-W-Fs');
      cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should encode & decode TimeCondition correctly', function() {
      const condition = {
        conditionType: 'TimeCondition',
        startHour: 7,
        endHour: 23
      };
      const result = Conditions.str(condition);
      result.should.equal('Hour: 7~23');
      const cond = Conditions.fromStr(result);
      return cond.should.eql(condition);
    });
    it('should provide sensible fallbacks for Hour out of range', function() {
      let cond = Conditions.fromStr('Hour: -1~100');
      cond.should.eql({
        conditionType: 'TimeCondition',
        startHour: 0,
        endHour: 0
      });

      cond = Conditions.fromStr('Hour: nonsense');
      return cond.should.eql({
        conditionType: 'TimeCondition',
        startHour: 0,
        endHour: 0
      });
    });
    it('should parse conditions with extra spaces correctly', () => Conditions.fromStr('url:    *abcde*   ').should.eql({
      conditionType: 'UrlWildcardCondition',
      pattern: '*abcde*'
    }));
    it('should parse abbreviated condition types correctly', () => Conditions.fromStr('url: *://*.example.com/*').should.eql({
      conditionType: 'UrlWildcardCondition',
      pattern: '*://*.example.com/*'
    }));
    return it('should parse escaped HostWildcardCondition starting with colon', () => Conditions.fromStr(': :bogus:').should.eql({
      conditionType: 'HostWildcardCondition',
      pattern: ':bogus:'
    }));
  });
});
