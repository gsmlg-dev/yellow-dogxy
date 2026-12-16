import {html, nothing} from 'lit-html';
import {ArrowDownToLine, Cloud, CloudDownload, CloudUpload, DatabaseBackup, Download, ExternalLink, FileUp,
  Globe, Keyboard, LifeBuoy, MousePointerClick, Plus, RefreshCw, Settings2, Trash2, X, Zap} from 'lucide';
import {afterSave, notify, redraw, run, store, updateSubscription} from '../app';
import {confirmAction, dragOver, drop, icon, iconButton, panel, profileSelect, reorder, select, toggle} from '../components';
import {move, selectable} from '../model';
import {call, download, prefix} from '../services/background';
import {displayName, t} from '../services/i18n';
import {parseBackup, validUrl} from '../store';

function setting(key: `-${string}`, label: string) {
  return html`<div class="setting-row">${toggle(t(label), !!store.draft[key], value => {
    store.draft[key] = key === '-showConditionTypes' ? Number(value) : value;
    redraw();
  })}</div>`;
}

export function generalPage() {
  const options = store.draft;
  const intervals = [15, 60, 180, 360, 720, 1440, -1];
  const customInterval = !intervals.includes(options['-downloadInterval']) ? options['-downloadInterval'] : undefined;
  if (customInterval != null) intervals.push(customInterval);
  return html`
    ${panel(Settings2, t('options_tab_ui'), html`
      <div class="setting-row"><span>${t('options_startupProfile')}</span>
        ${profileSelect(t('options_startupProfile'), options['-startupProfileName'], selectable(options), name => {
          options['-startupProfileName'] = name;
          redraw();
        }, t('options_startupProfile_none'))}
      </div>
      ${setting('-refreshOnProfileChange', 'options_refreshOnProfileChange')}
      ${setting('-confirmDeletion', 'options_confirmDeletion')}
      ${setting('-showInspectMenu', 'options_showInspectMenu')}
      ${setting('-addConditionsToBottom', 'options_addConditionsToBottom')}
      ${setting('-showConditionTypes', 'options_showConditionTypesAdvanced')}
    `)}
    ${panel(Globe, t('options_group_networkRequests'), html`
      ${setting('-monitorWebRequests', 'options_monitorWebRequests')}
      ${setting('-showExternalProfile', 'options_showExternalProfile')}
      ${store.state.proxyNotControllable ? html`<p class="hint">${t('options_conflicts_lowerPriority')}</p>` : nothing}
    `)}
    ${panel(RefreshCw, t('options_downloadOptions'), html`
      <div class="setting-row"><span>${t('options_downloadInterval')}</span>
        ${select(t('options_downloadInterval'), String(options['-downloadInterval'] ?? 1440),
          intervals.map(n => [String(n), n === customInterval ? n + ' min' : t('options_downloadInterval_' + (n < 0 ? 'never' : n))]),
          value => { options['-downloadInterval'] = Number(value); redraw(); })}
      </div>
    `, html`<button class="btn btn-outline" @click=${() => updateSubscription()}>
      ${icon(RefreshCw, 16)} ${t('ui_updateAll')}</button>`)}
  `;
}

export function quickPage() {
  const options = store.draft;
  const names = options['-quickSwitchProfiles'] || [];
  const available = selectable(options).filter(p => !names.includes(p.name));
  const moveTo = (from: number, to: number) => { move(names, from, to); redraw(); };
  return html`
    ${panel(Zap, t('options_quickSwitch'), html`
      <p class="description">${t('ui_quickHelp')}</p>
      ${names.length < 2 ? html`<p class="hint">${t('options_cycledProfilesTooFew')}</p>` : nothing}
      <div class="cycle-list">
        ${names.map((name, index) => html`<div class="cycle-row" @dragover=${dragOver}
          @drop=${(event: DragEvent) => drop(event, index, moveTo)}>
          ${reorder(index, names.length, moveTo)} <span class="muted">${index + 1}.</span>
          <strong>${displayName(name)}</strong>
          ${iconButton(X, t('options_deleteRule') + ' ' + displayName(name), () => { names.splice(index, 1); redraw(); })}
        </div>`)}
      </div>
      ${available.length ? html`<h3>${t('options_notCycledProfiles')}</h3>
        <div class="flex flex-wrap gap-2">${available.map(profile => html`
          <button class="btn btn-outline available-profile" title=${displayName(profile.name)}
            @click=${() => { options['-quickSwitchProfiles'] = [...names, profile.name]; redraw(); }}>
            ${icon(Plus, 16)} <span>${displayName(profile.name)}</span></button>`)}
        </div>` : nothing}
    `, toggle(t('ui_enabled'), !!options['-enableQuickSwitch'], value => {
      options['-enableQuickSwitch'] = value;
      redraw();
    }))}
    ${panel(Keyboard, t('options_group_keyboardShortcut'), html`
      <p class="description">${t('options_menuShortcutHelp')}</p>
      <button class="btn btn-outline" @click=${() => chrome.tabs.create({url: 'chrome://extensions/shortcuts'})}>
        ${icon(ExternalLink, 16)} ${t('options_menuShortcutConfigure')}</button>
    `)}
  `;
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
  return panel(Cloud, t('options_group_syncing'), html`
    ${status === 'unsupported' ? html`<p class="description">${t('options_syncUnsupportedHelp')}</p>` : html`
      <p class=${conflict ? 'hint' : 'description'}>
        ${t(enabled ? 'options_syncSyncAlert' : conflict ? 'options_syncConflictAlert' : 'ui_syncHelp')}
      </p>
      ${conflict ? html`<p class="description">${t('ui_conflictHelp')}</p>` : nothing}
      <div class="flex flex-wrap gap-3">
        <el-dm-button @click=${() => sync(false)}>
          ${icon(enabled ? X : conflict ? CloudDownload : CloudUpload)} ${label}
        </el-dm-button>
        ${conflict ? html`<button class="btn btn-outline danger" @click=${() => sync(true)}>
          ${icon(Trash2)} ${t('options_syncReset')}</button>` : nothing}
      </div>
    `}
  `);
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
  return html`
    ${panel(DatabaseBackup, t('options_makeBackup'), html`
      <p class="description">${t('ui_backupHelp')}</p>
      <el-dm-button @click=${backup}>${icon(Download)} ${t('options_makeBackup')}</el-dm-button>
    `)}
    ${panel(ArrowDownToLine, t('options_restoreOnlineSubmit'), html`
      <input hidden type="file" id="restore-local-file" accept=".bak,.json,text/plain,application/json"
        @change=${(event: Event) => {
          const field = event.target as HTMLInputElement;
          const file = field.files?.[0];
          field.value = '';
          if (file) run(() => restore(() => file.text()));
        }}>
      <button class="btn btn-outline" @click=${() => document.getElementById('restore-local-file')?.click()}>
        ${icon(FileUp)} ${t('options_restoreLocal')}</button>
      <form @submit=${onlineRestore}>
        <label>${t('options_restoreOnline')}
          <div class="inline-form">
            <input class="input" type="url" name="url" required placeholder="https://…"
              .value=${store.state['web.restoreOnlineUrl'] || ''}>
            <button type="submit" class="btn btn-outline">${t('options_restoreOnlineSubmit')}</button>
          </div>
        </label>
      </form>
    `)}
    ${panel(MousePointerClick, t('options_group_importExportProfile'), html`
      <p class="description">${t('options_exportProfileHelp')}</p>
      ${setting('-exportLegacyRuleList', 'options_exportLegacyRuleList')}
    `)}
  `;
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
  return html`
    <section class="panel about">
      <img src="img/icons/icon-128.png" width="82" height="82" alt="">
      <div><h2>YellowDogxy</h2><p class="muted">${t('about_version', chrome.runtime.getManifest().version)}</p></div>
      <p>${t('about_app_description')}</p>
      <p>${t('about_disclaimer_networkService')}</p>
      <p>${t('about_disclaimer_privacy')}</p>
      <div class="flex flex-wrap gap-4">
        <a class="text-button" href="https://github.com/gsmlg-dev/yellow-dogxy" rel="noreferrer" target="_blank">GitHub ${icon(ExternalLink, 15)}</a>
        <a class="text-button" href="https://github.com/gsmlg-dev/yellow-dogxy/wiki/FAQ" target="_blank" rel="noreferrer">FAQ</a>
        <a class="text-button" href="https://github.com/gsmlg-dev/yellow-dogxy/wiki/Privacy" target="_blank" rel="noreferrer">${t('ui_privacy')}</a>
        <a class="text-button" href="COPYING" target="_blank">GPLv3</a>
        <a class="text-button" href="AUTHORS" target="_blank">${t('ui_authors')}</a>
        <a class="text-button" href="licenses.txt" target="_blank">${t('ui_licenses')}</a>
      </div>
    </section>
    ${panel(LifeBuoy, t('ui_support'), html`
      <div class="flex flex-wrap gap-3">
        <a class="btn btn-outline" href="https://github.com/gsmlg-dev/yellow-dogxy/issues/new" target="_blank" rel="noreferrer">
          ${icon(ExternalLink, 16)} ${t('popup_reportIssues')}</a>
        <button class="btn btn-outline" @click=${logs}>${icon(Download, 16)} ${t('popup_errorLog')}</button>
        <button class="btn btn-ghost danger" @click=${reset}>${icon(Trash2, 16)} ${t('options_reset')}</button>
      </div>
    `)}
  `;
}
