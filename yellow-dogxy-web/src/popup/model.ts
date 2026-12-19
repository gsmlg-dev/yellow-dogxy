import type {Condition, Profile} from '../options/model';
import {conditionTypes, isIpLiteral, normalizeDomain, parseIpCidr} from '../shared/condition';

export {conditionTypes};

export interface MenuProfile extends Profile {
  desc?: string;
  validResultProfiles?: string[];
}

export interface PopupState {
  availableProfiles: Record<string, MenuProfile>;
  currentProfileName: string;
  validResultProfiles: string[];
  currentProfileCanAddRule?: boolean;
  isSystemProfile?: boolean;
  showExternalProfile?: boolean;
  externalProfile?: Profile;
  proxyNotControllable?: string;
  lastProfileNameForCondition?: string;
}

export interface PageInfo {
  hostname?: string;
  domain?: string;
  tempRuleProfileName?: string;
  errorCount?: number;
}

export interface RequestInfo {
  errorCount?: number;
  summary?: Record<string, {errorCount: number}>;
}

// Popup shortcuts 1–9 follow the original profile order.
const order: Record<string, number> = {
  FixedProfile: -2, PacProfile: -1, VirtualProfile: 1, SwitchProfile: 2, RuleListProfile: 3
};

function compare(a: MenuProfile, b: MenuProfile) {
  return (order[a.profileType] || 0) - (order[b.profileType] || 0) ||
    (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

export function customProfiles(state: PopupState) {
  return Object.values(state.availableProfiles).filter(p => !p.builtin && !p.name.startsWith('_')).sort(compare);
}

export function resultProfiles(state: PopupState, names = state.validResultProfiles) {
  return (names || []).map(name => state.availableProfiles['+' + name])
    .filter(p => p && !p.name.startsWith('__')).sort(compare);
}

export function profileTarget(profile: MenuProfile, state: PopupState) {
  const seen = new Set<string>();
  while (profile.profileType === 'VirtualProfile' && !seen.has(profile.name)) {
    seen.add(profile.name);
    const target = state.availableProfiles['+' + profile.defaultProfileName];
    if (!target) break;
    profile = target;
  }
  return profile;
}

export function selectedResult(choices: MenuProfile[], temporary?: string, previous?: string) {
  return [temporary, previous, 'direct'].find(name => choices.some(p => p.name === name)) || choices[0]?.name || '';
}

export function temporaryTargets(choices: MenuProfile[], active: string, override?: string) {
  return override || choices.length < 2 ? choices : choices.filter(p => p.name !== active);
}

export function defaultConditionType(domain = '', hostname = domain) {
  return isIpLiteral(hostname || domain) ? 'IpCondition' : 'DomainSuffixCondition';
}

export function conditionPattern(type: string, domain: string, hostname = domain) {
  if (type === 'IpCondition') {
    const parsed = parseIpCidr(hostname || domain);
    return parsed ? `${parsed.ip}/${parsed.prefixLength}` : '';
  }
  if (type === 'DomainCondition') {
    return normalizeDomain(hostname || domain, true);
  }
  return normalizeDomain(domain, true);
}

export function buildCondition(type: string, value: string): Condition {
  if (type === 'IpCondition') {
    const parsed = parseIpCidr(value)!;
    return {conditionType: 'IpCondition', ip: parsed.ip, prefixLength: parsed.prefixLength};
  }
  if (type === 'DomainCondition') {
    return {conditionType: 'DomainCondition', pattern: normalizeDomain(value, false)};
  }
  return {conditionType: 'DomainSuffixCondition', pattern: normalizeDomain(value, true)};
}

export function externalNameError(state: PopupState, name: string) {
  if (!name.trim()) return 'options_profileNameEmpty';
  if (name.startsWith('_')) return 'ui_externalNameHidden';
  if (state.availableProfiles['+' + name]) return 'options_profileNameConflict';
  return '';
}

export function failedDomains(info: RequestInfo): [string, number][] {
  return Object.entries(info.summary || {})
    .filter(([, item]) => item.errorCount > 0)
    .sort(([, a], [, b]) => b.errorCount - a.errorCount)
    .map(([name, item]) => [name, item.errorCount]);
}
