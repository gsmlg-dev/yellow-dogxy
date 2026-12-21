const fs = require('fs');
const path = require('path');
const po2json = require('po2json');

// Weblate directory → Chrome _locales code. null means the catalog has no
// Chrome locale of its own (literary Chinese, Acoli, generic Traditional).
const localeMap = {
  ach: null,
  cs: 'cs',
  de: 'de',
  en_US: 'en',
  es: 'es',
  es_AR: 'es_419',
  fa: 'fa',
  fr: 'fr',
  he_IL: 'he',
  id: 'id',
  is: 'is',
  it: 'it',
  ja: 'ja',
  lzh: null,
  nb_NO: 'no',
  nl: 'nl',
  pl: 'pl',
  pt: 'pt_PT',
  pt_BR: 'pt_BR',
  ru: 'ru',
  si: 'si',
  sk: 'sk',
  sl: 'sl',
  tr: 'tr',
  uk: 'uk',
  zh_CN: 'zh_CN',
  zh_Hant: null,
  zh_TW: 'zh_TW'
};

function convert(poFile) {
  const json = po2json.parseFileSync(poFile);
  const result = {};
  for (const key of Object.keys(json || {})) {
    if (!key) continue;
    const value = json[key];
    let message = value[1];
    if (typeof message !== 'string') continue;
    const refs = [];
    let matchCount = 0;
    message = message.replace(/\$(\d+:)?(\w+)\$/g, (_, order, ref) => {
      matchCount++;
      const index = order ? parseInt(order, 10) : matchCount;
      refs[index] = ref;
      return '$' + ref + '$';
    });
    let placeholders;
    if (matchCount) {
      placeholders = {};
      for (let i = 0; i < refs.length; i++) {
        const placeholder = refs[i] != null ? refs[i] : ('_unused_' + i);
        placeholders[placeholder] = {content: '$' + i};
      }
    }
    if (message === ' ') message = '';
    result[key] = {message, placeholders};
  }
  return result;
}

function writeLocale(buildLocales, code, messages) {
  const dest = path.join(buildLocales, code, 'messages.json');
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  fs.writeFileSync(dest, JSON.stringify(messages));
  console.log('wrote ' + dest);
}

const root = path.join(__dirname, '..');
const localesRoot = path.join(root, '../yellow-dogxy-locales');
const fallback = convert(path.join(localesRoot, 'en_US/LC_MESSAGES/yellow-dogxy-web.po'));
const buildLocales = path.join(root, 'build/_locales');

fs.writeFileSync(path.join(root, 'build/locales.json'), JSON.stringify(Object.values(localeMap).filter(Boolean)));

for (const dir of fs.readdirSync(localesRoot)) {
  if (!Object.prototype.hasOwnProperty.call(localeMap, dir)) {
    throw new Error('No Chrome locale mapping for yellow-dogxy-locales/' + dir);
  }
  const code = localeMap[dir];
  if (!code) continue;
  const poFile = path.join(localesRoot, dir, 'LC_MESSAGES/yellow-dogxy-web.po');
  const messages = convert(poFile);
  for (const key of ['manifest_app_name', 'manifest_app_description', 'manifest_icon_default_title']) {
    if (!messages[key]?.message.trim()) messages[key] = fallback[key];
  }
  messages.options_profileEditSourceHelpUrl = {message: 'help.html#rules'};
  writeLocale(buildLocales, code, messages);
  if (code === 'zh_CN') writeLocale(buildLocales, 'zh', messages);
}
