import {html, nothing} from 'lit-html';
import {keyed} from 'lit-html/directives/keyed.js';
import {styleMap} from 'lit-html/directives/style-map.js';
import {Check, Download, Ellipsis, FileCode2, ListFilter, Network, Pencil, Power, Shuffle, Trash2, Waypoints} from 'lucide';
import {afterSave, activate, flush, go, run, notify, store, update} from '../app';
import {confirmAction, dialog, icon, iconButton} from '../components';
import {attachedName, byName, fileStem, nameError, PacGenerator, profileKey, profilePath, Profiles,
  profileTypes, removeProfile} from '../model';
import type {Profile, SwitchProfile} from '../model';
import {basicTypes, fallbackOwner, legacyRules, switchText} from '../rules';
import {call, download} from '../services/background';
import {t} from '../services/i18n';
import {fixedPage} from './fixed';
import {remotePage, virtualPage} from './remote';
import {switchPage} from './switch';

const icons = [Network, Shuffle, FileCode2, ListFilter, Waypoints];
const colors = ['#84bdf6', '#70cd9d', '#e8ac70', '#b1a1e0', '#ea9198'];
const typeOf = (profile: Profile) => Profiles.formatByType[profile.profileType] ? 'RuleListProfile' : profile.profileType;
export const profileIcon = (profile: Profile) => icons[profileTypes.indexOf(typeOf(profile))] || Network;

export function color(profile: Profile) {
  let target: Profile | undefined = profile;
  while (target?.profileType === 'VirtualProfile') target = byName(store.draft, target.defaultProfileName || 'direct');
  let value = target?.color || '#999999';
  if (/^#[\da-f]{3}$/i.test(value)) value = value.replace(/[\da-f]/gi, digit => digit + digit);
  return /^#[\da-f]{6}$/i.test(value) ? value : '#999999';
}

export function editName(profile?: Profile) {
  return run(async () => {
    const data = await dialog({
      title: t(profile ? 'options_modalHeader_renameProfile' : 'options_modalHeader_newProfile'),
      body: html`
        <label>${t('options_newProfileName')}
          <input class="input" name="name" type="text" required autofocus autocomplete="off"
            .value=${profile?.name || ''}>
        </label>
        ${profile ? nothing : html`<fieldset class="profile-types">
          <legend>${t('options_profileType')}</legend>
          ${profileTypes.map((type, i) => html`<label>
            ${icon(icons[i], 20)}
            <span>${t('options_profileType' + type)}<small>${t('options_profileDesc' + type)}</small></span>
            <input type="radio" name="type" value=${type} ?checked=${i === 0}>
          </label>`)}
        </fieldset>`}
      `,
      submit: t(profile ? 'options_renameProfile' : 'options_createProfile'),
      validate(data) {
        const name = String(data.get('name')).trim();
        const error = nameError(store.draft, name);
        return name !== profile?.name && error ? t(error) : '';
      }
    });
    if (!data) return;
    const name = String(data.get('name')).trim();
    if (name === profile?.name) return;
    if (name.startsWith('_') && !await confirmAction(name, t('options_profileNameHidden'))) return;
    if (profile) {
      if (!await afterSave(async () => {
        const attached = attachedName(profile.name);
        await call('renameProfile', profile.name, name);
        if (byName(store.draft, attached)) await call('renameProfile', attached, attachedName(name));
      })) return;
    } else {
      flush();
      const type = String(data.get('type'));
      const created: Profile = Profiles.create(name, type);
      created.color = colors[Object.keys(store.draft).filter(key => key.startsWith('+')).length % colors.length];
      if (type === 'FixedProfile') created.fallbackProxy = {scheme: 'http', host: '', port: 8080};
      store.draft[profileKey(name)] = created;
    }
    go(profilePath(name));
  });
}

function deleteProfile(profile: Profile) {
  return run(async () => {
    const options = store.draft;
    const name = profile.name;
    if (!await confirmAction(t('options_modalHeader_deleteProfile'),
        html`${t('options_deleteProfileConfirm')} <strong>${name}</strong>`, t('options_deleteProfile'), true)) return;
    try {
      removeProfile(options, name);
    } catch (error) {
      notify(t('options_profileReferredBy') + ' ' + (error as Error).message, true);
      return;
    }
    go('');
  });
}

function exportPac(profile: Profile) {
  return run(async () => {
    flush();
    const ast = PacGenerator.script(structuredClone(store.draft), profile.name);
    const content = PacGenerator.ascii(ast.print_to_string({beautify: true, comments: true}));
    await download(content, 'YellowDogxyProfile_' + fileStem(profile.name) + '.pac');
  });
}

function exportRules(profile: SwitchProfile) {
  return run(async () => {
    flush();
    const options = store.draft;
    const legacy = options['-exportLegacyRuleList'] && !options['-showConditionTypes'] &&
      profile.rules.every(rule => basicTypes.includes(rule.condition.conditionType));
    const name = fileStem(profile.name);
    if (legacy) {
      await download(legacyRules(profile, fallbackOwner(options, profile).defaultProfileName!), 'SwitchyRules_' + name + '.ssrl');
    } else {
      await download(switchText(options, profile, false), 'YellowDogxyRules_' + name + '.sorl');
    }
  });
}

function profileBody(profile: Profile) {
  switch (typeOf(profile)) {
    case 'FixedProfile': return fixedPage(profile);
    case 'SwitchProfile': return switchPage(profile as SwitchProfile);
    case 'RuleListProfile':
    case 'PacProfile': return remotePage(profile);
    case 'VirtualProfile': return virtualPage(profile);
    default: return html`<p class="hint">${t('options_profileUnsupported', profile.profileType)}</p>`;
  }
}

export function profilePage(profile: Profile) {
  const active = store.active === profile.name;
  const type = typeOf(profile);
  const tint = color(profile);
  return keyed(profile, html`
    <div class="page-heading">
      <div class="profile-title">
        <span class="profile-icon" style=${styleMap({'--tint': tint})}>
          ${icon(profileIcon(profile), 25)}
          ${type === 'VirtualProfile' ? nothing : html`<input type="color" title=${t('ui_color')}
            aria-label=${t('ui_color')} .value=${tint}
            @input=${(event: Event) => { profile.color = (event.target as HTMLInputElement).value; update(profile); }}>`}
        </span>
        <div class="min-w-0">
          <div class="flex items-center gap-1"><h1>${profile.name}</h1>
            ${iconButton(Pencil, t('options_renameProfile'), () => editName(profile))}</div>
          <p>${profileTypes.includes(type) ? t('options_profileType' + type) : type}</p>
        </div>
      </div>
      <div class="actions">
        ${active ? html`<span class="active-badge">${icon(Check, 16)} ${t('ui_active')}</span>` :
          html`<el-dm-button @click=${() => activate(profile.name)}>${icon(Power, 16)} ${t('ui_useProfile')}</el-dm-button>`}
        <details class="menu-wrap">
          <summary aria-label=${t('options_navHeader_actions')} class="btn btn-outline">${icon(Ellipsis, 20)}</summary>
          <div class="flyout">
            <button @click=${() => editName(profile)}>${icon(Pencil)} ${t('options_renameProfile')}</button>
            <button @click=${() => exportPac(profile)}>${icon(Download)} ${t('options_profileExportPac')}</button>
            ${type === 'SwitchProfile' ? html`<button @click=${() => exportRules(profile as SwitchProfile)}>
              ${icon(ListFilter)} ${t('options_profileExportRuleList')}</button>` : nothing}
            <button class="danger" @click=${() => deleteProfile(profile)}>${icon(Trash2)} ${t('options_deleteProfile')}</button>
          </div>
        </details>
      </div>
    </div>
    ${profile.syncOptions === 'disabled' ? html`<p class="hint">
      ${t('options_profileSyncDisabled' + (profile.syncError ? '_' + profile.syncError.reason : ''))}
    </p>` : nothing}
    ${profileBody(profile)}
  `);
}
