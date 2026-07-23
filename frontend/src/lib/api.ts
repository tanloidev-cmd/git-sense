/**
 * Thin Typed fetch client for the git-sense backend. Endpoints mirror
 * backend/src/api/router.ts. Routes through the Vite proxy (/api -> :4001).
 */
import type {
  AISummary,
  Branch,
  Commit,
  DiffResult,
  PRDescription,
  Risk,
  RepoConfig,
  Status,
  Locale,
} from '@git-sense/shared';

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const j = (await res.json()) as { error?: unknown };
      if (j.error) msg = typeof j.error === 'string' ? j.error : JSON.stringify(j.error);
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export type TimelineCommit = Commit & { repoId: string; repoName: string };

export const api = {
  health: () => http<{ ok: boolean; llm: { ok: boolean; model: string; error?: string }; env: unknown }>('/api/health'),
  pullModel: () => http<{ ok: boolean; model: string }>('/api/health/pull', { method: 'POST' }),

  listRepos: () => http<{ repos: RepoConfig[] }>('/api/repos').then((r) => r.repos),
  addRepo: (body: { name: string; path: string; defaultBranch?: string }) =>
    http<{ repo: RepoConfig }>('/api/repos', { method: 'POST', body: JSON.stringify(body) }).then((r) => r.repo),
  updateRepo: (id: string, body: Partial<RepoConfig>) =>
    http<{ repo: RepoConfig }>(`/api/repos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }).then((r) => r.repo),
  deleteRepo: (id: string) =>
    http<{ ok: boolean }>(`/api/repos/${id}`, { method: 'DELETE' }),

  status: (id: string) => http<{ status: Status }>(`/api/repos/${id}/status`).then((r) => r.status),
  branches: (id: string) => http<{ branches: Branch[] }>(`/api/repos/${id}/branches`).then((r) => r.branches),
  commits: (id: string, limit = 30) =>
    http<{ commits: Commit[] }>(`/api/repos/${id}/commits?limit=${limit}`).then((r) => r.commits),
  timeline: (limit = 30) =>
    http<{ commits: TimelineCommit[] }>(`/api/commits?limit=${limit}`).then((r) => r.commits),

  diff: (id: string, range: string) =>
    http<{ diff: DiffResult }>(`/api/repos/${id}/diff?range=${encodeURIComponent(range)}`).then((r) => r.diff),
  risks: (id: string, range: string, locale: Locale = 'en') =>
    http<{ risks: Risk[]; summary: { total: number; critical: number; warning: number; info: number } }>(
      `/api/repos/${id}/risks?range=${encodeURIComponent(range)}&locale=${locale}`,
    ),

  summarize: (id: string, range: string, forceRefresh = false, locale: Locale = 'en') =>
    http<{ summary: AISummary }>(`/api/repos/${id}/diff/summary`, {
      method: 'POST',
      body: JSON.stringify({ range, forceRefresh, locale }),
    }).then((r) => r.summary),

  pr: (id: string, range: string, commits?: string[], forceRefresh = false, locale: Locale = 'en') =>
    http<{ pr: PRDescription }>(`/api/repos/${id}/diff/pr`, {
      method: 'POST',
      body: JSON.stringify({ range, commits, forceRefresh, locale }),
    }).then((r) => r.pr),

  commitMsg: (id: string, range: string) =>
    http<{ message: string }>(`/api/repos/${id}/diff/commit-msg`, {
      method: 'POST',
      body: JSON.stringify({ range }),
    }),

  recap: (id: string) =>
    http<{ recap: string; nextSteps: string[]; openThreads: string[] }>(`/api/repos/${id}/recap`),

  rescan: (id: string) => http<{ ok: boolean }>(`/api/repos/${id}/rescan`, { method: 'POST' }),
};
