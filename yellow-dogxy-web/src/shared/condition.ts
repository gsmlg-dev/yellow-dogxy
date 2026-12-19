export const conditionTypes = ['DomainSuffixCondition', 'DomainCondition', 'IpCondition'] as const;
export type UserConditionType = typeof conditionTypes[number];

const INVALID_DOMAIN_CHARS = /[\s:/?*@#\\|]/;
const IPV4_RE = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function normalizeDomain(value: string, stripWildcard = false): string {
  let domain = value.trim().toLowerCase();
  if (stripWildcard) domain = domain.replace(/^(?:\*+\.|\.)+/, '');
  return domain;
}

export function isValidDomain(value: string, stripWildcard = false): boolean {
  const domain = normalizeDomain(value, stripWildcard);
  if (!domain || INVALID_DOMAIN_CHARS.test(domain)) return false;
  return !domain.startsWith('.') && !domain.endsWith('.') && !domain.includes('..');
}

export function parseIpCidr(value: string): {ip: string; prefixLength: number} | null {
  const raw = value.trim();
  if (!raw) return null;
  const parts = raw.split('/');
  if (parts.length > 2) return null;
  let host = parts[0];
  let isV6 = false;
  if (host.startsWith('[')) {
    if (!host.endsWith(']')) return null;
    host = host.slice(1, -1);
    isV6 = true;
  }
  const isV4 = !isV6 && IPV4_RE.test(host);
  if (!isV4) {
    if (!host.includes(':')) return null;
    try {
      const parsed = new URL('http://[' + host + ']/');
      host = parsed.hostname.slice(1, -1);
      isV6 = true;
    } catch {
      return null;
    }
  }
  const maxPrefix = isV4 ? 32 : 128;
  if (parts.length === 1) return {ip: host, prefixLength: maxPrefix};
  if (!/^\d+$/.test(parts[1])) return null;
  const prefixLength = Number(parts[1]);
  if (!Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > maxPrefix) return null;
  return {ip: host, prefixLength};
}

export function isIpLiteral(value: string): boolean {
  const trimmed = value.trim();
  return !trimmed.includes('/') && parseIpCidr(trimmed) != null;
}

export function patternError(type: string, value: string): string {
  if (!value.trim()) return 'ui_missingPattern';
  switch (type) {
    case 'DomainCondition': return isValidDomain(value, false) ? '' : 'ui_invalidDomain';
    case 'DomainSuffixCondition': return isValidDomain(value, true) ? '' : 'ui_invalidDomain';
    case 'IpCondition': return parseIpCidr(value) ? '' : 'ui_invalidIp';
    default: return 'ui_unsupportedCondition';
  }
}
