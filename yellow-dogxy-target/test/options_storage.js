const {expect} = require('chai');
const sinon = require('sinon');
const Promise = require('bluebird');
const Options = require('../src/options');
const OptionsSync = require('../src/options_sync');
const Log = require('../src/log');
const Storage = require('../src/storage');
const PrefixedStorage = require('../../yellow-dogxy-extension/src/module/prefixed_storage');

describe('Options storage', function() {
  const profile = name => ({name, profileType: 'FixedProfile'});
  const settings = {
    schemaVersion: 3,
    '-downloadInterval': 0,
    '-showInspectMenu': true,
    '-showExternalProfile': true,
    '-monitorWebRequests': true
  };
  const proxy = {applyProfile: () => Promise.resolve()};
  let local, remote, state, sync;

  beforeEach(function() {
    sinon.stub(Log, 'log');
    sinon.stub(Log, 'error');
    local = new Storage();
    remote = new Storage();
    state = new PrefixedStorage(local, 'yellowdogxy.local.');
    sync = new OptionsSync(remote, new OptionsSync.TokenBucket());
    sync.transformValue = Options.transformValueForSync;
  });

  afterEach(function() {
    clearTimeout(sync._timeout);
    Log.log.restore();
    Log.error.restore();
  });

  async function start() {
    const options = new Options(null, local, state, Log, sync, proxy);
    await options.ready;
    return options;
  }

  it('retries a failed sync read without replacing local profiles or uploading defaults', async function() {
    const work = {...profile('work'), syncOptions: 'disabled'};
    await local.set({...settings, '+work': work});
    await state.set({currentProfileName: 'work'});
    await remote.set({...settings, '+remote': profile('remote')});
    const get = remote.get.bind(remote);
    remote.get = keys => {
      remote.get = get;
      return Promise.reject(new Error('transient read failure'));
    };
    const options = await start();
    expect(options.currentProfile().name).to.equal('work');
    expect(options.getAll()['+remote']).to.eql(profile('remote'));
    expect((await local.get(null))['+work']).to.eql(work);
    expect(sync.pendingChanges()).not.to.have.property('+proxy');
  });

  it('uses local settings without pushing when sync stays unavailable', async function() {
    await local.set({...settings, '+work': profile('work')});
    remote.get = () => Promise.reject(new Error('offline'));
    const options = await start();
    expect(options.getAll()['+work']).to.eql(profile('work'));
    expect(sync.pendingChanges()).to.eql({});
  });

  it('does not overwrite an unsupported local schema on startup', async function() {
    const newer = {schemaVersion: 99, '+work': profile('work')};
    await local.set(newer);
    sync.enabled = false;
    await start().catch(() => {});
    const stored = await local.get(null);
    expect(stored.schemaVersion).to.equal(99);
    expect(stored['+work']).to.eql(profile('work'));
    expect(stored).not.to.have.property('+proxy');
  });

  it('keeps migration state and the first-run marker when installing defaults', async function() {
    sync.enabled = false;
    await state.set({__mv3Migrated: true});
    const options = await start();
    expect(options.getAll()).to.have.property('+proxy');
    expect(await state.get(['firstRun', '__mv3Migrated'])).to.eql({firstRun: 'new', __mv3Migrated: true});
  });

  it('tracks profiles restored on first run across an offline deletion', async function() {
    sync.enabled = false;
    await remote.set({...settings, '+work': profile('work'), 'yellowdogxy.log': 'remote'});
    const first = await start();
    expect(first.getAll()).to.eql({...settings, '+work': profile('work')});
    expect((await local.get(null))).not.to.have.property('yellowdogxy.log');
    sync.stop();
    await remote.remove('+work');
    sync = new OptionsSync(remote, new OptionsSync.TokenBucket());
    const next = await start();
    expect(next.getAll()).to.eql(settings);
  });

  it('preserves edits to a synced profile that originally had no revision', async function() {
    await remote.set({...settings, '+work': profile('work')});
    await sync.copyTo(local);
    const updated = {...profile('work'), color: '#000000', revision: '2'};
    await local.set({'+work': updated});
    const options = await start();
    expect(options.getAll()['+work']).to.eql(updated);
    expect(sync.pendingChanges()['+work']).to.eql(updated);
  });

  it('excludes runtime data from sync and backups and ignores old remote runtime keys', async function() {
    await local.set({...settings, 'yellowdogxy.log': 'private log'});
    await state.set({inspectUrl: 'local', currentProfileName: 'direct'});
    await remote.set({...settings, 'yellowdogxy.local.inspectUrl': 'remote', 'yellowdogxy.log': 'remote'});
    const options = await start();
    expect(await state.get('inspectUrl')).to.eql({inspectUrl: 'local'});
    expect((await local.get(null))['yellowdogxy.log']).to.equal('private log');
    expect(options.getAll()).to.eql(settings);
    expect(sync.pendingChanges()).to.eql(settings);
  });

  it('keeps local state when resetting from an older backup containing runtime data', async function() {
    sync.enabled = false;
    await local.set({...settings, '+old': profile('old'), 'yellowdogxy.log': 'local'});
    await state.set({__mv3Migrated: true});
    const options = await start();
    await options.reset({...settings, '+new': profile('new'), 'yellowdogxy.log': 'backup'});
    const stored = await local.get(null);
    expect(stored['yellowdogxy.log']).to.equal('local');
    expect(stored['yellowdogxy.local.__mv3Migrated']).to.equal(true);
    expect(stored).not.to.have.property('+old');
    expect(options.getAll()).to.eql({...settings, '+new': profile('new')});
  });

  it('preserves the previous configuration when an import cannot be written', async function() {
    sync.enabled = false;
    await local.set({...settings, '+old': profile('old')});
    const options = await start();
    const set = local.set.bind(local);
    local.set = items => items['+new'] ? Promise.reject(new Error('write failed')) : set(items);
    await options.reset({...settings, '+new': profile('new')}).catch(() => {});
    expect((await local.get(null))['+old']).to.eql(profile('old'));
  });

  it('rejects cyclic imports before changing the saved options', async function() {
    sync.enabled = false;
    await local.set({...settings, '+old': profile('old')});
    const options = await start();
    const cycle = {name: 'loop', profileType: 'VirtualProfile', defaultProfileName: 'loop'};
    const error = await options.reset({...settings, '+loop': cycle}).catch(err => err);
    expect(error).to.be.an.instanceOf(Error);
    expect((await local.get(null))['+old']).to.eql(profile('old'));
  });

  it('does not erase local profiles when forced download fails', async function() {
    sync.enabled = false;
    await local.set({...settings, '+work': profile('work')});
    await state.set({syncOptions: 'conflict'});
    const options = await start();
    remote.get = () => Promise.reject(new Error('offline'));
    const error = await options.setOptionsSync(true, {force: true}).catch(err => err);
    expect(error).to.be.an.instanceOf(Error);
    expect((await local.get(null))['+work']).to.eql(profile('work'));
    expect(await state.get('syncOptions')).to.eql({syncOptions: 'conflict'});
  });

  it('replaces only options when downloading a remote copy', async function() {
    sync.enabled = false;
    await local.set({...settings, '+work': profile('work')});
    await state.set({syncOptions: 'conflict', __mv3Migrated: true});
    await remote.set({...settings, '+home': profile('home'), 'yellowdogxy.local.__mv3Migrated': false});
    const options = await start();
    await options.setOptionsSync(true, {force: true});
    expect(await state.get('__mv3Migrated')).to.eql({__mv3Migrated: true});
    expect(options.getAll()).to.eql({...settings, '+home': profile('home')});
  });

  it('mirrors offline deletions only for unchanged, previously synced profiles', async function() {
    const old = {...profile('old'), revision: '1'};
    const synced = {...settings, '+old': old, '+plain': profile('plain'), '+edited': profile('edited')};
    await local.set(synced);
    await remote.set(synced);
    await sync.copyTo(local);
    await remote.remove(['+old', '+plain', '+edited']);
    await local.set({
      '+edited': {...profile('edited'), revision: '2'},
      '+new': profile('new'),
      '+private': {...profile('private'), syncOptions: 'disabled'}
    });
    sync = new OptionsSync(remote, new OptionsSync.TokenBucket());
    const options = await start();
    expect(options.getAll()).not.to.have.property('+old');
    expect(options.getAll()).not.to.have.property('+plain');
    expect(options.getAll()['+edited'].revision).to.equal('2');
    expect(options.getAll()).to.have.property('+new');
    expect(options.getAll()).to.have.property('+private');
    expect(sync.pendingChanges()).not.to.have.property('+old');
  });

  it('preserves synced profiles if the entire remote copy is cleared', async function() {
    await remote.set({...settings, '+work': profile('work')});
    await sync.copyTo(local);
    await remote.remove();
    await sync.copyTo(local);
    const stored = await local.get(null);
    expect(stored['+work']).to.eql(profile('work'));
    expect(stored.schemaVersion).to.equal(3);
  });

  it('upgrades schemaVersion 2 switch rules and removes obsolete condition flags', async function() {
    sync.enabled = false;
    await local.set({
      schemaVersion: 2,
      '-showConditionTypes': 1,
      '-exportLegacyRuleList': true,
      '+proxy': profile('proxy'),
      '+auto switch': {
        name: 'auto switch',
        profileType: 'SwitchProfile',
        defaultProfileName: 'direct',
        rules: [
          {profileName: 'proxy', condition: {conditionType: 'HostWildcardCondition', pattern: '*.openai.com|api.example.com'}},
          {profileName: 'direct', condition: {conditionType: 'HostWildcardCondition', pattern: '10.1.2.3'}},
          {profileName: 'proxy', condition: {conditionType: 'HostWildcardCondition', pattern: 'foo*bar.com'}},
          {profileName: 'direct', condition: {conditionType: 'IpCondition', ip: '192.168.0.0', prefixLength: 16}},
          {profileName: 'proxy', condition: {conditionType: 'UrlRegexCondition', pattern: '^https://'}},
          {profileName: 'proxy', condition: {conditionType: 'FalseCondition', pattern: '*.disabled.com'}}
        ]
      }
    });
    const options = await start();
    const all = options.getAll();
    expect(all.schemaVersion).to.equal(3);
    expect(all).not.to.have.property('-showConditionTypes');
    expect(all).not.to.have.property('-exportLegacyRuleList');
    const sw = all['+auto switch'];
    expect(sw.rules).to.eql([
      {profileName: 'proxy', condition: {conditionType: 'DomainSuffixCondition', pattern: 'openai.com'}},
      {profileName: 'proxy', condition: {conditionType: 'DomainCondition', pattern: 'api.example.com'}},
      {profileName: 'direct', condition: {conditionType: 'IpCondition', ip: '10.1.2.3', prefixLength: 32}},
      {profileName: 'direct', condition: {conditionType: 'IpCondition', ip: '192.168.0.0', prefixLength: 16}}
    ]);
    expect(sw.builtinRules).to.eql({
      local: {enabled: true, profileName: 'direct'},
      privateNetwork: {enabled: true, profileName: 'direct'}
    });
  });
});
