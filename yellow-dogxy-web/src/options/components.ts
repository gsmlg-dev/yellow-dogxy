import {html, nothing, render} from 'lit-html';
import type {TemplateResult} from 'lit-html';
import {live} from 'lit-html/directives/live.js';
import {keyed} from 'lit-html/directives/keyed.js';
import {ref} from 'lit-html/directives/ref.js';
import {createElement, X, ArrowDown, ArrowUp, GripVertical} from 'lucide';
import type {IconNode} from 'lucide';
import '@duskmoon-dev/el-button/register';
import {guard} from 'lit-html/directives/guard.js';
import {until} from 'lit-html/directives/until.js';
import {displayName, t} from './services/i18n';
import type {Profile} from './model';

export function icon(node: IconNode, size = 18) {
  return guard([node, size], () =>
    createElement(node, {width: size, height: size, 'stroke-width': 1.8, 'aria-hidden': 'true'}));
}

export function iconButton(node: IconNode, label: string, action: () => void, disabled = false) {
  return html`<button type="button" class="icon-button" ?disabled=${disabled} title=${label} aria-label=${label}
    @click=${action}>${icon(node)}</button>`;
}

export function toggle(label: string, value: boolean, change: (value: boolean) => void) {
  return html`<label class="switch-label"><span>${label}</span>
    <input class="switch switch-sm" type="checkbox" role="switch" .checked=${live(value)}
      @change=${(event: Event) => change((event.target as HTMLInputElement).checked)}>
  </label>`;
}

export function select(label: string, value: string, items: [string, string][], change: (value: string) => void,
    disabled = false) {
  return html`<select aria-label=${label} class="select" ?disabled=${disabled}
    @change=${(event: Event) => change(input(event))}>
    ${items.map(([key, text]) => html`<option value=${key} .selected=${live(key === value)}>${text}</option>`)}
  </select>`;
}

export function profileSelect(label: string, value: string, choices: Profile[], change: (name: string) => void,
    empty?: string) {
  const items: [string, string][] = choices.map(p => [p.name, displayName(p.name)]);
  if (empty) items.unshift(['', empty]);
  if (value && !choices.some(p => p.name === value)) items.unshift([value, value + ' (?)']);
  return select(label, value, items, change);
}

export function input(event: Event) {
  return (event.currentTarget as HTMLInputElement).value;
}

export function panel(node: IconNode, title: string, body: TemplateResult, action?: TemplateResult) {
  return html`<section class="panel">
    <div class="panel-heading"><h2>${icon(node, 19)} ${title}</h2>${action}</div>${body}
  </section>`;
}

// The code engine mounts its input asynchronously inside a shadow root.
// A label on the host alone is not exposed on the editable textbox.
function editorLabel(label: string) {
  return ref(host => {
    const root = host?.shadowRoot;
    if (!root) return;
    const assign = () => {
      const field = root.querySelector('[role="textbox"]');
      if (field && field.ariaLabel !== label) field.ariaLabel = label;
      return field;
    };
    if (assign()) return;
    const observer = new MutationObserver(() => { if (assign()) observer.disconnect(); });
    observer.observe(root, {childList: true, subtree: true});
  });
}

export function editor(key: string, label: string, text: string, change: (value: string) => void,
    readonly = false, language = 'text') {
  const field = keyed(key, html`<el-dm-code-engine ${editorLabel(label)}
    language=${language} theme=${document.documentElement.dataset.theme}
    ?readonly=${readonly} .value=${live(text)} wrap show-bottombar
    @input=${(event: CustomEvent) => {
      if (!readonly && event.detail?.value != null && event.detail.value !== text) change(event.detail.value);
    }}></el-dm-code-engine>`);
  // Defer only the first mount. Resolving another import per keystroke can
  // replay stale text after rapid input followed by backspace or undo.
  return until(customElements.get('el-dm-code-engine') ? field :
    import('@duskmoon-dev/el-code-engine/register').then(() => field));
}

interface DialogOptions {
  title: string;
  body: TemplateResult | string;
  submit: string;
  danger?: boolean;
  validate?: (data: FormData) => string;
}

export function dialog({title, body, submit, danger, validate}: DialogOptions) {
  const modal = document.querySelector<HTMLDialogElement>('#dialog')!;
  return new Promise<FormData | undefined>(resolve => {
    let result: FormData | undefined;
    const close = () => modal.close();
    function onSubmit(event: Event) {
      event.preventDefault();
      const data = new FormData(event.currentTarget as HTMLFormElement);
      const error = validate?.(data);
      if (error) {
        modal.querySelector('.form-error')!.textContent = error;
        return;
      }
      result = data;
      close();
    }
    render(html`<form @submit=${onSubmit}>
      <div class="panel-heading"><h2 id="dialog-title">${title}</h2>${iconButton(X, t('dialog_close'), close)}</div>
      <div class="dialog-body">${body}</div>
      <p class="form-error" role="alert"></p>
      <footer>
        <button type="button" class="btn btn-ghost" @click=${close}>${t('dialog_cancel')}</button>
        <button type="submit" class=${danger ? 'btn btn-error' : 'btn btn-primary'}>${submit}</button>
      </footer>
    </form>`, modal);
    modal.onclose = () => {
      render(nothing, modal);
      resolve(result);
    };
    modal.showModal();
  });
}

export async function confirmAction(title: string, body: TemplateResult | string, submit = t('dialog_ok'), danger = false) {
  return !!await dialog({title, body, submit, danger});
}

export function reorder(index: number, length: number, move: (from: number, to: number) => void) {
  return html`<button type="button" class="grip" data-index=${index} draggable="true"
    title=${t('ui_reorder')} aria-label=${t('ui_reorder')}
    @keydown=${(event: KeyboardEvent) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const to = index + (event.key === 'ArrowUp' ? -1 : 1);
        if (to < 0 || to >= length) return;
        move(index, to);
        document.querySelector<HTMLButtonElement>(`.grip[data-index="${to}"]`)?.focus();
      }
    }}
    @dragstart=${(event: DragEvent) => event.dataTransfer?.setData('application/x-yellowdogxy-index', String(index))}>
    ${icon(GripVertical, 16)}
  </button><div class="move-buttons">
    ${iconButton(ArrowUp, t('ui_up'), () => move(index, index - 1), !index)}
    ${iconButton(ArrowDown, t('ui_down'), () => move(index, index + 1), index === length - 1)}
  </div>`;
}

export function dragOver(event: DragEvent) {
  if (event.dataTransfer?.types.includes('application/x-yellowdogxy-index')) event.preventDefault();
}

export function drop(event: DragEvent, to: number, move: (from: number, to: number) => void) {
  const value = event.dataTransfer?.getData('application/x-yellowdogxy-index');
  if (!value) return;
  event.preventDefault();
  move(Number(value), to);
}
