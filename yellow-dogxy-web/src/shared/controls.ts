import {createElement} from 'lucide';
import type {IconNode} from 'lucide';

type Child = Node | string | null | undefined | false;

// Append strings as text, including profile names and downloaded rule data.
function append(parent: Element | DocumentFragment, children: Child[]) {
  for (const child of children) {
    if (child != null && child !== false) parent.append(child);
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K,
    props: string | Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]) {
  const node = document.createElement(tag);
  if (typeof props === 'string') node.className = props;
  else Object.assign(node, props);
  append(node, children);
  return node;
}

export function fragment(...children: Child[]) {
  const group = document.createDocumentFragment();
  append(group, children);
  return group;
}

export function icon(node: IconNode, size = 18) {
  return createElement(node, {width: size, height: size, 'stroke-width': 1.8, 'aria-hidden': 'true'});
}

export function iconButton(node: IconNode, label: string, action: () => void, disabled = false) {
  return el('button', {type: 'button', className: 'icon-button', disabled, title: label, ariaLabel: label,
    onclick: action}, icon(node));
}

export function select(label: string, value: string, items: [string, string][], change: (value: string) => void,
    disabled = false) {
  const field = el('select', {className: 'select', ariaLabel: label, disabled});
  for (const [key, text] of items) field.add(new Option(text, key, false, key === value));
  field.onchange = () => change(field.value);
  return field;
}
