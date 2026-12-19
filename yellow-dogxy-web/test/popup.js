const {expect} = require('chai');
const {
  buildCondition, conditionPattern, conditionTypes, customProfiles, defaultConditionType,
  resultProfiles, selectedResult, temporaryTargets, externalNameError, failedDomains, profileTarget
} = require('../src/popup/model.ts');
const {patternError} = require('../src/shared/condition.ts');
const {openOptions, switchProfile, setTemporary, setDefault, addRules, saveExternal,
  getPopup, watchRequests} = require('../src/popup/service.ts');

function sample() {
  const profiles = [
    {name: 'system', profileType: 'SystemProfile', builtin: true},
    {name: 'direct', profileType: 'DirectProfile', builtin: true},
    {name: 'switch', profileType: 'SwitchProfile'},
    {name: '__ruleListOf_switch', profileType: 'RuleListProfile'},
    {name: '_hidden', profileType: 'FixedProfile'},
    {name: 'office', profileType: 'FixedProfile'},
    {name: 'alias', profileType: 'VirtualProfile', defaultProfileName: 'office'}
  ];
  return {
    currentProfileName: 'switch',
    availableProfiles: Object.fromEntries(profiles.map(p => ['+' + p.name, p])),
    validResultProfiles: ['direct', '__ruleListOf_switch', '_hidden', 'office', 'missing'],
    lastProfileNameForCondition: 'office'
  };
}

describe('Popup menu and rule forms', function() {
  it('keeps the numbered shortcuts in order and excludes internal and missing results', function() {
    const state = sample();
    expect(customProfiles(state).map(p => p.name)).to.deep.equal(['office', 'alias', 'switch']);
    const choices = resultProfiles(state);
    expect(choices.map(p => p.name)).to.deep.equal(['_hidden', 'office', 'direct']);
    expect(selectedResult(choices, 'direct', 'office')).to.equal('direct');
    expect(selectedResult(choices, 'missing', 'office')).to.equal('office');
    expect(selectedResult(choices, '', 'missing')).to.equal('direct');
    expect(selectedResult([], 'direct', '')).to.equal('');
  });

  it('skips the current temporary target only when there are other choices and no override', function() {
    const choices = resultProfiles(sample());
    expect(temporaryTargets(choices, 'office').map(p => p.name)).to.deep.equal(['_hidden', 'direct']);
    expect(temporaryTargets(choices, 'office', 'direct')).to.deep.equal(choices);
    expect(temporaryTargets([choices[1]], 'office')).to.deep.equal([choices[1]]);
  });

  it('resolves virtual targets and tolerates missing targets and stale cycles', function() {
    const state = sample();
    const alias = state.availableProfiles['+alias'];
    expect(profileTarget(alias, state).name).to.equal('office');
    alias.defaultProfileName = 'missing';
    expect(profileTarget(alias, state)).to.equal(alias);
    alias.defaultProfileName = 'alias';
    expect(profileTarget(alias, state)).to.equal(alias);
  });

  it('suggests domain suffix, exact domain, and IP CIDR rules for domains and IP literals', function() {
    expect(conditionTypes).to.deep.equal(['DomainSuffixCondition', 'DomainCondition', 'IpCondition']);
    expect(defaultConditionType('github.com', 'docs.github.com')).to.equal('DomainSuffixCondition');
    expect(defaultConditionType('127.0.0.1', '127.0.0.1')).to.equal('IpCondition');
    expect(defaultConditionType('::1', '::1')).to.equal('IpCondition');
    expect(conditionPattern('DomainSuffixCondition', 'github.com', 'docs.github.com')).to.equal('github.com');
    expect(conditionPattern('DomainCondition', 'github.com', 'docs.github.com')).to.equal('docs.github.com');
    expect(conditionPattern('IpCondition', 'github.com', 'docs.github.com')).to.equal('');
    expect(conditionPattern('IpCondition', '127.0.0.1', '127.0.0.1')).to.equal('127.0.0.1/32');
    expect(conditionPattern('IpCondition', '::1', '::1')).to.equal('::1/128');
    expect(buildCondition('DomainSuffixCondition', '*.OpenAI.com')).to.deep.equal({
      conditionType: 'DomainSuffixCondition', pattern: 'openai.com'
    });
    expect(buildCondition('DomainCondition', 'Docs.GitHub.com')).to.deep.equal({
      conditionType: 'DomainCondition', pattern: 'docs.github.com'
    });
    expect(buildCondition('IpCondition', '192.168.0.0/16')).to.deep.equal({
      conditionType: 'IpCondition', ip: '192.168.0.0', prefixLength: 16
    });
  });

  it('keeps only failed domains and orders them by current error count', function() {
    expect(failedDomains({summary: {ok: {errorCount: 0}, one: {errorCount: 1}, two: {errorCount: 4}}}))
      .to.deep.equal([['two', 4], ['one', 1]]);
    expect(failedDomains({})).to.deep.equal([]);
  });

  it('validates domain, suffix, and IP CIDR patterns', function() {
    expect(patternError('DomainSuffixCondition', '  ')).to.equal('ui_missingPattern');
    expect(patternError('DomainSuffixCondition', 'example.org')).to.equal('');
    expect(patternError('DomainSuffixCondition', '*.example.org')).to.equal('');
    expect(patternError('DomainCondition', '*.example.org')).to.equal('ui_invalidDomain');
    expect(patternError('DomainCondition', 'docs.example.org')).to.equal('');
    expect(patternError('IpCondition', '10.0.0.0/8')).to.equal('');
    expect(patternError('IpCondition', 'fe80::/10')).to.equal('');
    expect(patternError('IpCondition', '10.0.0.1/33')).to.equal('ui_invalidIp');
    expect(patternError('UrlRegexCondition', '.*')).to.equal('ui_unsupportedCondition');
  });

  it('rejects empty, hidden and conflicting names when importing external settings', function() {
    for (const name of ['', '   ', '_work', '__work', 'system', 'office']) {
      expect(externalNameError(sample(), name)).not.to.equal('');
    }
    expect(externalNameError(sample(), '工作 / 临时')).to.equal('');
  });
});

describe('Popup browser integration', function() {
  const original = global.chrome;
  let calls, tab, state;
  beforeEach(function() {
    calls = [];
    state = sample();
    global.chrome = {
      runtime: {
        getURL: path => path,
        sendMessage: async request => {
          calls.push(request);
          if (request.method === 'getState') return {result: state};
          if (request.method === 'getPageInfo') return {result: {domain: 'example.org'}};
          return {};
        }
      },
      tabs: {
        query: async () => tab ? [tab] : [],
        create: async props => { calls.push(props); },
        update: async (id, props) => { calls.push({id, ...props}); }
      },
      storage: {local: {set: async props => { calls.push(props); }}}
    };
    tab = undefined;
  });
  afterEach(function() { global.chrome = original; });

  it('preserves the target section in a new tab and reuses an existing options tab', async function() {
    await openOptions('#!/general');
    tab = {id: 1};
    await openOptions('#/profile/proxy');
    await openOptions();
    expect(calls).to.deep.equal([
      {url: 'options.html#!/general'},
      {id: 1, active: true, url: 'options.html#/profile/proxy'},
      {id: 1, active: true}
    ]);
  });

  it('waits for worker state and handles a window without an active tab', async function() {
    expect((await getPopup()).state).to.equal(state);
    expect(calls.map(c => c.method)).to.deep.equal(['getState']);
    tab = {id: 7, url: 'https://www.example.org/path'};
    const data = await getPopup();
    expect(data.page.domain).to.equal('example.org');
    expect(data.tabId).to.equal(7);
    expect(calls.find(c => c.method === 'getPageInfo').args).to.deep.equal([{tabId: 7, url: tab.url}]);
  });

  it('does not request page information when proxy controls are unavailable', async function() {
    tab = {id: 7, url: 'https://www.example.org/path'};
    state.proxyNotControllable = 'policy';
    const data = await getPopup();
    expect(data.page).to.deep.equal({});
    expect(data.state.proxyNotControllable).to.equal('policy');
    expect(calls.map(c => c.method)).to.deep.equal(['getState']);
  });

  it('keeps temporary overrides separate from changes to a virtual profile', async function() {
    await setTemporary('example.org', 'office');
    await setDefault('alias', 'direct');
    expect(calls).to.deep.equal([
      {method: 'addTempRule', args: ['example.org', 'office'], refreshActivePage: true},
      {method: 'setDefaultProfile', args: ['alias', 'direct'], refreshActivePage: true}
    ]);
  });

  it('uses the worker refresh preference and remembers a result only after a successful rule change', async function() {
    const conditions = [{conditionType: 'DomainSuffixCondition', pattern: 'example.org'}];
    await switchProfile('office');
    await addRules(conditions, 'office');
    expect(calls).to.deep.equal([
      {method: 'applyProfile', args: ['office'], refreshActivePage: true},
      {method: 'addCondition', args: [conditions, 'office'], refreshActivePage: true},
      {'yellowdogxy.local.lastProfileNameForCondition': 'office'}
    ]);
    chrome.runtime.sendMessage = async () => ({error: {message: 'rejected'}});
    const error = await addRules(conditions, 'direct').catch(e => e);
    expect(error.message).to.equal('rejected');
    expect(calls).to.have.length(3);
  });

  it('imports an external profile and activates the saved name without mutating the original', async function() {
    const external = {name: '', profileType: 'FixedProfile'};
    await saveExternal(external, 'work');
    expect(calls[0].method).to.equal('addProfile');
    expect(calls[0].args[0].name).to.equal('work');
    expect(calls[1]).to.deep.equal({method: 'applyProfile', args: ['work'], refreshActivePage: true});
    expect(external.name).to.equal('');
  });

  it('subscribes only to the active tab and disconnects on close', function() {
    let listener;
    chrome.runtime.connect = props => {
      calls.push(props);
      return {
        onMessage: {addListener(cb) { listener = cb; }},
        postMessage(data) { calls.push(data); },
        disconnect() { calls.push('closed'); }
      };
    };
    const stop = watchRequests(7, info => calls.push(info.errorCount));
    listener({errorCount: 3});
    stop();
    expect(calls).to.deep.equal([{name: 'tabRequestInfo'}, {tabId: 7}, 3, 'closed']);
  });
});
