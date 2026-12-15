const {expect} = require('chai');
const sinon = require('sinon');
const fs = require('node:fs');
const vm = require('node:vm');

describe('IoCtrl sync actions', function() {
  let controller;
  const angular = {module: () => ({controller: (name, init) => { controller = init; }})};
  const path = require.resolve('../../yellow-dogxy-web/src/app/controllers/io');
  vm.runInNewContext(fs.readFileSync(path, 'utf8'), {angular});

  for (const action of ['resetOptionsSync', 'disableOptionsSync']) {
    const method = action === 'resetOptionsSync' ? 'resetOptionsSync' : 'setOptionsSync';
    const args = action === 'resetOptionsSync' ? [] : [false];
    let scope, sync, reload;

    beforeEach(function() {
      scope = {};
      sync = sinon.stub().returns(Promise.resolve());
      reload = sinon.spy();
      const root = {applyOptionsConfirm: () => scope.confirmation};
      const target = {state: () => Promise.resolve(), [method]: sync};
      controller(scope, root, {location: {reload}}, null, target);
    });

    it(action + ' leaves sync untouched when saving is cancelled', async function() {
      const cancel = new Error('cancel');
      scope.confirmation = Promise.reject(cancel);
      const error = await scope[action]().catch(err => err);
      expect(error).to.equal(cancel);
      expect(sync.called).to.equal(false);
      expect(reload.called).to.equal(false);
    });

    it(action + ' waits for the save before changing sync and reloading', async function() {
      let save;
      scope.confirmation = new Promise(resolve => { save = resolve; });
      const result = scope[action]();
      expect(sync.called).to.equal(false);
      save();
      await result;
      expect(sync.calledOnce).to.equal(true);
      expect(sync.firstCall.args).to.deep.equal(args);
      expect(reload.calledAfter(sync)).to.equal(true);
    });
  }
});
