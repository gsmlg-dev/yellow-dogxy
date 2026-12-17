export function menuKey(event: KeyboardEvent) {
  const menu = document.getElementById('menu');
  if (!menu || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
  const key = event.key.toLowerCase();
  const active = document.activeElement as HTMLElement;
  const toggle = menu.querySelector<HTMLElement>('[aria-expanded=true]');
  const keys: Record<string, string> = {'+': 'a', '=': 'a', '/': '?'};
  if (['arrowup', 'arrowdown', 'j', 'k'].includes(key)) {
    const buttons = [...menu.querySelectorAll('button')];
    const step = key === 'arrowup' || key === 'k' ? -1 : 1;
    const index = buttons.findIndex(button => button === active);
    buttons[((index < 0 && step < 0 ? 0 : index) + step + buttons.length) % buttons.length].focus();
  } else if (key === 'arrowleft' || key === 'h' || key === 'escape') {
    if (!toggle) return;
    toggle.click();
    toggle.focus();
  } else if (key === 'arrowright' || key === 'l') {
    const trigger = active.closest('.row')?.querySelector<HTMLElement>('[aria-expanded]') || toggle;
    if (trigger?.getAttribute('aria-expanded') === 'false') trigger.click();
    menu.querySelector<HTMLElement>('.targets button')?.focus();
  } else {
    const shortcut = keys[key] || key;
    if (!/^[0-9a-z?]$/.test(shortcut)) return;
    const button = document.querySelector<HTMLElement>(`[data-key="${shortcut}"]`);
    if (!button) return;
    button.click();
  }
  event.preventDefault();
}
