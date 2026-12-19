const {expect} = require('chai');
const initial = require('../../yellow-dogxy-target/src/default_options');
const {Profiles, move, results, removeProfile} = require('../src/options/model.ts');
const {applySource, attachment, conditionError, fallbackOwner, switchText, toggleList} = require('../src/options/rules.ts');
const {preparePatch} = require('../src/options/store.ts');

describe('Switch profile editor', function() {
  let options, profile;
  beforeEach(function() {
    options = initial();
    profile = options['+auto switch'];
  });

  it('rejects direct and indirect cycles without losing the rules and accepts corrected source', function() {
    const parent = options['+parent'] = Profiles.create('parent', 'VirtualProfile');
    parent.defaultProfileName = profile.name;
    const text = switchText(options, profile);
    for (const name of [profile.name, 'parent']) {
      expect(() => applySource(text.replace('+proxy', '+' + name), profile, options)).to.throw('circularReference');
      expect(switchText(options, profile)).to.equal(text);
    }
    applySource(text.replace('+proxy', '+direct'), profile, options);
    expect(profile.rules[1].profileName).to.equal('direct');
    expect(results(options, profile).map(p => p.name)).to.have.members(['proxy', 'direct']);
  });

  it('keeps invalid source from changing a working profile', function() {
    const text = switchText(options, profile);
    for (const invalid of [
      text.replace('+proxy', '+system'), text.replace('+proxy', '+missing'),
      text.replace('@with result', ''), text.replace('* +direct', ''), text.replace('+proxy', '')
    ]) {
      expect(() => applySource(invalid, profile, options)).to.throw();
      expect(switchText(options, profile)).to.equal(text);
    }
  });

  it('round-trips notes, order and fallback separately from an attached list', function() {
    toggleList(options, profile, true);
    const list = attachment(options, profile);
    list.matchProfileName = 'proxy';
    list.ruleList = '[YellowDogxy Conditions]\n*.example.net';
    profile.rules[0].note = 'first';
    move(profile.rules, 0, 1);
    const text = switchText(options, profile);
    expect(text).not.to.include('__ruleListOf_');
    applySource(text.replace('* +direct', '* +proxy'), profile, options);
    expect(profile.rules[1].note).to.equal('first');
    expect(fallbackOwner(options, profile)).to.equal(list);
    expect(list.defaultProfileName).to.equal('proxy');
    expect(profile.defaultProfileName).to.equal(list.name);
    toggleList(options, profile, false);
    expect(profile.defaultProfileName).to.equal('proxy');
    expect(attachment(options, profile).ruleList).to.include('*.example.net');
    removeProfile(options, profile.name);
    expect(attachment(options, profile)).to.equal(undefined);
  });

  it('rejects an attached list referring back to its owner', function() {
    toggleList(options, profile, true);
    const list = attachment(options, profile);
    list.ruleList = '[YellowDogxy Conditions]\n@with result\n* +auto switch';
    expect(() => preparePatch(initial(), options, initial())).to.throw();
  });

  it('guards domain, domain suffix, IP CIDR, and rejects unsupported condition types', function() {
    expect(conditionError({conditionType: 'DomainCondition', pattern: 'example.com'})).to.equal('');
    expect(conditionError({conditionType: 'DomainCondition', pattern: '*.example.com'})).to.equal('ui_invalidDomain');
    expect(conditionError({conditionType: 'DomainCondition', pattern: 'https://example.com'})).to.equal('ui_invalidDomain');
    expect(conditionError({conditionType: 'DomainSuffixCondition', pattern: 'openai.com'})).to.equal('');
    expect(conditionError({conditionType: 'DomainSuffixCondition', pattern: '*.openai.com'})).to.equal('');
    expect(conditionError({conditionType: 'DomainSuffixCondition', pattern: 'foo.*.com'})).to.equal('ui_invalidDomain');
    expect(conditionError({conditionType: 'IpCondition', ip: '192.168.0.0/16'})).to.equal('');
    expect(conditionError({conditionType: 'IpCondition', ip: '255.2.3.4/33'})).to.equal('ui_invalidIp');
    expect(conditionError({conditionType: 'IpCondition', ip: ''})).to.equal('ui_missingPattern');
    expect(conditionError({conditionType: 'UrlRegexCondition', pattern: '.*'})).to.equal('ui_unsupportedCondition');
    expect(conditionError({conditionType: 'LocalCondition'})).to.equal('ui_unsupportedCondition');
  });

  it('rejects built-in Local and Private rules in Switch Source editor', function() {
    const text = '[YellowDogxy Conditions]\n@with result\n\nLocal: +direct\n\n* +direct';
    expect(() => applySource(text, profile, options)).to.throw('ui_unsupportedCondition');
  });

  it('normalizes pasted *.domain suffix patterns and IP ranges on save without mutating draft', function() {
    profile.rules[0].condition = {conditionType: 'IpCondition', ip: '10.0.0.0/8'};
    profile.rules[1].condition = {conditionType: 'DomainSuffixCondition', pattern: '*.OpenAI.com'};
    const delta = preparePatch(initial(), options, initial());
    expect(delta['+auto switch'][1].rules[0].condition).to.deep.equal({
      conditionType: 'IpCondition', ip: '10.0.0.0', prefixLength: 8
    });
    expect(delta['+auto switch'][1].rules[1].condition).to.deep.equal({
      conditionType: 'DomainSuffixCondition', pattern: 'openai.com'
    });
    expect(profile.rules[0].condition.ip).to.equal('10.0.0.0/8');
  });
});
