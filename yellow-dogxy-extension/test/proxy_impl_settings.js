const {expect} = require('chai');
const {Profiles} = require('yellow-dogxy-pac');
const SettingsProxyImpl = require('../src/module/proxy/proxy_impl_settings');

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
