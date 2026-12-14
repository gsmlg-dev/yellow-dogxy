const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  Promise
} = YellowDogxyTarget;
const Url = require('url');
const {
  ContentTypeRejectedError
} = YellowDogxyTarget;

const requestUrl = dest_url => Promise.resolve().then(() => fetch(dest_url)).then(response => response.text().then(function(body) {
  const headers = {};
  response.headers.forEach((value, key) => headers[key.toLowerCase()] = value);
  return [{
    statusCode: response.status,
    headers
  }, body];})).catch(function(err) {
  if (err instanceof YellowDogxyTarget.NetworkError) { throw err; }
  throw new YellowDogxyTarget.NetworkError(err);
});

const rejectHttpStatus = function(pair) {
  const status = pair[0].statusCode;
  if (!status) {
    throw new YellowDogxyTarget.NetworkError({statusCode: status});
  }
  if (status === 404) {
    throw new YellowDogxyTarget.HttpNotFoundError({statusCode: status});
  }
  if ((status >= 500) && (status < 600)) {
    throw new YellowDogxyTarget.HttpServerError({statusCode: status});
  }
  if (status >= 400) {
    throw new YellowDogxyTarget.HttpError({statusCode: status});
  }
  return pair;
};

const fetchUrl = function(dest_url, opt_bypass_cache, opt_type_hints) {
  const getResBody = function(...args) {
    const [response, body] = Array.from(args[0]);
    if (!opt_type_hints) { return body; }
    const contentType = response.headers['content-type']?.toLowerCase();
    for (var hint of Array.from(opt_type_hints)) {
      var handler = hintHandlers[hint] != null ? hintHandlers[hint] : defaultHintHandler;
      var result = handler(response, body, {contentType, hint});
      if (result != null) { return result; }
    }
    throw new ContentTypeRejectedError(
      'Unrecognized Content-Type: ' + contentType);
    return body;
  };

  const load = url => requestUrl(url).then(rejectHttpStatus).then(getResBody);

  if (opt_bypass_cache && (dest_url.indexOf('?') < 0)) {
    const parsed = Url.parse(dest_url, true);
    parsed.search = undefined;
    parsed.query['_'] = Date.now();
    const dest_url_nocache = Url.format(parsed);
    // Try first with the dumb parameter to bypass cache.
    return load(dest_url_nocache).catch(() => // If failed, try again with the original URL.
    load(dest_url));
  } else {
    return load(dest_url);
  }
};

var defaultHintHandler = function(response, body, {contentType, hint}) {
  if (('!' + contentType) === hint) {
    throw new ContentTypeRejectedError(
      'Response Content-Type blacklisted: ' + contentType);
  }
  if (contentType === hint) {
    return body;
  }
};

var hintHandlers = {
  '*'(response, body) {
    // Allow all contents.
    return body;
  },

  '!text/html'(response, body, {contentType, hint}) {
    if (contentType === hint) {
      // Sometimes other content can also be served with the text/html
      // Content-Type header. So we check if the body actually looks like HTML.
      let looksLikeHtml = false;
      if ((body.indexOf('<!DOCTYPE') >= 0) || (body.indexOf('<!doctype') >= 0)) {
        looksLikeHtml = true;
      } else if (body.indexOf('</html>') >= 0) {
        looksLikeHtml = true;
      } else if (body.indexOf('</body>') >= 0) {
        looksLikeHtml = true;
      }

      if (looksLikeHtml) {
        throw new ContentTypeRejectedError('Response must not be HTML.');
      }
    }
  },

  '!application/xhtml+xml'(...args) { return hintHandlers['!text/html'](...Array.from(args || [])); },

  'application/x-ns-proxy-autoconfig'(response, body, {contentType, hint}) {
    if (contentType === hint) {
      return body;
    }
    // Sometimes PAC scripts can also be served using with wrong Content-Type.
    if (body.indexOf('FindProxyForURL') >= 0) {
      return body;
    } else {
      // The content is not a PAC script if it does not contain FindProxyForURL.
      return undefined;
    }
  }
};

module.exports = fetchUrl;
