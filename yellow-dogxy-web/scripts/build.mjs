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

fs.rmSync(build, {recursive: true, force: true});
fs.mkdirSync(build, {recursive: true});

copyFile(path.join(root, 'src/options.html'), path.join(build, 'options.html'));
copyFile(path.join(root, 'src/popup.html'), path.join(build, 'popup.html'));
// The popup still uses the Angular profile selector.
for (const name of ['partials/profile_select.html', 'css/popup.css', 'js/log_error.js', 'js/popup.js', 'js/decoration.js']) {
  copyFile(path.join(root, 'src', name), path.join(build, name));
}
fs.cpSync(path.join(root, 'src/popup'), path.join(build, 'popup'), {recursive: true});
fs.cpSync(path.join(root, 'img'), path.join(build, 'img'), {recursive: true});
await Bun.$`bun run --bun tailwindcss -i src/options/styles/main.css -o build/css/options.css --minify`.cwd(root);

await bundle({
  entry: path.join(root, 'src/options/main.ts'),
  outfile: path.join(build, 'js/options.js'),
  format: 'esm',
  splitting: true
});

await import('./copy-vendor.js');
console.log('wrote ' + build);
