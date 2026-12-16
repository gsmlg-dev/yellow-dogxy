const {expect} = require('chai');
const {getAll} = require('../src/options/services/background.ts');
const {Store} = require('../src/options/store.ts');
const defaults = require('../../yellow-dogxy-target/src/default_options');

describe('Configuration readback', function() {
  it('keeps runtime data out of backups even when a previous worker is still running', async function() {
    const original = global.chrome;
    const options = defaults();
    const result = {...options, 'yellowdogxy.local.firstRun': 'new', 'yellowdogxy.log': 'private', config: 'old'};
    global.chrome = {runtime: {sendMessage: async () => ({result})}};
    try {
      expect(await getAll()).to.deep.equal(options);
    } finally {
      global.chrome = original;
    }
  });

  it('reflects storage changes and deletions when there is no local draft', function() {
    const store = new Store();
    store.accept(defaults());
    expect(store.receive({'yellowdogxy.log': {newValue: 'private'}})).to.equal(false);
    expect(store.receive({'+auto switch': {}, '-confirmDeletion': {newValue: false}})).to.equal(true);
    expect(store.draft).not.to.have.property('+auto switch');
    expect(store.draft['-confirmDeletion']).to.equal(false);
    expect(store.dirty).to.equal(false);
  });

  it('preserves edits when an external change arrives', function() {
    const store = new Store();
    store.accept(defaults());
    store.draft['+proxy'].fallbackProxy.port = 443;
    expect(store.receive({'+proxy': {newValue: defaults()['+proxy']}})).to.equal(false);
    expect(store.draft['+proxy'].fallbackProxy.port).to.equal(443);
  });
});
