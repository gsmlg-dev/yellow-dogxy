const Revision = {
  fromTime(time) {
    time = time ? new Date(time) : new Date();
    return time.getTime().toString(16);
  },
  compare(a, b) {
    if (!a && !b) { return 0; }
    if (!a) { return -1; }
    if (!b) { return 1; }
    if (a.length > b.length) { return 1; }
    if (a.length < b.length) { return -1; }
    if (a > b) { return 1; }
    if (a < b) { return -1; }
    return 0;
  }
};

exports.Revision = Revision;

class AttachedCache {
  constructor(opt_prop, tag) {
    this.tag = tag;
    this.prop = opt_prop;
    if (typeof this.tag === 'undefined') {
      this.tag = opt_prop;
      this.prop = '_cache';
    }
  }
  get(obj, otherwise) {
    const tag = this.tag(obj);
    const cache = this._getCache(obj);
    if ((cache != null) && (cache.tag === tag)) {
      return cache.value;
    }
    const value = typeof otherwise === 'function' ? otherwise() : otherwise;
    this._setCache(obj, {tag, value});
    return value;
  }
  drop(obj) {
    if (obj[this.prop] != null) {
      return obj[this.prop] = undefined;
    }
  }
  _getCache(obj) { return obj[this.prop]; }
  _setCache(obj, value) {
    if (!Object.prototype.hasOwnProperty.call(obj, this.prop)) {
      Object.defineProperty(obj, this.prop, {writable: true});
    }
    return obj[this.prop] = value;
  }
}

exports.AttachedCache = AttachedCache;

const tld = require('tldjs');

exports.isIp = function(domain) {
  if (domain.indexOf(':') > 0) { return true; } // IPv6
  const lastCharCode = domain.charCodeAt(domain.length - 1);
  if (48 <= lastCharCode && lastCharCode <= 57) { return true; } // IP address ending with number.
  return false;
};

exports.getBaseDomain = function(domain) {
  let left;
  if (exports.isIp(domain)) { return domain; }
  return (left = tld.getDomain(domain)) != null ? left : domain;
};

exports.wildcardForDomain = function(domain) {
  if (exports.isIp(domain)) { return domain; }
  return '*.' + exports.getBaseDomain(domain);
};

const Url = require('url');
exports.baseDomainForUrl = function(url) {
  const domain = Url.parse(url).hostname;
  return exports.getBaseDomain(domain);
};

exports.wildcardForUrl = function(url) {
  const domain = Url.parse(url).hostname;
  return exports.wildcardForDomain(domain);
};
