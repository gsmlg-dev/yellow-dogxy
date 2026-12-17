export function patternError(type: string, pattern: string) {
  if (!pattern.trim()) return 'ui_missingPattern';
  if (type === 'UrlRegexCondition' || type === 'HostRegexCondition') {
    try { new RegExp(pattern); } catch { return 'ui_invalidRegex'; }
  }
  return '';
}
