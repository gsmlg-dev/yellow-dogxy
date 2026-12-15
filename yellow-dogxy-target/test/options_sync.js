const chai = require('chai');
const should = chai.should();
const sinon = require('sinon');
chai.use(require('sinon-chai'));

describe('OptionsSync', function() {
  const OptionsSync = require('../src/options_sync');
  const Storage = require('../src/storage');
  const Log = require('../src/log');
  const Promise = require('bluebird');

  before(() => // Silence storage and sync logging.
  sinon.stub(Log, 'log'));

  after(() => Log.log.restore());

  const hookPostBasic = (func, hook) => (function() {
    const result = func.apply(this, arguments);
    hook.apply(this, arguments);
    return result;
  });

  const hookPost = function(...args) {
    let hook;
    if (args.length === 2) {
      let func;
      [func, hook] = Array.from(args);
      return hostPostBasic(func, hook);
    } else {
      let method, obj;
      [obj, method, hook] = Array.from(args);
      return obj[method] = hookPostBasic(obj[method], hook);
    }
  };

  describe('#merge', function() {
    const sync = new OptionsSync();
    it('should choose the one with newer revision', function() {
      const newVal = {revision: '2'};
      const oldVal = {revision: '1'};
      return sync.merge('example', newVal, oldVal).should.equal(newVal);
    });
    it('should use oldVal when sync is disabled in newVal', function() {
      const newVal = {revision: '2', is: 'newVal', syncOptions: 'disabled'};
      const oldVal = {revision: '1', is: 'oldVal'};
      return sync.merge('example', newVal, oldVal).should.equal(oldVal);
    });
    it('should use oldVal when sync is disabled in oldVal', function() {
      const newVal = {revision: '2', is: 'newVal'};
      const oldVal = {revision: '1', is: 'oldVal', syncOptions: 'disabled'};
      return sync.merge('example', newVal, oldVal).should.equal(oldVal);
    });
    it('should favor oldVal when revisions are equal', function() {
      const newVal = {revision: '1', is: 'newVal'};
      const oldVal = {revision: '1', is: 'oldVal'};
      return sync.merge('example', newVal, oldVal).should.equal(oldVal);
    });
    it('should favor oldVal when newVal deeply equals oldVal', function() {
      const newVal = {they: 'are', the: 'same'};
      const oldVal = {they: 'are', the: 'same'};
      return sync.merge('example', newVal, oldVal).should.equal(oldVal);
    });
    return it('should choose newVal when newVal is different', function() {
      const newVal = {they: 'are', not: 'equal'};
      const oldVal = {they: 'are', not: 'identical'};
      return sync.merge('example', newVal, oldVal).should.equal(newVal);
    });
  });

  describe('#requestPush', function() {
    const unlimited = new OptionsSync.TokenBucket();

    it('retries a throttled push without the Node-only removeTokens callback', async function() {
      const storage = new Storage();
      const bucket = new OptionsSync.TokenBucket(1, 1, 1000);
      sinon.stub(bucket, 'removeTokens').throws(new Error('process is not defined'));
      const sync = new OptionsSync(storage, bucket);
      sync.requestPush({a: 1});
      clearTimeout(sync._timeout);
      sync._doPush();
      clearTimeout(sync._timeout);
      sync.pendingChanges().should.eql({a: 1});
      bucket.content = 1;
      await sync._doPush();
      (await storage.get('a')).should.eql({a: 1});
    });

    it('should store pendingChanges', function() {
      const sync = new OptionsSync();
      sync.enabled = false;
      sync.requestPush({a: 1});
      return sync.pendingChanges().should.eql({a: 1});
    });
    it('should schedule storage write', function(done) {
      const check = function() {
        if ((storage.set.callCount === 0) || (storage.remove.callCount === 0)) { return; }
        storage.set.should.have.been.calledOnce.and.calledWith({b: 1});
        storage.remove.should.have.been.calledOnce.and.calledWith(['a']);
        return done();
      };

      var storage = new Storage();
      storage.set({a: 1});
      hookPost(storage, 'set', check);
      hookPost(storage, 'remove', check);

      sinon.spy(storage, 'set');
      sinon.spy(storage, 'remove');

      const sync = new OptionsSync(storage, unlimited);
      sync.debounce = 0;
      return sync.requestPush({a: undefined, b: 1});
    });

    it('should combine multiple write operations', function(done) {
      const check = function() {
        if ((storage.set.callCount === 0) || (storage.remove.callCount === 0)) { return; }
        storage.set.should.have.been.calledOnce.and.calledWith({c: 1, d: 1});
        storage.remove.should.have.been.calledOnce.and.calledWith(['a', 'b']);
        return done();
      };

      var storage = new Storage();
      storage.set({a: 1, b: 1});
      hookPost(storage, 'set', check);
      hookPost(storage, 'remove', check);

      sinon.spy(storage, 'set');
      sinon.spy(storage, 'remove');

      const sync = new OptionsSync(storage, unlimited);
      sync.debounce = 0;
      sync.requestPush({a: undefined});
      sync.requestPush({b: 2});
      sync.requestPush({b: undefined});
      sync.requestPush({c: 1});
      sync.requestPush({d: 1});
      sync.requestPush({e: 1});
      return sync.requestPush({e: undefined});
    });

    return it('should disable syncing for the profiles if quota is exceeded', function(done) {
      const options = {'+a': {is: 'a', oversized: true}, b: {is: 'b'}};

      const storage = new Storage();
      storage.set = function(changes) {
        for (var key in changes) {
          var value = changes[key];
          if (value.oversized) {
            var err = new Storage.QuotaExceededError();
            err.perItem = true;
            return Promise.reject(err);
          }
        }
        storage.set.should.have.been.calledTwice;
        storage.set.should.have.been.calledWith(options);
        storage.set.should.have.been.calledWith({b: {is: 'b'}});
        options['+a'].syncOptions.should.equal('disabled');
        options['+a'].syncError.reason.should.equal('quotaPerItem');
        done();
        return Promise.resolve();
      };

      sinon.spy(storage, 'set');

      const sync = new OptionsSync(storage, unlimited);
      sync.debounce = 0;
      return sync.requestPush(options);
    });
  });

  describe('#copyTo', function() {
    it('should fetch all items from remote storage', function(done) {
      const remote = new Storage();
      remote.set({a: 1, b: 2, c: 3});

      const storage = new Storage();
      hookPost(storage, 'set', function() {
        storage.set.should.have.been.calledOnce.and.calledWith(
          {a: 1, b: 2, c: 3}
        );
        return done();
      });

      sinon.spy(storage, 'set');

      const sync = new OptionsSync(remote);
      sync.copyTo(storage);
    });

    return it('should merge with local as base', function(done) {
      const check = function() {
        if ((storage.set.callCount === 0) || (storage.remove.callCount === 0)) { return; }
        storage.set.should.have.been.calledOnce.and.calledWith({b: 2, c: 3});
        storage.remove.should.have.been.calledOnce.and.calledWith(['d']);
        return done();
      };

      const remote = new Storage();
      remote.set({a: 1, b: 2, c: 3, d: undefined});

      var storage = new Storage();
      storage.set({a: 1, b: 0, d: 4});

      hookPost(storage, 'set', check);
      hookPost(storage, 'remove', check);

      sinon.spy(storage, 'set');
      sinon.spy(storage, 'remove');

      const sync = new OptionsSync(remote);
      sync.copyTo(storage);
    });
  });

  return describe('#watchAndPull', () => it('should pull changes into local when remote changes', function(done) {
    const check = function() {
      if ((storage.set.callCount === 0) || (storage.remove.callCount === 0)) { return; }
      remote.watch.should.have.been.calledOnce;
      storage.set.should.have.been.calledOnce.and.calledWith({b: 2, c: 3});
      storage.remove.should.have.been.calledOnce.and.calledWith(['d']);
      return done();
    };

    var remote = new Storage();
    hookPost(remote, 'watch', (_, callback) => setTimeout((function() {
      callback({a: 1});
      callback({b: 2});
      callback({c: 3});
      return callback({d: undefined});
    }), 10));

    sinon.spy(remote, 'watch');

    var storage = new Storage();
    storage.set({a: 1, b: 0, d: 4});

    hookPost(storage, 'set', check);
    hookPost(storage, 'remove', check);

    sinon.spy(storage, 'set');
    sinon.spy(storage, 'remove');

    const sync = new OptionsSync(remote);
    sync.pullThrottle = 0;
    return sync.watchAndPull(storage);
  }));
});
