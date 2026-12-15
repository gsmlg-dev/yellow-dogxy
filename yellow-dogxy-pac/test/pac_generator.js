const chai = require('chai');
const should = chai.should();

describe('PacGenerator', function() {
  const PacGenerator = require('../src/pac_generator');

  const options = {
    '+auto': {
      name: 'auto',
      profileType: 'SwitchProfile',
      revision: 'test',
      defaultProfileName: 'direct',
      rules: [
        {profileName: 'proxy', condition: {
          conditionType: 'UrlRegexCondition',
          pattern: '^http://(www|www2)\\.example\\.com/'
        }
        },
        {profileName: 'direct', condition: {
          conditionType: 'HostLevelsCondition',
          minValue: 3,
          maxValue: 8
        }
        },
        {
          profileName: 'proxy',
          condition: {conditionType: 'KeywordCondition', pattern: 'keyword'}
        },
        {profileName: 'proxy', condition: {
          conditionType: 'UrlWildcardCondition',
          pattern: 'https://ssl.example.com/*'
        }
        }
      ]
    },
    '+proxy': {
      name: 'proxy',
      profileType: 'FixedProfile',
      revision: 'test',
      fallbackProxy: {scheme: 'http', host: '127.0.0.1', port: 8888},
      bypassList: [
        {conditionType: 'BypassCondition', pattern: '127.0.0.1:8080'},
        {conditionType: 'BypassCondition', pattern: '127.0.0.1'},
        {conditionType: 'BypassCondition', pattern: '<local>'}
      ]
    }
  };

  it('should generate pac scripts from options', function() {
    const ast = PacGenerator.script(options, 'auto');
    const pac = ast.print_to_string({beautify: true, comments: true});
    pac.should.not.be.empty;
    const func = eval(`(function () { ${pac}\n return FindProxyForURL; })()`);
    const result = func('http://www.example.com/', 'www.example.com');
    return result.should.equal('PROXY 127.0.0.1:8888');
  });
  it('should limit 0.0.0.0/0 to IPv4 literals in compressed scripts', function() {
    const profiles = {
      '+auto': {
        name: 'auto',
        profileType: 'SwitchProfile',
        defaultProfileName: 'proxy',
        rules: [{profileName: 'direct', condition: {
          conditionType: 'IpCondition', ip: '0.0.0.0', prefixLength: 0
        }}]
      },
      '+proxy': {...options['+proxy'], bypassList: []}
    };
    const pac = PacGenerator.compress(PacGenerator.script(profiles, 'auto')).print_to_string();
    const findProxy = eval(`(function () { ${pac}\n return FindProxyForURL; })()`);
    findProxy('http://node42/', 'node42').should.equal('PROXY 127.0.0.1:8888');
    findProxy('http://[2001:db8::1]/', '2001:db8::1').should.equal('PROXY 127.0.0.1:8888');
    findProxy('http://192.0.2.1/', '192.0.2.1').should.equal('DIRECT');
  });
  return it('should be able to compress pac scripts', function() {
    const ast = PacGenerator.script(options, 'auto');
    const pac = PacGenerator.compress(ast).print_to_string();
    pac.should.not.be.empty;
    const func = eval(`(function () { ${pac}\n return FindProxyForURL; })()`);
    const result = func('http://www.example.com/', 'www.example.com');
    return result.should.equal('PROXY 127.0.0.1:8888');
  });
});
