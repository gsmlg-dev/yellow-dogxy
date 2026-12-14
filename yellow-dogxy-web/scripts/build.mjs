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

function copyMatching(srcDir, destDir, suffix) {
  fs.mkdirSync(destDir, {recursive: true});
  for (const name of fs.readdirSync(srcDir)) {
    const src = path.join(srcDir, name);
    if (!fs.statSync(src).isFile()) continue;
    if (suffix && !name.endsWith(suffix)) continue;
    copyFile(src, path.join(destDir, name));
  }
}

fs.rmSync(build, {recursive: true, force: true});
fs.mkdirSync(build, {recursive: true});

copyFile(path.join(root, 'src/options.html'), path.join(build, 'options.html'));
copyFile(path.join(root, 'src/popup.html'), path.join(build, 'popup.html'));
copyMatching(path.join(root, 'src/partials'), path.join(build, 'partials'), '.html');
copyMatching(path.join(root, 'src/css'), path.join(build, 'css'), '.css');
fs.cpSync(path.join(root, 'src/popup'), path.join(build, 'popup'), {recursive: true});
fs.cpSync(path.join(root, 'img'), path.join(build, 'img'), {recursive: true});
fs.cpSync(path.join(root, 'lib'), path.join(build, 'lib'), {recursive: true});
copyMatching(path.join(root, 'src/js'), path.join(build, 'js'), '.js');

const yellowdogxyFiles = fs.globSync('src/app/**/*.js', {cwd: root}).sort();
const yellowdogxy = yellowdogxyFiles.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
fs.writeFileSync(path.join(build, 'js/app.js'), yellowdogxy);

await bundle({
  entry: path.join(root, 'src/options_main.mjs'),
  outfile: path.join(build, 'js/options.js'),
  format: 'esm'
});

await import('./copy-vendor.js');
console.log('wrote ' + build);
