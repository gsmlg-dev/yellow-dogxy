const chai = require('chai');
const should = chai.should();

describe('RuleList', function() {
  const RuleList = require('../src/rule_list');
  describe('AutoProxy', function() {
    const {
      parse
    } = RuleList['AutoProxy'];
    it('should parse keyword conditions', function() {
      const line = 'example.com';
      const result = parse(line, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: line,
        profileName: 'match',
        condition: {
          conditionType: 'KeywordCondition',
          pattern: 'example.com'
        }
      });
    });
    it('should parse keyword conditions with asterisks', function() {
      const line = 'example*.com';
      const result = parse(line, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: line,
        profileName: 'match',
        condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: 'http://*example*.com*'
        }
      });
    });
    it('should parse host conditions', function() {
      const line = '||example.com';
      const result = parse(line, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: line,
        profileName: 'match',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.example.com'
        }
      });
    });
    it('should parse "starts-with" conditions', function() {
      const line = '|https://ssl.example.com';
      const result = parse(line, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: line,
        profileName: 'match',
        condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: 'https://ssl.example.com*'
        }
      });
    });
    it('should parse "starts-with" conditions for the HTTP scheme', function() {
      const line = '|http://example.com';
      const result = parse(line, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: line,
        profileName: 'match',
        condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: 'http://example.com*'
        }
      });
    });
    it('should parse url regex conditions', function() {
      const line = '/^https?:\\/\\/[^\\/]+example\.com/';
      const result = parse(line, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: line,
        profileName: 'match',
        condition: {
          conditionType: 'UrlRegexCondition',
          pattern: '^https?:\\/\\/[^\\/]+example\.com'
        }
      });
    });
    it('should ignore comment lines', function() {
      const result = parse('!example.com', 'match', 'notmatch');
      return result.should.have.length(0);
    });
    it('should parse multiple lines', function() {
      const result = parse('example.com\n!comment\n||example.com', 'match', 'notmatch');
      result.should.have.length(2);
      result[0].should.eql({
        source: 'example.com',
        profileName: 'match',
        condition: {
          conditionType: 'KeywordCondition',
          pattern: 'example.com'
        }
      });
      return result[1].should.eql({
        source: '||example.com',
        profileName: 'match',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.example.com'
        }
      });
    });
    return it('should put exclusive rules first', function() {
      const result = parse('example.com\n@@||example.com', 'match', 'notmatch');
      result.should.have.length(2);
      result[0].should.eql({
        source: '@@||example.com',
        profileName: 'notmatch',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.example.com'
        }
      });
      return result[1].should.eql({
        source: 'example.com',
        profileName: 'match',
        condition: {
          conditionType: 'KeywordCondition',
          pattern: 'example.com'
        }
      });
    });
  });

  describe('Switchy', function() {
    const {
      parse
    } = RuleList['Switchy'];
    const compose = function(sections) {
      let list = '#BEGIN\r\n\r\n';
      for (var sec in sections) {
        var rules = sections[sec];
        list += `[${sec}]\r\n`;
        for (var rule of Array.from(rules)) {
          list += rule;
          list += '\r\n';
        }
      }
      return list += '\r\n\r\n#END\r\n';
    };
    it('should parse empty rule lists', function() {
      const list = compose({});
      const result = parse(list, 'match', 'notmatch');
      return result.should.have.length(0);
    });
    it('should ignore stuff before #BEGIN or after #END.', function() {
      let list = compose({});
      list += '[RegExp]\r\ntest\r\n';
      list = '[Wildcard]\r\ntest\r\n' + list;
      const result = parse(list, 'match', 'notmatch');
      return result.should.have.length(0);
    });
    it('should parse wildcard rules', function() {
      const list = compose({'Wildcard': [
        '*://example.com/abc/*'
      ]});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: '*://example.com/abc/*',
        profileName: 'match',
        condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: '*://example.com/abc/*'
        }
      });
    });
    it('should parse RegExp rules', function() {
      const list = compose({'RegExp': [
        '^http://www\.example\.com/.*'
      ]});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: '^http://www\.example\.com/.*',
        profileName: 'match',
        condition: {
          conditionType: 'UrlRegexCondition',
          pattern: '^http://www\.example\.com/.*'
        }
      });
    });
    it('should parse exclusive rules', function() {
      const list = compose({'RegExp': [
        '!^http://www\.example\.com/.*'
      ]});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql({
        source: '!^http://www\.example\.com/.*',
        profileName: 'notmatch',
        condition: {
          conditionType: 'UrlRegexCondition',
          pattern: '^http://www\.example\.com/.*'
        }
      });
    });
    it('should parse multiple rules in multiple sections', function() {
      const list = compose({
        'Wildcard': [
          'http://www.example.com/*',
          'http://example.com/*'
        ],
        'RegExp': [
          '^http://www\.example\.com/.*',
          '^http://example\.com/.*'
        ]
      });
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(4);
      result[0].should.eql({
        source: 'http://www.example.com/*',
        profileName: 'match',
        condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: 'http://www.example.com/*'
        }
      });
      result[1].should.eql({
        source: 'http://example.com/*',
        profileName: 'match',
        condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: 'http://example.com/*'
        }
      });
      result[2].should.eql({
        source: '^http://www\.example\.com/.*',
        profileName: 'match',
        condition: {
          conditionType: 'UrlRegexCondition',
          pattern: '^http://www\.example\.com/.*'
        }
      });
      return result[3].should.eql({
        source: '^http://example\.com/.*',
        profileName: 'match',
        condition: {
          conditionType: 'UrlRegexCondition',
          pattern: '^http://example\.com/.*'
        }
      });
    });
    return it('should put exclusive rules first', function() {
      const list = compose({
        'Wildcard': [
          'http://www\.example\.com/*'
        ],
        'RegExp': [
          '!^http://www\.example\.com/.*'
        ]
      });
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(2);
      result[0].should.eql({
        source: '!^http://www\.example\.com/.*',
        profileName: 'notmatch',
        condition: {
          conditionType: 'UrlRegexCondition',
          pattern: '^http://www.example\.com/.*'
        }
      });
      return result[1].should.eql({
        source: 'http://www\.example\.com/*',
        profileName: 'match',
        condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: 'http://www.example.com/*'
        }
      });
    });
  });

  return describe('Switchy (yellowdogxy format)', function() {
    const {
      parse
    } = RuleList['Switchy'];
    const {
      compose
    } = RuleList['Switchy'];
    it('should parse empty rule lists', function() {
      const list = compose({rules: []});
      const result = parse(list, 'match', 'notmatch');
      return result.should.have.length(0);
    });
    it('should ignore comment lines.', function() {
      let list = compose({rules: []});
      list += ';*.example.com \r\n';
      const result = parse(list, 'match', 'notmatch');
      return result.should.have.length(0);
    });
    it('should compose and parse HostWildcardCondition', function() {
      const rule = {
        source: '*.example.com',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.example.com'
        },
        profileName: 'match'
      };
      const list = compose({rules: [rule], defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql(rule);
    });
    it('should compose and parse HostRegexCondition', function() {
      const rule = {
        source: 'HostRegex: ^http://www\.example\.com/.*',
        condition: {
          conditionType: 'HostRegexCondition',
          pattern: '^http://www\.example\.com/.*'
        },
        profileName: 'match'
      };
      const list = compose({rules: [rule], defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql(rule);
    });
    it('should compose and parse disabled rules', function() {
      const rule = {
        source: 'Disabled: *.example.com',
        condition: {
          conditionType: 'FalseCondition',
          pattern: '*.example.com'
        },
        profileName: 'match'
      };
      const list = compose({rules: [rule], defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql(rule);
    });
    it('should compose and parse exclusive rules', function() {
      const rule = {
        source: '!*.example.com',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.example.com'
        },
        profileName: 'notmatch'
      };
      const list = compose({rules: [rule], defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql(rule);
    });
    it('should compose and parse conditions starting with special chars', function() {
      const rule = {
        source: ': ;abc',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: ';abc'
        },
        profileName: 'match'
      };
      const list = compose({rules: [rule], defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      result.should.have.length(1);
      return result[0].should.eql(rule);
    });
    it('should parse multiple conditions', function() {
      const rules = [{
        source: '*.example.com',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.example.com'
        },
        profileName: 'match'
      }, {
        source: '*.example.org',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*.example.org'
        },
        profileName: 'match'
      }];
      const list = compose({rules, defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      return result.should.eql(rules);
    });
    it('should respect the top-down order of conditions', function() {
      const rules = [{
        source: 'b.example.com',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: 'b.example.com'
        },
        profileName: 'match'
      }, {
        source: '!a.example.org',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: 'a.example.org'
        },
        profileName: 'notmatch'
      }];
      const list = compose({rules, defaultProfileName: 'notmatch'});
      const result = parse(list, 'match', 'notmatch');
      return result.should.eql(rules);
    });
    it('should add a default rule when results are enabled', function() {
      const list = compose(
        {rules: [], defaultProfileName: 'notmatch'},
        {withResult: true}
      );
      list.split(/\r|\n/).should.contain('@with result');
      const result = parse(list, 'ignored', 'alsoIgnored');
      result.should.have.length(1);
      return result[0].should.eql({
        source: '*',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*'
        },
        profileName: 'notmatch',
      });
    });
    it('should compose and parse conditions with results', function() {
      const rules = [{
        source: 'b.example.com',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: 'b.example.com'
        },
        profileName: 'abc'
      }, {
        source: 'a.example.org',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: 'a.example.org'
        },
        profileName: 'def'
      }];
      const list = compose(
        {rules, defaultProfileName: 'ghi'},
        {withResult: true}
      );
      const result = parse(list, 'ignored', 'alsoIgnored');
      rules.push({
        source: '*',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*'
        },
        profileName: 'ghi',
      });
      return result.should.eql(rules);
    });
    return it('should compose and parse exclusive conditions with results', function() {
      const rules = [{
        source: '!b.example.com',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: 'b.example.com'
        },
        profileName: 'default profile'
      }, {
        source: 'a.example.org',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: 'a.example.org'
        },
        profileName: 'some profile'
      }];
      const list = compose(
        {rules, defaultProfileName: 'default profile'},
        {withResult: true, useExclusive: true}
      );
      const result = parse(list, 'ignored', 'alsoIgnored');
      rules.push({
        source: '*',
        condition: {
          conditionType: 'HostWildcardCondition',
          pattern: '*'
        },
        profileName: 'default profile',
      });
      return result.should.eql(rules);
    });
  });
});
