import { useState, type FormEvent } from 'react';
import type { RepoConfig } from '@git-sense/shared';
import { api } from '../lib/api.js';
import { useI18n } from '../i18n/I18nProvider.js';

export function SettingsPanel({
  repos,
  onReposChanged,
}: {
  repos: RepoConfig[];
  onReposChanged: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('');
  const [error, setError] = useState<string>();
  const [adding, setAdding] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    setAdding(true);
    setError(undefined);
    try {
      await api.addRepo({ name: name.trim(), path: path.trim(), defaultBranch: defaultBranch.trim() || undefined });
      setName('');
      setPath('');
      setDefaultBranch('');
      onReposChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  async function toggle(repo: RepoConfig) {
    await api.updateRepo(repo.id, { enabled: !repo.enabled });
    onReposChanged();
  }

  async function remove(repo: RepoConfig) {
    if (!confirm(t('settings.removeConfirm', { name: repo.name, path: repo.path }))) return;
    await api.deleteRepo(repo.id);
    onReposChanged();
  }

  return (
    <div className="space-y-4">
      <div className="card">
        <p className="label">{t('settings.addTitle')}</p>
        <form onSubmit={add} className="space-y-2">
          <input className="input" placeholder={t('settings.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} required />
          <input className="input" placeholder={t('settings.pathPlaceholder')} value={path} onChange={(e) => setPath(e.target.value)} required />
          <input className="input" placeholder={t('settings.branchPlaceholder')} value={defaultBranch} onChange={(e) => setDefaultBranch(e.target.value)} />
          {error && <p className="text-sm text-red-600 dark:text-red-400">⚠️ {error}</p>}
          <button className="btn-primary" disabled={adding}>{adding ? t('settings.adding') : t('settings.addAction')}</button>
        </form>
      </div>

      <div className="card">
        <p className="label">{t('settings.tracked', { count: repos.length })}</p>
        {repos.length === 0 ? (
          <p className="text-sm text-muted">{t('settings.noneTracked')}</p>
        ) : (
          <ul className="divide-y">
            {repos.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium truncate">{r.name}</p>
                  <p className="text-xs text-muted truncate font-mono">{r.path}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    className={`btn ${r.enabled ? '' : 'opacity-50'}`}
                    onClick={() => void toggle(r)}
                    title={r.enabled ? t('settings.disableWatching') : t('settings.enableWatching')}
                  >
                    {r.enabled ? t('settings.watching') : t('settings.paused')}
                  </button>
                  <button className="btn" onClick={() => void remove(r)}>{t('settings.delete')}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
