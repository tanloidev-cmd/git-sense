/**
 * Git operations layer. Wraps simple-git and normalizes output into the
 * shared domain models (Commit, Branch, FileChange, Status, DiffResult).
 *
 * Each function is a pure, side-effect-free read over a single repository path.
 */
import simpleGit, { type SimpleGit } from 'simple-git';
import path from 'node:path';
import type {
  Branch,
  Commit,
  DiffResult,
  FileChange,
  Status,
} from '@git-sense/shared';
import { env } from '../config/env.js';
import { createLogger } from '../config/logger.js';

const log = createLogger('git');

function statusToChangeStatus(raw: string): FileChange['status'] {
  switch (raw) {
    case 'M': return 'modified';
    case 'A': return 'added';
    case 'D': return 'deleted';
    case 'R': return 'renamed';
    case 'C': return 'conflicted';
    case '?': return 'untracked';
    default: return 'modified';
  }
}

export class GitOps {
  readonly repoPath: string;
  private git: SimpleGit;
  private readonly repoId: string;

  constructor(repoId: string, repoPath: string) {
    this.repoId = repoId;
    this.repoPath = path.resolve(repoPath);
    this.git = simpleGit(this.repoPath);
  }

  /** Verify the path is actually a git repository. */
  async isRepo(): Promise<boolean> {
    try {
      const r = await this.git.checkIsRepo();
      return Boolean(r);
    } catch {
      return false;
    }
  }

  async getCurrentBranch(): Promise<string> {
    const b = await this.git.revparse(['--abbrev-ref', 'HEAD']);
    return b.trim();
  }

  async defaultBranch(): Promise<string> {
    try {
      const raw = await this.git.raw(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
      const ref = raw.trim();
      if (ref.startsWith('origin/')) return ref.slice('origin/'.length);
      if (ref) return ref;
    } catch {
      /* fall through */
    }
    // fallback: any main/master branch
    for (const candidate of ['main', 'master']) {
      try {
        const exists = await this.git.raw(['rev-parse', '--verify', candidate]);
        if (exists.trim()) return candidate;
      } catch {
        /* try next */
      }
    }
    return await this.getCurrentBranch();
  }

  async listBranches(): Promise<Branch[]> {
    const summary = await this.git.branchLocal();
    return summary.all.map((name) => ({
      name,
      current: name === summary.current,
      remote: false,
    }));
  }

  /**
   * Recent commit history (most recent first).
   * @param limit max number of commits
   */
  async recentCommits(limit = 50): Promise<Commit[]> {
    const logSummary = await this.git.log({ maxCount: limit });
    const commits: Commit[] = [];
    for (const entry of logSummary.all) {
      const files = await this.filesForCommit(entry.hash);
      const stats = await this.statsForCommit(entry.hash);
      commits.push({
        hash: entry.hash,
        abbrevHash: entry.hash.slice(0, 7),
        author: entry.author_name,
        email: entry.author_email,
        date: entry.date,
        message: entry.message,
        files,
        insertions: stats.insertions,
        deletions: stats.deletions,
      });
    }
    return commits;
  }

  /**
   * New commits since a given hash (exclusive). Returns [] if the hash is
   * the current HEAD or unknown.
   */
  async commitsSince(sinceHash: string | null, limit = 50): Promise<Commit[]> {
    if (!sinceHash) {
      return this.recentCommits(limit);
    }
    try {
      // commits in (sinceHash, HEAD]
      const logSummary = await this.git.log({ from: sinceHash, to: 'HEAD', maxCount: limit });
      // simple-git logs from newest to oldest; from/to already excludes the boundary
      const out: Commit[] = [];
      for (const entry of logSummary.all) {
        const files = await this.filesForCommit(entry.hash);
        const stats = await this.statsForCommit(entry.hash);
        out.push({
          hash: entry.hash,
          abbrevHash: entry.hash.slice(0, 7),
          author: entry.author_name,
          email: entry.author_email,
          date: entry.date,
          message: entry.message,
          files,
          insertions: stats.insertions,
          deletions: stats.deletions,
        });
      }
      return out;
    } catch (e) {
      log.warn(`commitsSince fallback to recent`, { err: (e as Error).message });
      return this.recentCommits(limit);
    }
  }

  async currentHeadHash(): Promise<string> {
    const h = await this.git.revparse(['HEAD']);
    return h.trim();
  }

  /** Full working-tree status: staged, unstaged, untracked, branch. */
  async status(): Promise<Status> {
    const s = await this.git.status();

    // simple-git's StatusResult doesn't carry branches; fetch them separately
    // from the local-branch summary, which is keyed by name with a `current`
    // flag on each entry.
    let branches: Branch[] = [];
    try {
      const summary = await this.git.branchLocal();
      branches = Object.values(summary.branches).map((b) => ({
        name: b.name,
        current: b.current,
        remote: b.name.includes('/'),
      }));
    } catch {
      branches = [];
    }

    const staged: FileChange[] = [];
    const unstaged: FileChange[] = [];
    const untracked: string[] = [];

    // s.files is the canonical list: each entry has { path, index, working_dir }
    // index/working_dir use single-letter codes. " " = unchanged in that area.
    for (const f of s.files ?? []) {
      const file = f.path;
      const indexCode = f.index;
      const workCode = f.working_dir;

      if (workCode === '?' || (indexCode === '?' && workCode === '?')) {
        untracked.push(file);
        continue;
      }
      // staged state (index)
      if (indexCode && indexCode !== ' ') {
        staged.push({
          file,
          status: statusToChangeStatus(indexCode),
          insertions: 0,
          deletions: 0,
        });
      }
      // unstaged (working tree)
      if (workCode && workCode !== ' ' && workCode !== '?') {
        unstaged.push({
          file,
          status: statusToChangeStatus(workCode),
          insertions: 0,
          deletions: 0,
        });
      }
    }

    return {
      currentBranch: s.current ?? '',
      branches,
      staged,
      unstaged,
      untracked,
      ahead: s.ahead ?? 0,
      aheadOfParent: s.ahead ?? 0,
      behind: s.behind ?? 0,
    };
  }

  /** List of files touched by a given commit. */
  async filesForCommit(hash: string): Promise<string[]> {
    const out = await this.git.raw(['show', '--name-only', '--pretty=format:', hash]);
    return out
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  }

  async statsForCommit(hash: string): Promise<{ insertions: number; deletions: number }> {
    try {
      const out = await this.git.raw(['show', '--numstat', '--pretty=format:', hash]);
      let insertions = 0;
      let deletions = 0;
      for (const line of out.split('\n')) {
        const m = line.match(/^(\d+|-)\s+(\d+|-)\s+(.+)$/);
        if (!m) continue;
        insertions += m[1] === '-' ? 0 : Number(m[1]);
        deletions += m[2] === '-' ? 0 : Number(m[2]);
      }
      return { insertions, deletions };
    } catch {
      return { insertions: 0, deletions: 0 };
    }
  }

  /**
   * Diff for a commit (HEAD if hash omitted), staged area, unstaged area,
   * or a rev range. `range` is one of: "staged", "unstaged", a commit hash,
   * a "A..B" range, or "HEAD~N..HEAD".
   */
  async diff(range: string): Promise<DiffResult> {
    const kind = classifyRange(range);
    let rawDiff: string;
    switch (kind) {
      case 'staged':
        rawDiff = await this.git.diff(['--cached']);
        break;
      case 'unstaged':
        rawDiff = await this.git.diff();
        break;
      case 'range':
        //  e.g. "HEAD~1..HEAD", "A..B", "A...B"
        rawDiff = await this.git.diff([range]);
        break;
      case 'rev':
      default:
        //  a single commit hash / "HEAD" / "HEAD~2" -> show that commit
        rawDiff = await this.git.show([range]);
        break;
    }

    const files = await this.diffFiles(range, kind);
    const truncated = rawDiff.length > env.maxDiffChars;
    return {
      repoId: this.repoId,
      range,
      files,
      diff: rawDiff,
      truncated,
    };
  }

  private async diffFiles(range: string, kind: ReturnType<typeof classifyRange>): Promise<FileChange[]> {
    try {
      const out =
        kind === 'staged'
          ? await this.git.diff(['--cached', '--name-status'])
          : kind === 'unstaged'
            ? await this.git.diff(['--name-status'])
            : kind === 'range'
              ? await this.git.diff([range, '--name-status'])
              : await this.git.raw(['show', '--name-status', '--pretty=format:', range]);

      const files: FileChange[] = [];
      for (const line of out.split('\n')) {
        // format: "M\tpath"  or "R100\told\tnew"
        const parts = line.split('\t');
        if (!parts[0]) continue;
        const code = parts[0][0];
        const filePath = parts.length >= 3 ? parts[2] : parts[1];
        if (!filePath) continue;
        files.push({
          file: filePath,
          status: statusToChangeStatus(code),
          insertions: 0,
          deletions: 0,
        });
      }
      return files;
    } catch {
      return [];
    }
  }
}

// (intentionally no trailing helpers)

type RangeKind = 'staged' | 'unstaged' | 'range' | 'rev';

/**
 * Classify a diff range string into one of four shapes that map to distinct
 * git invocations:
 *   - "staged"   -> `git diff --cached`
 *   - "unstaged" -> `git diff`
 *   - range      -> anything containing ".." (e.g. "HEAD~1..HEAD", "A..B", "A...B")
 *   - rev        -> a single commit hash, "HEAD", or "HEAD~N" -> `git show`
 */
function classifyRange(range: string): RangeKind {
  if (range === 'staged') return 'staged';
  if (range === 'unstaged') return 'unstaged';
  if (range.includes('..')) return 'range';
  return 'rev';
}
