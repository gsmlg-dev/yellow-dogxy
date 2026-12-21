const SettingsProxyImpl = require('./proxy_impl_settings');

exports.proxyImpls = [SettingsProxyImpl];
if (process.env.BUILD !== 'release') {
  exports.proxyImpls.unshift(require('./proxy_impl_listener'), require('./proxy_impl_script'));
}
exports.getProxyImpl = function(log) {
  for (var Impl of Array.from(exports.proxyImpls)) {
    if (Impl.isSupported()) {
      return new Impl(log);
    }
  }
  throw new Error('Your browser does not support proxy settings!');
};
