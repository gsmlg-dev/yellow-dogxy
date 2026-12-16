import {html, nothing} from 'lit-html';
import {live} from 'lit-html/directives/live.js';
import {repeat} from 'lit-html/directives/repeat.js';
import {ChevronLeft, ChevronRight, CodeXml, Copy, ListFilter, ListOrdered, Plus, RotateCcw, Table2, Trash2} from 'lucide';
import {redraw, store, toggleSource, update, view} from '../app';
import {confirmAction, dragOver, drop, editor, icon, iconButton, input, panel, profileSelect,
  reorder, select, toggle} from '../components';
import {Conditions, move, profileKey, results} from '../model';
import type {Condition, Profile, Rule, SwitchProfile} from '../model';
import {advancedTypes, attachment, basicTypes, conditionError, fallbackOwner, ipText, newCondition, rulesPerPage as pageSize, toggleList} from '../rules';
import {t} from '../services/i18n';
import {remotePage} from './remote';

function conditionFields(condition: Condition, changed: () => void) {
  const type = condition.conditionType;
  const error = conditionError(condition);
  const number = (field: 'minValue' | 'maxValue' | 'startHour' | 'endHour', max: number, label: string) =>
    html`<input class="input" type="number" min="0" max=${max} aria-label=${label} required
      .value=${live(Number.isFinite(condition[field]) ? String(condition[field]) : '')}
      @input=${(event: Event) => { condition[field] = (event.target as HTMLInputElement).valueAsNumber; changed(); }}>`;
  let field;
  if (type === 'TimeCondition' || type === 'HostLevelsCondition') {
    const time = type === 'TimeCondition';
    field = html`<div class="range">
      ${number(time ? 'startHour' : 'minValue', time ? 23 : 99, t('ui_from'))} –
      ${number(time ? 'endHour' : 'maxValue', time ? 23 : 99, t('ui_to'))}
    </div>`;
  } else if (type === 'WeekdayCondition') {
    const days: boolean[] = Conditions.getWeekdayList(condition);
    field = html`<div class="days">${days.map((checked, i) => html`<label>
      <input type="checkbox" .checked=${live(checked)} @change=${() => {
        days[i] = !checked;
        condition.days = days.map((selected, day) => selected ? 'SMTWtFs'[day] : '-').join('');
        delete condition.startDay;
        delete condition.endDay;
        changed();
      }}>${t('options_weekDayShort_' + i)}
    </label>`)}</div>`;
  } else {
    const ip = type === 'IpCondition';
    field = html`<input class="input mono" aria-label=${t('options_conditionDetails')} spellcheck="false"
      ?disabled=${type === 'FalseCondition' || type === 'TrueCondition'} placeholder=${ip ? '192.168.0.0/16' : ''}
      .value=${live(ip ? ipText(condition) : type === 'TrueCondition' ? '*' : condition.pattern || '')}
      @input=${(event: Event) => {
        if (ip) {
          condition.ip = input(event);
          delete condition.prefixLength;
        } else condition.pattern = input(event);
        changed();
      }}>`;
  }
  return html`<div class="condition-field">${field}
    ${error ? html`<small class="form-error">${t(error)}</small>` : nothing}
    ${type === 'HostWildcardCondition' && /[:/]/.test(condition.pattern || '') ?
      html`<small class="muted">${t('ui_hostOnly')}</small>` : nothing}
  </div>`;
}

function ruleTable(profile: SwitchProfile) {
  const {rules} = profile;
  const options = store.draft;
  const choices = results(options, profile);
  const fallback = fallbackOwner(options, profile);
  const advanced = !!options['-showConditionTypes'] || view.showAdvancedTypes ||
    rules.some(rule => !basicTypes.includes(rule.condition.conditionType));
  const types = (advanced ? advancedTypes : basicTypes).map((type): [string, string] => [type, t('condition_' + type)]);
  const changed = () => update(profile);
  const moveRow = (from: number, to: number) => {
    move(rules, from, to);
    view.page = Math.floor(to / pageSize);
    changed();
  };
  const pages = Math.max(1, Math.ceil(rules.length / pageSize));
  view.page = Math.min(view.page, pages - 1);
  const start = pageSize * view.page;
  const focusRow = (index: number) => {
    view.page = Math.floor(index / pageSize);
    changed();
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
    changed();
  };
  const reset = async () => {
    if (!await confirmAction(t('options_modalHeader_resetRules'), t('options_resetRulesConfirm',
        fallback.defaultProfileName!), t('options_resetRules'), true)) return;
    for (const rule of rules) rule.profileName = fallback.defaultProfileName!;
    changed();
  };
  const row = (rule: Rule, index: number) => {
    const type = rule.condition.conditionType;
    const items: [string, string][] = types.some(([key]) => key === type) ? types : [[type, type], ...types];
    return html`<div class="rule" id=${'rule-' + index} @dragover=${dragOver}
      @drop=${(event: DragEvent) => drop(event, index, moveRow)}>
      <div class="order">${reorder(index, rules.length, moveRow)}</div>
      ${select(t('options_conditionType'), type, items, next => {
        rule.condition = newCondition(next, rule.condition.pattern);
        changed();
      })}
      ${conditionFields(rule.condition, changed)}
      ${profileSelect(t('options_resultProfile'), rule.profileName, choices, value => {
        rule.profileName = value;
        changed();
      })}
      <div class="row-actions">
        ${iconButton(Copy, t('options_cloneRule'), () => clone(index))}
        ${iconButton(Trash2, t('options_deleteRule'), () => remove(index))}
      </div>
      ${view.showNotes ? html`<input class="input note" aria-label=${t('options_ruleNote')}
        placeholder=${t('options_ruleNote')} .value=${live(rule.note || '')} @input=${(event: Event) => {
          rule.note = input(event);
          changed();
        }}>` : nothing}
    </div>`;
  };
  return html`
    <div class="rules">
      <div class="rule columns"><span></span><span>${t('options_conditionType')}</span>
        <span>${t('options_conditionDetails')}</span><span>${t('options_resultProfile')}</span></div>
      ${repeat(rules.slice(start, start + pageSize), rule => rule, (rule, i) => row(rule, start + i))}
      ${!rules.length ? html`<p class="description">${t('ui_noRules')}</p>` : nothing}
      <div class="rule-tools">
        <button class="text-button" @click=${addRule}>${icon(Plus, 17)} ${t('options_addCondition')}</button>
        ${pages > 1 ? html`<span class="pager">
          ${iconButton(ChevronLeft, t('ui_prev'), () => { view.page--; redraw(); }, !view.page)}
          ${view.page + 1} / ${pages}
          ${iconButton(ChevronRight, t('ui_next'), () => { view.page++; redraw(); }, view.page + 1 === pages)}
        </span>` : nothing}
        <div class="flex items-center flex-wrap gap-3">
          ${!advanced ? html`<button class="text-button" @click=${() => { view.showAdvancedTypes = true; redraw(); }}>
            ${t('ui_advanced')}</button>` : nothing}
          <label><input type="checkbox" .checked=${view.showNotes}
            @change=${() => { view.showNotes = !view.showNotes; redraw(); }}> ${t('options_ruleNote')}</label>
          ${iconButton(RotateCcw, t('options_resetRules'), reset, !rules.length)}
        </div>
      </div>
    </div>
    ${rules.some(rule => rule.condition.conditionType.startsWith('Url'))
      ? html`<p class="hint">${t('condition_alert_fullUrlLimitation')}</p>` : nothing}
    <div class="setting-row">
      <span>${t('options_ruleListDefaultProfile')}<small>${t('ui_fallbackHelp')}</small></span>
      ${profileSelect(t('options_ruleListDefaultProfile'), fallback.defaultProfileName!, choices, value => {
        fallback.defaultProfileName = value;
        update(fallback);
      })}
    </div>
  `;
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
  return panel(ListFilter, t('ui_ruleList'), html`
    ${list ? remotePage(list, true) : html`<p class="description">${t('ui_listHelp')}</p>`}
    ${list ? html`<button class="text-button danger" @click=${() => remove(list)}>
      ${icon(Trash2, 16)} ${t('options_deleteAttached')}</button>` : nothing}
  `, list ? toggle(t('ui_enabled'), enabled, toggleAttached) : html`
    <button class="btn btn-outline" @click=${() => toggleAttached(true)}>${icon(Plus, 16)} ${t('options_attachProfile')}</button>`);
}

export function switchPage(profile: SwitchProfile) {
  const source = view.source;
  const tabs = html`<div class="segment">
    <button aria-pressed=${!source} @click=${() => source && toggleSource()}>
      ${icon(Table2, 16)} ${t('ui_table')}</button>
    <button aria-pressed=${!!source} @click=${() => !source && toggleSource()}>
      ${icon(CodeXml, 16)} ${t('ui_source')}</button>
  </div>`;
  return html`
    ${panel(ListOrdered, t('options_group_switchRules'), source ?
      html`${editor(profile.name, t('options_group_switchRules'), source.text, text => {
        source.text = text;
        source.error = '';
        redraw();
      })}
        ${source.error ? html`<p class="form-error" role="alert">${source.error}</p>` : nothing}
        <a class="text-button" href=${t('options_profileEditSourceHelpUrl')} target="_blank" rel="noreferrer">
          ${t('options_profileEditSourceHelp')}</a>` : ruleTable(profile), tabs)}
    ${attachedPanel(profile)}
  `;
}
