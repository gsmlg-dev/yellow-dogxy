const {expect} = require('chai');
const {Profiles} = require('yellow-dogxy-pac');
const {Options} = require('yellow-dogxy-target');
const upgrade = require('../src/module/upgrade');
const SettingsProxyImpl = require('../src/module/proxy/proxy_impl_settings');

describe('Fixed profile bypass defaults', function() {
  it('uses the same Chrome rules for the initial, new and legacy example profiles', function() {
    const settings = Object.create(SettingsProxyImpl.prototype);
    const options = Options.prototype.getDefaultOptions();
    const proxy = options['+proxy'];
    const created = Profiles.create('new', 'FixedProfile');
    const legacy = upgrade({config: '{}'}, {upgrade_profile_auto: 'auto'});
    expect(proxy.bypassList).to.eql(created.bypassList);
    expect(legacy['+Example Profile'].bypassList).to.eql(created.bypassList);
    const value = settings._fixedProfileConfig(proxy);
    expect(value.rules.bypassList).to.eql([
      '127.0.0.1', '[::1]', 'localhost', '192.168.0.0/16', '172.16.0.0/12', '10.0.0.0/8',
      '169.254.0.0/16', '198.18.0.0/15', 'fc00::/7', 'fe80::/10'
    ]);
    expect(settings.parseExternalProfile({value}, options)).to.equal(proxy);
  });
});

describe('SettingsProxyImpl PAC metadata', function() {
  const settings = Object.create(SettingsProxyImpl.prototype);

  function parse(data, options) {
    return settings.parseExternalProfile({value: {mode: 'pac_script', pacScript: {data}}}, options);
  }

  it('round trips Unicode, JSON escapes and comment delimiters in names', function() {
    const profile = Profiles.create('中文 "a" \\ */ test', 'SwitchProfile');
    profile.revision = 'abc';
    const options = {['+' + profile.name]: profile};
    const data = settings.getProfilePacScript(profile, profile, options);
    expect(parse(data, options)).to.equal(profile);
  });

  it('recognizes the default switch profile without a revision', function() {
    const profile = Profiles.create('auto switch', 'SwitchProfile');
    const options = {'+auto switch': profile};
    const data = settings.getProfilePacScript(profile, profile, options);
    expect(parse(data, options)).to.equal(profile);
  });

  it('keeps deleted or stale profiles as external scripts', function() {
    const profile = Profiles.create('old', 'SwitchProfile');
    const data = '/*YellowDogxyProfile*"old"*abc*/function FindProxyForURL() { return "DIRECT"; }';
    profile.revision = 'def';
    expect(parse(data, {}).pacScript).to.equal(data);
    expect(parse(data, {'+old': profile}).pacScript).to.equal(data);
  });

  it('does not treat JSON objects in an external header as profiles', function() {
    const data = '/*YellowDogxyProfile*{"name":"old","revision":"abc"}*abc*/var FindProxyForURL;';
    expect(parse(data, {}).pacScript).to.equal(data);
  });

  it('keeps a revision containing comment delimiters inside the header', function() {
    const profile = Profiles.create('imported', 'SwitchProfile');
    profile.revision = 'abc*/def';
    const options = {'+imported': profile};
    const data = settings.getProfilePacScript(profile, profile, options);
    expect(data).not.to.contain('*/def');
    expect(parse(data, options)).to.equal(profile);
  });
});
