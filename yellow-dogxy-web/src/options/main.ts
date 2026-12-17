import {Check, ChevronDown, CircleHelp, Cloud, DatabaseBackup, Languages, Menu, Monitor, Moon, Plus,
  Save, Settings2, Sun, Undo2, X, Zap} from 'lucide';
import {activate, current, dirty, discard, route, run, save, start, store, view} from './app';
import {button, el, fragment, icon, iconButton, primary} from './components';
import {profilePath, profiles, selectable} from './model';
import {activation, color, editName, profilePage} from './pages/profile';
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

const main = el('main');
const workspace = el('div', 'workspace', main);
const scrim = el('button', {className: 'scrim', tabIndex: -1, onclick: () => mobileNav(false)});
const aside = el('aside');

function mobileNav(open: boolean) {
  if (view.mobileNav === open) return;
  view.mobileNav = open;
  aside.classList.toggle('open', open);
  workspace.inert = open;
  if (open) aside.before(scrim);
  else scrim.remove();
  app.querySelector<HTMLElement>(open ? 'aside .mobile button' : '.topbar .mobile button')?.focus();
}

function sidebar() {
  const close = () => mobileNav(false);
  const link = (page: typeof pages[number]) => el('a', {href: '#' + page.path,
    ariaCurrent: route === page.path ? 'page' : null, onclick: close},
    icon(page.icon), el('span', {}, t(page.label)),
    page.path === '/about' && el('small', {}, 'v' + chrome.runtime.getManifest().version));
  const profileLinks = profiles(store.draft).map(profile => {
    const path = profilePath(profile.name);
    const dot = el('span', 'dot');
    dot.style.backgroundColor = color(profile);
    return el('a', {href: '#' + path, title: profile.name, ariaCurrent: route === path ? 'page' : null,
      onclick: close}, dot, el('span', 'truncate', profile.name), store.active === profile.name && icon(Check, 16));
  });
  const scroll = aside.querySelector('nav')?.scrollTop || 0;
  const nav = el('nav', {},
    el('h2', {}, t('options_navHeader_profiles')), ...profileLinks,
    button(Plus, t('ui_new'), () => { close(); editName(); }, 'new-profile', 17),
    el('div', 'divider'), el('h2', {}, t('options_navHeader_setting')), ...pages.slice(0, -1).map(link));
  aside.replaceChildren(
    el('div', 'brand', el('img', {src: 'img/icons/icon-128.png', alt: ''}), 'YellowDogxy',
      el('span', 'mobile', iconButton(X, t('dialog_close'), close))),
    nav, el('div', 'sidebar-foot', link(pages.at(-1)!)));
  nav.scrollTop = scroll;
  scrim.ariaLabel = t('dialog_close');
  if (!view.mobileNav) {
    scrim.remove();
    aside.classList.remove('open');
    workspace.inert = false;
  }
}

function topbar() {
  const choices = selectable(store.saved);
  const active = el('select', {ariaLabel: t('ui_current')});
  if (!choices.some(p => p.name === store.active)) {
    active.add(el('option', {disabled: true, value: store.active}, store.active || t('popup_externalProfile')));
  }
  for (const p of choices) active.add(new Option(displayName(p.name), p.name));
  active.value = store.active;
  active.onchange = () => {
    const name = active.value;
    active.value = store.active;
    activate(name);
  };
  const language = el('select', {ariaLabel: t('ui_language')}, new Option(t('ui_system'), ''));
  for (const code of locales) language.add(new Option(languageNames.get(code), code));
  language.value = locale;
  language.onchange = () => run(() => setLocale(language.value));
  const selected = themes.find(item => item.code === theme) || themes[0];
  const themeMenu = el('details', 'menu-wrap',
    el('summary', {className: 'icon-button', ariaLabel: t('ui_theme'), title: t('ui_theme')}, icon(selected.icon, 19)),
    el('div', 'flyout', ...themes.map(item => el('button', {onclick: () => {
      setTheme(item.code);
      refreshTheme();
    }}, icon(item.icon, 17), t(item.label), theme === item.code && icon(Check, 16)))));
  return el('header', 'topbar',
    el('div', 'mobile', iconButton(Menu, t('ui_menu'), () => mobileNav(true))),
    el('div', 'status',
      el('span', store.state.proxyNotControllable ? 'signal warning' : 'signal'),
      el('span', 'status-title', t('ui_current')),
      el('label', 'plain-select', el('strong', 'truncate', displayName(store.active) || t('popup_externalProfile')),
        icon(ChevronDown, 15), active)),
    el('div', 'top-tools',
      el('label', {className: 'plain-select', title: t('ui_language')}, icon(Languages, 19), icon(ChevronDown, 14), language),
      el('span', 'separator'), themeMenu));
}

function refreshTheme() {
  workspace.querySelector('.topbar')?.replaceWith(topbar());
  for (const editor of main.querySelectorAll('el-dm-code-engine')) {
    editor.setAttribute('theme', document.documentElement.dataset.theme!);
  }
}

function showDraft() {
  const issue = document.getElementById('source-error');
  if (issue) issue.textContent = view.source?.error || '';
  const area = workspace.querySelector('.save-area');
  if (!dirty()) area?.remove();
  else if (!area) workspace.append(el('div', 'save-area', el('div', 'save-bar',
    el('span', {}, t('ui_unsaved')), el('div', 'actions',
      button(Undo2, t('ui_discard'), discard, 'btn btn-ghost'), primary(Save, t('dialog_save'), save)))));
}

// Edits and runtime status updates must leave focused controls and editors mounted.
function draw(part?: 'draft' | 'status') {
  if (part === 'draft') return showDraft();
  sidebar();
  workspace.querySelector('.topbar')?.remove();
  workspace.prepend(topbar());
  const profile = current();
  if (part === 'status' && route !== '/sync' && route !== '/general') {
    if (profile) main.querySelector('.page-heading .actions > :first-child')?.replaceWith(activation(profile));
  } else {
    const page = pages.find(item => item.path === route);
    main.replaceChildren(page ? fragment(el('div', 'page-heading', el('h1', {}, t(page.label))), page.render())
      : profilePage(profile!));
    workspace.querySelector('.save-area')?.remove();
    showDraft();
  }
  main.querySelector('.conflict')?.remove();
  if (store.state.proxyNotControllable) main.prepend(el('div', 'hint conflict', t('options_conflicts_lowerPriority')));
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
  app.replaceChildren(aside, workspace);
  await start(draw);
  watchTheme(refreshTheme);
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
  app.replaceChildren(el('main', {role: 'alert'}, el('h1', {}, 'YellowDogxy'), el('p', {}, message(error)),
    el('button', {className: 'btn btn-outline', onclick: () => location.reload()}, '↻ Reload')));
});
