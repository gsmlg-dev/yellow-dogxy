import {ChevronLeft, ChevronRight, CodeXml, Copy, ListFilter, ListOrdered, Plus, RotateCcw, Table2, Trash2} from 'lucide';
import {redraw, store, toggleSource, update, view} from '../app';
import {button, confirmAction, dragOver, drop, editor, el, fragment, icon, iconButton, panel, profileSelect,
  reorder, select, toggle} from '../components';
import {Conditions, move, profileKey, results} from '../model';
import type {Condition, Profile, Rule, SwitchProfile} from '../model';
import {advancedTypes, attachment, basicTypes, conditionError, fallbackOwner, ipText, newCondition, rulesPerPage as pageSize, toggleList} from '../rules';
import {t} from '../services/i18n';
import {remotePage} from './remote';

function conditionFields(condition: Condition, changed: () => void) {
  const type = condition.conditionType;
  const group = el('div', 'condition-field');
  const validate = () => {
    group.querySelector('small')?.remove();
    const issue = conditionError(condition);
    if (issue) group.append(el('small', 'form-error', t(issue)));
    else if (type === 'HostWildcardCondition' && /[:/]/.test(condition.pattern || '')) {
      group.append(el('small', 'muted', t('ui_hostOnly')));
    }
  };
  const edit = () => { validate(); changed(); };
  const number = (field: 'minValue' | 'maxValue' | 'startHour' | 'endHour', max: number, label: string) => {
    const input = el('input', {className: 'input', type: 'number', min: '0', max: String(max), ariaLabel: label,
      required: true, value: Number.isFinite(condition[field]) ? String(condition[field]) : ''});
    input.oninput = () => { condition[field] = input.valueAsNumber; edit(); };
    return input;
  };
  if (type === 'TimeCondition' || type === 'HostLevelsCondition') {
    const time = type === 'TimeCondition';
    group.append(el('div', 'range',
      number(time ? 'startHour' : 'minValue', time ? 23 : 99, t('ui_from')), '–',
      number(time ? 'endHour' : 'maxValue', time ? 23 : 99, t('ui_to'))));
  } else if (type === 'WeekdayCondition') {
    const days: boolean[] = Conditions.getWeekdayList(condition);
    group.append(el('div', 'days', ...days.map((checked, i) => {
      const day = el('input', {type: 'checkbox', checked});
      day.onchange = () => {
        days[i] = day.checked;
        condition.days = days.map((selected, index) => selected ? 'SMTWtFs'[index] : '-').join('');
        delete condition.startDay;
        delete condition.endDay;
        edit();
      };
      return el('label', {}, day, t('options_weekDayShort_' + i));
    })));
  } else {
    const ip = type === 'IpCondition';
    const input = el('input', {className: 'input mono', ariaLabel: t('options_conditionDetails'), spellcheck: false,
      disabled: type === 'FalseCondition' || type === 'TrueCondition', placeholder: ip ? '192.168.0.0/16' : '',
      value: ip ? ipText(condition) : type === 'TrueCondition' ? '*' : condition.pattern || ''});
    input.oninput = () => {
      if (ip) {
        condition.ip = input.value;
        delete condition.prefixLength;
      } else condition.pattern = input.value;
      edit();
    };
    group.append(input);
  }
  validate();
  return group;
}

function ruleTable(profile: SwitchProfile, rebuild: () => void) {
  const {rules} = profile;
  const options = store.draft;
  const choices = results(options, profile);
  const fallback = fallbackOwner(options, profile);
  const advanced = !!options['-showConditionTypes'] || view.showAdvancedTypes ||
    rules.some(rule => !basicTypes.includes(rule.condition.conditionType));
  const types = (advanced ? advancedTypes : basicTypes).map((type): [string, string] => [type, t('condition_' + type)]);
  const moveRow = (from: number, to: number) => {
    move(rules, from, to);
    view.page = Math.floor(to / pageSize);
    rebuild();
  };
  const pages = Math.max(1, Math.ceil(rules.length / pageSize));
  view.page = Math.min(view.page, pages - 1);
  const start = pageSize * view.page;
  const focusRow = (index: number) => {
    view.page = Math.floor(index / pageSize);
    rebuild();
    const field = document.querySelector<HTMLInputElement>(`#rule-${index} .condition-field input`);
    field?.focus();
    field?.select();
  };
  const addRule = () => {
    const last = rules.at(-1);
    const type = last?.condition.conditionType;
    const condition = newCondition(type && type !== 'FalseCondition' ? type : 'HostWildcardCondition');
    rules.push({condition, profileName: last?.profileName || fallback.defaultProfileName!});
    focusRow(rules.length - 1);
  };
  const clone = (index: number) => {
    rules.splice(index + 1, 0, structuredClone(rules[index]));
    focusRow(index + 1);
  };
  const remove = async (index: number) => {
    if (options['-confirmDeletion'] && !await confirmAction(t('options_modalHeader_deleteRule'),
        t('options_deleteRuleConfirm'), t('options_deleteRule'), true)) return;
    rules.splice(index, 1);
    rebuild();
  };
  const reset = async () => {
    if (!await confirmAction(t('options_modalHeader_resetRules'), t('options_resetRulesConfirm',
        fallback.defaultProfileName!), t('options_resetRules'), true)) return;
    for (const rule of rules) rule.profileName = fallback.defaultProfileName!;
    rebuild();
  };
  const row = (rule: Rule, index: number) => {
    const type = rule.condition.conditionType;
    const items: [string, string][] = types.some(([key]) => key === type) ? types : [[type, type], ...types];
    const element = el('div', {className: 'rule', id: 'rule-' + index, ondragover: dragOver,
      ondrop: event => drop(event, index, moveRow)},
      el('div', 'order', reorder(index, rules.length, moveRow)),
      select(t('options_conditionType'), type, items, next => {
        rule.condition = newCondition(next, rule.condition.pattern);
        rebuild();
        document.querySelector<HTMLSelectElement>('#rule-' + index + ' select')?.focus();
      }),
      conditionFields(rule.condition, () => update(profile)),
      profileSelect(t('options_resultProfile'), rule.profileName, choices, value => {
        rule.profileName = value;
        update(profile);
      }),
      el('div', 'row-actions', iconButton(Copy, t('options_cloneRule'), () => clone(index)),
        iconButton(Trash2, t('options_deleteRule'), () => remove(index))));
    if (view.showNotes) {
      const note = el('input', {className: 'input note', ariaLabel: t('options_ruleNote'),
        placeholder: t('options_ruleNote'), value: rule.note || ''});
      note.oninput = () => { rule.note = note.value; update(profile); };
      element.append(note);
    }
    return element;
  };
  const tools = el('div', 'rule-tools',
    button(Plus, t('options_addCondition'), addRule, 'text-button', 17),
    pages > 1 && el('span', 'pager',
      iconButton(ChevronLeft, t('ui_prev'), () => { view.page--; rebuild(); }, !view.page),
      (view.page + 1) + ' / ' + pages,
      iconButton(ChevronRight, t('ui_next'), () => { view.page++; rebuild(); }, view.page + 1 === pages)),
    el('div', 'flex items-center flex-wrap gap-3',
      !advanced && el('button', {className: 'text-button', onclick: () => {
        view.showAdvancedTypes = true;
        rebuild();
      }}, t('ui_advanced')),
      el('label', {}, el('input', {type: 'checkbox', checked: view.showNotes,
        onchange: () => { view.showNotes = !view.showNotes; rebuild(); }}), ' ' + t('options_ruleNote')),
      iconButton(RotateCcw, t('options_resetRules'), reset, !rules.length)));
  return fragment(
    el('div', 'rules',
      el('div', 'rule columns', el('span'), el('span', {}, t('options_conditionType')),
        el('span', {}, t('options_conditionDetails')), el('span', {}, t('options_resultProfile'))),
      ...rules.slice(start, start + pageSize).map((rule, i) => row(rule, start + i)),
      !rules.length && el('p', 'description', t('ui_noRules')), tools),
    rules.some(rule => rule.condition.conditionType.startsWith('Url')) &&
      el('p', 'hint', t('condition_alert_fullUrlLimitation')),
    el('div', 'setting-row',
      el('span', {}, t('options_ruleListDefaultProfile'), el('small', {}, t('ui_fallbackHelp'))),
      profileSelect(t('options_ruleListDefaultProfile'), fallback.defaultProfileName!, choices, value => {
        fallback.defaultProfileName = value;
        update(fallback);
      })));
}

function attachedPanel(profile: SwitchProfile) {
  const options = store.draft;
  const list = attachment(options, profile);
  const enabled = !!list && profile.defaultProfileName === list.name;
  const toggleAttached = (active: boolean) => { toggleList(options, profile, active); redraw(); };
  const remove = async (list: Profile) => {
    if (!await confirmAction(t('options_modalHeader_deleteAttached'), t('options_deleteAttachedConfirm'),
        t('options_deleteAttached'), true)) return;
    toggleList(options, profile, false);
    delete options[profileKey(list.name)];
    redraw();
  };
  return panel(ListFilter, t('ui_ruleList'), list
    ? fragment(remotePage(list, true), button(Trash2, t('options_deleteAttached'), () => remove(list), 'text-button danger'))
    : el('p', 'description', t('ui_listHelp')),
    list ? toggle(t('ui_enabled'), enabled, toggleAttached)
      : button(Plus, t('options_attachProfile'), () => toggleAttached(true)));
}

function rulePanel(profile: SwitchProfile): HTMLElement {
  const source = view.source;
  const tabs = el('div', 'segment',
    el('button', {ariaPressed: String(!source), onclick: () => { if (source) toggleSource(); }},
      icon(Table2, 16), t('ui_table')),
    el('button', {ariaPressed: String(!!source), onclick: () => { if (!source) toggleSource(); }},
      icon(CodeXml, 16), t('ui_source')));
  const title = t('options_group_switchRules');
  if (source) {
    const error = el('p', {id: 'source-error', className: 'form-error', role: 'alert'});
    const field = editor(title, source.text, text => {
      source.text = text;
      source.error = '';
      update();
    });
    return panel(ListOrdered, title, fragment(field, error,
      el('a', {className: 'text-button', href: t('options_profileEditSourceHelpUrl'), target: '_blank',
        rel: 'noreferrer'}, t('options_profileEditSourceHelp'))), tabs);
  }
  const table = ruleTable(profile, () => {
    update(profile);
    section.replaceWith(rulePanel(profile));
  });
  const section = panel(ListOrdered, title, table, tabs);
  return section;
}

export function switchPage(profile: SwitchProfile) {
  return fragment(rulePanel(profile), attachedPanel(profile));
}
