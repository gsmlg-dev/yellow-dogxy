import {ArrowLeft, ArrowLeftRight, Check, ChevronDown, CircleHelp, Clock3, FileCode2, Globe,
  Import, Keyboard, ListFilter, Monitor, Plus, Settings, Shuffle, TriangleAlert, Waypoints} from 'lucide';
import {el, fragment, icon, iconButton, select} from '../shared/controls';
import {displayName, locale, setLocale, t, watchTheme} from '../shared/i18n';
import {isIpLiteral, patternError} from '../shared/condition';
import {menuKey} from './keyboard';
import {buildCondition, conditionPattern, conditionTypes, customProfiles, defaultConditionType, externalNameError,
  failedDomains, profileTarget, resultProfiles, selectedResult, temporaryTargets} from './model';
import type {MenuProfile, PageInfo, PopupState, RequestInfo} from './model';
import {addRules, getPopup, openOptions, saveExternal, setDefault, setTemporary, switchProfile,
  watchRequests} from './service';

const app = document.querySelector<HTMLElement>('#popup')!;
const icons: Record<string, typeof Globe> = {
  DirectProfile: ArrowLeftRight, SystemProfile: Monitor, VirtualProfile: Waypoints,
  SwitchProfile: Shuffle, PacProfile: FileCode2, RuleListProfile: ListFilter
};
let state: PopupState;
let page: PageInfo;
let choices: MenuProfile[];
let requests: RequestInfo;
let target = '';
let hints = false;
let updateRequests: () => void;
const error = el('p', {role: 'alert', className: 'danger'});

async function run(action: () => Promise<unknown>) {
  if (app.inert) return;
  app.inert = true;
  try {
    await action();
    window.close();
    // Chrome cannot close a popup URL opened manually as a regular tab.
    setTimeout(() => location.reload(), 300);
  } catch (e) {
    app.inert = false;
    error.textContent = e instanceof Error ? e.message : String(e);
    app.querySelector('header')!.after(error);
    error.scrollIntoView();
  }
}

function shortcut(button: HTMLButtonElement, key: string) {
  if (!key) return button;
  button.dataset.key = key;
  if (hints) {
    const hint = el('kbd', {ariaHidden: 'true'}, key.toUpperCase());
    button.insertBefore(hint, button.hasAttribute('aria-expanded') ? button.lastElementChild : null);
  }
  return button;
}

function label(profile: MenuProfile) {
  const resolved = profileTarget(profile, state);
  const swatch = el('span', 'swatch');
  swatch.style.backgroundColor = resolved.color;
  return fragment(icon(icons[profile.profileType] || Globe), el('span', 'name', displayName(profile.name)),
    !profile.builtin && swatch);
}

function toggleTargets(trigger: HTMLButtonElement, items: MenuProfile[], current: string | undefined,
    action: (value: string) => Promise<void>) {
  const opened = app.querySelector<HTMLElement>('#menu [aria-expanded=true]');
  if (opened) {
    opened.ariaExpanded = 'false';
    app.querySelector('.targets')?.remove();
    if (opened === trigger) return;
  }
  trigger.ariaExpanded = 'true';
  trigger.closest('.row')!.after(el('div', 'targets', ...items.map(p =>
    el('button', {className: 'item', ariaPressed: String(current === p.name), title: p.desc || p.name,
      onclick: () => run(() => action(p.name))}, label(p), current === p.name && icon(Check, 16)))));
}

function profileRow(p: MenuProfile, id: string, key: string) {
  const active = (state.isSystemProfile ? 'system' : state.currentProfileName) === p.name;
  const effective = !active && state.currentProfileName === p.name;
  const button = el('button', {id, className: 'item', title: p.desc || p.name, ariaPressed: String(active),
    onclick: () => run(() => switchProfile(p.name))}, label(p),
    p.defaultProfileName ? el('span', 'detail', displayName(p.defaultProfileName)) : null,
    effective && el('span', 'detail', t('ui_active')), active && icon(Check, 17));
  const row = el('div', 'row', shortcut(button, key));
  if (p.validResultProfiles) {
    const items = resultProfiles(state, p.validResultProfiles);
    if (items.length) {
      const toggle = iconButton(ChevronDown, t('ui_default') + ' · ' + p.name,
        () => toggleTargets(toggle, items, p.defaultProfileName, value => setDefault(p.name, value)));
      toggle.ariaExpanded = 'false';
      row.append(toggle);
    }
  }
  return row;
}

function menu() {
  const profiles = customProfiles(state);
  const {domain, tempRuleProfileName} = page;
  const builtins = el('div', 'group',
    profileRow(state.availableProfiles['+direct'], 'js-direct', '0'),
    profileRow(state.availableProfiles['+system'], 'js-system', 's'));
  const menu = el('div', {id: 'menu'}, builtins);
  updateRequests = () => {
    const previous = builtins.querySelector('#js-reqinfo, #js-external');
    const focused = previous && document.activeElement === previous;
    previous?.remove();
    if (requests.errorCount) {
      builtins.append(shortcut(el('button', {className: 'item danger', id: 'js-reqinfo',
        onclick: () => showForm(requestForm, 'js-reqinfo')}, icon(TriangleAlert),
        el('span', 'name', t('popup_requestErrorCount', String(requests.errorCount)))), 'r'));
    } else if (state.showExternalProfile && state.externalProfile) {
      builtins.append(shortcut(el('button', {className: 'item', id: 'js-external',
        ariaPressed: String(!state.currentProfileName), onclick: () => showForm(externalForm, 'js-external')},
        icon(Import), el('span', 'name', t('popup_externalProfile'))), 'e'));
    }
    if (focused) builtins.querySelector<HTMLButtonElement>('#js-reqinfo, #js-external')?.focus();
  };
  updateRequests();
  if (profiles.length) menu.append(el('div', 'group', ...profiles.map((p, i) =>
    profileRow(p, 'js-profile-' + (i + 1), i < 9 ? String(i + 1) : ''))));
  if (domain && choices.length) {
    const temp = shortcut(el('button', {className: 'item', id: 'js-temprule', title: t('ui_temporary'),
      ariaExpanded: 'false'}, icon(Clock3), el('span', 'name', domain),
      el('span', 'detail', tempRuleProfileName ? displayName(tempRuleProfileName) : t('ui_temporary')),
      icon(ChevronDown, 16)), 't');
    temp.onclick = () => toggleTargets(temp,
      temporaryTargets(choices, state.currentProfileName, tempRuleProfileName), tempRuleProfileName,
      value => setTemporary(domain, value));
    menu.append(el('div', 'group',
      state.currentProfileCanAddRule && shortcut(el('button', {className: 'item', id: 'js-addrule',
        onclick: () => showForm(ruleForm, 'js-addrule')}, icon(Plus), el('span', 'name', t('popup_addCondition'))), 'a'),
      el('div', 'row', temp)));
  }
  menu.append(el('div', 'group', shortcut(el('button', {className: 'item', id: 'js-option',
    onclick: () => run(() => openOptions())}, icon(Settings),
    el('span', {className: 'name', id: 'js-option-label'}, t('popup_showOptions'))), 'o')));
  return menu;
}

function result(label: string) {
  return el('label', {}, label, select(label, target, choices.map(p => [p.name, displayName(p.name)]),
    value => { target = value; }));
}

function actions(submit: HTMLButtonElement) {
  return el('div', 'actions', el('button', {type: 'button', className: 'btn btn-outline', onclick: back},
    t('dialog_cancel')), submit);
}

function ruleForm() {
  let type: string = defaultConditionType(page.domain, page.hostname);
  const pattern = el('input', {className: 'input', dir: 'ltr', required: true, spellcheck: false,
    placeholder: type === 'IpCondition' ? '192.168.0.0/16' : 'example.com',
    value: conditionPattern(type, page.domain!, page.hostname)});
  const issue = el('span', {className: 'form-error', role: 'status'});
  const submit = el('button', {type: 'submit', className: 'btn btn-primary'}, t('popup_addCondition'));
  const validate = () => {
    const problem = patternError(type, pattern.value);
    pattern.ariaInvalid = String(!!problem);
    issue.textContent = problem && t(problem);
    submit.disabled = !!problem;
  };
  pattern.oninput = validate;
  validate();
  const help = el('p', {className: 'condition-help', dir: 'auto'}, t('condition_help_' + type));
  const toggle = iconButton(CircleHelp, t('options_showConditionTypeHelp'), () => {
    if (help.isConnected) help.remove();
    else picker.after(help);
    toggle.ariaExpanded = String(help.isConnected);
  });
  toggle.ariaExpanded = 'false';
  const picker = select(t('options_conditionType'), type, conditionTypes.map(key => [key, t('condition_' + key)]),
    value => {
      type = value;
      pattern.placeholder = type === 'IpCondition' ? '192.168.0.0/16' : 'example.com';
      pattern.value = conditionPattern(type, page.domain!, page.hostname);
      help.textContent = t('condition_help_' + type);
      validate();
    });
  const form = el('form', {},
    el('h2', {}, t('popup_addConditionTo') + ' ' + displayName(state.currentProfileName)),
    el('div', {}, el('div', 'row', el('span', {}, t('options_conditionType')), toggle), picker),
    el('label', {}, t('options_conditionDetails'), pattern, issue),
    result(t('options_resultProfile')), actions(submit));
  form.onsubmit = event => {
    event.preventDefault();
    if (!submit.disabled) run(() => addRules([buildCondition(type, pattern.value)], target));
  };
  return form;
}

function externalForm() {
  const name = el('input', {className: 'input', required: true, autocomplete: 'off'});
  const issue = el('span', {className: 'form-error', role: 'status'});
  const submit = el('button', {type: 'submit', className: 'btn btn-primary', disabled: true}, t('dialog_save'));
  name.oninput = () => {
    const problem = externalNameError(state, name.value.trim());
    issue.textContent = name.value && problem && t(problem);
    submit.disabled = !!problem;
  };
  const form = el('form', {}, el('h2', {}, t('popup_externalProfile')),
    el('label', {}, t('popup_externalProfileName'), name, issue), actions(submit));
  form.onsubmit = event => {
    event.preventDefault();
    if (!submit.disabled) run(() => saveExternal(state.externalProfile!, name.value.trim()));
  };
  return form;
}

function requestForm() {
  const canAdd = !!state.currentProfileCanAddRule && choices.length > 0;
  const submit = el('button', {type: 'submit', className: 'btn btn-primary'},
    t(canAdd ? 'popup_addCondition' : 'popup_configureMonitorWebRequests'));
  const message = el('p');
  const list = el('div', 'failures');
  const rows = new Map<string, HTMLLabelElement>();
  const form = el('form', {}, el('h2', {}, t('popup_requestErrorHeading')), message, list,
    canAdd ? fragment(el('b', {}, t('popup_addConditionTo') + ' ' + displayName(state.currentProfileName)),
      result(t('options_resultProfileForSelectedDomains'))) : el('p', {}, t('popup_requestErrorCannotAddCondition')),
    actions(submit));
  const check = () => { submit.disabled = canAdd && !list.querySelector('input:checked'); };
  list.onchange = check;
  // Keep checkbox identity and user choices while new failures arrive.
  updateRequests = () => {
    const failures = failedDomains(requests);
    message.textContent = failures.length ? t('popup_requestErrorWarning') + ' ' + t('popup_requestErrorWarningHelp')
      : t('ui_noFailures');
    for (const [domain, row] of rows) {
      if (!requests.summary?.[domain]?.errorCount) {
        rows.delete(domain);
        row.remove();
      }
    }
    failures.forEach(([domain, count], index) => {
      let row = rows.get(domain);
      if (!row) {
        row = el('label', 'failed', canAdd && el('input', {type: 'checkbox', checked: true, name: 'domain', value: domain}),
          domain, el('small'));
        rows.set(domain, row);
      }
      row.lastElementChild!.textContent = String(count);
      if (list.children[index] !== row) list.insertBefore(row, list.children.item(index));
    });
    check();
  };
  updateRequests();
  form.onsubmit = event => {
    event.preventDefault();
    if (!canAdd) return run(() => openOptions('#/general'));
    const conditions = new FormData(form).getAll('domain').map(raw => {
      const value = String(raw);
      return buildCondition(isIpLiteral(value) ? 'IpCondition' : 'DomainSuffixCondition', value);
    });
    if (conditions.length) run(() => addRules(conditions, target));
  };
  return form;
}

function blocked(reason: string) {
  return el('section', {},
    el('p', 'danger', t('popup_proxyNotControllable_' + reason)),
    el('p', {}, t('popup_proxyNotControllableDetails' + (reason === 'upgrade' ? '_upgrade' : ''))),
    el('button', {id: 'js-nc-learn-more', className: 'text-button',
      onclick: () => run(() => openOptions('#/general'))}, t('ui_learnMore')),
    el('div', 'actions',
      el('button', {id: 'js-close', className: 'btn btn-outline', onclick: () => window.close()}, t('dialog_cancel')),
      el('button', {id: 'js-manage-ext', className: 'btn btn-primary', onclick: () =>
        run(() => chrome.tabs.create({url: 'chrome://extensions/?id=' + chrome.runtime.id}))},
        t('popup_proxyNotControllableManage'))));
}

let previousButton = '';

function showForm(create: () => HTMLFormElement, button: string) {
  previousButton = button;
  updateRequests = () => {};
  const form = create();
  app.replaceChildren(el('header', {}, iconButton(ArrowLeft, t('ui_menu'), back), el('h1', {}, 'YellowDogxy')), form);
  (form.querySelector('input') || form.querySelector('button'))?.focus();
}

function back() {
  const id = previousButton;
  previousButton = '';
  showMenu();
  document.getElementById(id)?.focus();
}

function showMenu() {
  const header = el('header', {}, el('img', {src: '../img/icons/icon-64.png', alt: '', width: 40, height: 40}),
    el('h1', {}, 'YellowDogxy'));
  if (state.proxyNotControllable) {
    app.replaceChildren(header, blocked(state.proxyNotControllable));
    return;
  }
  const help = t('options_group_keyboardShortcut');
  const toggle = iconButton(Keyboard, help, () => {
    hints = !hints;
    toggle.ariaPressed = String(hints);
    for (const item of app.querySelectorAll<HTMLButtonElement>('#menu [data-key]')) {
      if (hints) shortcut(item, item.dataset.key!);
      else item.querySelector('kbd')?.remove();
    }
  });
  toggle.title = help + ' (?)';
  toggle.dataset.key = '?';
  toggle.ariaPressed = String(hints);
  header.append(toggle);
  app.replaceChildren(header, menu());
}

async function start() {
  const [data] = await Promise.all([getPopup(), setLocale(locale, 'popup_title')]);
  ({state, page} = data);
  requests = {errorCount: page.errorCount};
  choices = resultProfiles(state);
  target = selectedResult(choices, page.tempRuleProfileName, state.lastProfileNameForCondition);
  showMenu();
  app.ariaBusy = 'false';
  app.querySelector<HTMLElement>('#menu [aria-pressed=true]')?.focus();
  watchTheme();
  window.addEventListener('keydown', event => {
    if (app.inert) return;
    if (event.key === 'Escape' && previousButton) {
      event.preventDefault();
      back();
    } else menuKey(event);
  });
  if (data.tabId != null && !state.proxyNotControllable) {
    const disconnect = watchRequests(data.tabId, info => {
      const changed = info.errorCount !== requests.errorCount;
      requests = info;
      if (previousButton === 'js-reqinfo' || changed) updateRequests();
    });
    window.addEventListener('pagehide', disconnect, {once: true});
  }
}

start().catch(e => {
  app.ariaBusy = 'false';
  error.textContent = e.message;
  app.replaceChildren(error);
});
