import {Braces, Eye, EyeOff, KeyRound, List, LockKeyhole, Plus, Server, ShieldOff, X} from 'lucide';
import {flush, redraw, update, view} from '../app';
import {button, el, fragment, icon, iconButton, panel, select, toggle} from '../components';
import {bypassList, proxyKeys, setAuth, setProxy} from '../model';
import type {Profile, ProxyKey} from '../model';
import {t} from '../services/i18n';

export function credentials(profile: Profile, key: string, onToggle?: () => void) {
  const auth = profile.auth?.[key];
  const control = toggle(t('options_proxy_auth'), !!auth, value => {
    if (value) (profile.auth ??= {})[key] = {username: '', password: ''};
    else setAuth(profile, key);
    update(profile);
    const next = credentials(profile, key, onToggle);
    group.replaceWith(next);
    next.querySelector('input')?.focus();
    onToggle?.();
  });
  const group = el('div', 'auth', el('div', 'flex items-center gap-2', icon(KeyRound, 17), control));
  if (!auth) return group;

  const username = el('input', {className: 'input', autocomplete: 'off', required: true, value: auth.username});
  const password = el('input', {className: 'input', type: 'password', autocomplete: 'new-password',
    value: auth.password || ''});
  username.oninput = () => { auth.username = username.value; update(profile); };
  password.oninput = () => { auth.password = password.value; update(profile); };
  const reveal = el('button', {className: 'icon-button', type: 'button', ariaLabel: t('options_proxyAuthShowPassword')},
    icon(Eye), icon(EyeOff));
  reveal.onclick = () => {
    password.type = password.type === 'password' ? 'text' : 'password';
    reveal.ariaLabel = t(password.type === 'text' ? 'options_proxyAuthHidePassword' : 'options_proxyAuthShowPassword');
  };
  group.append(el('div', 'fields auth-fields',
    el('label', {}, t('options_proxyAuthUsername'), username),
    el('label', {}, t('options_proxyAuthPassword'), el('span', 'with-icon', password, reveal))));
  return group;
}

function endpoint(profile: Profile, key: ProxyKey) {
  const proxy = profile[key];
  const fallback = key === 'fallbackProxy';
  const protocols: [string, string][] = [
    ['', t(fallback ? 'options_protocol_direct' : 'options_protocol_useDefault')],
    ['http', 'HTTP'], ['https', 'HTTPS'], ['socks4', 'SOCKS4'], ['socks5', 'SOCKS5']
  ];
  const protocol = select(t('options_proxy_protocol'), proxy?.scheme || '', protocols, scheme => {
    setProxy(profile, key, scheme);
    update(profile);
    const next = endpoint(profile, key);
    row.replaceWith(next);
    next.querySelector('select')?.focus();
  });
  const host = el('input', {className: 'input', type: 'text', placeholder: 'proxy.example.com', required: true,
    spellcheck: false, disabled: !proxy, value: proxy?.host || ''});
  const port = el('input', {className: 'input', type: 'number', min: '1', max: '65535', required: true,
    disabled: !proxy, value: proxy && Number.isFinite(proxy.port) ? String(proxy.port) : ''});
  if (proxy) {
    host.oninput = () => { proxy.host = host.value; update(profile); };
    port.oninput = () => { proxy.port = port.valueAsNumber; update(profile); };
  }
  const row = el('div', 'endpoint',
    view.advanced && el('h3', {}, fallback ? t('ui_default') : key.slice(8).toUpperCase() + '://'),
    el('div', 'fields endpoint-fields',
      el('label', {}, t('options_proxy_protocol'), protocol),
      el('label', {}, t('options_proxy_server'), host),
      el('label', {}, t('options_proxy_port'), port)),
    proxy && (['http', 'https'].includes(proxy.scheme) ? credentials(profile, key)
      : el('p', 'muted flex items-center gap-2', icon(LockKeyhole, 16),
        t('ui_authUnsupported', proxy.scheme.toUpperCase()))));
  return row;
}

function bypass(profile: Profile) {
  const toggleMode = () => {
    flush();
    view.bypassText = (profile.bypassList || []).map(item => item.pattern).join('\n');
    view.textMode = !view.textMode;
    redraw();
  };
  const body = fragment(el('p', 'description', t('ui_bypassHelp')));
  if (view.textMode) {
    const text = el('textarea', {className: 'input mono', rows: 6, spellcheck: false, ariaLabel: t('ui_bypass'),
      value: view.bypassText});
    text.oninput = () => {
      view.bypassText = text.value;
      profile.bypassList = bypassList(text.value);
      update(profile);
    };
    body.append(text);
  } else {
    const input = el('input', {className: 'input', id: 'bypass-input', spellcheck: false,
      ariaLabel: t('ui_addBypass'), placeholder: t('ui_bypassPlaceholder'), value: view.bypassInput});
    const chips = el('div', 'chips');
    const showHosts = () => {
      const entries = profile.bypassList || [];
      chips.replaceChildren(...entries.map((entry, index) => el('span', 'host-chip', entry.pattern,
        iconButton(X, t('options_deleteRule') + ' ' + entry.pattern, () => {
          entries.splice(index, 1);
          showHosts();
          update(profile);
        }))));
    };
    const add = (event: Event) => {
      event.preventDefault();
      flush();
      input.value = view.bypassInput;
      showHosts();
      update();
      input.focus();
    };
    input.oninput = () => { view.bypassInput = input.value; update(); };
    input.onpaste = event => {
      const text = event.clipboardData?.getData('text/plain');
      if (!text || !/[\n,;]/.test(text)) return;
      view.bypassInput += '\n' + text;
      add(event);
    };
    showHosts();
    body.append(el('form', {className: 'inline-form', onsubmit: add}, input,
      el('button', {type: 'submit', className: 'btn btn-outline'}, icon(Plus, 17), t('ui_add'))), chips);
  }
  return panel(ShieldOff, t('ui_bypass'), body, button(view.textMode ? List : Braces,
    t(view.textMode ? 'ui_list' : 'ui_editText'), toggleMode, 'text-button'));
}

export function fixedPage(profile: Profile) {
  const keys = view.advanced ? proxyKeys : proxyKeys.slice(0, 1);
  const body = fragment(...keys.map(key => endpoint(profile, key)),
    !view.advanced && proxyKeys.slice(1).some(key => profile[key]) && el('p', 'hint', t('ui_overridesActive')));
  return fragment(panel(Server, t('ui_proxyServer'), body,
    toggle(t('ui_advanced'), view.advanced, value => { view.advanced = value; redraw(); })), bypass(profile));
}
