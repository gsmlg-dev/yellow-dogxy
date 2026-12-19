import 'yellow-dogxy-pac/browser-flag';
import pac from 'yellow-dogxy-pac';

export const {Profiles, RuleList, Conditions, PacGenerator} = pac;
export const profileTypes = ['FixedProfile', 'SwitchProfile', 'PacProfile', 'RuleListProfile', 'VirtualProfile'];
export const proxyKeys = ['fallbackProxy', 'proxyForHttp', 'proxyForHttps', 'proxyForFtp'] as const;
export type ProxyKey = typeof proxyKeys[number];
export type Endpoint = {scheme: string; host: string; port: number};
export type Credentials = {username: string; password: string};
export interface Condition {
  conditionType: string;
  pattern?: string;
  ip?: string;
  prefixLength?: number;
}
export type Rule = {condition: Condition; profileName: string; note?: string};
export type BuiltinRule = {enabled: boolean; profileName: string};
export type BuiltinRules = {
  local?: BuiltinRule;
  privateNetwork?: BuiltinRule;
};
export interface Profile extends Partial<Record<ProxyKey, Endpoint>> {
  name: string;
  profileType: string;
  color: string;
  builtin?: boolean;
  revision?: string;
  syncOptions?: string;
  syncError?: {reason: string};
  auth?: Record<string, Credentials>;
  bypassList?: {conditionType: string; pattern: string}[];
  defaultProfileName?: string;
  matchProfileName?: string;
  rules?: Rule[];
  builtinRules?: BuiltinRules;
  pacUrl?: string;
  pacScript?: string;
  sourceUrl?: string;
  ruleList?: string;
  format?: string;
  lastUpdate?: string;
}
export type SwitchProfile = Profile & {rules: Rule[]; defaultProfileName: string};
export interface Options {
  schemaVersion: number;
  [key: `+${string}`]: Profile;
  [key: `-${string}`]: string | number | boolean | string[];
  '-startupProfileName': string;
  '-quickSwitchProfiles': string[];
  '-enableQuickSwitch': boolean;
  '-downloadInterval': number;
}

export const attachedName = (name: string) => '__ruleListOf_' + name;
export const profileKey = (name: string) => `+${name}` as const;
export const profilePath = (name: string) => '/profile/' + encodeURIComponent(name);
export const byName = (options: Options, name: string): Profile | undefined => Profiles.byName(name, options);

export function profiles(options: Options): Profile[] {
  return Object.keys(options).filter(key => key.startsWith('+') && !key.startsWith('+__'))
    .map(key => options[key as `+${string}`]).sort((a, b) =>
      profileTypes.indexOf(a.profileType) - profileTypes.indexOf(b.profileType) || a.name.localeCompare(b.name));
}

export function selectable(options: Options): Profile[] {
  return [...Object.values<Profile>(Profiles.builtinProfiles), ...profiles(options).filter(p => !p.name.startsWith('_'))];
}

export function results(options: Options, owner: Profile): Profile[] {
  return Profiles.validResultProfilesFor(owner, options).filter((p: Profile) => !p.name.startsWith('__'));
}

export function nameError(options: Options, name: string): string {
  if (!name.trim()) return 'options_profileNameEmpty';
  if (name.startsWith('__')) return 'options_profileNameReserved';
  if (byName(options, name) || options[profileKey(attachedName(name))]) return 'options_profileNameConflict';
  return '';
}

export function removeProfile(options: Options, name: string) {
  const attached = attachedName(name);
  const refs = new Set<string>(Object.values(Profiles.referencedBySet(name, options)));
  if (options[profileKey(attached)]) {
    refs.delete(attached);
    for (const ref of Object.values<string>(Profiles.referencedBySet(attached, options))) {
      if (ref !== name) refs.add(ref);
    }
  }
  if (refs.size) {
    const owners = new Set([...refs].map(n => n.replace(/^__ruleListOf_/, '')));
    throw new Error([...owners].join(', '));
  }
  delete options[profileKey(name)];
  delete options[profileKey(attached)];
  if (options['-startupProfileName'] === name) options['-startupProfileName'] = '';
  if (options['-quickSwitchProfiles']) {
    options['-quickSwitchProfiles'] = options['-quickSwitchProfiles'].filter(n => n !== name);
  }
}

export function setProxy(profile: Profile, key: ProxyKey, scheme: string) {
  const previous = profile[key];
  const ports: Record<string, number> = {http: 80, https: 443, socks4: 1080, socks5: 1080};
  if (scheme) {
    const fallback = profile.fallbackProxy;
    profile[key] = {
      scheme, host: previous?.host ?? fallback?.host ?? '',
      port: previous?.port ?? (fallback?.scheme === scheme ? fallback.port : ports[scheme])
    };
  } else {
    delete profile[key];
  }
  if (scheme !== 'http' && scheme !== 'https') setAuth(profile, key);
}

export function setAuth(profile: Profile, key: string, auth?: Credentials) {
  if (auth?.username) {
    (profile.auth ??= {})[key] = auth;
  } else if (profile.auth) {
    delete profile.auth[key];
    if (!Object.keys(profile.auth).length) delete profile.auth;
  }
}

export function bypassList(text: string) {
  return text.split(/[\n,;]+/).map(item => item.trim()).filter(Boolean)
    .map(pattern => ({pattern, conditionType: 'BypassCondition'}));
}

export function move<T>(list: T[], from: number, to: number) {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return;
  list.splice(to, 0, list.splice(from, 1)[0]);
}

export function fileStem(name: string) {
  return name.replace(/[^\p{L}\p{N}._-]+/gu, '_');
}
