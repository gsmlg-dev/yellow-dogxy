const {expect} = require('chai');
const sinon = require('sinon');
const {Promise} = require('yellow-dogxy-target');
const ChromeOptions = require('../src/module/options');

describe('Quick switch', function() {
  const originalChrome = global.chrome;
  afterEach(function() {
    global.chrome = originalChrome;
  });

  it('waits for the active profile when a click wakes the worker', async function() {
    const addListener = sinon.spy();
    global.chrome = {action: {onClicked: {addListener}, setPopup: sinon.spy()}};
    const options = Object.create(ChromeOptions.prototype);
    options.clearBadge = sinon.spy();
    options.applyProfile = sinon.stub().returns(Promise.resolve());
    const startup = Promise.defer();
    ChromeOptions.watchQuickSwitch(startup.promise, console);
    const click = addListener.firstCall.args[0];
    const pending = click({id: 1});
    expect(options.applyProfile.called).to.equal(false);
    options._options = {'-enableQuickSwitch': true, '-quickSwitchProfiles': ['direct', 'proxy']};
    options._currentProfileName = 'direct';
    startup.resolve(options);
    await pending;
    expect(options.applyProfile.callCount).to.equal(1);
    expect(options.applyProfile.firstCall.args).to.deep.equal(['proxy']);
  });
});
