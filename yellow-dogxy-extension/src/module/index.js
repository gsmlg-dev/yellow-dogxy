module.exports = {
  Storage: require('./storage'),
  PrefixedStorage: require('./prefixed_storage'),
  Options: require('./options'),
  ChromeTabs: require('./tabs'),
  SwitchySharp: require('./switchysharp'),
  ExternalApi: require('./external_api'),
  WebRequestMonitor: require('./web_request_monitor'),
  Inspect: require('./inspect'),
  Url: require('url'),
  proxy: require('./proxy')
};

const object = require('yellow-dogxy-target');
for (var name in object) {
  if (!Object.prototype.hasOwnProperty.call(object, name)) { continue; }
  var value = object[name];
  if (module.exports[name] == null) { module.exports[name] = value; }
}
