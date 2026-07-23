import { useCallback, useEffect, useState } from 'react';
import type { RepoConfig } from '@git-sense/shared';
import { api } from './lib/api.js';
import { useTheme } from './lib/useTheme.js';
import { SettingsPanel } from './settings/SettingsPanel.js';
import { RepoPanel } from './repo/RepoPanel.js';
import { Timeline } from './timeline/Timeline.js';
import { useI18n } from './i18n/I18nProvider.js';

type Tab = 'dashboard' | 'settings';
type LlmStatus = 'idle' | 'ok' | 'down' | 'checking';

export function App() {
  const { theme, toggle } = useTheme();
  const { locale, t, toggleLocale } = useI18n();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [repos, setRepos] = useState<RepoConfig[]>([]);
  const [activeRepoId, setActiveRepoId] = useState<string>();
  const [llmStatus, setLlmStatus] = useState<LlmStatus>('checking');
  const [llmModel, setLlmModel] = useState<string>('');
  const [refreshKey, setRefreshKey] = useState(0);

  const loadRepos = useCallback(async () => {
    try {
      const list = await api.listRepos();
      setRepos(list);
      if (list.length && !list.some((r) => r.id === activeRepoId)) {
        setActiveRepoId(list[0].id);
      }
    } catch {
      /* backend may not be up yet */
    }
  }, [activeRepoId]);

  const checkHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setLlmStatus(h.llm.ok ? 'ok' : 'down');
      setLlmModel(h.llm.model);
    } catch {
      setLlmStatus((s) => (s === 'ok' ? 'down' : s));
    }
  }, []);

  useEffect(() => {
    void loadRepos();
    void checkHealth();
    const t = setInterval(() => void checkHealth(), 30000);
    return () => clearInterval(t);
  }, [loadRepos, checkHealth]);

  const activeRepo = repos.find((r) => r.id === activeRepoId) ?? repos[0];
  const refresh = () => {
    setRefreshKey((k) => k + 1);
    void loadRepos();
  };

  return (
    <div className="min-h-screen bg-surface">
      {/* top bar */}
      <header className="sticky top-0 z-10 border-b bg-elevated/80 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Brand />
            <nav className="flex items-center gap-1">
              <button
                className={`btn ${tab === 'dashboard' ? 'bg-black/5 dark:bg-white/10' : ''}`}
                onClick={() => setTab('dashboard')}
              >{t('app.dashboard')}</button>
              <button
                className={`btn ${tab === 'settings' ? 'bg-black/5 dark:bg-white/10' : ''}`}
                onClick={() => setTab('settings')}
              >{t('app.settings')}</button>
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <LlmBadge status={llmStatus} model={llmModel} />
            <button className="btn" onClick={refresh} title={t('app.refresh')} aria-label={t('app.refresh')}>↻</button>
            <button
              className="btn font-mono"
              onClick={toggleLocale}
              title={locale === 'en' ? t('language.switchToVietnamese') : t('language.switchToEnglish')}
              aria-label={locale === 'en' ? t('language.switchToVietnamese') : t('language.switchToEnglish')}
            >
              {locale.toUpperCase()}
            </button>
            <button
              className="btn"
              onClick={toggle}
              title={theme === 'dark' ? t('app.toggleLight') : t('app.toggleDark')}
              aria-label={theme === 'dark' ? t('app.toggleLight') : t('app.toggleDark')}
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6">
        {tab === 'settings' ? (
          <SettingsPanel repos={repos} onReposChanged={loadRepos} />
        ) : repos.length === 0 ? (
          <EmptyState onAdd={() => setTab('settings')} />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[18rem_1fr] gap-6">
            {/* sidebar: repo list + timeline */}
            <aside className="space-y-4">
              <div className="card">
                <div className="flex items-center justify-between">
                  <p className="label">{t('app.repositories')}</p>
                  <button
                    className="btn"
                    onClick={() => setTab('settings')}
                    title={t('app.emptyAction')}
                    aria-label={t('app.emptyAction')}
                  >+</button>
                </div>
                <ul className="space-y-1">
                  {repos.map((r) => (
                    <li key={r.id}>
                      <button
                        className={`w-full text-left rounded-md px-2 py-1.5 text-sm ${
                          activeRepo?.id === r.id ? 'bg-accent/10 text-accent' : 'hover:bg-black/5 dark:hover:bg-white/5'
                        } ${r.enabled ? '' : 'opacity-50 line-through'}`}
                        onClick={() => setActiveRepoId(r.id)}
                      >
                        {r.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="card">
                <p className="label">{t('app.activity')}</p>
                <Timeline refreshKey={refreshKey} />
              </div>
            </aside>

            {/* main panel */}
            <section>
              {activeRepo ? <RepoPanel key={activeRepo.id} repo={activeRepo} /> : <EmptyState onAdd={() => setTab('settings')} />}
            </section>
          </div>
        )}
      </main>

      <footer className="max-w-6xl mx-auto px-4 py-6 text-xs text-muted">
        git-sense · {t('app.footer')}
      </footer>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2 font-semibold">
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-accent text-white">⌥</span>
      <span>git-sense</span>
    </div>
  );
}

function LlmBadge({ status, model }: { status: LlmStatus; model: string }) {
  const { t } = useI18n();
  const map: Record<LlmStatus, { dot: string; label: string }> = {
    ok: { dot: 'bg-emerald-500', label: model || t('llm.connected') },
    down: { dot: 'bg-red-500', label: t('llm.offline') },
    checking: { dot: 'bg-amber-500 animate-pulse', label: t('llm.checking') },
    idle: { dot: 'bg-slate-400', label: t('llm.idle') },
  };
  const m = map[status];
  return (
    <span className="chip border-transparent bg-black/5 dark:bg-white/10 gap-1.5" title={m.label}>
      <span className={`h-2 w-2 rounded-full ${m.dot}`} />
      <span className="truncate max-w-[10rem]">{m.label}</span>
    </span>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  const { t } = useI18n();
  return (
    <div className="card text-center py-12">
      <p className="text-3xl mb-2">🗂️</p>
      <p className="text-lg font-medium">{t('app.emptyTitle')}</p>
      <p className="text-sm text-muted mt-1">{t('app.emptyDescription')}</p>
      <button className="btn-primary mt-4" onClick={onAdd}>{t('app.emptyAction')}</button>
    </div>
  );
}
