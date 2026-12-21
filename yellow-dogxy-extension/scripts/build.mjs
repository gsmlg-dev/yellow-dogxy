import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {bundle} from 'yellow-dogxy-build';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const build = path.join(root, 'build');
const release = process.env.BUILD === 'release';

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  fs.copyFileSync(src, dest);
}

function mustExist(file) {
  if (!fs.existsSync(file)) {
    throw new Error('Missing ' + file + '. Build the dependency first.');
  }
}

fs.rmSync(build, {recursive: true, force: true});
fs.mkdirSync(path.join(build, 'js'), {recursive: true});

const webBuild = path.join(root, '../yellow-dogxy-web/build');
mustExist(webBuild);
fs.cpSync(webBuild, build, {recursive: true});

fs.cpSync(path.join(root, 'overlay'), build, {recursive: true});
copyFile(path.join(root, '../docs/privacy.html'), path.join(build, 'privacy.html'));
if (release) {
  // Chrome assigns the store identity. Only unpacked builds need legacy migration.
  const file = path.join(build, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete manifest.key;
  delete manifest.browser_specific_settings;
  delete manifest.options_page;
  delete manifest.externally_connectable;
  manifest.permissions = manifest.permissions.filter(name => !['downloads', 'offscreen'].includes(name));
  manifest.host_permissions = ['<all_urls>'];
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  fs.rmSync(path.join(build, 'offscreen.html'));
  fs.rmSync(path.join(build, 'js/offscreen_migrate.js'));
} else {
  for (const name of ['background.js', 'background_preload.js', 'debug.js']) {
    copyFile(path.join(root, 'src/js', name), path.join(build, 'js', name));
  }
}

for (const name of ['COPYING', 'AUTHORS']) {
  copyFile(path.join(root, '..', name), path.join(build, name));
}

await bundle({
  entry: path.join(root, 'src/js/service_worker.mjs'),
  outfile: path.join(build, 'js/service_worker.js'),
  format: 'esm'
});
if (!release) {
  await bundle({
    entry: path.join(root, 'src/js/proxy_entry.mjs'),
    outfile: path.join(build, 'js/proxy_script.min.js'),
    format: 'iife'
  });
}

await import('./po2crx.js');
console.log('wrote ' + build);
