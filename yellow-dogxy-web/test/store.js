const {expect} = require('chai');
const defaultOptions = require('../../yellow-dogxy-target/src/default_options');
const Options = require('../../yellow-dogxy-target/src/options');
const {Store, preparePatch, changedKeys, validUrl, parseBackup} = require('../src/options/store.ts');
const {Profiles, removeProfile, setProxy, setAuth, nameError, bypassList} = require('../src/options/model.ts');

describe('Options drafts', function() {
  let saved, draft;
  beforeEach(function() {
    saved = defaultOptions();
    draft = structuredClone(saved);
  });

  it('produces a patch understood by the existing service worker without touching other options', function() {
    const latest = structuredClone(saved);
    latest['-confirmDeletion'] = false;
    draft['+proxy'].fallbackProxy.port = 8888;
    draft['+work'] = Profiles.create('work', 'FixedProfile');
    draft['-quickSwitchProfiles'] = ['direct', 'work'];
    delete draft['+auto switch'];
    const delta = preparePatch(saved, draft, latest);
    const backend = Object.create(Options.prototype);
    backend.log = {method() {}};
    backend._options = latest;
    backend._setOptions = changes => changes;
    const result = backend.patch(JSON.parse(JSON.stringify(delta)));
    expect(result['+proxy'].revision).to.be.a('string');
    expect(result['+work'].name).to.equal('work');
    expect(result['+auto switch']).to.equal(undefined);
    expect(result['-quickSwitchProfiles']).to.deep.equal(['direct', 'work']);
    expect(result).not.to.have.property('-confirmDeletion');
    expect(draft['+proxy']).not.to.have.property('revision');
    expect(saved['+proxy'].fallbackProxy.port).to.equal(8080);
  });

  it('skips unchanged options and does not overwrite another edit to the same profile', function() {
    expect(preparePatch(saved, draft, saved)).to.deep.equal({});
    draft['+proxy'].fallbackProxy.port = 443;
    const latest = structuredClone(saved);
    latest['+proxy'].fallbackProxy.host = 'other.example';
    expect(() => preparePatch(saved, draft, latest)).to.throw('ui_conflict');
  });

  it('rejects invalid proxy endpoints and incomplete credentials', function() {
    const p = draft['+proxy'];
    for (const port of [0, -1, 65536, 4.5, NaN]) {
      p.fallbackProxy.port = port;
      expect(() => preparePatch(saved, draft, saved)).to.throw('ui_invalidPort');
    }
    p.fallbackProxy.port = 443;
    p.fallbackProxy.host = 'https://proxy.example';
    expect(() => preparePatch(saved, draft, saved)).to.throw('ui_invalidHost');
    p.fallbackProxy.host = '::1';
    p.auth = {fallbackProxy: {username: '', password: ''}};
    expect(() => preparePatch(saved, draft, saved)).to.throw('ui_authRequired');
  });

  it('only removes auth for a protocol when it is disabled or changes to SOCKS', function() {
    const p = draft['+proxy'];
    setProxy(p, 'proxyForHttps', 'https');
    const auth = {username: 'demo', password: 'example'};
    setAuth(p, 'fallbackProxy', auth);
    setAuth(p, 'proxyForHttps', auth);
    setProxy(p, 'proxyForHttps', 'socks5');
    expect(p.auth).to.deep.equal({fallbackProxy: auth});
    setProxy(p, 'fallbackProxy', '');
    expect(p).not.to.have.property('fallbackProxy');
    expect(p).not.to.have.property('auth');
    expect(p.proxyForHttps.scheme).to.equal('socks5');
  });

  it('keeps schemes and addresses intact when pasting a bypass list', function() {
    const text = 'https://*.test:443, foo.example;\r\n [::1]\n10.0.0.0/8';
    expect(bypassList(text).map(item => item.pattern)).to.deep.equal(['https://*.test:443', 'foo.example', '[::1]', '10.0.0.0/8']);
  });

  it('disallows duplicate or reserved names and preserves hidden profiles', function() {
    expect(nameError(saved, 'system')).to.equal('options_profileNameConflict');
    expect(nameError(saved, 'proxy')).to.equal('options_profileNameConflict');
    expect(nameError(saved, '__list')).to.equal('options_profileNameReserved');
    expect(nameError(saved, '_work')).to.equal('');
  });

  it('blocks deletion of referenced profiles and cleans up startup and quick switch', function() {
    expect(() => removeProfile(draft, 'proxy')).to.throw('auto switch');
    draft['-startupProfileName'] = 'auto switch';
    draft['-quickSwitchProfiles'] = ['auto switch', 'direct'];
    removeProfile(draft, 'auto switch');
    expect(draft['-quickSwitchProfiles']).to.deep.equal(['direct']);
    expect(draft['-startupProfileName']).to.equal('');
    expect(changedKeys(saved, draft)).to.have.members(['-quickSwitchProfiles', '+auto switch']);
  });

  it('guards the minimum quick switch size', function() {
    draft['-enableQuickSwitch'] = true;
    draft['-quickSwitchProfiles'] = ['direct'];
    expect(() => preparePatch(saved, draft, saved)).to.throw('options_cycledProfilesTooFew');
  });

  it('can remove a profile from a legacy backup with no quick switch settings', function() {
    delete saved['-quickSwitchProfiles'];
    const options = parseBackup(JSON.stringify(saved));
    removeProfile(options, 'auto switch');
    expect(changedKeys(saved, options)).to.deep.equal(['+auto switch']);
    options['-enableQuickSwitch'] = true;
    expect(() => preparePatch(saved, options, saved)).to.throw('options_cycledProfilesTooFew');
  });

  it('allows file URLs only for an unreferenced PAC profile', function() {
    expect(validUrl('https://example.com/list')).to.equal(true);
    expect(validUrl('file:///proxy.pac')).to.equal(false);
    expect(validUrl('file:///proxy.pac', true)).to.equal(true);
    draft['+pac'] = Profiles.create('pac', 'PacProfile');
    draft['+pac'].pacUrl = 'file:///proxy.pac';
    draft['+auto switch'].defaultProfileName = 'pac';
    expect(() => preparePatch(saved, draft, saved)).to.throw('options_pacUrlFileDisabled');
  });
});

describe('Options sync and other actions requiring saved settings', function() {
  let store, calls;
  beforeEach(function() {
    store = new Store();
    store.saved = defaultOptions();
    store.draft = structuredClone(store.saved);
    store.draft['-confirmDeletion'] = false;
    calls = [];
    store.load = async () => calls.push('reload');
  });

  for (const method of ['resetOptionsSync', 'disableOptionsSync']) {
    it(method + ' leaves sync untouched on cancellation', async function() {
      const done = await store.afterSave(async () => false, async () => calls.push(method));
      expect(done).to.equal(false);
      expect(calls).to.deep.equal([]);
    });

    it(method + ' waits for a successful save before changing sync and reloading', async function() {
      let resolve;
      const pending = new Promise(accept => { resolve = accept; });
      store.save = async () => { await pending; calls.push('save'); };
      const action = store.afterSave(async () => true, async () => calls.push(method));
      await Promise.resolve();
      expect(calls).to.deep.equal([]);
      resolve();
      expect(await action).to.equal(true);
      expect(calls).to.deep.equal(['save', method, 'reload']);
    });
  }

  it('does not continue after a failed save', async function() {
    store.save = async () => { throw new Error('failed'); };
    const error = await store.afterSave(async () => true, async () => calls.push('sync')).catch(error => error);
    expect(error.message).to.equal('failed');
    expect(calls).to.deep.equal([]);
  });
});

describe('Backup import', function() {
  it('reads JSON and existing base64 backups without losing Unicode', function() {
    const data = {...defaultOptions(), '-label': '例子'};
    const text = JSON.stringify(data);
    expect(parseBackup(' \n' + text)).to.deep.equal(data);
    expect(parseBackup(Buffer.from(text).toString('base64'))).to.deep.equal(data);
  });

  it('rejects incomplete backups before reset', function() {
    for (const invalid of ['{}', 'not a backup', '{"schemaVersion":2}', '{"schemaVersion":2,"+work":{}}']) {
      expect(() => parseBackup(invalid)).to.throw('options_importFormatError');
    }
  });

  it('rejects malformed nested fields before they can replace editable settings', function() {
    for (const corrupt of [
      options => { options['+proxy'].bypassList = 'localhost'; },
      options => { options['+proxy'].fallbackProxy = {scheme: 1}; },
      options => { options['+auto switch'].rules = {}; },
      options => { delete options['+auto switch'].rules[0].condition; },
      options => { options['+auto switch'].rules[0].condition.pattern = {}; },
      options => { options['+auto switch'].builtinRules = {local: {enabled: 'yes', profileName: 'direct'}}; },
      options => { options['-quickSwitchProfiles'] = ['proxy', null]; }
    ]) {
      const data = defaultOptions();
      corrupt(data);
      expect(() => parseBackup(JSON.stringify(data))).to.throw('options_importFormatError');
    }
  });
});
