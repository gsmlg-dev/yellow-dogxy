import {Check, TriangleAlert, X} from 'lucide';
import {confirmAction, el, icon, iconButton} from './components';
import {bypassList, byName, profileKey, profilePath, profiles, Profiles} from './model';
import type {Profile, SwitchProfile} from './model';
import {applySource, Problem, rulesPerPage, switchText} from './rules';
import {call, getState, prefix} from './services/background';
import {locale, message, t} from './services/i18n';
import {Store} from './store';

export const store = new Store();
const app = document.querySelector<HTMLElement>('#app')!;
const notice = document.querySelector<HTMLElement>('#notice')!;
let timeout: number;
export let busy = false;
export let route = '';
export let redraw: (part?: 'status' | 'draft') => void;
export let view = newView();

function newView() {
  return {
    advanced: false, textMode: false, bypassInput: '', bypassText: '',
    source: null as null | {initial: string; text: string; error?: string},
    showNotes: false, showAdvancedTypes: false, page: 0, mobileNav: false
  };
}

export function current(): Profile | undefined {
  if (route.startsWith('/profile/')) return byName(store.draft, decodeURIComponent(route.slice(9)));
}

export function dirty() {
  return store.dirty || pendingInput();
}

function pendingInput() {
  return !!view.bypassInput.trim() || view.source?.text !== view.source?.initial;
}

export function notify(text: string, error = false) {
  clearTimeout(timeout);
  notice.className = error ? 'error' : '';
  notice.hidden = false;
  const hide = () => { notice.hidden = true; };
  notice.replaceChildren(icon(error ? TriangleAlert : Check), el('span', {}, text), iconButton(X, t('dialog_close'), hide));
  if (!error) timeout = window.setTimeout(hide, 3000);
}

export function update(profile?: Profile) {
  if (profile) Profiles.dropCache(profile);
  redraw('draft');
}

export function run(action: () => Promise<unknown>) {
  if (busy) return;
  const before = {view, draft: store.draft, locale, page: view.page, advanced: view.advanced, bypass: view.bypassInput};
  busy = true;
  app.inert = true;
  app.ariaBusy = 'true';
  notice.hidden = true;
  return action().catch(error => {
    if (error instanceof Problem && error.profileName) {
      if (current()?.name !== error.profileName) go(profilePath(error.profileName));
      if (error.ruleIndex != null) view.page = Math.floor(error.ruleIndex / rulesPerPage);
      if (current()?.profileType === 'FixedProfile') {
        const profile = current()!;
        view.advanced ||= !!(profile.proxyForHttp || profile.proxyForHttps || profile.proxyForFtp);
      }
      requestAnimationFrame(() => {
        const field = document.querySelector<HTMLElement>('main :invalid, .condition-field:has(.form-error) input');
        field?.focus();
        field?.scrollIntoView({block: 'center'});
      });
    } else if (error instanceof Problem && error.key === 'options_cycledProfilesTooFew') {
      go('/quick');
    }
    notify(message(error), true);
  }).finally(() => {
    busy = false;
    app.inert = false;
    app.ariaBusy = 'false';
    // Cancelled dialogs and validation errors should leave native undo stacks intact.
    const rebuild = view !== before.view || store.draft !== before.draft || locale !== before.locale ||
      view.page !== before.page || view.advanced !== before.advanced || view.bypassInput !== before.bypass;
    redraw(rebuild ? undefined : 'draft');
  });
}

function defaultRoute() {
  const first = profiles(store.draft)[0];
  return first ? profilePath(first.name) : '/general';
}

function navigate(path: string) {
  const pathOnly = path.replace(/^#!?/, '').split('?')[0];
  route = pathOnly === '/ui' ? '/quick' : pathOnly;
  if (route.startsWith('/profile/')) {
    try {
      const name = decodeURIComponent(route.slice(9));
      if (name.startsWith('__') || !store.draft[profileKey(name)]) route = defaultRoute();
    } catch {
      route = defaultRoute();
    }
  } else if (!['/general', '/quick', '/io', '/sync', '/about'].includes(route)) {
    route = defaultRoute();
  }
  history.replaceState(null, '', '#' + route);
  localStorage.setItem(prefix + 'web.last_url', JSON.stringify(route));
  view = newView();
  const profile = current();
  view.advanced = !!(profile?.proxyForHttp || profile?.proxyForHttps || profile?.proxyForFtp);
  view.showNotes = !!profile?.rules?.some(rule => rule.note);
  window.scrollTo(0, 0);
}

export function go(path: string) {
  if (path !== route) history.pushState(null, '', '#' + path);
  navigate(path);
}

export function checkSource() {
  const draft = view.source;
  if (draft && draft.text !== draft.initial) {
    try {
      applySource(draft.text, current() as SwitchProfile, store.draft);
      draft.initial = draft.text;
      draft.error = '';
    } catch (error) {
      draft.error = message(error);
      throw error;
    }
  }
}

export function toggleSource() {
  try {
    checkSource();
    if (view.source) {
      view.source = null;
      view.page = 0;
      view.showNotes = !!current()?.rules?.some(rule => rule.note);
    } else {
      const text = switchText(store.draft, current() as SwitchProfile);
      view.source = {initial: text, text};
    }
  } catch (error) {
    notify(message(error), true);
    return redraw('draft');
  }
  redraw();
}

export function flush() {
  checkSource();
  if (view.bypassInput.trim()) {
    const profile = current()!;
    const entries = profile.bypassList ??= [];
    const patterns = new Set(entries.map(item => item.pattern));
    for (const item of bypassList(view.bypassInput)) {
      if (patterns.has(item.pattern)) continue;
      entries.push(item);
      patterns.add(item.pattern);
    }
    view.bypassInput = '';
    Profiles.dropCache(profile);
  }
}

function resetView() {
  if (route.startsWith('/profile/') && !current()) {
    navigate(defaultRoute());
  } else {
    const source = !!view.source;
    const previous = view;
    const scroll = window.scrollY;
    navigate(route);
    view.page = previous.page;
    requestAnimationFrame(() => window.scrollTo(0, scroll));
    view.advanced ||= previous.advanced;
    view.showAdvancedTypes = previous.showAdvancedTypes;
    if (source && current()?.profileType === 'SwitchProfile') toggleSource();
  }
}

export function save() {
  return run(async () => {
    flush();
    await store.save();
    resetView();
    notify(t('options_saveSuccess'));
  });
}

export function discard() {
  return run(async () => {
    if (!await confirmAction(t('options_discard'), t('ui_discardConfirm'), t('options_discard'), true)) return;
    await store.load();
    navigate(route);
  });
}

export async function afterSave(action: () => Promise<void>) {
  flush();
  const done = await store.afterSave(() => confirmAction(t('options_modalHeader_applyOptions'),
    t('options_applyOptionsConfirm'), t('dialog_save')), action);
  if (done) resetView();
  return done;
}

export function activate(name: string) {
  return run(async () => {
    if (await afterSave(() => call('applyProfile', name))) notify(t('ui_activated', name));
  });
}

export function updateSubscription(name?: string) {
  return run(async () => {
    let failure = '';
    const done = await afterSave(async () => {
      const response = await call<Record<string, {_error?: string; message?: string}>>('updateProfile', name, 'bypass_cache');
      for (const item of Object.values(response)) {
        if (item._error) failure = item.message || t('options_profileDownloadError');
      }
    });
    if (done) notify(failure || t('options_profileDownloadSuccess'), !!failure);
  });
}

export async function start(draw: typeof redraw) {
  redraw = draw;
  await store.load();
  if (store.state.firstRun) await chrome.storage.local.set({[prefix + 'firstRun']: ''});
  let last = '';
  try { last = JSON.parse(localStorage.getItem(prefix + 'web.last_url') || '""'); } catch {}
  navigate(location.hash || last || defaultRoute());
  app.ariaBusy = 'false';
  redraw();
  window.addEventListener('hashchange', () => {
    try {
      if (busy) return;
      flush();
      navigate(location.hash);
      notice.hidden = true;
      redraw();
    } catch (error) {
      notify(message(error), true);
      redraw('draft');
    } finally {
      history.replaceState(null, '', '#' + route);
    }
  });
  window.addEventListener('beforeunload', event => {
    if (!dirty()) return;
    event.preventDefault();
    event.returnValue = true;
  });
  window.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (dirty() && !document.querySelector('dialog[open]')) save();
    }
  });
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local') return;
    if (!busy && !pendingInput() && store.receive(changes)) {
      resetView();
      redraw();
    }
    const stateKeys = ['currentProfileName', 'isSystemProfile', 'syncOptions', 'proxyNotControllable'];
    if (stateKeys.some(name => prefix + name in changes)) {
      try {
        store.state = await getState();
        redraw('status');
      } catch (error) { notify(message(error), true); }
    }
  });
}
