import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {bundle} from 'yellow-dogxy-build';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const build = path.join(root, 'build');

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

for (const name of [
  'target_popup.js',
  'background.js',
  'background_preload.js',
  'debug.js',
  'target_web.js'
]) {
  copyFile(path.join(root, 'src/js', name), path.join(build, 'js', name));
}

fs.cpSync(path.join(root, 'overlay'), build, {recursive: true});
for (const name of ['COPYING', 'AUTHORS']) {
  copyFile(path.join(root, '..', name), path.join(build, name));
}

await bundle({
  entry: path.join(root, 'src/js/service_worker.mjs'),
  outfile: path.join(build, 'js/service_worker.js'),
  format: 'esm'
});
await bundle({
  entry: path.join(root, 'src/js/proxy_entry.mjs'),
  outfile: path.join(build, 'js/proxy_script.min.js'),
  format: 'iife'
});

await import('./po2crx.js');
console.log('wrote ' + build);
