const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const destRoot = path.join(root, 'build', 'lib');

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  fs.copyFileSync(src, dest);
}

function resolveInstalled(rel) {
  const local = path.join(root, rel);
  if (fs.existsSync(local)) return local;
  if (rel.startsWith('node_modules/')) {
    const hoisted = path.join(root, '..', rel);
    if (fs.existsSync(hoisted)) return hoisted;
  }
  return null;
}

const copies = [
  ['node_modules/jquery/dist/jquery.min.js', 'jquery/jquery.min.js'],
  ['node_modules/angular/angular.min.js', 'angular/angular.min.js'],
  ['node_modules/angular-ui-bootstrap/ui-bootstrap-tpls.min.js', 'angular-bootstrap/ui-bootstrap-tpls.min.js'],
  ['node_modules/bootstrap/dist/css/bootstrap.min.css', 'bootstrap/css/bootstrap.min.css'],
  ['node_modules/scriptjs/dist/script.min.js', 'script.js/script.min.js'],
  ['node_modules/angular-ui-validate/dist/validate.min.js', 'angular-ui-utils/validate.min.js']
];

const missing = [];
for (const [srcRel, destRel] of copies) {
  const src = resolveInstalled(srcRel);
  if (!src) {
    missing.push(srcRel);
    continue;
  }
  copyFile(src, path.join(destRoot, destRel));
}

const fontsDir = resolveInstalled('node_modules/bootstrap/dist/fonts');
if (!fontsDir) {
  missing.push('node_modules/bootstrap/dist/fonts');
} else {
  for (const name of fs.readdirSync(fontsDir)) {
    const src = path.join(fontsDir, name);
    if (!fs.statSync(src).isFile()) continue;
    copyFile(src, path.join(destRoot, 'bootstrap/fonts', name));
  }
}

if (missing.length) {
  throw new Error('Missing vendor files. Run bun install from the repository root.\n  ' + missing.join('\n  '));
}

const notices = ['@duskmoon-dev/core', 'lit-html', 'lucide', 'tailwindcss'].map(name => {
  const license = resolveInstalled('node_modules/' + name + '/LICENSE');
  return name + '\n\n' + fs.readFileSync(license, 'utf8');
});
fs.writeFileSync(path.join(root, 'build', 'licenses.txt'), notices.join('\n\n'));
console.log('copied vendor libraries to ' + destRoot);
