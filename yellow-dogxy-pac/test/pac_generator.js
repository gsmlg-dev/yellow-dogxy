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
        {
          profileName: 'proxy',
          condition: {conditionType: 'DomainCondition', pattern: 'www.example.com'}
        },
        {
          profileName: 'proxy',
          condition: {conditionType: 'DomainSuffixCondition', pattern: 'openai.com'}
        }
      ],
      builtinRules: {
        local: {enabled: true, profileName: 'direct'},
        privateNetwork: {enabled: true, profileName: 'direct'}
      }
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
    func('https://www.example.com/', 'www.example.com').should.equal('PROXY 127.0.0.1:8888');
    func('https://api.openai.com/', 'api.openai.com').should.equal('PROXY 127.0.0.1:8888');
    func('http://localhost:3000/', 'localhost').should.equal('DIRECT');
    return func('http://192.168.1.10/', '192.168.1.10').should.equal('DIRECT');
  });

  it('should evaluate custom rules before built-in local and private network rules', function() {
    const profiles = {
      '+auto': {
        name: 'auto',
        profileType: 'SwitchProfile',
        defaultProfileName: 'proxy',
        rules: [
          {profileName: 'proxy', condition: {conditionType: 'DomainCondition', pattern: '192.168.1.50'}}
        ],
        builtinRules: {
          local: {enabled: true, profileName: 'direct'},
          privateNetwork: {enabled: true, profileName: 'direct'}
        }
      },
      '+proxy': {...options['+proxy'], bypassList: []}
    };
    const pac = PacGenerator.compress(PacGenerator.script(profiles, 'auto')).print_to_string();
    const findProxy = eval(`(function () { ${pac}\n return FindProxyForURL; })()`);
    findProxy('http://192.168.1.50/', '192.168.1.50').should.equal('PROXY 127.0.0.1:8888');
    findProxy('http://192.168.1.1/', '192.168.1.1').should.equal('DIRECT');
    findProxy('http://10.0.0.1/', '10.0.0.1').should.equal('DIRECT');
    findProxy('http://172.16.0.1/', '172.16.0.1').should.equal('DIRECT');
    findProxy('http://localhost:8000/', 'localhost').should.equal('DIRECT');
    return findProxy('https://example.org/', 'example.org').should.equal('PROXY 127.0.0.1:8888');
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
    return findProxy('http://192.0.2.1/', '192.0.2.1').should.equal('DIRECT');
  });

  return it('should be able to compress pac scripts', function() {
    const ast = PacGenerator.script(options, 'auto');
    const pac = PacGenerator.compress(ast).print_to_string();
    pac.should.not.be.empty;
    const func = eval(`(function () { ${pac}\n return FindProxyForURL; })()`);
    return func('https://www.example.com/', 'www.example.com').should.equal('PROXY 127.0.0.1:8888');
  });
});
