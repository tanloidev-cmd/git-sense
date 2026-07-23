import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AISummary, Branch, Commit, PRDescription, RepoConfig, Risk, Status } from '@git-sense/shared';
import { api } from '../lib/api.js';
import { SummaryCard } from '../dashboard/SummaryCard.js';
import { MarkdownView } from '../components/MarkdownView.js';
import { CopyButton } from '../components/CopyButton.js';
import { RiskList } from '../components/RiskList.js';
import { useI18n } from '../i18n/I18nProvider.js';

const POLL_MS = 15000;

const RANGES = [
  { value: 'staged', labelKey: 'range.staged' },
  { value: 'unstaged', labelKey: 'range.unstaged' },
  { value: 'HEAD', labelKey: 'range.latestCommit' },
  { value: 'HEAD~1..HEAD', labelKey: 'range.lastDiff' },
] as const;

export function RepoPanel({ repo }: { repo: RepoConfig }) {
  const { locale, t } = useI18n();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const [status, setStatus] = useState<Status | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [commits, setCommits] = useState<Commit[]>([]);
  const [range, setRange] = useState('staged');
  const [summary, setSummary] = useState<AISummary | undefined>();
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string>();
  const [pr, setPr] = useState<PRDescription | undefined>();
  const [prLoading, setPrLoading] = useState(false);
  const [commitMsg, setCommitMsg] = useState<string>();
  const [commitLoading, setCommitLoading] = useState(false);

  async function refreshStatus() {
    try {
      setStatus(await api.status(repo.id));
      setBranches(await api.branches(repo.id));
      setCommits(await api.commits(repo.id, 15));
    } catch {
      /* ignore transient */
    }
  }

  useEffect(() => {
    setSummary(undefined);
    setPr(undefined);
    setCommitMsg(undefined);
    void refreshStatus();
    const t = setInterval(() => void refreshStatus(), POLL_MS);
    return () => clearInterval(t);
  }, [repo.id]);

  useEffect(() => {
    setSummary(undefined);
    setSummaryError(undefined);
    setSummaryLoading(false);
    setPr(undefined);
    setPrLoading(false);
  }, [locale]);

  async function runSummary(force = false) {
    const requestedLocale = locale;
    setSummaryLoading(true);
    setSummaryError(undefined);
    try {
      const s = await api.summarize(repo.id, range, force, requestedLocale);
      if (localeRef.current === requestedLocale) setSummary(s);
    } catch (e) {
      if (localeRef.current === requestedLocale) setSummaryError((e as Error).message);
    } finally {
      if (localeRef.current === requestedLocale) setSummaryLoading(false);
    }
  }

  async function runPR() {
    const requestedLocale = locale;
    setPrLoading(true);
    try {
      const result = await api.pr(repo.id, range, undefined, true, requestedLocale);
      if (localeRef.current === requestedLocale) setPr(result);
    } catch (e) {
      if (localeRef.current === requestedLocale) {
        setPr({ markdown: `> ${t('repo.prError', { message: (e as Error).message })}` });
      }
    } finally {
      if (localeRef.current === requestedLocale) setPrLoading(false);
    }
  }

  async function runCommitMsg() {
    setCommitLoading(true);
    try {
      const out = await api.commitMsg(repo.id, range);
      setCommitMsg(out.message);
    } catch (e) {
      setCommitMsg(t('repo.commitError', { message: (e as Error).message }));
    } finally {
      setCommitLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* status header */}
      <div className="card">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="chip border-transparent bg-accent/10 text-accent">{repo.name}</span>
            {status && <span className="font-mono text-xs">⎇ {status.currentBranch}</span>}
          </div>
          <div className="flex items-center gap-2">
            <select
              className="input w-auto"
              value={range}
              onChange={(e) => setRange(e.target.value)}
              aria-label={t('repo.diffRange')}
            >
              {RANGES.map((r) => (
                <option key={r.value} value={r.value}>{t(r.labelKey)}</option>
              ))}
            </select>
            <button className="btn" onClick={() => void refreshStatus()} title={t('repo.refreshStatus')} aria-label={t('repo.refreshStatus')}>↻</button>
          </div>
        </div>

        {status && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <Stat label={t('repo.staged')} value={status.staged.length} tone="accent" />
            <Stat label={t('repo.unstaged')} value={status.unstaged.length} tone="warn" />
            <Stat label={t('repo.untracked')} value={status.untracked.length} />
            <Stat label={t('repo.aheadBehind')} value={`${status.ahead}/${status.behind}`} />
          </div>
        )}
      </div>

      {/* actions */}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => void runSummary(false)} disabled={summaryLoading}>
          {summaryLoading ? t('repo.generating') : t('repo.generateSummary')}
        </button>
        <button className="btn" onClick={() => void runSummary(true)} disabled={summaryLoading}>{t('repo.resummarize')}</button>
        <button className="btn" onClick={() => void runPR()} disabled={prLoading}>
          {prLoading ? t('repo.generating') : t('repo.prDescriptionAction')}
        </button>
        <button className="btn" onClick={() => void runCommitMsg()} disabled={commitLoading}>
          {commitLoading ? t('repo.generating') : t('repo.commitMessageAction')}
        </button>
      </div>

      <SummaryCard summary={summary} loading={summaryLoading} error={summaryError} />

      {pr && (
        <div className="card">
          <div className="flex items-center justify-between">
            <p className="label">{t('repo.prDescription')}</p>
            <CopyButton text={pr.markdown} />
          </div>
          <MarkdownView content={pr.markdown} />
        </div>
      )}

      {commitMsg && (
        <div className="card">
          <div className="flex items-center justify-between">
            <p className="label">{t('repo.suggestedCommit')}</p>
            <CopyButton text={commitMsg} />
          </div>
          <pre className="rounded-md bg-black/5 dark:bg-black/40 p-3 text-sm whitespace-pre-wrap font-mono">{commitMsg}</pre>
        </div>
      )}

      {/* branches + recent commits */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card">
          <p className="label">{t('repo.branches', { count: branches.length })}</p>
          <ul className="space-y-1 text-sm font-mono">
            {branches.map((b) => (
              <li key={b.name} className={b.current ? 'text-accent' : ''}>
                {b.current ? '▶ ' : '  '}{b.name}
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <p className="label">{t('repo.recentCommits', { count: commits.length })}</p>
          <ul className="space-y-1 text-sm">
            {commits.map((c) => (
              <li key={c.hash}>
                <span className="font-mono text-xs text-accent">{c.abbrevHash}</span>{' '}
                <span className="truncate">{c.message.split('\n')[0]}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* risks (raw heuristic view, independent of AI) */}
      <RiskPanel repo={repo} range={range} />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'accent' | 'warn' }) {
  const toneCls = tone === 'accent' ? 'text-accent' : tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : '';
  return (
    <div className="rounded-md border px-3 py-2 bg-surface">
      <p className="label">{label}</p>
      <p className={`text-lg font-semibold ${toneCls}`}>{value}</p>
    </div>
  );
}

function RiskPanel({ repo, range }: { repo: RepoConfig; range: string }) {
  const { locale, t } = useI18n();
  const [risks, setRisks] = useState<{ risks: Risk[]; summary: { total: number; critical: number; warning: number; info: number } } | null>(null);
  useEffect(() => {
    let active = true;
    setRisks(null);
    api.risks(repo.id, range, locale)
      .then((result) => { if (active) setRisks(result); })
      .catch(() => { if (active) setRisks(null); });
    return () => { active = false; };
  }, [repo.id, range, locale]);

  if (!risks || risks.risks.length === 0) return null;
  return (
    <div className="card">
      <p className="label">{t('repo.riskReport', {
        critical: risks.summary.critical,
        warning: risks.summary.warning,
      })}</p>
      <RiskList risks={risks.risks} />
    </div>
  );
}
