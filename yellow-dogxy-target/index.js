let name, value;
module.exports = {
  Log: require('./src/log'),
  Storage: require('./src/storage'),
  BrowserStorage: require('./src/browser_storage'),
  Options: require('./src/options'),
  OptionsSync: require('./src/options_sync'),
  YellowDogxyPac: require('yellow-dogxy-pac')
};

const object = require('./src/utils');
for (name in object) {
  if (!Object.prototype.hasOwnProperty.call(object, name)) { continue; }
  value = object[name];
  module.exports[name] = value;
}

const object1 = require('./src/errors');
for (name in object1) {
  if (!Object.prototype.hasOwnProperty.call(object1, name)) { continue; }
  value = object1[name];
  module.exports[name] = value;
}
