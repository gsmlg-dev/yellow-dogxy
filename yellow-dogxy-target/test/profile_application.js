const {expect} = require('chai');
const sinon = require('sinon');
const {Options, Storage, Log, Promise} = require('..');
const defaults = require('../src/default_options');

describe('Profile application', function() {
  let local, state, session, proxy, config;

  function start() {
    return new Options(null, local, state, Log, null, proxy, session);
  }

  beforeEach(async function() {
    sinon.stub(Log, 'log');
    local = new Storage();
    state = new Storage();
    session = new Storage();
    proxy = {applyProfile: sinon.stub().returns(Promise.resolve())};
    config = defaults();
    config['-startupProfileName'] = 'direct';
    config['-downloadInterval'] = -1;
    await local.set(config);
  });

  afterEach(() => Log.log.restore());

  it('publishes a selection only after the browser accepts it', async function() {
    const options = start();
    await options.ready;
    const notify = sinon.spy(options, 'currentProfileChanged');
    proxy.applyProfile.returns(Promise.reject(new Error('rejected')));
    const error = await options.applyProfile('proxy').catch(err => err);
    expect(error.message).to.equal('rejected');
    expect(options.currentProfile().name).to.equal('direct');
    expect((await state.get('currentProfileName')).currentProfileName).to.equal('direct');
    expect(notify.called).to.equal(false);
  });

  it('restores selection and temporary rules on worker wake, not on browser restart', async function() {
    const first = start();
    await first.ready;
    await first.applyProfile('proxy');
    await first.addTempRule('example.org', 'direct');
    const next = start();
    await next.ready;
    expect(next.currentProfile().name).to.equal('proxy');
    expect(next.queryTempRule('example.org')).to.equal('direct');
    const applied = proxy.applyProfile.lastCall.args[0];
    expect(applied.defaultProfileName).to.equal('proxy');
    expect(applied.rules[0].condition).to.eql({
      conditionType: 'DomainSuffixCondition',
      pattern: 'example.org'
    });
    await session.remove();
    const restarted = start();
    await restarted.ready;
    expect(restarted.currentProfile().name).to.equal('direct');
    expect(restarted.queryTempRule('example.org')).to.equal(null);
  });

  it('keeps the last valid subscription when an update introduces a cycle', async function() {
    const rules = {
      name: 'rules', profileType: 'RuleListProfile', format: 'Switchy',
      defaultProfileName: 'direct', matchProfileName: 'proxy',
      sourceUrl: 'https://example.invalid/rules', ruleList: 'example.org'
    };
    await local.set({'+rules': rules});
    const options = start();
    await options.ready;
    options.fetchUrl = sinon.stub().returns(Promise.resolve(
      '[YellowDogxy Conditions]\n@with result\nexample.com +rules\n* +direct'));
    const result = await options.updateProfile('rules');
    expect(result['+rules'].name).to.equal('ProfileCycleError');
    expect(options.profile('rules').ruleList).to.equal('example.org');
    expect((await local.get('+rules'))['+rules'].ruleList).to.equal('example.org');
  });

  it('rejects a circular edit without changing memory or storage', async function() {
    const options = start();
    await options.ready;
    const patch = {'+auto switch': {defaultProfileName: ['direct', 'auto switch']}};
    const error = await Promise.try(() => options.patch(patch)).catch(err => err);
    expect(error.name).to.equal('ProfileCycleError');
    expect(options.profile('auto switch').defaultProfileName).to.equal('direct');
    expect((await local.get('+auto switch'))['+auto switch'].defaultProfileName).to.equal('direct');
  });

  it('does not keep a rejected temporary rule in memory or the session', async function() {
    const options = start();
    await options.ready;
    await options.addTempRule('example.org', 'proxy');
    proxy.applyProfile.returns(Promise.reject(new Error('failed')));
    const err = await options.addTempRule('example.org', 'direct').catch(error => error);
    expect(err.message).to.equal('failed');
    expect(options.queryTempRule('example.org')).to.equal('proxy');
    proxy.applyProfile.returns(Promise.resolve());
    const next = start();
    await next.ready;
    expect(next.queryTempRule('example.org')).to.equal('proxy');
  });

  it('creates an IpCondition temporary rule when given an IP literal', async function() {
    const options = start();
    await options.ready;
    await options.addTempRule('192.168.1.50', 'proxy');
    expect(options.queryTempRule('192.168.1.50')).to.equal('proxy');
    const applied = proxy.applyProfile.lastCall.args[0];
    expect(applied.rules[0].condition).to.eql({
      conditionType: 'IpCondition',
      ip: '192.168.1.50',
      prefixLength: 32
    });
  });
});
