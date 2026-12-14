const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  Promise
} = YellowDogxyTarget;

function ignoreMissingTab() {
  const message = chrome.runtime.lastError && chrome.runtime.lastError.message;
  if (message && message.indexOf('No tab with id') < 0) {
    console.error(message);
  }
}

exports.callChrome = function(target, method, args) {
  const fn = target && target[method];
  if (typeof fn !== 'function') return;
  return fn.apply(target, args.concat(ignoreMissingTab));
};

exports.chromeApiPromisify = (target, method) => (...args) => new Promise(function(resolve, reject) {
  const callback = function(...callbackArgs) {
    if (chrome.runtime.lastError != null) {
      const error = new Error(chrome.runtime.lastError.message);
      error.original = chrome.runtime.lastError;
      return reject(error);
    }
    if (callbackArgs.length <= 1) {
      return resolve(callbackArgs[0]);
    } else {
      return resolve(callbackArgs);
    }
  };

  args.push(callback);
  return target[method].apply(target, args);
});
