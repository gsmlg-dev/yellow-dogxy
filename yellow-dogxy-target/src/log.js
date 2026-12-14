/* @module yellow-dogxy-target/log */
let Log = require('./log');

const replacer = function(key, value) {
  switch (key) {
    // Hide values for a few keys with privacy concerns.
    case "username": case "password": case "host": case "port":
      return "<secret>";
    default:
      return value;
  }
};

// Log is used as singleton.
module.exports = (Log = {
  /**
   * Pretty-print an object and return the result string.
   * @param {{}} obj The object to format
   * @returns {String} the formatted object in string
   */
  str(obj) {
    // TODO(catus): This can be improved to print things more friendly.
    if ((typeof obj === 'object') && (obj !== null)) {
      if (obj.debugStr != null) {
        if (typeof obj.debugStr === 'function') {
          return obj.debugStr();
        } else {
          return obj.debugStr;
        }
      } else if (obj instanceof Error) {
        return obj.stack || obj.message;
      } else {
        return JSON.stringify(obj, replacer, 4);
      }
    } else if (typeof obj === 'function') {
      if (obj.name) {
        return `<f: ${obj.name}>`;
      } else {
        return obj.toString();
      }
    } else {
      return '' + obj;
    }
  },

  /**
   * Print something to the log.
   * @param {...{}} args The objects to log
   */
  log: console.log.bind(console),

  /**
   * Print something to the error log.
   * @param {...{}} args The objects to log
   */
  error: console.error.bind(console),

  /**
   * Log a function call with target and arguments
   * @param {string} name The name of the method
   * @param {Array} args The arguments to the method call
   */
  func(name, args) {
    return this.log(name, '(', [].slice.call(args), ')');
  },

  /**
   * Log a method call with target and arguments
   * @param {string} name The name of the method
   * @param {{}} self The target of the method call
   * @param {Array} args The arguments to the method call
   */
  method(name, self, args) {
    return this.log(this.str(self), '<<', name, [].slice.call(args));
  }
});

