import {byName, Conditions, Profiles, proxyKeys, RuleList} from './model';
import type {Options, Profile} from './model';
import {checkRules, parseSource, Problem} from './rules';
import {call, getAll, getState, isOption} from './services/background';
import type {Runtime} from './services/background';

type Key = keyof Options;
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function validUrl(value: string, allowFile = false) {
  try {
    const {protocol} = new URL(value);
    return protocol === 'https:' || protocol === 'http:' || (allowFile && protocol === 'file:');
  } catch {
    return false;
  }
}

// Older exports may omit options. Check the structure of fields that are
// present without rewriting their values or applying today's editing defaults.
function readableProfile(profile: Profile, name: string) {
  if (!name || profile?.name !== name || typeof profile.profileType !== 'string') return false;
  if (profile.bypassList != null && (!Array.isArray(profile.bypassList) ||
      profile.bypassList.some(entry => typeof entry?.pattern !== 'string'))) return false;
  if (profile.rules != null && (!Array.isArray(profile.rules) || profile.rules.some(rule => {
    const condition = rule?.condition;
    return typeof rule?.profileName !== 'string' || typeof condition?.conditionType !== 'string' ||
      (condition.pattern != null && typeof condition.pattern !== 'string');
  }))) return false;
  if (profile.builtinRules != null) {
    if (typeof profile.builtinRules !== 'object' || Array.isArray(profile.builtinRules)) return false;
    for (const key of ['local', 'privateNetwork'] as const) {
      const entry = profile.builtinRules[key];
      if (entry != null && (typeof entry.enabled !== 'boolean' || typeof entry.profileName !== 'string')) return false;
    }
  }
  return proxyKeys.every(key => {
    const endpoint = profile[key];
    return !endpoint || (typeof endpoint.scheme === 'string' && typeof endpoint.host === 'string');
  });
}

// Parse text before sending it to the worker, so its structured log redaction
// also applies to imported credentials. Keep legacy SwitchySharp imports working.
export function parseBackup(content: string): Options {
  try {
    const text = content.trim();
    const json = text.startsWith('{') ? text :
      new TextDecoder().decode(Uint8Array.from(atob(text), char => char.charCodeAt(0)));
    const data = JSON.parse(json);
    if (data.config && !data.schemaVersion) return data;
    const keys = Object.keys(data).filter(key => key.startsWith('+') || key.startsWith('-'));
    if (![1, 2, 3].includes(data.schemaVersion) || !keys.length) throw new Error();
    for (const key of keys) {
      if (key.startsWith('+') && !readableProfile(data[key], key.slice(1))) throw new Error();
    }
    const quick = data['-quickSwitchProfiles'];
    if (quick !== undefined && (!Array.isArray(quick) || quick.some(name => typeof name !== 'string'))) throw new Error();
    Profiles.assertNoCycles(data);
    return data;
  } catch {
    throw new Problem('options_importFormatError');
  }
}

function validateProfile(profile: Profile, options: Options) {
  for (const key of proxyKeys) {
    const endpoint = profile[key];
    if (!endpoint) continue;
    if (!endpoint.host || /[\s/?#@]/.test(endpoint.host) ||
        (endpoint.host.includes(':') && !Conditions.parseIp(endpoint.host))) {
      throw new Problem('ui_invalidHost');
    }
    if (!Number.isInteger(endpoint.port) || endpoint.port < 1 || endpoint.port > 65535) {
      throw new Problem('ui_invalidPort');
    }
  }
  if (Object.values(profile.auth || {}).some(auth => !auth.username?.trim())) throw new Problem('ui_authRequired');
  if (profile.rules) checkRules(profile.rules);
  if (profile.sourceUrl && !validUrl(profile.sourceUrl)) throw new Problem('ui_invalidUrl');
  if (profile.pacUrl) {
    if (!validUrl(profile.pacUrl, true)) throw new Problem('ui_invalidUrl');
    if (Profiles.isFileUrl(profile.pacUrl) && Object.keys(Profiles.referencedBySet(profile, options)).length) {
      throw new Problem('options_pacUrlFileDisabled');
    }
  }
  if (!profile.sourceUrl && profile.ruleList && profile.format === 'Switchy' && RuleList.Switchy.detect(profile.ruleList.trim())) {
    parseSource(profile.ruleList, profile, options, false);
  }
  for (const name of Object.values<string>(Profiles.directReferenceSet(profile))) {
    const target = byName(options, name);
    if (target?.pacUrl && Profiles.isFileUrl(target.pacUrl)) throw new Problem('options_pacUrlFileDisabled');
    if (!target || !Profiles.isIncludable(target)) throw new Problem('ruleList_error_unknownProfile', [name]);
  }
}

export function changedKeys(saved: Options, draft: Options) {
  const keys = new Set([...Object.keys(saved), ...Object.keys(draft)] as Key[]);
  return [...keys].filter(key => !equal(saved[key], draft[key]));
}

// Use jsondiffpatch's replacement form for each changed option. Never send a
// stale array index after the popup or another tab has modified the same profile.
export function preparePatch(saved: Options, draft: Options, latest: Options) {
  const keys = changedKeys(saved, draft);
  const candidate = structuredClone(latest);
  const delta: Record<string, unknown[]> = {};
  for (const key of keys) {
    if (!equal(saved[key], latest[key])) throw new Problem('ui_conflict');
    if (key in draft) {
      const next = structuredClone(draft[key]);
      Object.assign(candidate, {[key]: next});
      delta[key] = key in saved ? [saved[key], next] : [next];
      if (key.startsWith('+')) Profiles.updateRevision(next);
    } else {
      delete candidate[key];
      delta[key] = [saved[key], 0, 0];
    }
  }
  Profiles.assertNoCycles(candidate);
  for (const key of keys) {
    if (key.startsWith('+') && key in candidate) {
      try {
        validateProfile(candidate[key as `+${string}`], candidate);
      } catch (error) {
        if (error instanceof Problem) error.profileName = key.slice(1).replace(/^__ruleListOf_/, '');
        throw error;
      }
    }
    if (key.startsWith('+') && !(key in candidate) && Object.keys(Profiles.referencedBySet(key.slice(1), candidate)).length) {
      throw new Problem('ui_conflict');
    }
  }
  if (candidate['-enableQuickSwitch'] && (candidate['-quickSwitchProfiles']?.length ?? 0) < 2 &&
      keys.some(key => key === '-enableQuickSwitch' || key === '-quickSwitchProfiles')) {
    throw new Problem('options_cycledProfilesTooFew');
  }
  return delta;
}

export class Store {
  saved!: Options;
  draft!: Options;
  state: Runtime = {};
  get active() { return this.state.isSystemProfile ? 'system' : this.state.currentProfileName || ''; }
  get dirty() { return changedKeys(this.saved, this.draft).length > 0; }

  accept(options: Options) {
    this.saved = options;
    this.draft = structuredClone(options);
  }

  receive(changes: Record<string, chrome.storage.StorageChange>) {
    const keys = Object.keys(changes).filter(isOption);
    if (!keys.length || this.dirty) return false;
    // Storage may publish a reset before the worker has reloaded its own copy.
    const latest = {...this.saved};
    for (const key of keys) {
      const value = changes[key].newValue;
      if (value === undefined) delete latest[key as Key];
      else Object.assign(latest, {[key]: value});
    }
    this.accept(latest);
    return true;
  }

  async load() {
    const [options, state] = await Promise.all([getAll(), getState()]);
    this.accept(options);
    this.state = state;
  }

  async save() {
    const delta = preparePatch(this.saved, this.draft, await getAll());
    if (Object.keys(delta).length) await call('patch', delta);
    await this.load();
  }

  async afterSave(confirmSave: () => Promise<boolean>, operation: () => Promise<void>) {
    if (this.dirty) {
      if (!await confirmSave()) return false;
      await this.save();
    }
    await operation();
    await this.load();
    return true;
  }
}
