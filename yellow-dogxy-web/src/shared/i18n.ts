type Catalog = Record<string, {message: string; placeholders?: Record<string, {content: string}>}>;
let base: Catalog;
let current: Catalog;
export let locales: string[] = [];
export let locale = localStorage.getItem('options.locale') || '';
export let theme = localStorage.getItem('options.theme') || '';
const dark = matchMedia('(prefers-color-scheme: dark)');

export function setTheme(value: string) {
  theme = value;
  localStorage.setItem('options.theme', theme);
  document.documentElement.dataset.theme = value || (dark.matches ? 'moonlight' : 'sunshine');
}
setTheme(theme);

async function catalog(code: string): Promise<Catalog> {
  const response = await fetch(chrome.runtime.getURL(`_locales/${code}/messages.json`));
  if (!response.ok) throw new Error(response.statusText);
  return response.json();
}

export async function setLocale(value: string, title = 'options_title') {
  if (!base) {
    [base, locales] = await Promise.all([catalog('en'), fetch(chrome.runtime.getURL('locales.json')).then(res => res.json())]);
  }
  locale = locales.includes(value) ? value : '';
  const lang = chrome.i18n.getUILanguage().replace('-', '_');
  const language = lang.split('_')[0];
  const code = locale || locales.find(l => l.toLowerCase() === lang.toLowerCase())
    || locales.find(l => l === language) || locales.find(l => l.startsWith(language + '_')) || 'en';
  current = code === 'en' ? base : await catalog(code);
  document.documentElement.lang = code.replace('_', '-');
  document.documentElement.dir = /^(fa|he)$/.test(code) ? 'rtl' : 'ltr';
  document.title = t(title);
  localStorage.setItem('options.locale', locale);
}

export function t(key: string, ...args: string[]): string {
  const entry = current[key]?.message?.trim() ? current[key] : base[key];
  if (!entry) return key;
  // Legacy translations contain markup. Render only text, including for names
  // supplied by the user, and substitute arguments after stripping tags.
  return entry.message.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '').replaceAll('&amp;', '&').trim()
    .replace(/\$(\w+)\$/g, (_, placeholder) => {
      const position = entry.placeholders?.[placeholder]?.content.slice(1);
      return args[Number(position) - 1] || '';
    });
}

export function displayName(name: string) {
  return name === 'direct' || name === 'system' ? t('profile_' + name).replace(/^\[|\]$/g, '') : name;
}

export function watchTheme(render?: () => void) {
  dark.addEventListener('change', () => {
    if (!theme) {
      setTheme('');
      render?.();
    }
  });
}
