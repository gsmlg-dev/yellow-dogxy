import {Check, Download, Ellipsis, FileCode2, ListFilter, Network, Pencil, Power, Shuffle, Trash2, Waypoints} from 'lucide';
import {afterSave, activate, flush, go, run, notify, redraw, store, update} from '../app';
import {button, confirmAction, dialog, el, fragment, icon, iconButton, primary} from '../components';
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
      body: fragment(
        el('label', {}, t('options_newProfileName'), el('input', {className: 'input', name: 'name', type: 'text',
          required: true, autofocus: true, autocomplete: 'off', value: profile?.name || ''})),
        !profile && el('fieldset', 'profile-types', el('legend', {}, t('options_profileType')),
          ...profileTypes.map((type, i) => el('label', {}, icon(icons[i], 20),
            el('span', {}, t('options_profileType' + type), el('small', {}, t('options_profileDesc' + type))),
            el('input', {type: 'radio', name: 'type', value: type, checked: i === 0}))))),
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
        fragment(t('options_deleteProfileConfirm') + ' ', el('strong', {}, name)), t('options_deleteProfile'), true)) return;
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
    default: return el('p', 'hint', t('options_profileUnsupported', profile.profileType));
  }
}

export function activation(profile: Profile) {
  return store.active === profile.name
    ? el('span', 'active-badge', icon(Check, 16), t('ui_active'))
    : primary(Power, t('ui_useProfile'), () => activate(profile.name));
}

export function profilePage(profile: Profile) {
  const type = typeOf(profile);
  const badge = el('span', 'profile-icon', icon(profileIcon(profile), 25));
  badge.style.setProperty('--tint', color(profile));
  if (type !== 'VirtualProfile') {
    const picker = el('input', {type: 'color', title: t('ui_color'), ariaLabel: t('ui_color'), value: color(profile)});
    picker.oninput = () => {
      profile.color = picker.value;
      badge.style.setProperty('--tint', picker.value);
      update(profile);
      redraw('status');
    };
    badge.append(picker);
  }
  const title = el('div', 'profile-title', badge, el('div', 'min-w-0',
    el('div', 'flex items-center gap-1', el('h1', {}, profile.name),
      iconButton(Pencil, t('options_renameProfile'), () => editName(profile))),
    el('p', {}, profileTypes.includes(type) ? t('options_profileType' + type) : type)));
  const menu = el('details', 'menu-wrap',
    el('summary', {ariaLabel: t('options_navHeader_actions'), className: 'btn btn-outline'}, icon(Ellipsis, 20)),
    el('div', 'flyout',
      button(Pencil, t('options_renameProfile'), () => editName(profile), '', 18),
      button(Download, t('options_profileExportPac'), () => exportPac(profile), '', 18),
      type === 'SwitchProfile' && button(ListFilter, t('options_profileExportRuleList'),
        () => exportRules(profile as SwitchProfile), '', 18),
      button(Trash2, t('options_deleteProfile'), () => deleteProfile(profile), 'danger', 18)));
  return fragment(
    el('div', 'page-heading', title, el('div', 'actions', activation(profile), menu)),
    profile.syncOptions === 'disabled' && el('p', 'hint',
      t('options_profileSyncDisabled' + (profile.syncError ? '_' + profile.syncError.reason : ''))),
    profileBody(profile));
}
