import { useEffect, useState } from 'react';
import { api, type TimelineCommit } from '../lib/api.js';
import { useI18n } from '../i18n/I18nProvider.js';

function groupByDay(commits: TimelineCommit[]) {
  const groups = new Map<string, TimelineCommit[]>();
  for (const c of commits) {
    const day = c.date.slice(0, 10);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(c);
  }
  return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

function relativeDay(
  day: string,
  labels: { today: string; yesterday: string },
  formatDate: (date: Date | string, options?: Intl.DateTimeFormatOptions) => string,
): string {
  const today = new Date().toISOString().slice(0, 10);
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (day === today) return labels.today;
  if (day === y) return labels.yesterday;
  return formatDate(`${day}T00:00:00`, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function Timeline({ refreshKey }: { refreshKey: number }) {
  const { t, formatDate } = useI18n();
  const [commits, setCommits] = useState<TimelineCommit[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      setCommits(await api.timeline(40));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [refreshKey]);

  if (loading && commits.length === 0) {
    return <p className="text-sm text-muted animate-pulse">{t('timeline.loading')}</p>;
  }
  if (!commits.length) {
    return (
      <p className="text-sm text-muted">
        {t('timeline.empty')}
      </p>
    );
  }

  const grouped = groupByDay(commits);
  return (
    <ol className="space-y-4">
      {grouped.map(([day, items]) => (
        <li key={day}>
          <div className="flex items-center gap-2 mb-2">
            <span className="label">{relativeDay(day, { today: t('timeline.today'), yesterday: t('timeline.yesterday') }, formatDate)}</span>
            <span className="chip border-transparent bg-black/5 dark:bg-white/10">{items.length}</span>
          </div>
          <ul className="space-y-1 border-l pl-4 ml-1">
            {items.map((c) => (
              <li key={c.repoId + c.hash} className="text-sm">
                <span className="font-mono text-xs text-accent">{c.abbrevHash}</span>{' '}
                <span className="text-xs text-muted">[{c.repoName}]</span>{' '}
                <span>{c.message.split('\n')[0]}</span>{' '}
                <span className="text-xs text-muted">
                  · {t(c.files.length === 1 ? 'timeline.fileCount.one' : 'timeline.fileCount.other', { count: c.files.length })}
                  {c.insertions + c.deletions > 0 ? ` · +${c.insertions}/-${c.deletions}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
