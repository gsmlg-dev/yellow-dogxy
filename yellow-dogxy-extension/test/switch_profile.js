const {expect} = require('chai');
const fs = require('node:fs');
const {createRequire} = require('node:module');
const vm = require('node:vm');
const YellowDogxyPac = require('yellow-dogxy-pac');

describe('SwitchProfileCtrl source editor', function() {
  let controller;
  const angular = {
    module: () => ({controller: (name, init) => { controller = init; }}),
    toJson: JSON.stringify,
    fromJson: JSON.parse
  };
  const path = require.resolve('../../yellow-dogxy-web/src/app/controllers/switch_profile');
  const jsondiffpatch = createRequire(path)('jsondiffpatch');
  vm.runInNewContext(fs.readFileSync(path, 'utf8'), {angular, YellowDogxyPac, jsondiffpatch});

  it('rejects direct and indirect cycles and allows a corrected rule', async function() {
    const profile = YellowDogxyPac.Profiles.create('auto', 'SwitchProfile');
    const parent = YellowDogxyPac.Profiles.create('parent', 'VirtualProfile');
    parent.defaultProfileName = 'auto';
    const scope = {
      profile, options: {'+auto': profile, '+parent': parent},
      $watch() {}, $on() {}, watchAndUpdateRevision() {}
    };
    const q = {all: promises => Promise.all(promises), defer: () => ({promise: Promise.resolve()})};
    const target = {state: () => Promise.resolve()};
    await controller(scope, {$on() {}}, {search: () => ({})}, null, q, null, null,
      null, target, key => key);
    scope.attachedOptions.defaultProfileName = 'direct';
    await scope.toggleSource();
    for (const name of ['auto', 'parent']) {
      scope.source.code = `[YellowDogxy Conditions]\n@with result\nexample.com +${name}\n* +direct`;
      await scope.toggleSource();
      expect(scope.source.error.reason).to.equal('circularReference');
      expect(scope.editSource).to.equal(true);
      expect(profile.rules).to.have.length(0);
    }
    scope.source.code = '[YellowDogxy Conditions]\n@with result\nexample.com +direct\n* +direct';
    await scope.toggleSource();
    expect(scope.editSource).to.equal(false);
    expect(profile.rules[0].profileName).to.equal('direct');
  });
});
