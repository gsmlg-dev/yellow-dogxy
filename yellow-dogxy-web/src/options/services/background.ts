import type {Options} from '../model';

export interface Runtime {
  currentProfileName?: string;
  isSystemProfile?: boolean;
  proxyNotControllable?: string;
  syncOptions?: string;
  firstRun?: string;
  'web.restoreOnlineUrl'?: string;
}
export const prefix = 'yellowdogxy.local.';

export async function call<T = void>(method: string, ...args: unknown[]): Promise<T> {
  const response = await chrome.runtime.sendMessage({method, args});
  if (!response || response.error) {
    const error = response?.error;
    throw new Error(error?.message || error?.reason || String(error || method));
  }
  return response.result;
}

export const isOption = (key: string) => key === 'schemaVersion' || key.startsWith('+') || key.startsWith('-');

export async function getAll(): Promise<Options> {
  const items = await call<Options>('getAll');
  // An older worker may still return logs and runtime data immediately after
  // an unpacked extension upgrade. Never include those in drafts or backups.
  return Object.fromEntries(Object.entries(items).filter(([key]) => isOption(key))) as unknown as Options;
}

export const getState = () => call<Runtime>('getState', [
  'currentProfileName', 'isSystemProfile', 'syncOptions', 'firstRun', 'proxyNotControllable', 'web.restoreOnlineUrl'
]);

export async function download(content: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], {type: 'text/plain;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
