import {ArrowDownToLine, Cloud, CloudDownload, CloudUpload, DatabaseBackup, Download, ExternalLink, FileUp,
  Globe, Keyboard, LifeBuoy, MousePointerClick, Plus, RefreshCw, Settings2, Trash2, X, Zap} from 'lucide';
import {afterSave, notify, redraw, run, store, update, updateSubscription} from '../app';
import {button, confirmAction, dragOver, drop, el, fragment, icon, iconButton, panel, primary, profileSelect, reorder, select, toggle} from '../components';
import {move, selectable} from '../model';
import {call, download, prefix} from '../services/background';
import {displayName, t} from '../services/i18n';
import {parseBackup, validUrl} from '../store';

function setting(key: `-${string}`, label: string) {
  return el('div', 'setting-row', toggle(t(label), !!store.draft[key], value => {
    store.draft[key] = key === '-showConditionTypes' ? Number(value) : value;
    update();
  }));
}

export function generalPage() {
  const options = store.draft;
  const intervals = [15, 60, 180, 360, 720, 1440, -1];
  const customInterval = !intervals.includes(options['-downloadInterval']) ? options['-downloadInterval'] : undefined;
  if (customInterval != null) intervals.push(customInterval);
  const startup = t('options_startupProfile');
  const interval = t('options_downloadInterval');
  return fragment(
    panel(Settings2, t('options_tab_ui'), fragment(
      el('div', 'setting-row', el('span', {}, startup),
        profileSelect(startup, options['-startupProfileName'], selectable(options), name => {
          options['-startupProfileName'] = name;
          update();
        }, t('options_startupProfile_none'))),
      setting('-refreshOnProfileChange', 'options_refreshOnProfileChange'),
      setting('-confirmDeletion', 'options_confirmDeletion'),
      setting('-showInspectMenu', 'options_showInspectMenu'),
      setting('-addConditionsToBottom', 'options_addConditionsToBottom'),
      setting('-showConditionTypes', 'options_showConditionTypesAdvanced'))),
    panel(Globe, t('options_group_networkRequests'), fragment(
      setting('-monitorWebRequests', 'options_monitorWebRequests'),
      setting('-showExternalProfile', 'options_showExternalProfile'))),
    panel(RefreshCw, t('options_downloadOptions'),
      el('div', 'setting-row', el('span', {}, interval),
        select(interval, String(options['-downloadInterval'] ?? 1440),
          intervals.map(n => [String(n), n === customInterval ? n + ' min' : t('options_downloadInterval_' + (n < 0 ? 'never' : n))]),
          value => { options['-downloadInterval'] = Number(value); update(); })),
      button(RefreshCw, t('ui_updateAll'), () => updateSubscription())));
}

export function quickPage() {
  const options = store.draft;
  const names = options['-quickSwitchProfiles'] || [];
  const available = selectable(options).filter(p => !names.includes(p.name));
  const moveTo = (from: number, to: number) => { move(names, from, to); redraw(); };
  const rows = names.map((name, index) => el('div', {className: 'cycle-row', ondragover: dragOver,
    ondrop: event => drop(event, index, moveTo)},
    reorder(index, names.length, moveTo), el('span', 'muted', (index + 1) + '.'),
    el('strong', {}, displayName(name)),
    iconButton(X, t('options_deleteRule') + ' ' + displayName(name), () => { names.splice(index, 1); redraw(); })));
  const choices = available.map(profile => el('button', {className: 'btn btn-outline available-profile',
    title: displayName(profile.name), onclick: () => {
      options['-quickSwitchProfiles'] = [...names, profile.name];
      redraw();
    }}, icon(Plus, 16), el('span', {}, displayName(profile.name))));
  return fragment(
    panel(Zap, t('options_quickSwitch'), fragment(
      el('p', 'description', t('ui_quickHelp')),
      names.length < 2 && el('p', 'hint', t('options_cycledProfilesTooFew')),
      el('div', 'cycle-list', ...rows),
      choices.length > 0 && el('h3', {}, t('options_notCycledProfiles')),
      choices.length > 0 && el('div', 'flex flex-wrap gap-2', ...choices)),
      toggle(t('ui_enabled'), !!options['-enableQuickSwitch'], value => {
        options['-enableQuickSwitch'] = value;
        update();
      })),
    panel(Keyboard, t('options_group_keyboardShortcut'), fragment(
      el('p', 'description', t('options_menuShortcutHelp')),
      button(ExternalLink, t('options_menuShortcutConfigure'),
        () => chrome.tabs.create({url: 'chrome://extensions/shortcuts'})))));
}

export function syncPage() {
  const status = store.state.syncOptions;
  const conflict = status === 'conflict';
  const enabled = status === 'sync';
  const label = t(enabled ? 'options_syncDisable' : conflict ? 'options_syncEnableForce' : 'options_syncEnable');
  const sync = (clear: boolean) => run(async () => {
    if (conflict && !await confirmAction(clear ? t('options_syncReset') : label,
      t(clear ? 'ui_clearRemote' : 'ui_overwriteLocal'), clear ? t('options_syncReset') : label, true)) return;
    if (!conflict && !enabled && !await confirmAction(label, t('ui_syncWarning'), label)) return;
    const done = await afterSave(() => clear ? call('resetOptionsSync') :
      call('setOptionsSync', !enabled, conflict ? {force: true} : undefined));
    if (done) notify(t('options_saveSuccess'));
  });
  return panel(Cloud, t('options_group_syncing'), status === 'unsupported'
    ? el('p', 'description', t('options_syncUnsupportedHelp'))
    : fragment(
      el('p', conflict ? 'hint' : 'description',
        t(enabled ? 'options_syncSyncAlert' : conflict ? 'options_syncConflictAlert' : 'ui_syncHelp')),
      conflict && el('p', 'description', t('ui_conflictHelp')),
      el('div', 'flex flex-wrap gap-3',
        primary(enabled ? X : conflict ? CloudDownload : CloudUpload, label, () => sync(false)),
        conflict && button(Trash2, t('options_syncReset'), () => sync(true), 'btn btn-outline danger', 18))));
}

function backup() {
  return run(() => afterSave(() => download(JSON.stringify(store.saved), 'YellowDogxyOptions.bak')));
}

async function restore(read: () => Promise<string>) {
  if (!await confirmAction(t('options_restoreOnlineSubmit'), t('ui_restoreConfirm'), t('options_restoreOnlineSubmit'), true)) return;
  const backup = parseBackup(await read());
  try {
    await call('reset', backup);
  } catch {
    throw new Error(t('options_importFormatError'));
  }
  await store.load();
  notify(t('options_importSuccess'));
}

function onlineRestore(event: Event) {
  event.preventDefault();
  const url = String(new FormData(event.currentTarget as HTMLFormElement).get('url')).trim();
  return run(() => restore(async () => {
    if (!validUrl(url)) throw new Error(t('ui_invalidUrl'));
    try {
      const response = await fetch(url, {cache: 'no-cache', signal: AbortSignal.timeout(10000)});
      if (!response.ok) throw new Error();
      const text = await response.text();
      await chrome.storage.local.set({[prefix + 'web.restoreOnlineUrl']: url});
      return text;
    } catch {
      throw new Error(t('options_importDownloadError'));
    }
  }));
}

export function ioPage() {
  const file = el('input', {hidden: true, type: 'file', id: 'restore-local-file',
    accept: '.bak,.json,text/plain,application/json'});
  file.onchange = () => {
    const selected = file.files?.[0];
    file.value = '';
    if (selected) run(() => restore(() => selected.text()));
  };
  const online = el('form', {onsubmit: onlineRestore}, el('label', {}, t('options_restoreOnline'),
    el('div', 'inline-form',
      el('input', {className: 'input', type: 'url', name: 'url', required: true, placeholder: 'https://…',
        value: store.state['web.restoreOnlineUrl'] || ''}),
      el('button', {type: 'submit', className: 'btn btn-outline'}, t('options_restoreOnlineSubmit')))));
  return fragment(
    panel(DatabaseBackup, t('options_makeBackup'), fragment(
      el('p', 'description', t('ui_backupHelp')), primary(Download, t('options_makeBackup'), backup))),
    panel(ArrowDownToLine, t('options_restoreOnlineSubmit'), fragment(file,
      button(FileUp, t('options_restoreLocal'), () => file.click()), online)),
    panel(MousePointerClick, t('options_group_importExportProfile'), fragment(
      el('p', 'description', t('options_exportProfileHelp')),
      setting('-exportLegacyRuleList', 'options_exportLegacyRuleList'))));
}

export function aboutPage() {
  const reset = () => run(async () => {
    if (!await confirmAction(t('options_reset'), t('options_resetOptionsConfirm'), t('options_reset'), true)) return;
    await call('reset');
    await store.load();
    notify(t('options_resetSuccess'));
  });
  const logs = () => run(async () => {
    const data = await chrome.storage.local.get('yellowdogxy.log');
    await download(String(data['yellowdogxy.log'] || ''), `YellowDogxyLog_${Date.now()}.txt`);
  });
  const repo = 'https://github.com/gsmlg-dev/yellow-dogxy';
  const link = (href: string, label: string) =>
    el('a', {className: 'text-button', href, target: '_blank', rel: 'noreferrer'}, label);
  const github = link(repo, 'GitHub');
  github.append(icon(ExternalLink, 15));
  return fragment(
    el('section', 'panel about',
      el('img', {src: 'img/icons/icon-128.png', width: 82, height: 82, alt: ''}),
      el('div', {}, el('h2', {}, 'YellowDogxy'), el('p', 'muted', t('about_version', chrome.runtime.getManifest().version))),
      el('p', {}, t('about_app_description')), el('p', {}, t('about_disclaimer_networkService')),
      el('p', {}, t('about_disclaimer_privacy')),
      el('div', 'flex flex-wrap gap-4', github, link(repo + '/wiki/FAQ', 'FAQ'),
        link(repo + '/wiki/Privacy', t('ui_privacy')), link('COPYING', 'GPLv3'), link('AUTHORS', t('ui_authors')),
        link('licenses.txt', t('ui_licenses')))),
    panel(LifeBuoy, t('ui_support'), el('div', 'flex flex-wrap gap-3',
      el('a', {className: 'btn btn-outline', href: repo + '/issues/new', target: '_blank', rel: 'noreferrer'},
        icon(ExternalLink, 16), t('popup_reportIssues')),
      button(Download, t('popup_errorLog'), logs), button(Trash2, t('options_reset'), reset, 'btn btn-ghost danger'))));
}
