const YellowDogxyTarget = require('yellow-dogxy-target');
const {
  Promise, YellowDogxyPac
} = YellowDogxyTarget;
const ProxyAuth = require('./proxy_auth');

class ProxyImpl {
  constructor(log) {
    this.log = log;
    this._proxyAuth = new ProxyAuth(this.log);
  }
  listenForAuth(ready) {
    this._proxyAuth.listen(ready);
  }
  static isSupported() { return false; }
  applyProfile(profile, meta) { return Promise.reject(); }
  watchProxyChange(callback) { return null; }
  parseExternalProfile(details, options) { return null; }
  _profileNotFound(name) {
    this.log.error(`Profile ${name} not found! Things may go very, very wrong.`);
    return YellowDogxyPac.Profiles.create({
      name,
      profileType: 'VirtualProfile',
      defaultProfileName: 'direct'
    });
  }
  setProxyAuth(profile, options) {
    return Promise.try(() => {
      const referenced_profiles = [];
      const ref_set = YellowDogxyPac.Profiles.allReferenceSet(profile,
        options, {profileNotFound: this._profileNotFound.bind(this)});
      for (var _ of Object.keys(ref_set || {})) {
        var name = ref_set[_];
        profile = YellowDogxyPac.Profiles.byName(name, options);
        if (profile) {
          referenced_profiles.push(profile);
        }
      }
      return this._proxyAuth.setProxies(referenced_profiles);
    });
  }
  getProfilePacScript(profile, meta, options) {
    if (meta == null) { meta = profile; }
    let ast = YellowDogxyPac.PacGenerator.script(options, profile,
      {profileNotFound: this._profileNotFound.bind(this)});
    ast = YellowDogxyPac.PacGenerator.compress(ast);
    const script = YellowDogxyPac.PacGenerator.ascii(ast.print_to_string());
    const profileName = YellowDogxyPac.PacGenerator.ascii(JSON.stringify(meta.name))
      .replace(/\*/g, '\\u002a');
    const revision = encodeURIComponent(String(meta.revision)).replace(/\*/g, '%2A');
    const prefix = `/*YellowDogxyProfile*${profileName}*${revision}*/`;
    return prefix + script;
  }
}

module.exports = ProxyImpl;
