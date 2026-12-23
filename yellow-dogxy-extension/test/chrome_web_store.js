const {expect} = require('chai');
const {sha256} = require('../scripts/release');
const {submit} = require('../scripts/chrome_web_store');

const bytes = Buffer.from('verified ZIP');
const version = '3.10.0';
const itemId = 'abcdefghijklmnopabcdefghijklmnop';
const publisherId = '01234567-89ab-4cde-8012-3456789abcde';
const name = 'publishers/' + publisherId + '/items/' + itemId;
const env = {
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: 'gsmlg-dev/yellow-dogxy',
  GITHUB_REPOSITORY_ID: '950999001',
  GITHUB_REPOSITORY_OWNER_ID: '65638344',
  CWS_PUBLISHER_ID: publisherId,
  CWS_EXTENSION_ID: itemId,
  CWS_ACCESS_TOKEN: 'test-only-token',
  VERSION: version,
  MODE: 'publish',
  ZIP_SHA256: sha256(bytes)
};

function revision(state, crxVersion = version) {
  return {state, distributionChannels: [{crxVersion}]};
}

const ready = {publishedItemRevisionStatus: revision('PUBLISHED', '3.9.0')};
const uploaded = {uploadState: 'SUCCEEDED', crxVersion: version};
const pending = {state: 'PENDING_REVIEW'};
const submitted = {...ready, submittedItemRevisionStatus: revision('PENDING_REVIEW')};

describe('Chrome Web Store v2', function() {
  let calls;
  async function run(replies, overrides) {
    calls = [];
    const request = async (url, options) => {
      calls.push({url, ...options});
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      if (!reply) throw new Error('unexpected request');
      return {ok: !reply.error, status: reply.error ? 403 : 200, json: async () => ({name, itemId, ...reply})};
    };
    return submit({...env, ...overrides}, bytes, {request, sleep: async () => {}, target: sha256(name)});
  }

  async function fails(replies, pattern, overrides) {
    const error = await run(replies, overrides).catch(err => err);
    expect(error).to.be.instanceOf(Error);
    expect(error.message).to.match(pattern);
    expect(error.message).not.to.contain(env.CWS_ACCESS_TOKEN);
  }

  for (const [mode, publishType] of [['publish', 'DEFAULT_PUBLISH'], ['staged', 'STAGED_PUBLISH']]) {
    it('uploads the original bytes, submits once and verifies ' + mode, async function() {
      const state = await run([ready, uploaded, ready, pending, submitted], {MODE: mode});
      expect(state).to.equal('PENDING_REVIEW');
      const origin = 'https://chromewebstore.googleapis.com';
      const status = 'GET ' + origin + '/v2/' + name + ':fetchStatus';
      expect(calls.map(c => c.method + ' ' + c.url)).to.eql([status,
        'POST ' + origin + '/upload/v2/' + name + ':upload', status,
        'POST ' + origin + '/v2/' + name + ':publish', status]);
      expect(calls[1].body).to.equal(bytes);
      expect(calls[1].headers['Content-Type']).to.equal('application/zip');
      expect(JSON.parse(calls[3].body)).to.eql({publishType, skipReview: false, blockOnWarnings: true});
      for (const call of calls) {
        expect(call.headers.Authorization).to.equal('Bearer ' + env.CWS_ACCESS_TOKEN);
        expect(call.redirect).to.equal('error');
      }
    });
  }

  it('rejects missing or invalid store secrets before any request without printing values', async function() {
    for (const key of ['CWS_PUBLISHER_ID', 'CWS_EXTENSION_ID']) {
      for (const value of [undefined, '', 'wrong/items/path', env[key] + '\n']) {
        const error = await run([], {[key]: value}).catch(err => err);
        expect(error.message).to.contain(key);
        if (value) expect(error.message).not.to.contain(value);
        expect(calls).to.have.length(0);
      }
    }
  });

  it('rejects a different well-formed publisher or item before contacting the store', async function() {
    for (const change of [{CWS_EXTENSION_ID: 'f'.repeat(32)}, {CWS_PUBLISHER_ID: publisherId.replace('0', 'a')}]) {
      await fails([], /expected YellowDogxy item/, change);
      expect(calls).to.have.length(0);
    }
  });

  it('makes no requests on invalid inputs or changed bytes', async function() {
    for (const change of [{MODE: 'github-only'}, {VERSION: '3.0.1'}, {GITHUB_REF: 'refs/heads/topic'},
      {ZIP_SHA256: 'changed'}, {CWS_ACCESS_TOKEN: ''}]) {
      await fails([], /.+/, change);
      expect(calls).to.have.length(0);
    }
  });

  it('never uploads over another submission, an unknown baseline or an active upload', async function() {
    for (const change of [
      {submittedItemRevisionStatus: revision('PENDING_REVIEW', '3.0.1')},
      {submittedItemRevisionStatus: revision('STAGED')}, {submittedItemRevisionStatus: revision('UNKNOWN')},
      {lastAsyncUploadState: 'IN_PROGRESS'}, {lastAsyncUploadState: 'SUCCEEDED'},
      {lastAsyncUploadState: 'UNKNOWN'}, {takenDown: true},
      {warned: true}, {itemId: 'other'}, {publishedItemRevisionStatus: undefined},
      {publishedItemRevisionStatus: revision('PUBLISHED')},
      {publishedItemRevisionStatus: revision('PUBLISHED', '3.10.0.1')},
      {publishedItemRevisionStatus: {state: 'PUBLISHED', distributionChannels: []}}
    ]) {
      await fails([{...ready, ...change}], /.+/);
      expect(calls).to.have.length(1);
    }
  });

  it('never publishes after an unconfirmed upload or a concurrent submission', async function() {
    for (const replies of [
      [{uploadState: 'FAILED'}], [{uploadState: 'UNKNOWN'}], [{...uploaded, crxVersion: '3.9.0'}],
      [{...uploaded, name: 'other'}], [uploaded, submitted],
      [{uploadState: 'IN_PROGRESS'}, {...ready, lastAsyncUploadState: 'FAILED'}],
      [{uploadState: 'IN_PROGRESS'}, {...ready, lastAsyncUploadState: 'NOT_FOUND'}],
      [{uploadState: 'IN_PROGRESS'}, {...ready, lastAsyncUploadState: 'SUCCEEDED'}]
    ]) {
      await fails([ready, ...replies], /.+/);
      expect(calls.some(c => c.url.endsWith(':publish'))).to.equal(false);
    }
  });

  it('stops if another upload or publication changes the baseline before submission', async function() {
    for (const change of [{publishedItemRevisionStatus: revision('PUBLISHED', '3.9.1')},
      {lastAsyncUploadState: 'SUCCEEDED'}]) {
      await fails([ready, uploaded, {...ready, ...change}], /changed/);
      expect(calls).to.have.length(3);
    }
  });

  it('bounds async polling and never retries writes', async function() {
    await fails([ready, {uploadState: 'IN_PROGRESS'},
      ...Array(30).fill({...ready, lastAsyncUploadState: 'IN_PROGRESS'})], /timed out/i);
    expect(calls.filter(c => c.method === 'POST')).to.have.length(1);
    expect(calls.length).to.be.lessThan(32);
  });

  it('reports HTTP and ambiguous transport failures without echoing credentials', async function() {
    await fails([{error: {message: env.CWS_ACCESS_TOKEN}}], /fetchStatus.*403/);
    await fails([ready, uploaded, ready, new Error(env.CWS_ACCESS_TOKEN)], /publish/);
    expect(calls).to.have.length(4);
  });

  it('rejects wrong publish states and version mismatches on readback', async function() {
    for (const state of ['REJECTED', 'CANCELLED', 'STAGED', 'UNKNOWN']) {
      await fails([ready, uploaded, ready, {state}], /state/i);
    }
    await fails([ready, uploaded, ready, {state: 'PUBLISHED'}], /state/i, {MODE: 'staged'});
    await fails([ready, uploaded, ready, pending,
      {submittedItemRevisionStatus: revision('PENDING_REVIEW', '3.9.0')}], /version/i);
  });

  it('recognizes approved states without publishing a staged item again', async function() {
    const staged = {...ready, submittedItemRevisionStatus: revision('STAGED')};
    expect(await run([ready, uploaded, ready, pending, staged], {MODE: 'staged'})).to.equal('STAGED');
    expect(await run([ready, uploaded, ready, pending,
      {publishedItemRevisionStatus: revision('PUBLISHED')}])).to.equal('PUBLISHED');
  });
});
