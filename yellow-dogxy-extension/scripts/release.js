const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const repository = 'gsmlg-dev/yellow-dogxy';
const manifestPath = 'yellow-dogxy-extension/overlay/manifest.json';
const publishTypes = {staged: 'STAGED_PUBLISH', publish: 'DEFAULT_PUBLISH'};

function versionParts(value) {
  assert(typeof value === 'string' && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/.test(value),
    'Invalid Chrome version');
  const parts = value.split('.').map(Number);
  assert(parts.some(Boolean) && parts.every(n => n <= 65535), 'Invalid Chrome version components');
  return parts;
}

function newerThan(version, previous) {
  const next = versionParts(version);
  const current = versionParts(previous);
  for (let i = 0; i < 4; i++) {
    const difference = (next[i] || 0) - (current[i] || 0);
    if (difference) return difference > 0;
  }
  return false;
}

function validateInputs(env, storeOnly = false) {
  assert(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF?.startsWith('refs/heads/'),
    'Release requires a manual dispatch on a branch');
  assert(versionParts(env.VERSION).length === 3 && newerThan(env.VERSION, '3.0.1'),
    'Use a three-part version newer than 3.0.1');
  if (!storeOnly && env.MODE === 'github-only') return;
  assert(Object.hasOwn(publishTypes, env.MODE), 'Expected staged or publish mode');
  assert(env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REPOSITORY_ID === '950999001' && env.GITHUB_REPOSITORY_OWNER_ID === '65638344',
    'Store submission requires gsmlg-dev/yellow-dogxy on main. Use github-only elsewhere.');
}

function bumpVersion(version) {
  const raw = fs.readFileSync(manifestPath, 'utf8');
  const previous = JSON.parse(raw).version;
  assert(newerThan(version, previous), 'Release version must be newer than ' + previous);
  const next = raw.replace(/("version"\s*:\s*")[^"]+(")/, (_, open, close) => open + version + close);
  assert(JSON.parse(next).version === version, 'Could not update the source manifest version');
  fs.writeFileSync(manifestPath, next);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function assetName(version) {
  return 'yellow-dogxy-' + version + '.zip';
}

function verifyZip(file, version, expectedDigest) {
  const digest = sha256(fs.readFileSync(file));
  if (expectedDigest) assert(digest === expectedDigest, 'Downloaded ZIP SHA-256 mismatch');
  execFileSync('unzip', ['-tq', file], {stdio: 'pipe'});
  const manifest = JSON.parse(execFileSync('unzip', ['-p', file, 'manifest.json'], {encoding: 'utf8'}));
  assert(manifest.version === version && manifest.manifest_version === 3 && !('key' in manifest),
    'Expected a store ZIP with root manifest version ' + version);
  return digest;
}

function releaseDigest(release, version, message, commit) {
  const bot = 'github-actions[bot]';
  assert(release.tag_name === 'v' + version && release.draft === false && release.prerelease === false &&
    release.published_at && release.author?.login === bot, 'Expected a published Actions release for v' + version);
  const matches = release.assets.filter(asset => asset.name === assetName(version));
  const [asset] = matches;
  assert(matches.length === 1 && asset.state === 'uploaded' && asset.uploader?.login === bot &&
    /^sha256:[a-f0-9]{64}$/.test(asset.digest), 'Missing or untrusted release asset ' + assetName(version));
  const digest = asset.digest.slice(7);
  // The last release before the digest trailer. Its ZIP matched the artifact of run 51272599493.
  if (version === '3.0.2') {
    assert(commit === '94a2ebacd3122f5942d9fde6dcbeda0fdbc833bb' &&
      release.id === 494157422 && release.target_commitish === 'main' && asset.id === 926412505 &&
      digest === '12a3c1c78fd56ab8568b69457e71d1e77cb9718ae33edca030f3eaecf4a5a787',
      'Expected the original v3.0.2 tag, Release and ZIP from main');
    return digest;
  }
  assert(message.trim() === 'chore(release): v' + version + '\n\nRelease-Ref: refs/heads/main\nRelease-ZIP-SHA256: ' + digest,
    'Release commit must record main and the original ZIP SHA-256');
  return digest;
}

function downloadRelease(version, file, run = (cmd, args) => execFileSync(cmd, args, {encoding: 'utf8'})) {
  const tag = 'refs/tags/v' + version;
  const main = 'refs/remotes/origin/main';
  try {
    run('git', ['merge-base', '--is-ancestor', tag, main]);
  } catch {
    throw new Error('Missing release tag or tag outside main history: ' + tag);
  }
  for (const ref of [tag, main]) {
    const manifest = JSON.parse(run('git', ['show', ref + ':' + manifestPath]));
    assert(manifest.version === version, ref + ' does not have manifest version ' + version);
  }
  const [commit, ...message] = run('git', ['show', '-s', '--format=%H%n%B', tag]).split('\n');
  const release = JSON.parse(run('gh', ['api', 'repos/' + repository + '/releases/tags/v' + version]));
  const digest = releaseDigest(release, version, message.join('\n'), commit);
  run('gh', ['release', 'download', 'v' + version, '--repo', repository,
    '--pattern', assetName(version), '--output', file]);
  return verifyZip(file, version, digest);
}

if (require.main === module) {
  const command = process.argv[2];
  const {VERSION, RUNNER_TEMP, GITHUB_OUTPUT} = process.env;
  validateInputs(process.env, command === 'download');
  if (command === 'bump') {
    bumpVersion(VERSION);
  } else {
    assert(['verify', 'download'].includes(command), 'Expected bump, verify or download');
    const file = path.join(RUNNER_TEMP, assetName(VERSION));
    const digest = command === 'download' ? downloadRelease(VERSION, file) : verifyZip(file, VERSION);
    console.log('Verified ' + assetName(VERSION) + ' SHA-256 ' + digest);
    fs.appendFileSync(GITHUB_OUTPUT, 'sha256=' + digest + '\n');
  }
}

module.exports = {validateInputs, newerThan, verifyZip, releaseDigest, downloadRelease, sha256, assetName, publishTypes};
