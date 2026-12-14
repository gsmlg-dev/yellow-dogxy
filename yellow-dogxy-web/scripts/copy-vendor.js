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
  ['node_modules/angular-animate/angular-animate.min.js', 'angular-animate/angular-animate.min.js'],
  ['node_modules/angular-loader/angular-loader.min.js', 'angular-loader/angular-loader.min.js'],
  ['node_modules/angular-sanitize/angular-sanitize.min.js', 'angular-sanitize/angular-sanitize.min.js'],
  ['node_modules/angular-i18n/angular-locale_en-us.js', 'angular-i18n/angular-locale_en-us.js'],
  ['node_modules/angular-i18n/angular-locale_zh-cn.js', 'angular-i18n/angular-locale_zh-cn.js'],
  ['node_modules/angular-i18n/angular-locale_zh-hk.js', 'angular-i18n/angular-locale_zh-hk.js'],
  ['node_modules/angular-i18n/angular-locale_zh-tw.js', 'angular-i18n/angular-locale_zh-tw.js'],
  ['node_modules/angular-ui-bootstrap/ui-bootstrap-tpls.min.js', 'angular-bootstrap/ui-bootstrap-tpls.min.js'],
  ['node_modules/angular-ui-router/release/angular-ui-router.min.js', 'angular-ui-router/angular-ui-router.min.js'],
  ['node_modules/bootstrap/dist/css/bootstrap.min.css', 'bootstrap/css/bootstrap.min.css'],
  ['node_modules/scriptjs/dist/script.min.js', 'script.js/script.min.js'],
  ['node_modules/ngprogress/build/ngprogress.min.js', 'ngprogress/ngProgress.min.js'],
  ['node_modules/angular-ui-sortable/dist/sortable.min.js', 'angular-ui-sortable/sortable.min.js'],
  ['node_modules/jsondiffpatch/public/build/jsondiffpatch.min.js', 'jsondiffpatch/jsondiffpatch.min.js'],
  ['node_modules/angular-spectrum-colorpicker/dist/angular-spectrum-colorpicker.min.js', 'angular-spectrum-colorpicker/angular-spectrum-colorpicker.min.js'],
  ['node_modules/spectrum-colorpicker/spectrum.js', 'spectrum/spectrum.js'],
  ['node_modules/spectrum-colorpicker/spectrum.css', 'spectrum/spectrum.css'],
  ['node_modules/file-saver/FileSaver.min.js', 'FileSaver/FileSaver.min.js'],
  ['vendor/blob/Blob.js', 'blob/Blob.js'],
  ['node_modules/spin.js/spin.js', 'spin.js/spin.js'],
  ['node_modules/ladda/dist/ladda.min.js', 'ladda/ladda.min.js'],
  ['node_modules/ladda/dist/ladda-themeless.min.css', 'ladda/ladda-themeless.min.css'],
  ['node_modules/angular-ladda/dist/angular-ladda.min.js', 'angular-ladda/angular-ladda.min.js'],
  ['node_modules/angular-ui-validate/dist/validate.min.js', 'angular-ui-utils/validate.min.js'],
  ['node_modules/jquery-ui-touch-punch/jquery.ui.touch-punch.min.js', 'jqueryui-touch-punch/jquery.ui.touch-punch.min.js'],
  ['node_modules/tether/dist/js/tether.js', 'tether/tether.js'],
  ['node_modules/tether-shepherd/dist/js/shepherd.min.js', 'shepherd.js/shepherd.min.js'],
  ['node_modules/tether-shepherd/dist/css/shepherd-theme-arrows.css', 'shepherd.js/shepherd-theme-arrows.css']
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
console.log('copied vendor libraries to ' + destRoot);
