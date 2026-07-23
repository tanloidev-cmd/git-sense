import type { Risk } from '@git-sense/shared';
import { useI18n } from '../i18n/I18nProvider.js';

const LEVEL_STYLES: Record<Risk['level'], string> = {
  critical: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900',
  warning: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
  info: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900',
};

export function RiskList({ risks }: { risks: Risk[] }) {
  const { t } = useI18n();
  if (!risks.length) {
    return <p className="text-sm text-muted">{t('risk.none')}</p>;
  }
  return (
    <ul className="space-y-2">
      {risks.map((r, i) => (
        <li key={`${r.file}-${i}`} className={`rounded-md border px-3 py-2 text-sm ${LEVEL_STYLES[r.level]}`}>
          <div className="flex items-center justify-between gap-3">
            <code className="text-xs font-semibold truncate">{r.file}</code>
            <span className="chip border-transparent bg-black/5 dark:bg-white/10">{t(`risk.level.${r.level}`)}</span>
          </div>
          <p className="mt-1 text-xs opacity-90">{r.reason}</p>
        </li>
      ))}
    </ul>
  );
}
