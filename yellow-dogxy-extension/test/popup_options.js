const {expect} = require('chai');
const fs = require('fs');
const vm = require('vm');

describe('Popup options links', function() {
  const source = fs.readFileSync(require.resolve('../src/js/target_popup'), 'utf8');

  it('preserves the target section in a new tab and reuses an existing options tab', function() {
    const calls = [];
    const chrome = {
      i18n: {getMessage() {}},
      runtime: {getURL: path => path},
      tabs: {
        query(options, done) { done(calls.length ? [{id: 1}] : []); },
        create(props) { calls.push(props); },
        update(id, props) { calls.push({id, ...props}); }
      }
    };
    const context = {chrome};
    vm.runInNewContext(source, context);
    context.YellowDogxyTargetPopup.openOptions('#!/general');
    context.YellowDogxyTargetPopup.openOptions('#/profile/proxy');
    context.YellowDogxyTargetPopup.openOptions(null);
    expect(calls).to.deep.equal([
      {url: 'options.html#!/general'},
      {id: 1, active: true, url: 'options.html#/profile/proxy'},
      {id: 1, active: true}
    ]);
  });
});
