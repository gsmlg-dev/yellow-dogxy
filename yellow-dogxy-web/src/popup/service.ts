import {call, prefix, send} from '../shared/background';
import type {Condition, Profile} from '../options/model';
import type {PageInfo, PopupState, RequestInfo} from './model';

export async function getPopup() {
  const [state, [tab]] = await Promise.all([
    call<PopupState>('getState', [
      'availableProfiles', 'currentProfileName', 'isSystemProfile', 'validResultProfiles',
      'currentProfileCanAddRule', 'proxyNotControllable', 'externalProfile',
      'showExternalProfile', 'lastProfileNameForCondition'
    ]),
    chrome.tabs.query({active: true, lastFocusedWindow: true})
  ]);
  const tabId = tab?.id;
  const page = tabId != null && tab.url && !state.proxyNotControllable ?
    await call<PageInfo | null>('getPageInfo', {tabId, url: tab.url}) : null;
  return {state, page: page || {}, tabId};
}

export function watchRequests(tabId: number, update: (info: RequestInfo) => void) {
  const port = chrome.runtime.connect({name: 'tabRequestInfo'});
  port.onMessage.addListener(update);
  port.postMessage({tabId});
  return () => port.disconnect();
}

export async function openOptions(hash = '') {
  const url = chrome.runtime.getURL('options.html');
  const [tab] = await chrome.tabs.query({url});
  if (tab?.id != null) {
    await chrome.tabs.update(tab.id, hash ? {active: true, url: url + hash} : {active: true});
  } else {
    await chrome.tabs.create({url: url + hash});
  }
}

// The worker applies the user's refresh preference only after each change succeeds.
export const switchProfile = (name: string) => send('applyProfile', [name], true);
export const setDefault = (name: string, target: string) => send('setDefaultProfile', [name, target], true);
export const setTemporary = (domain: string, name: string) => send('addTempRule', [domain, name], true);

export async function addRules(conditions: Condition[], target: string) {
  await send('addCondition', [conditions, target], true);
  await chrome.storage.local.set({[prefix + 'lastProfileNameForCondition']: target});
}

export async function saveExternal(profile: Profile, name: string) {
  await call('addProfile', {...profile, name});
  await switchProfile(name);
}
