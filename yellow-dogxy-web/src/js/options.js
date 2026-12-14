globalThis.UglifyJS_NoUnsafeEval = true;
$script('lib/angular-loader/angular-loader.min.js',
  'angular-loader');
$script('lib/jquery/jquery.min.js', 'jquery');
$script('lib/FileSaver/FileSaver.min.js', 'filesaver');
$script('lib/blob/Blob.js', 'blob');
$script('lib/spin.js/spin.js', () => $script('lib/ladda/ladda.min.js', () => $script.ready(['angular-loader'], () => $script('lib/angular-ladda/angular-ladda.min.js', 'angular-ladda'))));

$script.ready(['angular-loader'], function() {
  angular.module('yellowdogxy', ['ngLocale', 'ngAnimate', 'ngSanitize',
    'ui.bootstrap', 'ui.router', 'ngProgress', 'ui.sortable',
    'angularSpectrumColorpicker', 'ui.validate', 'angular-ladda', 'yellowdogxyTarget',
    'yellowdogxyDecoration']);
  $script('js/app.js', 'yellowdogxy');

  return $script([
    'js/target_web.js',
    'js/decoration.js',
    'lib/angular-animate/angular-animate.min.js',
    'lib/angular-bootstrap/ui-bootstrap-tpls.min.js',
    'lib/ngprogress/ngProgress.min.js',
    'lib/angular-ui-sortable/sortable.min.js',
    'lib/angular-ui-utils/validate.min.js',
    'lib/jsondiffpatch/jsondiffpatch.min.js',
    'lib/angular-spectrum-colorpicker/angular-spectrum-colorpicker.min.js'
  ], 'yellowdogxy-deps');
});
$script.ready(['jquery'], function() {
  $script('lib/jquery-ui-1.10.4.custom.min.js', 'jquery-ui-base');
  return $script('lib/spectrum/spectrum.js', 'spectrum');
});
$script.ready(['jquery-ui-base'], () => $script('lib/jqueryui-touch-punch/jquery.ui.touch-punch.min.js', 'jquery-ui'));

$script.ready(['angular-loader', 'jquery'], () => $script('lib/angular/angular.min.js', 'angular'));

$script.ready(['angular'], function() {
  $script('lib/angular-ui-router/angular-ui-router.min.js', 'angular-ui-router');
  $script('lib/angular-sanitize/angular-sanitize.min.js', 'angular-sanitize');

  const locales = {
    '': 'en-us',

    'en': 'en-us',

    'zh': 'zh-cn',
    'zh-hans': 'zh-cn',
    'zh-hant': 'zh-tw',
    'zh-cn': 'zh-cn',
    'zh-hk': 'zh-hk',
    'zh-tw': 'zh-tw'
  };

  const lang = navigator.language;
  const lang1 = navigator.language?.split('-')[0] || '';
  const locale = locales[lang] || locales[lang1] || locales[''];
  return $script('lib/angular-i18n/angular-locale_' + locale + '.js', 'angular-i18n');
});

$script.ready(['angular', 'yellowdogxy', 'yellowdogxy-deps', 'angular-ui-router',
  'jquery-ui', 'spectrum', 'filesaver', 'blob', 'angular-ladda',
  'angular-sanitize', 'angular-i18n'], () => angular.bootstrap(document, ['yellowdogxy']));
