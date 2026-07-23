/**
 * Repository watcher.
 *
 * Rather than relying on filesystem event hooks (which are noisy across
 * platforms and miss commits made on remote machines), we poll each
 * repo's HEAD on a configurable interval. When the HEAD hash changes we:
 *   - fetch the new commits since the last-seen hash
 *   - upsert them into the commit cache
 *   - persist the new HEAD hash
 *
 * chokidar is still used to watch the repo HEAD ref file so the poll
 * frequency can be tightened reactively (a commit triggers an immediate
 * check), but it is *not* the source of truth — polling is. This avoids
 * missing changes when editors rewrite files without bumps.
 */
import chokidar, { type FSWatcher } from 'chokidar';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GitOps } from '../git/gitOps.js';
import { env } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import type { RepoConfig } from '@git-sense/shared';
import { getLastCommitHash, getRepo, setLastCommit, upsertCommit } from '../db/repoStore.js';

const log = createLogger('watcher');

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class WatchManager {
  private gitByRepo = new Map<string, GitOps>();
  private timers = new Map<string, NodeJS.Timeout>();
  private watchers = new Map<string, FSWatcher>();

  async start(repoStoreList: () => Promise<RepoConfig[]>): Promise<void> {
    log.info(`watcher starting (poll every ${env.watcher.pollMs}ms)`);
    await this.sync(repoStoreList);
  }

  /** Reconcile watched repos with the DB list. Safe to call repeatedly. */
  async sync(repoStoreList: () => Promise<RepoConfig[]>): Promise<void> {
    const repos = (await repoStoreList()).filter((r) => r.enabled);
    const active = new Set(repos.map((r) => r.id));

    // stop removed repos
    for (const id of [...this.timers.keys()]) {
      if (!active.has(id)) this.stop(id);
    }

    // start/refresh active repos
    for (const r of repos) {
      if (!this.gitByRepo.has(r.id)) {
        this.startRepo(r);
        await this.poll(r.id, true);
      }
    }
  }

  getGit(repoId: string): GitOps | undefined {
    return this.gitByRepo.get(repoId);
  }

  /** Force an immediate poll for one repo (used by the API "refresh"). */
  async pollNow(repoId: string): Promise<void> {
    return this.poll(repoId, false);
  }

  private startRepo(r: RepoConfig): void {
    const git = new GitOps(r.id, r.path);
    this.gitByRepo.set(r.id, git);

    const timer = setInterval(() => {
      void this.poll(r.id, false).catch((e) =>
        log.warn(`poll error for ${r.name}`, { err: e.message }),
      );
    }, env.watcher.pollMs);
    timer.unref?.();
    this.timers.set(r.id, timer);

    // watch the .git directory for fast feedback; HEAD and packed-refs move on commit
    const gitDir = path.join(r.path, '.git');
    try {
      const watcher = chokidar.watch(['HEAD', 'packed-refs', 'refs'], {
        cwd: gitDir,
        ignoreInitial: true,
        persistent: true,
        depth: 2,
      });
      watcher.on('all', () => {
        void this.poll(r.id, false).catch(() => undefined);
      });
      this.watchers.set(r.id, watcher);
    } catch (e) {
      log.warn(`could not watch ${r.name}`, { err: (e as Error).message });
    }

    log.info(`watching '${r.name}' at ${r.path}`);
  }

  private stop(id: string): void {
    clearInterval(this.timers.get(id)!);
    this.timers.delete(id);
    void this.watchers.get(id)?.close();
    this.watchers.delete(id);
    this.gitByRepo.delete(id);
    log.info(`stopped watching repo ${id}`);
  }

  private async poll(repoId: string, _initial: boolean): Promise<void> {
    const git = this.gitByRepo.get(repoId);
    const repo = await getRepo(repoId);
    if (!git || !repo) return;

    if (!(await git.isRepo())) {
      return; // path stopped being a repo; watcher will be reconciled on next sync
    }
    const head = await git.currentHeadHash().catch(() => null);
    const last = await getLastCommitHash(repoId);
    if (!head) return;

    if (head === last) return; // up to date

    const newCommits = await git.commitsSince(last, 50);
    if (newCommits.length === 0) {
      // heads are *different* but log returned nothing (e.g. force-push).
      await setLastCommit(repoId, head);
      return;
    }

    for (const c of newCommits) {
      await upsertCommit(repoId, {
        hash: c.hash,
        author: c.author,
        email: c.email,
        date: new Date(c.date),
        message: c.message,
        files: c.files,
        insertions: c.insertions,
        deletions: c.deletions,
      });
    }
    await setLastCommit(repoId, head);
    log.info(`[${repo.name}] ${newCommits.length} new commit(s)`, {
      head: head.slice(0, 7),
      latest: newCommits[0].message.split('\n')[0].slice(0, 60),
    });
  }

  async stopAll(): Promise<void> {
    for (const id of [...this.timers.keys()]) this.stop(id);
  }
}

export const watcher = new WatchManager();
