const {expect} = require('chai');
const {ContentTypeRejectedError, YellowDogxyPac} = require('yellow-dogxy-target');
const fetchUrl = require('../src/module/fetch_url');

describe('fetchUrl', function() {
  function download(profileType, contentType, body) {
    const hints = YellowDogxyPac.Profiles.updateContentTypeHints({profileType});
    return fetchUrl('data:' + contentType + ',' + encodeURIComponent(body), false, hints);
  }

  for (const type of ['text/html;charset=utf-8', 'application/xhtml+xml']) {
    it('rejects ' + type + ' pages before the rule list wildcard', async function() {
      const result = await download('RuleListProfile', type, '<HTML><BODY>Sign in</BODY></HTML>')
        .catch(err => err);
      expect(result).to.be.instanceOf(ContentTypeRejectedError);
    });
  }

  it('rejects HTML even if it mentions the PAC entry point', async function() {
    const result = await download('PacProfile', 'text/html', '<!doctype html><title>FindProxyForURL</title>')
      .catch(err => err);
    expect(result).to.be.instanceOf(ContentTypeRejectedError);
  });

  it('accepts non-HTML content served with a text/html header', async function() {
    const pac = 'function FindProxyForURL() { return "DIRECT"; }';
    expect(await download('PacProfile', 'text/html', pac)).to.equal(pac);
    expect(await download('RuleListProfile', 'text/html', '*.example.com')).to.equal('*.example.com');
  });
});
