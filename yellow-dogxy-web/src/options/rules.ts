import {attachedName, byName, Conditions, profileKey, Profiles, RuleList} from './model';
import type {Condition, Options, Profile, Rule, SwitchProfile} from './model';

export const rulesPerPage = 50;

export class Problem extends Error {
  profileName?: string;
  ruleIndex?: number;

  constructor(public key: string, public args: string[] = []) {
    super(key);
  }
}

export const basicTypes = ['HostWildcardCondition', 'UrlWildcardCondition', 'UrlRegexCondition', 'FalseCondition'];
export const advancedTypes = ['HostWildcardCondition', 'HostRegexCondition', 'HostLevelsCondition', 'IpCondition',
  'UrlWildcardCondition', 'UrlRegexCondition', 'KeywordCondition', 'WeekdayCondition', 'TimeCondition', 'FalseCondition'];

export function newCondition(conditionType: string, pattern = ''): Condition {
  switch (conditionType) {
    case 'IpCondition': return {conditionType, ip: ''};
    case 'HostLevelsCondition': return {conditionType, minValue: 1, maxValue: 3};
    case 'TimeCondition': return {conditionType, startHour: 0, endHour: 23};
    case 'WeekdayCondition': return {conditionType, days: '-MTWtF-'};
    default: return {conditionType, pattern};
  }
}

export const ipText = (condition: Condition) => condition.prefixLength == null
  ? condition.ip || '' : condition.ip + '/' + condition.prefixLength;

export function conditionError(condition: Condition) {
  const {conditionType: type, pattern = ''} = condition;
  const range = (a = NaN, b = NaN, min: number, max: number) =>
    Number.isInteger(a) && Number.isInteger(b) && a >= min && b <= max && a <= b;
  switch (type) {
    case 'FalseCondition':
    case 'TrueCondition': return '';
    case 'IpCondition': return Conditions.parseIp(ipText(condition)) ? '' : 'ui_invalidIp';
    case 'HostLevelsCondition': return range(condition.minValue, condition.maxValue, 0, 99) ? '' : 'ui_invalidRange';
    case 'TimeCondition': return range(condition.startHour, condition.endHour, 0, 23) ? '' : 'ui_invalidRange';
    case 'WeekdayCondition': return Conditions.getWeekdayList(condition).some(Boolean) ? '' : 'ui_invalidDays';
    case 'UrlRegexCondition':
    case 'HostRegexCondition':
      try { new RegExp(pattern); } catch { return 'ui_invalidRegex'; }
  }
  return pattern.trim() ? '' : 'ui_missingPattern';
}

export function checkRules(rules: Rule[]) {
  for (const [index, rule] of rules.entries()) {
    const problem = conditionError(rule.condition);
    if (problem) {
      const error = new Problem(problem);
      error.ruleIndex = index;
      throw error;
    }
    if (rule.condition.conditionType === 'IpCondition' && rule.condition.prefixLength == null) {
      const address = Conditions.parseIp(rule.condition.ip);
      rule.condition.ip = Conditions.normalizeIp(address);
      rule.condition.prefixLength = address.subnetMask;
    }
  }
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
  checkRules(rules);
  return rules;
}

export function applySource(text: string, profile: SwitchProfile, options: Options) {
  const rules = parseSource(text, profile, options, true);
  const last = rules.pop();
  if (!last) throw new Problem('ruleList_error_noDefaultRule');
  const fallback = fallbackOwner(options, profile);
  if (last.profileName === fallback.name) throw new Problem('ruleList_error_circularReference', [last.profileName]);
  fallback.defaultProfileName = last.profileName;
  profile.rules = rules;
  Profiles.dropCache(fallback);
  Profiles.dropCache(profile);
}

export function legacyRules(profile: SwitchProfile, fallback: string) {
  const wildcard = [], regexp = [];
  for (const {condition, profileName} of profile.rules) {
    const prefix = profileName === fallback ? '!' : '';
    if (condition.conditionType === 'HostWildcardCondition') wildcard.push(prefix + '@*://' + condition.pattern + '/*');
    if (condition.conditionType === 'UrlWildcardCondition') wildcard.push(prefix + '@' + condition.pattern);
    if (condition.conditionType === 'UrlRegexCondition') regexp.push(prefix + condition.pattern);
  }
  return ['; Summary: Proxy Switchy! Exported Rule List', '#BEGIN', '[wildcard]', ...wildcard,
    '[regexp]', ...regexp, '#END'].join('\r\n');
}
