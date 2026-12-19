const chai = require('chai');
const should = chai.should();

describe('RuleList', function() {
  const RuleList = require('../src/rule_list');
  describe('AutoProxy', function() {
    const {parse} = RuleList['AutoProxy'];
    it('should parse ||domain rules into DomainSuffixCondition', function() {
      const line = '||example.com';
      const result = parse(line, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: line,
        profileName: 'match',
        condition: {
          conditionType: 'DomainSuffixCondition',
          pattern: 'example.com'
        }
      });
    });
    it('should ignore comments, regex, URL, and keyword lines', function() {
      const text = [
        '[AutoProxy 0.2.9]',
        '!comment',
        '/^https?:\\/\\/example\\.com/',
        '|https://ssl.example.com',
        'keyword',
        'example*.com',
        '||openai.com'
      ].join('\n');
      const result = parse(text, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].condition.should.eql({
        conditionType: 'DomainSuffixCondition',
        pattern: 'openai.com'
      });
    });
    return it('should put exclusive rules first', function() {
      const result = parse('||example.org\n@@||example.com', 'match', 'notmatch');
      result.should.have.length(2);
      result[0].should.eql({
        source: '@@||example.com',
        profileName: 'notmatch',
        condition: {
          conditionType: 'DomainSuffixCondition',
          pattern: 'example.com'
        }
      });
      return result[1].should.eql({
        source: '||example.org',
        profileName: 'match',
        condition: {
          conditionType: 'DomainSuffixCondition',
          pattern: 'example.org'
        }
      });
    });
  });

  describe('Switchy (legacy format)', function() {
    const {parse} = RuleList['Switchy'];
    const compose = function(sections) {
      let list = '#BEGIN\r\n\r\n';
      for (var sec in sections) {
        var rules = sections[sec];
        list += `[${sec}]\r\n`;
        for (var rule of Array.from(rules)) {
          list += rule + '\r\n';
        }
      }
      return list += '\r\n\r\n#END\r\n';
    };
    it('should convert pure host wildcards and ignore URL/regex rules', function() {
      const list = compose({
        'Wildcard': [
          '@*://*.example.com/*',
          '!@*://internal.example.com/*',
          '*://example.com/abc/*'
        ],
        'RegExp': [
          '^http://www\\.example\\.com/.*'
        ]
      });
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(2);
      result[0].should.eql({
        source: '!@*://internal.example.com/*',
        profileName: 'notmatch',
        condition: {
          conditionType: 'DomainCondition',
          pattern: 'internal.example.com'
        }
      });
      return result[1].should.eql({
        source: '@*://*.example.com/*',
        profileName: 'match',
        condition: {
          conditionType: 'DomainSuffixCondition',
          pattern: 'example.com'
        }
      });
    });
  });

  return describe('Switchy (yellowdogxy format)', function() {
    const {parse, compose} = RuleList['Switchy'];
    it('should parse empty rule lists', function() {
      const list = compose({rules: []});
      const result = parse(list, 'match', 'notmatch');
      return result.should.have.length(0);
    });
    it('should ignore comment lines', function() {
      let list = compose({rules: []});
      list += ';*.example.com \r\n';
      const result = parse(list, 'match', 'notmatch');
      return result.should.have.length(0);
    });
    it('should compose and parse Domain, Suffix, Ip, Local, and Private conditions', function() {
      const rules = [
        {
          source: 'Domain: internal.example.com',
          condition: {conditionType: 'DomainCondition', pattern: 'internal.example.com'},
          profileName: 'match'
        },
        {
          source: 'Suffix: example.com',
          condition: {conditionType: 'DomainSuffixCondition', pattern: 'example.com'},
          profileName: 'match'
        },
        {
          source: 'Ip: 192.168.0.0/16',
          condition: {conditionType: 'IpCondition', ip: '192.168.0.0', prefixLength: 16},
          profileName: 'match'
        },
        {
          source: 'Local:',
          condition: {conditionType: 'LocalCondition'},
          profileName: 'match'
        },
        {
          source: 'Private:',
          condition: {conditionType: 'PrivateNetworkCondition'},
          profileName: 'match'
        }
      ];
      const list = compose({rules, defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      return result.should.eql(rules);
    });
    it('should parse legacy shorthand *.domain and domain lines', function() {
      const list = '[YellowDogxy Conditions]\n*.example.com\ninternal.example.com\n';
      const result = parse(list, 'match', 'notmatch');
      return result.should.eql([
        {
          source: '*.example.com',
          condition: {conditionType: 'DomainSuffixCondition', pattern: 'example.com'},
          profileName: 'match'
        },
        {
          source: 'internal.example.com',
          condition: {conditionType: 'DomainCondition', pattern: 'internal.example.com'},
          profileName: 'match'
        }
      ]);
    });
    it('should compose and parse exclusive rules', function() {
      const rule = {
        source: '!Suffix: example.com',
        condition: {conditionType: 'DomainSuffixCondition', pattern: 'example.com'},
        profileName: 'notmatch'
      };
      const list = compose({rules: [rule], defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql(rule);
    });
    it('should add a TrueCondition default rule when results are enabled', function() {
      const list = compose(
        {rules: [], defaultProfileName: 'notmatch'},
        {withResult: true}
      );
      list.split(/\r|\n/).should.contain('@with result');
      const result = parse(list, 'ignored', 'alsoIgnored');
      result.should.have.length(1);
      return result[0].should.eql({
        source: '*',
        condition: {conditionType: 'TrueCondition'},
        profileName: 'notmatch'
      });
    });
    return it('should compose and parse conditions with results', function() {
      const rules = [
        {
          source: 'Domain: b.example.com',
          condition: {conditionType: 'DomainCondition', pattern: 'b.example.com'},
          profileName: 'abc'
        },
        {
          source: 'Suffix: example.org',
          condition: {conditionType: 'DomainSuffixCondition', pattern: 'example.org'},
          profileName: 'def'
        }
      ];
      const list = compose({rules, defaultProfileName: 'ghi'}, {withResult: true});
      const result = parse(list, 'ignored', 'alsoIgnored');
      rules.push({
        source: '*',
        condition: {conditionType: 'TrueCondition'},
        profileName: 'ghi'
      });
      return result.should.eql(rules);
    });
  });
});
