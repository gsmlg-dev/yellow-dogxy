const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {assetName, newerThan, publishTypes, sha256, validateInputs} = require('./release');

// Bind the two Actions secrets to the reviewed YellowDogxy publisher/item pair.
const yellowDogxyTarget = 'dc2a0571f607632ebbc5ecac6128a2cf4c73367b93efa3b9c858128bbc67e157';

function versions(revision) {
  const channels = revision?.distributionChannels;
  assert(Array.isArray(channels) && channels.length, 'Missing store distribution version');
  return channels.map(channel => channel.crxVersion);
}

function checkReady(status, version) {
  assert(!status.takenDown && !status.warned, 'Resolve the store policy notice before publishing');
  const submitted = status.submittedItemRevisionStatus;
  assert(!submitted, 'Existing store submission (' + submitted?.state + '). Check the dashboard. Do not resubmit.');
  assert([undefined, 'SUCCEEDED', 'FAILED', 'NOT_FOUND'].includes(status.lastAsyncUploadState),
    'Store upload in progress or unknown. Check the dashboard before retrying.');
  const published = status.publishedItemRevisionStatus;
  assert(published?.state === 'PUBLISHED', 'Wait for an existing public store version before updating');
  const current = versions(published);
  assert(current.every(value => newerThan(version, value)),
    'Release must be newer than every published store version');
  return current;
}

async function submit(env, bytes, {request = fetch, sleep = wait, target = yellowDogxyTarget} = {}) {
  validateInputs(env, true);
  const {VERSION, MODE, CWS_ACCESS_TOKEN, CWS_PUBLISHER_ID: publisherId, CWS_EXTENSION_ID: itemId} = env;
  assert(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(publisherId || ''),
    'Missing or invalid CWS_PUBLISHER_ID Actions secret');
  assert(/^[a-p]{32}$/.test(itemId || ''), 'Missing or invalid CWS_EXTENSION_ID Actions secret');
  const itemName = 'publishers/' + publisherId + '/items/' + itemId;
  assert(sha256(itemName) === target, 'Store secrets do not identify the expected YellowDogxy item');
  assert(sha256(bytes) === env.ZIP_SHA256, 'Release ZIP SHA-256 changed before upload');
  assert(CWS_ACCESS_TOKEN, 'Missing short-lived Chrome Web Store access token');

  async function call(method, body) {
    const upload = method === 'upload';
    const url = 'https://chromewebstore.googleapis.com/' + (upload ? 'upload/' : '') + 'v2/' + itemName + ':' + method;
    const headers = {Authorization: 'Bearer ' + CWS_ACCESS_TOKEN};
    if (body) headers['Content-Type'] = upload ? 'application/zip' : 'application/json';
    let response, result;
    try {
      response = await request(url, {method: body ? 'POST' : 'GET', headers, body,
        redirect: 'error', signal: AbortSignal.timeout(upload ? 60000 : 15000)});
      if (response.ok) result = await response.json();
    } catch {
      throw new Error(method + ' failed or timed out. Check the dashboard before retrying.');
    }
    if (!response.ok) {
      const hint = [401, 403].includes(response.status)
        ? 'Check the token scope, publisher access and item IDs.'
        : 'Inspect the dashboard for warnings and the current version before retrying.';
      throw new Error(method + ' failed (HTTP ' + response.status + '). ' + hint);
    }
    assert(result?.name === itemName && result.itemId === itemId, method + ' returned a different or missing item');
    return result;
  }

  const before = await call('fetchStatus');
  const baseline = checkReady(before, VERSION);
  assert(before.lastAsyncUploadState !== 'SUCCEEDED',
    'A recent async upload may have left a draft. Inspect it and wait for the status to clear.');
  console.log('Store preflight passed. Published version(s) ' + baseline.join(', ') + '. Uploading v' + VERSION);
  const upload = await call('upload', bytes);
  let state = upload.uploadState;
  for (let i = 0; state === 'IN_PROGRESS' && i < 8; i++) {
    await sleep(5000);
    state = (await call('fetchStatus')).lastAsyncUploadState;
  }
  assert(state !== 'IN_PROGRESS', 'Upload timed out. Check the dashboard before retrying.');
  assert(state === 'SUCCEEDED', 'Upload did not succeed. Store upload state ' + state);
  // fetchStatus has no draft crxVersion. Never infer it from a previously submitted revision.
  assert(upload.crxVersion === VERSION, 'Missing or unexpected upload version. Inspect the draft manually. No submission sent.');

  // A second publish on an approved staged item could take it live.
  const after = await call('fetchStatus');
  assert.deepEqual(checkReady(after, VERSION), baseline, 'Published version changed during upload. Inspect the draft.');
  if (upload.uploadState === 'SUCCEEDED') {
    assert(after.lastAsyncUploadState === before.lastAsyncUploadState,
      'Async upload status changed during a synchronous upload. Inspect the draft.');
  }
  console.log('Verified upload v' + VERSION + '. Submitting for review with ' + publishTypes[MODE]);
  const result = await call('publish', JSON.stringify({
    publishType: publishTypes[MODE], skipReview: false, blockOnWarnings: true
  }));
  const expected = MODE === 'staged' ? ['PENDING_REVIEW', 'STAGED'] : ['PENDING_REVIEW', 'PUBLISHED'];
  assert(expected.includes(result.state), 'Unexpected publish state ' + result.state);
  const status = await call('fetchStatus');
  const revision = status.submittedItemRevisionStatus || status.publishedItemRevisionStatus;
  assert(expected.includes(revision?.state), 'Unexpected store state after submission. Check the dashboard.');
  assert(versions(revision).every(current => current === VERSION),
    'Could not confirm the submitted version. Check the dashboard before retrying.');
  return revision.state;
}

if (require.main === module) {
  const env = process.env;
  validateInputs(env, true);
  const bytes = fs.readFileSync(path.join(env.RUNNER_TEMP, assetName(env.VERSION)));
  submit(env, bytes).then(state => {
    const summary = 'Chrome Web Store v' + env.VERSION + ' (' + env.MODE + ') — ' + state;
    console.log(summary);
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summary + '\n');
  }).catch(error => {
    console.error('Chrome Web Store: ' + error.message);
    process.exitCode = 1;
  });
}

module.exports = {submit};
