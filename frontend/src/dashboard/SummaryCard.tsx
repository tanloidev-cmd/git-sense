import type { AISummary } from '@git-sense/shared';
import { CopyButton } from '../components/CopyButton.js';
import { MarkdownView } from '../components/MarkdownView.js';
import { RiskList } from '../components/RiskList.js';
import { useI18n } from '../i18n/I18nProvider.js';

const COMPLEXITY_STYLES: Record<AISummary['estimatedComplexity'], string> = {
  trivial: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  low: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  medium: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  high: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
  critical: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
};

export function SummaryCard({ summary, loading, error }: { summary?: AISummary; loading?: boolean; error?: string }) {
  const { t } = useI18n();
  if (loading) {
    return (
      <div className="card">
        <p className="label">{t('summary.title')}</p>
        <p className="text-sm text-muted animate-pulse">{t('summary.generating')}</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="card">
        <p className="label">{t('summary.title')}</p>
        <p className="text-sm text-red-600 dark:text-red-400">⚠️ {error}</p>
      </div>
    );
  }
  if (!summary) {
    return (
      <div className="card">
        <p className="label">{t('summary.title')}</p>
        <p className="text-sm text-muted">
          {t('summary.emptyBefore')} <em>{t('summary.emptyAction')}</em> {t('summary.emptyAfter')}
        </p>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="flex items-start justify-between gap-3">
        <p className="label">{t('summary.title')}</p>
        <div className="flex items-center gap-2">
          <span className={`chip border-transparent capitalize ${COMPLEXITY_STYLES[summary.estimatedComplexity]}`}>
            {t(`complexity.${summary.estimatedComplexity}`)}
          </span>
          <span className="chip border-transparent bg-black/5 dark:bg-white/10">{summary.suggestedReviewer}</span>
          <CopyButton text={summary.rawMarkdown} />
        </div>
      </div>

      <p className="text-base font-medium">{summary.summary}</p>

      {summary.purpose && (
        <div>
          <p className="label">{t('summary.purpose')}</p>
          <p className="text-sm">{summary.purpose}</p>
        </div>
      )}
      {summary.businessImpact && summary.businessImpact !== 'none' && (
        <div>
          <p className="label">{t('summary.businessImpact')}</p>
          <p className="text-sm">{summary.businessImpact}</p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <p className="label">{t('summary.potentialBugs')}</p>
          {summary.potentialBugs.length ? (
            <ul className="list-disc pl-5 text-sm space-y-1">
              {summary.potentialBugs.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t('summary.noneIdentified')}</p>
          )}
        </div>
        <div>
          <p className="label">{t('summary.suggestedTests')}</p>
          {summary.suggestedTests.length ? (
            <ul className="list-disc pl-5 text-sm space-y-1">
              {summary.suggestedTests.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t('summary.noneSuggested')}</p>
          )}
        </div>
      </div>

      <div>
        <p className="label">{t('summary.risks', { count: summary.risks.length })}</p>
        <RiskList risks={summary.risks} />
      </div>

      <details className="rounded-md border p-2">
        <summary className="cursor-pointer label">{t('summary.fullMarkdown')}</summary>
        <div className="mt-2">
          <MarkdownView content={summary.rawMarkdown} />
        </div>
      </details>
    </div>
  );
}
