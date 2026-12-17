import {X, ArrowDown, ArrowUp, GripVertical} from 'lucide';
import type {IconNode} from 'lucide';
import '@duskmoon-dev/el-button/register';
import {el, fragment, icon, iconButton, select} from '../shared/controls';
import {displayName, t} from './services/i18n';
import type {Profile} from './model';

export {el, fragment, icon, iconButton, select} from '../shared/controls';

export function button(node: IconNode, label: string, action: () => void, className = 'btn btn-outline', size = 16) {
  return el('button', {type: 'button', className, onclick: action}, icon(node, size), label);
}

export function primary(node: IconNode, label: string, action: () => void) {
  const button = document.createElement('el-dm-button');
  button.onclick = action;
  button.append(icon(node, 16), label);
  return button;
}

export function toggle(label: string, value: boolean, change: (value: boolean) => void) {
  const field = el('input', {className: 'switch switch-sm', type: 'checkbox', role: 'switch', checked: value});
  field.onchange = () => change(field.checked);
  return el('label', 'switch-label', el('span', {}, label), field);
}

export function profileSelect(label: string, value: string, choices: Profile[], change: (name: string) => void,
    empty?: string) {
  const items: [string, string][] = choices.map(p => [p.name, displayName(p.name)]);
  if (empty) items.unshift(['', empty]);
  if (value && !choices.some(p => p.name === value)) items.unshift([value, value + ' (?)']);
  return select(label, value, items, change);
}

export function panel(node: IconNode, title: string, body: Node, action?: Node) {
  return el('section', 'panel', el('div', 'panel-heading', el('h2', {}, icon(node, 19), title), action), body);
}

export function editor(label: string, text: string, change: (value: string) => void,
    readonly = false, language = 'text') {
  const field = document.createElement('el-dm-code-engine');
  field.setAttribute('language', language);
  field.setAttribute('theme', document.documentElement.dataset.theme!);
  field.toggleAttribute('readonly', readonly);
  field.toggleAttribute('wrap', true);
  field.toggleAttribute('show-bottombar', true);
  // The element reads this once on upgrade and owns its undo history thereafter.
  field.setAttribute('value', text);
  field.oninput = event => {
    const value = (event as CustomEvent).detail?.value;
    if (!field.hasAttribute('readonly') && value != null) change(value);
  };

  // The editable textbox mounts asynchronously inside the shadow root.
  import('@duskmoon-dev/el-code-engine/register').then(() => {
    const root = field.shadowRoot;
    if (!field.isConnected || !root) return;
    const assign = () => {
      const input = root.querySelector('[role="textbox"]');
      if (input) input.ariaLabel = label;
      return input;
    };
    if (assign()) return;
    const observer = new MutationObserver(() => { if (assign()) observer.disconnect(); });
    observer.observe(root, {childList: true, subtree: true});
  });
  return field;
}

interface DialogOptions {
  title: string;
  body: Node | string;
  submit: string;
  danger?: boolean;
  validate?: (data: FormData) => string;
}

export function dialog({title, body, submit, danger, validate}: DialogOptions) {
  const modal = document.querySelector<HTMLDialogElement>('#dialog')!;
  return new Promise<FormData | undefined>(resolve => {
    let result: FormData | undefined;
    const close = () => modal.close();
    const error = el('p', {className: 'form-error', role: 'alert'});
    const form = el('form', {},
      el('div', 'panel-heading', el('h2', {id: 'dialog-title'}, title), iconButton(X, t('dialog_close'), close)),
      el('div', 'dialog-body', body), error,
      el('footer', {},
        el('button', {type: 'button', className: 'btn btn-ghost', onclick: close}, t('dialog_cancel')),
        el('button', {type: 'submit', className: danger ? 'btn btn-error' : 'btn btn-primary'}, submit)));
    form.onsubmit = event => {
      event.preventDefault();
      const data = new FormData(form);
      error.textContent = validate?.(data) || '';
      if (error.textContent) return;
      result = data;
      close();
    };
    modal.replaceChildren(form);
    modal.onclose = () => {
      modal.replaceChildren();
      modal.onclose = null;
      resolve(result);
    };
    modal.showModal();
  });
}

export async function confirmAction(title: string, body: Node | string, submit = t('dialog_ok'), danger = false) {
  return !!await dialog({title, body, submit, danger});
}

export function reorder(index: number, length: number, move: (from: number, to: number) => void) {
  const grip = el('button', {type: 'button', className: 'grip', draggable: true, title: t('ui_reorder'),
    ariaLabel: t('ui_reorder')}, icon(GripVertical, 16));
  grip.dataset.index = String(index);
  grip.onkeydown = event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const to = index + (event.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= length) return;
    move(index, to);
    document.querySelector<HTMLButtonElement>(`.grip[data-index="${to}"]`)?.focus();
  };
  grip.ondragstart = event => event.dataTransfer?.setData('application/x-yellowdogxy-index', String(index));
  return fragment(grip, el('div', 'move-buttons',
    iconButton(ArrowUp, t('ui_up'), () => move(index, index - 1), !index),
    iconButton(ArrowDown, t('ui_down'), () => move(index, index + 1), index === length - 1)));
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
