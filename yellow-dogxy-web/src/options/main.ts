import {html, nothing, render} from 'lit-html';
import {styleMap} from 'lit-html/directives/style-map.js';
import {Check, ChevronDown, CircleHelp, Cloud, DatabaseBackup, Languages, Menu, Monitor, Moon, Plus,
  Save, Settings2, Sun, Undo2, X, Zap} from 'lucide';
import {activate, busy, current, dirty, discard, redraw, route, run, save, start, store, view} from './app';
import {icon, iconButton, input} from './components';
import {profilePath, profiles, selectable} from './model';
import {color, editName, profilePage} from './pages/profile';
import {aboutPage, generalPage, ioPage, quickPage, syncPage} from './pages/settings';
import {displayName, locale, locales, message, setLocale, setTheme, t, theme, watchTheme} from './services/i18n';

const pages = [
  {path: '/general', label: 'options_tab_general', icon: Settings2, render: generalPage},
  {path: '/quick', label: 'options_quickSwitch', icon: Zap, render: quickPage},
  {path: '/sync', label: 'ui_sync', icon: Cloud, render: syncPage},
  {path: '/io', label: 'ui_io', icon: DatabaseBackup, render: ioPage},
  {path: '/about', label: 'ui_about', icon: CircleHelp, render: aboutPage}
];
const themes = [
  {code: '', icon: Monitor, label: 'ui_system'},
  {code: 'sunshine', icon: Sun, label: 'ui_light'},
  {code: 'moonlight', icon: Moon, label: 'ui_dark'}
];
const app = document.getElementById('app')!;
const languageNames = new Map<string, string>();

function mobileNav(open: boolean) {
  if (view.mobileNav === open) return;
  view.mobileNav = open;
  redraw();
  app.querySelector<HTMLElement>(open ? 'aside .mobile button' : '.topbar .mobile button')?.focus();
}

function sidebar() {
  const close = () => mobileNav(false);
  const link = (page: typeof pages[number]) => html`<a href=${'#' + page.path}
    aria-current=${route === page.path ? 'page' : nothing} @click=${close}>
    ${icon(page.icon, 18)} <span>${t(page.label)}</span>
    ${page.path === '/about' ? html`<small>v${chrome.runtime.getManifest().version}</small>` : nothing}
  </a>`;
  return html`
    ${view.mobileNav ? html`<button class="scrim" tabindex="-1" @click=${close} aria-label=${t('dialog_close')}></button>` : nothing}
    <aside class=${view.mobileNav ? 'open' : ''}>
      <div class="brand"><img src="img/icons/icon-128.png" alt="">YellowDogxy
        <span class="mobile">${iconButton(X, t('dialog_close'), close)}</span>
      </div>
      <nav>
        <h2>${t('options_navHeader_profiles')}</h2>
        ${profiles(store.draft).map(profile => {
          const path = profilePath(profile.name);
          return html`<a href=${'#' + path} title=${profile.name}
            aria-current=${route === path ? 'page' : nothing} @click=${close}>
            <span class="dot" style=${styleMap({backgroundColor: color(profile)})}></span>
            <span class="truncate">${profile.name}</span>
            ${store.active === profile.name ? icon(Check, 16) : nothing}
          </a>`;
        })}
        <button class="new-profile" @click=${() => { close(); editName(); }}>${icon(Plus, 17)} ${t('ui_new')}</button>
        <div class="divider"></div>
        <h2>${t('options_navHeader_setting')}</h2>
        ${pages.slice(0, -1).map(link)}
      </nav>
      <div class="sidebar-foot">${link(pages.at(-1)!)}</div>
    </aside>`;
}

function topbar() {
  const choices = selectable(store.saved);
  const enabled = choices.some(p => p.name === store.active);
  const selectedTheme = themes.find(item => item.code === theme) || themes[0];
  return html`<header class="topbar">
    <div class="mobile">
      ${iconButton(Menu, t('ui_menu'), () => mobileNav(true))}
    </div>
    <div class="status">
      <span class=${store.state.proxyNotControllable ? 'signal warning' : 'signal'}></span>
      <span class="status-title">${t('ui_current')}</span>
      <label class="plain-select">
        <strong class="truncate">${displayName(store.active) || t('popup_externalProfile')}</strong>
        ${icon(ChevronDown, 15)}
        <select aria-label=${t('ui_current')} @change=${(event: Event) => {
          const name = input(event);
          (event.target as HTMLSelectElement).value = store.active;
          activate(name);
        }}>
          ${!enabled ? html`<option disabled selected value=${store.active}>${store.active || t('popup_externalProfile')}</option>` : nothing}
          ${choices.map(p => html`<option value=${p.name} .selected=${p.name === store.active}>${displayName(p.name)}</option>`)}
        </select>
      </label>
    </div>
    <div class="top-tools">
      <label class="plain-select" title=${t('ui_language')}>
        ${icon(Languages, 19)} ${icon(ChevronDown, 14)}
        <select aria-label=${t('ui_language')} @change=${(event: Event) => run(() => setLocale(input(event)))}>
          <option value="" .selected=${!locale}>${t('ui_system')}</option>
          ${locales.map(code => html`<option value=${code} .selected=${locale === code}>${languageNames.get(code)}</option>`)}
        </select>
      </label>
      <span class="separator"></span>
      <details class="menu-wrap">
        <summary class="icon-button" aria-label=${t('ui_theme')} title=${t('ui_theme')}>${icon(selectedTheme.icon, 19)}</summary>
        <div class="flyout">
          ${themes.map(item => html`<button @click=${() => { setTheme(item.code); redraw(); }}>
            ${icon(item.icon, 17)} ${t(item.label)} ${theme === item.code ? icon(Check, 16) : nothing}</button>`)}
        </div>
      </details>
    </div>
  </header>`;
}

function draw() {
  const page = pages.find(item => item.path === route);
  const changed = dirty();
  render(html`
    ${sidebar()}
    <div class="workspace" ?inert=${view.mobileNav}>
      ${topbar()}
      <main>
        ${store.state.proxyNotControllable ? html`<div class="hint">${t('options_conflicts_lowerPriority')}</div>` : nothing}
        ${page ? html`<div class="page-heading"><h1>${t(page.label)}</h1></div>${page.render()}` : profilePage(current()!)}
      </main>
      ${changed ? html`<div class="save-area">
        <div class="save-bar">
          <span>${t('ui_unsaved')}</span>
          <div class="actions">
            <button class="btn btn-ghost" @click=${discard}>${icon(Undo2, 16)} ${t('ui_discard')}</button>
            <el-dm-button @click=${save} ?disabled=${busy}>${icon(Save, 16)} ${t('dialog_save')}</el-dm-button>
          </div>
        </div>
      </div>` : nothing}
    </div>`, app);
}

function closeMenus(event: Event) {
  for (const menu of document.querySelectorAll<HTMLDetailsElement>('.menu-wrap[open]')) {
    if (!menu.querySelector('summary')!.contains(event.target as Node)) menu.open = false;
  }
}

async function init() {
  await setLocale(locale);
  for (const code of locales) {
    const tag = code.replace('_', '-');
    const names = new Intl.DisplayNames([tag], {type: 'language'});
    languageNames.set(code, names.of(tag) || code);
  }
  await start(draw);
  watchTheme(draw);
  matchMedia('(max-width: 850px)').addEventListener('change', () => mobileNav(false));
  document.addEventListener('click', closeMenus);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      mobileNav(false);
      closeMenus(event);
    }
  });
}

init().catch(error => {
  app.ariaBusy = 'false';
  render(html`<main role="alert"><h1>YellowDogxy</h1><p>${message(error)}</p>
    <button class="btn btn-outline" @click=${() => location.reload()}>↻ Reload</button></main>`, app);
});
