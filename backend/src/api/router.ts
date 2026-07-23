/**
 * Express router with all git-sense REST endpoints.
 *
 * Endpoints
 *  GET    /api/health                     -> server + LLM connectivity
 *  GET    /api/repos                      -> list repos
 *  POST   /api/repos                      -> add repo { name, path, defaultBranch? }
 *  PATCH  /api/repos/:id                  -> update repo (enable/disable/...)
 *  DELETE /api/repos/:id                  -> remove repo
 *  POST   /api/repos/scan                 -> re-sync visible repos from DB
 *
 *  GET    /api/repos/:id/status           -> git status
 *  GET    /api/repos/:id/branches         -> branches
 *  GET    /api/repos/:id/commits          -> recent commits
 *  GET    /api/commits                    -> recent commits across all repos (timeline)
 *
 *  GET    /api/repos/:id/diff?range=       -> diff (range: staged|unstaged|hash|A..B)
 *  POST   /api/repos/:id/diff/summary     -> AI summary of a diff  { range, forceRefresh?, locale? }
 *  POST   /api/repos/:id/diff/pr          -> AI PR description    { range, forceRefresh?, commits?, locale? }
 *  POST   /api/repos/:id/diff/commit-msg  -> AI commit message    { range }
 *
 *  GET    /api/repos/:id/risks?range=&locale= -> heuristic risk report
 *  GET    /api/repos/:id/recap            -> AI "where I left off" recap
 *  POST   /api/repos/:id/rescan           -> force watcher poll
 */
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { addRepo, getRepo, listRepos, recentCachedCommits, removeRepo, updateRepo } from '../db/repoStore.js';
import { generatePR, getRiskSummary, summarizeDiff, suggestCommitMessage } from '../ai/aiService.js';
import { ensureModelAvailable, pingModel } from '../ai/llmClient.js';
import { buildRecapMessages } from '../prompts/index.js';
import { chatJson } from '../ai/llmClient.js';
import { detectRisks } from '../git/riskDetector.js';
import { watcher } from '../watcher/repoWatcher.js';
import { GitOps } from '../git/gitOps.js';
import { createLogger } from '../config/logger.js';
import { env } from '../config/env.js';
import { LocaleSchema, type Locale } from '@git-sense/shared';

const log = createLogger('api');
export const router = Router();

function parseLocale(value: unknown): Locale {
  const parsed = LocaleSchema.safeParse(value);
  return parsed.success ? parsed.data : 'en';
}

/* -------------------------------------------------------------------------- */
/* helpers                                                                    */
/* -------------------------------------------------------------------------- */

async function loadGit(req: Request, res: Response): Promise<GitOps | null> {
  const id = req.params.id;
  const repo = await getRepo(id);
  if (!repo) {
    res.status(404).json({ error: 'repo not found' });
    return null;
  }
  const git = watcher.getGit(id) ?? new GitOps(id, repo.path);
  if (!(await git.isRepo())) {
    res.status(400).json({ error: `${repo.path} is not a git repository` });
    return null;
  }
  return git;
}

const asyncH = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

/* -------------------------------------------------------------------------- */
/* health                                                                     */
/* -------------------------------------------------------------------------- */

router.get('/health', asyncH(async (_req, res) => {
  const llm = await pingModel();
  res.json({
    ok: true,
    version: '0.1.0',
    llm,
    env: {
      baseUrl: env.llm.baseUrl,
      model: env.llm.model,
      maxDiffChars: env.maxDiffChars,
    },
  });
}));

router.post('/health/pull', asyncH(async (_req, res) => {
  await ensureModelAvailable();
  res.json({ ok: true, model: env.llm.model });
}));

/* -------------------------------------------------------------------------- */
/* repos                                                                      */
/* -------------------------------------------------------------------------- */

router.get('/repos', asyncH(async (_req, res) => {
  res.json({ repos: await listRepos() });
}));

const AddRepoSchema = z.object({
  name: z.string().min(1),
  path: z.string().min(1),
  defaultBranch: z.string().optional(),
  enabled: z.boolean().optional(),
});

router.post('/repos', asyncH(async (req, res) => {
  const parsed = AddRepoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  // sanity check: is it a repo?
  const git = new GitOps('tmp', parsed.data.path);
  if (!(await git.isRepo())) {
    res.status(400).json({ error: `${parsed.data.path} is not a git repository` });
    return;
  }
  const added = await addRepo(parsed.data);
  await watcher.sync(listRepos);
  res.json({ repo: added });
}));

router.patch('/repos/:id', asyncH(async (req, res) => {
  const updated = await updateRepo(req.params.id, req.body);
  if (!updated) {
    res.status(404).json({ error: 'repo not found' });
    return;
  }
  await watcher.sync(listRepos);
  res.json({ repo: updated });
}));

router.delete('/repos/:id', asyncH(async (req, res) => {
  const ok = await removeRepo(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'repo not found' });
    return;
  }
  await watcher.sync(listRepos);
  res.json({ ok: true });
}));

/* -------------------------------------------------------------------------- */
/* git inspection                                                             */
/* -------------------------------------------------------------------------- */

router.get('/repos/:id/status', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  res.json({ status: await git.status() });
}));

router.get('/repos/:id/branches', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  res.json({ branches: await git.listBranches() });
}));

router.get('/repos/:id/commits', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  const limit = Number(req.query.limit ?? 30);
  res.json({ commits: await git.recentCommits(limit) });
}));

// timeline — recent commits across every repo
router.get('/commits', asyncH(async (req, res) => {
  const limit = Number(req.query.limit ?? 30);
  res.json({ commits: await recentCachedCommits(undefined, limit) });
}));

router.get('/repos/:id/risks', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  const range = (req.query.range as string) || 'staged';
  const locale = parseLocale(req.query.locale);
  const diff = await git.diff(range);
  res.json({ risks: detectRisks(diff.files, locale), summary: getRiskSummary(diff.files, locale), range });
}));

/* -------------------------------------------------------------------------- */
/* AI endpoints                                                               */
/* -------------------------------------------------------------------------- */

router.get('/repos/:id/diff', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  const range = (req.query.range as string) || 'staged';
  const diff = await git.diff(range);
  res.json({ diff });
}));

router.post('/repos/:id/diff/summary', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  const repo = await getRepo(req.params.id);
  if (!repo) {
    res.status(404).json({ error: 'repo not found' });
    return;
  }
  const range = (req.body?.range as string) || 'staged';
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const locale = parseLocale(req.body?.locale);
  const diff = await git.diff(range);
  if (!diff.diff.trim()) {
    res.status(400).json({ error: `No changes for range '${range}'` });
    return;
  }
  const branch = await git.getCurrentBranch();
  const summary = await summarizeDiff(
    { repoId: repo.id, repoName: repo.name, branch, diff, scope: range, forceRefresh, locale },
    detectRisks(diff.files, locale),
  );
  res.json({ summary });
}));

router.post('/repos/:id/diff/pr', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  const repo = await getRepo(req.params.id);
  if (!repo) {
    res.status(404).json({ error: 'repo not found' });
    return;
  }
  const range = (req.body?.range as string) || 'staged';
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const locale = parseLocale(req.body?.locale);
  const commits = req.body?.commits as string[] | undefined;
  const diff = await git.diff(range);
  if (!diff.diff.trim()) {
    res.status(400).json({ error: `No changes for range '${range}'` });
    return;
  }
  const branch = await git.getCurrentBranch();
  const pr = await generatePR(
    { repoId: repo.id, repoName: repo.name, branch, diff, scope: range, forceRefresh, commits, locale },
  );
  res.json({ pr });
}));

router.post('/repos/:id/diff/commit-msg', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  const repo = await getRepo(req.params.id);
  if (!repo) {
    res.status(404).json({ error: 'repo not found' });
    return;
  }
  const range = (req.body?.range as string) || 'staged';
  const diff = await git.diff(range);
  if (!diff.diff.trim()) {
    res.status(400).json({ error: `No changes for range '${range}'` });
    return;
  }
  const branch = await git.getCurrentBranch();
  const out = await suggestCommitMessage({ repoId: repo.id, repoName: repo.name, branch, diff, scope: `commit:${range}` });
  res.json(out);
}));

router.get('/repos/:id/recap', asyncH(async (req, res) => {
  const git = await loadGit(req, res);
  if (!git) return;
  const repo = await getRepo(req.params.id);
  if (!repo) {
    res.status(404).json({ error: 'repo not found' });
    return;
  }
  const commits = (await git.recentCommits(20)).map((c) => ({
    hash: c.hash,
    message: c.message,
    date: c.date,
  }));
  const branch = await git.getCurrentBranch();
  const out = await chatJson<{ recap: string; nextSteps: string[]; openThreads: string[] }>(
    buildRecapMessages({ repoName: repo.name, branch, recentCommits: commits }),
  );
  res.json(out);
}));

router.post('/repos/:id/rescan', asyncH(async (req, res) => {
  if (!watcher.getGit(req.params.id)) {
    res.status(404).json({ error: 'repo not currently watched' });
    return;
  }
  await watcher.pollNow(req.params.id);
  res.json({ ok: true });
}));

// generic error handler
router.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  log.error('unhandled route error', { err: err.message });
  res.status(500).json({ error: err.message });
});
