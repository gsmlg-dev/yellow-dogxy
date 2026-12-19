import {attachedName, byName, Conditions, profileKey, Profiles, RuleList} from './model';
import type {BuiltinRules, Condition, Options, Profile, Rule, SwitchProfile} from './model';
import {conditionTypes, normalizeDomain, patternError} from '../shared/condition';

export {conditionTypes};
export const rulesPerPage = 50;

export class Problem extends Error {
  profileName?: string;
  ruleIndex?: number;

  constructor(public key: string, public args: string[] = []) {
    super(key);
  }
}

export function newCondition(conditionType: string, pattern = ''): Condition {
  switch (conditionType) {
    case 'IpCondition': return {conditionType, ip: ''};
    case 'DomainSuffixCondition': return {conditionType, pattern: normalizeDomain(pattern, true)};
    case 'DomainCondition': return {conditionType, pattern: normalizeDomain(pattern, true)};
    default: return {conditionType: 'DomainSuffixCondition', pattern: normalizeDomain(pattern, true)};
  }
}

export const ipText = (condition: Condition) => condition.prefixLength == null
  ? condition.ip || '' : condition.ip + '/' + condition.prefixLength;

export function conditionError(condition: Condition): string {
  const {conditionType: type} = condition;
  if (type === 'IpCondition') {
    const text = ipText(condition);
    if (!text.trim()) return 'ui_missingPattern';
    return Conditions.parseIp(text) ? '' : 'ui_invalidIp';
  }
  if (type === 'DomainCondition' || type === 'DomainSuffixCondition') {
    return patternError(type, condition.pattern || '');
  }
  return 'ui_unsupportedCondition';
}

export function checkRules(rules: Rule[], allowBuiltin = false) {
  for (const [index, rule] of rules.entries()) {
    const type = rule.condition.conditionType;
    if (allowBuiltin && (type === 'LocalCondition' || type === 'PrivateNetworkCondition' || type === 'TrueCondition')) {
      continue;
    }
    const problem = conditionError(rule.condition);
    if (problem) {
      const error = new Problem(problem);
      error.ruleIndex = index;
      throw error;
    }
    if (type === 'DomainCondition') {
      rule.condition.pattern = normalizeDomain(rule.condition.pattern || '', false);
    } else if (type === 'DomainSuffixCondition') {
      rule.condition.pattern = normalizeDomain(rule.condition.pattern || '', true);
    } else if (type === 'IpCondition' && rule.condition.prefixLength == null) {
      const address = Conditions.parseIp(rule.condition.ip);
      rule.condition.ip = Conditions.normalizeIp(address);
      rule.condition.prefixLength = address.subnetMask;
    }
  }
}

export function ensureBuiltinRules(profile: SwitchProfile): Required<BuiltinRules> {
  const defaults = Profiles.defaultBuiltinRules();
  const current = profile.builtinRules ??= {};
  current.local ??= {...defaults.local};
  current.privateNetwork ??= {...defaults.privateNetwork};
  return current as Required<BuiltinRules>;
}

export function attachment(options: Options, profile: Profile): Profile | undefined {
  return options[profileKey(attachedName(profile.name))];
}

// The parent routes unmatched traffic through the attached list. The list then
// holds the fallback shown in the switch editor.
export function fallbackOwner(options: Options, profile: SwitchProfile): Profile {
  const list = attachment(options, profile);
  return list && profile.defaultProfileName === list.name ? list : profile;
}

export function toggleList(options: Options, profile: SwitchProfile, enabled: boolean) {
  const name = attachedName(profile.name);
  let list = attachment(options, profile);
  if (enabled) {
    if (profile.defaultProfileName === name) return;
    if (!list) {
      list = Profiles.create(name, 'RuleListProfile') as Profile;
      list.color = profile.color;
      options[profileKey(name)] = list;
    }
    list.defaultProfileName = profile.defaultProfileName;
    Profiles.dropCache(list);
    profile.defaultProfileName = name;
  } else if (profile.defaultProfileName === name) {
    profile.defaultProfileName = list?.defaultProfileName || 'direct';
  }
  Profiles.dropCache(profile);
}

export function switchText(options: Options, profile: SwitchProfile, withResult = true): string {
  const rules = structuredClone(profile.rules);
  checkRules(rules);
  return RuleList.Switchy.compose({
    rules, defaultProfileName: fallbackOwner(options, profile).defaultProfileName
  }, {withResult}).replaceAll('\r\n', '\n');
}

export function parseSource(text: string, owner: Profile, options: Options, requireResult: boolean): Rule[] {
  const source = text.trim().replaceAll('\r\n', '\n');
  const switchy = RuleList.Switchy;
  if (requireResult && !switchy.directReferenceSet({ruleList: source})) {
    throw new Problem('ruleList_error_resultNotEnabled');
  }
  const rules: Rule[] = switchy.parseRules(source, owner.matchProfileName, owner.defaultProfileName,
    {strict: true, source: false});
  const referrers = Profiles.referencedBySet(owner, options);
  for (const name of new Set(rules.map(rule => rule.profileName))) {
    const target = byName(options, name);
    if (!target || !Profiles.isIncludable(target) || name.startsWith('__')) {
      throw new Problem('ruleList_error_unknownProfile', [name]);
    }
    if (name === owner.name || profileKey(name) in referrers) {
      throw new Problem('ruleList_error_circularReference', [name]);
    }
  }
  const body = requireResult ? rules.slice(0, -1) : rules;
  checkRules(body, !requireResult);
  return rules;
}

export function applySource(text: string, profile: SwitchProfile, options: Options) {
  const rules = parseSource(text, profile, options, true);
  const last = rules.pop();
  if (!last || last.condition.conditionType !== 'TrueCondition') throw new Problem('ruleList_error_noDefaultRule');
  const fallback = fallbackOwner(options, profile);
  if (last.profileName === fallback.name) throw new Problem('ruleList_error_circularReference', [last.profileName]);
  fallback.defaultProfileName = last.profileName;
  profile.rules = rules;
  Profiles.dropCache(fallback);
  Profiles.dropCache(profile);
}
