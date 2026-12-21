const {spawnSync} = require('child_process');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const build = path.join(root, 'build');
const zip = path.join(root, 'release.zip');
if (!fs.existsSync(build)) {
  throw new Error('Missing build/. Run bun run release from the repository root.');
}

// Refuse to publish a development build or silently expand store permissions.
const manifest = JSON.parse(fs.readFileSync(path.join(build, 'manifest.json'), 'utf8'));
for (const key of ['key', 'externally_connectable', 'browser_specific_settings', 'options_page']) {
  assert(!(key in manifest), 'Unexpected manifest field in Chrome Web Store build: ' + key);
}
assert.deepEqual(manifest.permissions.slice().sort(), [
  'alarms', 'contextMenus', 'proxy', 'storage', 'tabs', 'webRequest', 'webRequestAuthProvider'
]);
assert.deepEqual(manifest.host_permissions, ['<all_urls>']);
for (const file of ['help.html', 'privacy.html', manifest.background.service_worker,
  manifest.options_ui.page, manifest.action.default_popup]) {
  assert(fs.existsSync(path.join(build, file)), 'Missing release file: ' + file);
}
const worker = fs.readFileSync(path.join(build, manifest.background.service_worker), 'utf8');
assert(!/onConnectExternal|chrome\.offscreen|YellowDogxyDebug|SwitchySharp\.extId/.test(worker),
  'Development features in Chrome Web Store service worker');

fs.rmSync(zip, {force: true});
const result = spawnSync('zip', ['-r', zip, '.'], {cwd: build, stdio: 'inherit'});
if (result.status !== 0) process.exit(result.status || 1);
console.log('wrote ' + zip);
