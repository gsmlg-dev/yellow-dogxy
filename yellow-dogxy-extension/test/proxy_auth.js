const {expect} = require('chai');
const sinon = require('sinon');
const ProxyAuth = require('../src/module/proxy/proxy_auth');

describe('ProxyAuth', function() {
  const originalChrome = global.chrome;
  const proxy = {host: 'test.invalid', port: 1234};
  const auth = {username: 'test', password: 'example'};
  let handler, addListener;

  beforeEach(function() {
    addListener = sinon.stub();
    global.chrome = {
      runtime: {},
      webRequest: {
        onAuthRequired: {addListener},
        onCompleted: {addListener: sinon.spy()},
        onErrorOccurred: {addListener: sinon.spy()}
      }
    };
    handler = new ProxyAuth({log: sinon.spy(), error: sinon.spy()});
    handler.setProxies([{name: 'test', fallbackProxy: proxy, auth: {fallbackProxy: auth}}]);
  });

  afterEach(function() {
    global.chrome = originalChrome;
  });

  it('answers Chrome asyncBlocking exactly once, including non-proxy challenges', function() {
    handler.listen();
    const [listener, , spec] = addListener.firstCall.args;
    expect(spec).to.deep.equal(['asyncBlocking']);
    const callback = sinon.spy();
    listener({isProxy: true, requestId: '1', challenger: proxy}, callback);
    listener({isProxy: false, requestId: '2'}, callback);
    expect(callback.callCount).to.equal(2);
    expect(callback.firstCall.args).to.deep.equal([{authCredentials: auth}]);
    expect(callback.secondCall.args).to.deep.equal([{}]);
  });

  it('waits for credentials when the proxy challenge wakes the worker', async function() {
    let start;
    const ready = new Promise(resolve => { start = resolve; });
    handler.setProxies([]);
    handler.listen(ready);
    const callback = sinon.spy();
    const [listener] = addListener.firstCall.args;
    listener({isProxy: true, requestId: 'cold', challenger: proxy}, callback);
    expect(callback.called).to.equal(false);
    handler.setProxies([{name: 'test', fallbackProxy: proxy, auth: {fallbackProxy: auth}}]);
    start();
    await ready;
    expect(callback.calledOnce).to.equal(true);
    expect(callback.firstCall.args).to.deep.equal([{authCredentials: auth}]);
  });

  it('returns a synchronous response on blocking-only browsers', function() {
    addListener.onFirstCall().throws();
    handler.listen();
    const [listener, , spec] = addListener.secondCall.args;
    expect(spec).to.deep.equal(['blocking']);
    expect(listener({isProxy: true, requestId: '1', challenger: proxy}))
      .to.deep.equal({authCredentials: auth});
  });
});
