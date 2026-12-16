import {html, nothing} from 'lit-html';
import {live} from 'lit-html/directives/live.js';
import {CodeXml, Download, Link2, ListFilter, Replace, Waypoints} from 'lucide';
import {afterSave, notify, run, store, update, updateSubscription} from '../app';
import {confirmAction, editor, icon, input, panel, profileSelect, select} from '../components';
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
  return panel(Waypoints, t('options_group_virtualProfile'), html`
    <p class="description">${t('options_virtualProfileTargetHelp')}</p>
    <label>${t('options_virtualProfileTarget')}
      ${profileSelect(t('options_virtualProfileTarget'), target, results(store.draft, profile), value => {
        profile.defaultProfileName = value;
        update(profile);
      })}
    </label>
    <div class="divider"></div>
    <p class="description">${t('options_virtualProfileReplaceHelp', displayName(target))}</p>
    <button class="btn btn-outline" @click=${replace}>${icon(Replace)} ${t('options_virtualProfileReplace')}</button>
  `);
}

function listConfig(list: Profile, attached: boolean) {
  const options = results(store.draft, list);
  const format = list.format || Profiles.formatByType[list.profileType] || 'Switchy';
  return html`<div class="fields">
    <label>${t('options_ruleListFormat')}
      ${select(t('options_ruleListFormat'), format, Profiles.ruleListFormats.map((name: string) =>
        [name, t('ruleListFormat_' + name)]), value => {
          list.profileType = 'RuleListProfile';
          list.format = value;
          update(list);
        })}
    </label>
    <label>${t('options_ruleListMatchProfile')}
      ${profileSelect(t('options_ruleListMatchProfile'), list.matchProfileName!, options, value => {
        list.matchProfileName = value;
        update(list);
      })}
    </label>
    ${attached ? nothing : html`<label>${t('options_ruleListDefaultProfile')}
      ${profileSelect(t('options_ruleListDefaultProfile'), list.defaultProfileName!, options, value => {
        list.defaultProfileName = value;
        update(list);
      })}
    </label>`}
  </div>`;
}

export function remotePage(profile: Profile, attached = false) {
  const pac = profile.profileType === 'PacProfile';
  const urlKey = pac ? 'pacUrl' : 'sourceUrl';
  const textKey = pac ? 'pacScript' : 'ruleList';
  const url = profile[urlKey] || '';
  const isFile = pac && Profiles.isFileUrl(url);
  const urlLabel = t(pac ? 'options_group_pacUrl' : 'options_group_ruleListUrl');
  const lastUpdate = profile.lastUpdate && new Date(profile.lastUpdate).toLocaleString(document.documentElement.lang);
  const changeUrl = (event: Event) => {
    const value = input(event).trim();
    profile[urlKey] = value;
    const saved = store.saved[profileKey(profile.name)];
    if (saved?.[urlKey] === value && saved.lastUpdate) profile.lastUpdate = saved.lastUpdate;
    else delete profile.lastUpdate;
    update(profile);
  };
  const source = html`
    ${!pac ? listConfig(profile, attached) : nothing}
    <label>${urlLabel}
      <div class="inline-form">
        <input class="input" type="url" placeholder="https://…" spellcheck="false"
          .value=${live(url)} @input=${changeUrl}>
        <button type="button" class="btn btn-outline" ?disabled=${!validUrl(url)}
          @click=${() => updateSubscription(profile.name)}>${icon(Download, 16)} ${t('ui_download')}</button>
      </div>
    </label>
    ${url ? html`<p class=${lastUpdate && !isFile ? 'muted' : 'hint'}>
      ${isFile ? t('options_pacUrlFile') : lastUpdate ?
        t(pac ? 'options_pacScriptLastUpdate' : 'options_ruleListLastUpdate', lastUpdate) :
        t(pac ? 'options_pacScriptObsolete' : 'options_ruleListObsolete')}
    </p>` : html`<p class="muted">${t(pac ? 'options_pacUrlHelp' : 'options_ruleListUrlHelp')}</p>`}`;
  const codeLabel = t(pac ? 'options_group_pacScript' : 'options_group_ruleListText');
  const code = html`
    ${editor(profile.name + ':' + textKey, codeLabel, profile[textKey] || '', value => {
      profile[textKey] = value;
      update(profile);
    }, !!url, pac ? 'javascript' : 'text')}
    ${pac ? credentials(profile, 'all') : nothing}
    ${pac && profile.auth?.all ? html`<p class="hint">${t('options_proxy_authAllWarningPac')}
      ${t(url ? 'options_proxy_authAllWarningPacUrl' : 'options_proxy_authAllWarningPacScript')}
      ${Object.keys(Profiles.referencedBySet(profile, store.draft)).length ? t('options_proxy_authReferencedWarning') : ''}
    </p>` : nothing}`;
  if (attached) return html`${source}${code}`;
  return html`
    ${panel(pac ? Link2 : ListFilter, pac ? t('ui_sourceUrl') : t('options_group_ruleListConfig'), source)}
    ${!isFile ? panel(CodeXml, codeLabel, code)
      : panel(Link2, t('options_proxy_auth'), html`${credentials(profile, 'all')}`)}
  `;
}
