import {html, nothing} from 'lit-html';
import {live} from 'lit-html/directives/live.js';
import {Braces, Eye, EyeOff, KeyRound, List, LockKeyhole, Plus, Server, ShieldOff, X} from 'lucide';
import {flush, redraw, update, view} from '../app';
import {icon, iconButton, input, panel, select, toggle} from '../components';
import {bypassList, proxyKeys, setAuth, setProxy} from '../model';
import type {Profile, ProxyKey} from '../model';
import {t} from '../services/i18n';

export function credentials(profile: Profile, key: string) {
  const auth = profile.auth?.[key];
  return html`<div class="auth">
    <div class="flex items-center gap-2">
      ${icon(KeyRound, 17)}
      ${toggle(t('options_proxy_auth'), !!auth, value => {
        if (value) (profile.auth ??= {})[key] = {username: '', password: ''};
        else setAuth(profile, key);
        update(profile);
      })}
    </div>
    ${auth ? html`<div class="fields auth-fields">
      <label>${t('options_proxyAuthUsername')}
        <input class="input" autocomplete="off" required .value=${live(auth.username)}
          @input=${(event: Event) => { auth.username = input(event); update(profile); }}>
      </label>
      <label>${t('options_proxyAuthPassword')}
        <span class="with-icon">
          <input class="input" type="password" autocomplete="new-password" .value=${live(auth.password || '')}
            @input=${(event: Event) => { auth.password = input(event); update(profile); }}>
          <button class="icon-button" type="button" aria-label=${t('options_proxyAuthShowPassword')}
            @click=${(event: Event) => {
              const button = event.currentTarget as HTMLButtonElement;
              const field = button.previousElementSibling as HTMLInputElement;
              field.type = field.type === 'password' ? 'text' : 'password';
              button.ariaLabel = t(field.type === 'text' ? 'options_proxyAuthHidePassword' : 'options_proxyAuthShowPassword');
            }}>${icon(Eye)}${icon(EyeOff)}</button>
        </span>
      </label>
    </div>` : nothing}
  </div>`;
}

function endpoint(profile: Profile, key: ProxyKey) {
  const endpoint = profile[key];
  const fallback = key === 'fallbackProxy';
  const protocols: [string, string][] = [
    ['', t(fallback ? 'options_protocol_direct' : 'options_protocol_useDefault')],
    ['http', 'HTTP'], ['https', 'HTTPS'], ['socks4', 'SOCKS4'], ['socks5', 'SOCKS5']
  ];
  return html`<div class="endpoint">
    ${view.advanced ? html`<h3>${fallback ? t('ui_default') : key.slice(8).toUpperCase() + '://'}</h3>` : nothing}
    <div class="fields endpoint-fields">
      <label>${t('options_proxy_protocol')}
        ${select(t('options_proxy_protocol'), endpoint?.scheme || '', protocols, scheme => {
          setProxy(profile, key, scheme);
          update(profile);
        })}
      </label>
      <label>${t('options_proxy_server')}
        <input class="input" type="text" placeholder="proxy.example.com" required spellcheck="false"
          ?disabled=${!endpoint} .value=${live(endpoint?.host || '')} @input=${(event: Event) => {
            endpoint!.host = input(event);
            update(profile);
          }}>
      </label>
      <label>${t('options_proxy_port')}
        <input class="input" type="number" min="1" max="65535" required ?disabled=${!endpoint}
          .value=${live(endpoint && Number.isFinite(endpoint.port) ? String(endpoint.port) : '')}
          @input=${(event: Event) => { endpoint!.port = (event.target as HTMLInputElement).valueAsNumber; update(profile); }}>
      </label>
    </div>
    ${endpoint && ['http', 'https'].includes(endpoint.scheme) ? credentials(profile, key)
      : endpoint ? html`<p class="muted flex items-center gap-2">${icon(LockKeyhole, 16)}
        ${t('ui_authUnsupported', endpoint.scheme.toUpperCase())}</p>` : nothing}
  </div>`;
}

function bypass(profile: Profile) {
  const entries = profile.bypassList || [];
  const toggleMode = () => {
    flush();
    view.bypassText = (profile.bypassList || []).map(item => item.pattern).join('\n');
    view.textMode = !view.textMode;
    redraw();
  };
  const add = (event: Event) => {
    event.preventDefault();
    flush();
    redraw();
    document.getElementById('bypass-input')?.focus();
  };
  return panel(ShieldOff, t('ui_bypass'), html`
    <p class="description">${t('ui_bypassHelp')}</p>
    ${view.textMode ? html`<textarea class="input mono" rows="6" spellcheck="false" aria-label=${t('ui_bypass')}
      .value=${live(view.bypassText)} @input=${(event: Event) => {
        view.bypassText = input(event);
        profile.bypassList = bypassList(view.bypassText);
        update(profile);
      }}></textarea>`
      : html`<form class="inline-form" @submit=${add}>
          <input class="input" id="bypass-input" spellcheck="false" aria-label=${t('ui_addBypass')}
            placeholder=${t('ui_bypassPlaceholder')} .value=${live(view.bypassInput)}
            @input=${(event: Event) => { view.bypassInput = input(event); redraw(); }}
            @paste=${(event: ClipboardEvent) => {
              const text = event.clipboardData?.getData('text/plain');
              if (!text || !/[\n,;]/.test(text)) return;
              event.preventDefault();
              view.bypassInput += '\n' + text;
              add(event);
            }}>
          <button type="submit" class="btn btn-outline">${icon(Plus, 17)} ${t('ui_add')}</button>
        </form>
        <div class="chips">${entries.map((entry, index) => html`<span class="host-chip">
          ${entry.pattern}${iconButton(X, t('options_deleteRule') + ' ' + entry.pattern, () => {
            entries.splice(index, 1);
            update(profile);
          })}
        </span>`)}</div>`}
  `, html`<button class="text-button" @click=${toggleMode}>
    ${icon(view.textMode ? List : Braces, 16)} ${t(view.textMode ? 'ui_list' : 'ui_editText')}
  </button>`);
}

export function fixedPage(profile: Profile) {
  return html`
    ${panel(Server, t('ui_proxyServer'), html`
      ${(view.advanced ? proxyKeys : proxyKeys.slice(0, 1)).map(key => endpoint(profile, key))}
      ${!view.advanced && proxyKeys.slice(1).some(key => profile[key]) ?
        html`<p class="hint">${t('ui_overridesActive')}</p>` : nothing}
    `, toggle(t('ui_advanced'), view.advanced, value => { view.advanced = value; redraw(); }))}
    ${bypass(profile)}
  `;
}
