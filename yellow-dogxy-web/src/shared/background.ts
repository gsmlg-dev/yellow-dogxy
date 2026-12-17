export const prefix = 'yellowdogxy.local.';

export function call<T = void>(method: string, ...args: unknown[]) {
  return send<T>(method, args);
}

export async function send<T = void>(method: string, args: unknown[], refreshActivePage = false): Promise<T> {
  const response = await chrome.runtime.sendMessage({method, args, refreshActivePage});
  if (!response || response.error) {
    const error = response?.error;
    throw new Error(error?.message || error?.reason || String(error || method));
  }
  return response.result;
}
