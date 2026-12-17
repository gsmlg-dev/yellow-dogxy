import {Problem} from '../rules';
import {t} from '../../shared/i18n';

export * from '../../shared/i18n';

export function message(error: unknown): string {
  if (error instanceof Problem) return t(error.key, ...error.args);
  if (error instanceof Error) {
    const detail = error as Error & {profileName?: string; reason?: string; sourceLineNo?: number; source?: string};
    const key = 'ruleList_error_' + detail.reason;
    if (detail.reason === 'circularReference') return t(key, detail.profileName || '');
    if (detail.reason) {
      const translated = t(key, String(detail.sourceLineNo), detail.source || '');
      if (translated !== key) return translated;
    }
    return error.message;
  }
  return String(error);
}
