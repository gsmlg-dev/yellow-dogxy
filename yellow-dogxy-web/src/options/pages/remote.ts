import {CodeXml, Download, Link2, ListFilter, Replace, Waypoints} from 'lucide';
import {afterSave, notify, redraw, run, store, update, updateSubscription} from '../app';
import {button, confirmAction, editor, el, fragment, icon, panel, profileSelect, select} from '../components';
import {profileKey, Profiles, results} from '../model';
import type {Profile} from '../model';
import {call} from '../services/background';
import {displayName, t} from '../services/i18n';
import {validUrl} from '../store';
import {credentials} from './fixed';

export function virtualPage(profile: Profile) {
  const target = profile.defaultProfileName!;
  const replace = () => run(async () => {
    const from = displayName(target);
    if (!await confirmAction(t('options_modalHeader_replaceProfile'),
        t('options_replaceProfileConfirm', from, profile.name) + ' ' + t('options_replaceProfileHelp', from, profile.name),
        t('options_replaceProfile'))) return;
    if (await afterSave(() => call('replaceRef', target, profile.name))) notify(t('options_replaceProfileSuccess'));
  });
  const choices = profileSelect(t('options_virtualProfileTarget'), target, results(store.draft, profile), value => {
    profile.defaultProfileName = value;
    update(profile);
    redraw();
  });
  return panel(Waypoints, t('options_group_virtualProfile'), fragment(
    el('p', 'description', t('options_virtualProfileTargetHelp')),
    el('label', {}, t('options_virtualProfileTarget'), choices),
    el('div', 'divider'),
    el('p', 'description', t('options_virtualProfileReplaceHelp', displayName(target))),
    button(Replace, t('options_virtualProfileReplace'), replace)));
}

function listConfig(list: Profile, attached: boolean) {
  const options = results(store.draft, list);
  const format = list.format || Profiles.formatByType[list.profileType] || 'Switchy';
  const formats = Profiles.ruleListFormats.map((name: string) => [name, t('ruleListFormat_' + name)]);
  const target = (key: 'matchProfileName' | 'defaultProfileName', label: string) =>
    el('label', {}, label, profileSelect(label, list[key]!, options, value => {
      list[key] = value;
      update(list);
    }));
  return el('div', 'fields',
    el('label', {}, t('options_ruleListFormat'), select(t('options_ruleListFormat'), format, formats, value => {
      list.profileType = 'RuleListProfile';
      list.format = value;
      update(list);
    })),
    target('matchProfileName', t('options_ruleListMatchProfile')),
    !attached && target('defaultProfileName', t('options_ruleListDefaultProfile')));
}

export function remotePage(profile: Profile, attached = false) {
  const pac = profile.profileType === 'PacProfile';
  const urlKey = pac ? 'pacUrl' : 'sourceUrl';
  const textKey = pac ? 'pacScript' : 'ruleList';
  const urlLabel = t(pac ? 'options_group_pacUrl' : 'options_group_ruleListUrl');
  const codeLabel = t(pac ? 'options_group_pacScript' : 'options_group_ruleListText');
  const urlInput = el('input', {className: 'input', type: 'url', placeholder: 'https://…',
    spellcheck: false, value: profile[urlKey] || ''});
  const download = button(Download, t('ui_download'), () => updateSubscription(profile.name));
  const info = el('p');
  const warning = el('p', 'hint');
  const code = editor(codeLabel, profile[textKey] || '', value => {
    profile[textKey] = value;
    update(profile);
  }, !!urlInput.value, pac ? 'javascript' : 'text');
  const syncSource = () => {
    const url = profile[urlKey] || '';
    const isFile = pac && Profiles.isFileUrl(url);
    const last = profile.lastUpdate && new Date(profile.lastUpdate).toLocaleString(document.documentElement.lang);
    download.disabled = !validUrl(url);
    code.toggleAttribute('readonly', !!url);
    info.className = !url || (last && !isFile) ? 'muted' : 'hint';
    if (!url) info.textContent = t(pac ? 'options_pacUrlHelp' : 'options_ruleListUrlHelp');
    else if (isFile) info.textContent = t('options_pacUrlFile');
    else if (last) info.textContent = t(pac ? 'options_pacScriptLastUpdate' : 'options_ruleListLastUpdate', last);
    else info.textContent = t(pac ? 'options_pacScriptObsolete' : 'options_ruleListObsolete');
    if (!pac) return;
    code.hidden = isFile;
    warning.hidden = isFile || !profile.auth?.all;
    if (!warning.hidden) warning.textContent = [
      t('options_proxy_authAllWarningPac'),
      t(url ? 'options_proxy_authAllWarningPacUrl' : 'options_proxy_authAllWarningPacScript'),
      Object.keys(Profiles.referencedBySet(profile, store.draft)).length ? t('options_proxy_authReferencedWarning') : ''
    ].join(' ');
    const heading = code.closest('section')?.querySelector('h2');
    if (heading) heading.replaceChildren(icon(isFile ? Link2 : CodeXml, 19), isFile ? t('options_proxy_auth') : codeLabel);
  };
  urlInput.oninput = () => {
    const value = urlInput.value.trim();
    profile[urlKey] = value;
    const saved = store.saved[profileKey(profile.name)];
    if (saved?.[urlKey] === value && saved.lastUpdate) profile.lastUpdate = saved.lastUpdate;
    else delete profile.lastUpdate;
    update(profile);
    syncSource();
  };
  const source = fragment(!pac && listConfig(profile, attached),
    el('label', {}, urlLabel, el('div', 'inline-form', urlInput, download)), info);
  const content = fragment(code, pac && credentials(profile, 'all', syncSource), pac && warning);
  const page = attached ? fragment(source, content) : fragment(
    panel(pac ? Link2 : ListFilter, pac ? t('ui_sourceUrl') : t('options_group_ruleListConfig'), source),
    panel(CodeXml, codeLabel, content));
  syncSource();
  return page;
}
