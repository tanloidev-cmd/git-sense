/**
 * Repository store. Persists RepoConfig rows and provides CRUD used by the
 * API layer. Generated IDs use cuid (via Prisma default).
 */
import { prisma } from './prisma.js';
import type { RepoConfig } from '@git-sense/shared';
import { createLogger } from '../config/logger.js';

const log = createLogger('store:repos');

export async function listRepos(): Promise<RepoConfig[]> {
  const rows = await prisma.repo.findMany({ orderBy: { addedAt: 'asc' } });
  return rows.map(row);
}

export async function getRepo(id: string): Promise<RepoConfig | null> {
  const r = await prisma.repo.findUnique({ where: { id } });
  return r ? row(r) : null;
}

export async function addRepo(input: { name: string; path: string; defaultBranch?: string; enabled?: boolean }): Promise<RepoConfig> {
  const created = await prisma.repo.create({
    data: {
      name: input.name,
      path: input.path,
      defaultBranch: input.defaultBranch ?? null,
      enabled: input.enabled ?? true,
    },
  });
  log.info('repo added', { id: created.id, name: created.name });
  return row(created);
}

export async function updateRepo(id: string, patch: Partial<Pick<RepoConfig, 'name' | 'path' | 'enabled' | 'defaultBranch'>>): Promise<RepoConfig | null> {
  try {
    const updated = await prisma.repo.update({
      where: { id },
      data: {
        ...(patch.name ? { name: patch.name } : {}),
        ...(patch.path ? { path: patch.path } : {}),
        ...(patch.defaultBranch ? { defaultBranch: patch.defaultBranch } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      },
    });
    return row(updated);
  } catch {
    return null;
  }
}

export async function removeRepo(id: string): Promise<boolean> {
  try {
    await prisma.repo.delete({ where: { id } });
    return true;
  } catch {
    return false;
  }
}

export async function setLastCommit(id: string, hash: string): Promise<void> {
  await prisma.repo.update({ where: { id }, data: { lastCommitHash: hash } });
}

/** Most recent commit hash the watcher has processed for this repo, or null. */
export async function getLastCommitHash(id: string): Promise<string | null> {
  const r = await prisma.repo.findUnique({
    where: { id },
    select: { lastCommitHash: true },
  });
  return r?.lastCommitHash ?? null;
}

/* -------------------------------------------------------------------------- */
/* Commit history cache                                                       */
/* -------------------------------------------------------------------------- */

export async function upsertCommit(repoId: string, c: { hash: string; author: string; email: string; date: Date; message: string; files: string[]; insertions: number; deletions: number }): Promise<void> {
  await prisma.commitRecord.upsert({
    where: { repoId_hash: { repoId, hash: c.hash } },
    create: { repoId, ...c, files: JSON.stringify(c.files) },
    update: { /* nothing — commits are immutable */ },
  });
}

export async function recentCachedCommits(repoId?: string, limit = 30) {
  const where = repoId ? { repoId } : {};
  const rows = await prisma.commitRecord.findMany({
    where,
    orderBy: { date: 'desc' },
    take: limit,
    include: { repo: { select: { name: true } } },
  });
  return rows.map((r) => ({
    repoId: r.repoId,
    repoName: r.repo.name,
    hash: r.hash,
    abbrevHash: r.hash.slice(0, 7),
    author: r.author,
    email: r.email,
    date: r.date.toISOString(),
    message: r.message,
    files: JSON.parse(r.files) as string[],
    insertions: r.insertions,
    deletions: r.deletions,
  }));
}

/* -------------------------------------------------------------------------- */
/* Summary cache                                                              */
/* -------------------------------------------------------------------------- */

export async function saveSummary(repoId: string, kind: string, scope: string, content: unknown) {
  await prisma.summary.create({
    data: { repoId, kind, scope, content: JSON.stringify(content) },
  });
}

export async function latestCachedSummaryByScope(repoId: string, kind: string, scope: string): Promise<unknown | null> {
  const row = await prisma.summary.findFirst({
    where: { repoId, kind, scope },
    orderBy: { createdAt: 'desc' },
  });
  if (!row) return null;
  try {
    return JSON.parse(row.content);
  } catch {
    return null;
  }
}

function row(r: {
  id: string; name: string; path: string; enabled: boolean; defaultBranch: string | null; addedAt: Date;
}): RepoConfig {
  return {
    id: r.id,
    name: r.name,
    path: r.path,
    enabled: r.enabled,
    defaultBranch: r.defaultBranch ?? undefined,
    addedAt: r.addedAt.toISOString(),
  };
}
