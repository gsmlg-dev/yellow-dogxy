const {spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const build = path.join(root, 'build');
const zip = path.join(root, 'release.zip');
if (!fs.existsSync(build)) {
  throw new Error('Missing build/. Run bun run build first.');
}
fs.rmSync(zip, {force: true});
const result = spawnSync('zip', ['-r', zip, '.'], {cwd: build, stdio: 'inherit'});
if (result.status !== 0) process.exit(result.status || 1);
console.log('wrote ' + zip);
