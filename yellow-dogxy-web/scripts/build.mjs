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

for (const name of ['options.html', 'popup/index.html', 'js/log_error.js']) {
  copyFile(path.join(root, 'src', name), path.join(build, name));
}
fs.cpSync(path.join(root, 'img'), path.join(build, 'img'), {recursive: true});

for (const page of ['options', 'popup']) {
  const css = page === 'options' ? 'src/options/styles/main.css' : 'src/popup/style.css';
  const output = path.join(build, 'css', page + '.css');
  await Bun.$`bun run --bun tailwindcss -i ${css} -o ${output} --minify`.cwd(root);
  await bundle({
    entry: path.join(root, 'src', page, 'main.ts'),
    outfile: path.join(build, 'js', page + '.js'),
    format: 'esm',
    splitting: true
  });
}

const notices = ['@duskmoon-dev/core', 'lucide', 'tailwindcss'].map(name => {
  const license = [root, path.dirname(root)].map(dir => path.join(dir, 'node_modules', name, 'LICENSE')).find(fs.existsSync);
  if (!license) throw new Error('Missing license for ' + name);
  return name + '\n\n' + fs.readFileSync(license, 'utf8');
});
fs.writeFileSync(path.join(build, 'licenses.txt'), notices.join('\n\n'));
console.log('wrote ' + build);
