/**
 * Shared types and Zod schemas used by both the backend and frontend of git-sense.
 * Imported directly as TypeScript source (no build step) via npm workspaces.
 */
import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Localization                                                               */
/* -------------------------------------------------------------------------- */

export const LocaleSchema = z.enum(['en', 'vi']);
export type Locale = z.infer<typeof LocaleSchema>;

/* -------------------------------------------------------------------------- */
/* Repositories                                                               */
/* -------------------------------------------------------------------------- */

export const RepoConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  // disabled repos are tracked in config but skipped by the watcher
  enabled: z.boolean().default(true),
  // optional default branch override; falls back to the repo's configured default
  defaultBranch: z.string().optional(),
  addedAt: z.string(),
});
export type RepoConfig = z.infer<typeof RepoConfigSchema>;

/* -------------------------------------------------------------------------- */
/* Git primitives                                                             */
/* -------------------------------------------------------------------------- */

export const CommitSchema = z.object({
  hash: z.string(),
  abbrevHash: z.string(),
  author: z.string(),
  email: z.string(),
  date: z.string(), // ISO string
  message: z.string(),
  files: z.array(z.string()),
  insertions: z.number(),
  deletions: z.number(),
});
export type Commit = z.infer<typeof CommitSchema>;

export const BranchSchema = z.object({
  name: z.string(),
  current: z.boolean(),
  remote: z.boolean(),
});
export type Branch = z.infer<typeof BranchSchema>;

export const FileChangeSchema = z.object({
  file: z.string(),
  status: z.enum(['modified', 'added', 'deleted', 'renamed', 'untracked', 'conflicted']),
  insertions: z.number(),
  deletions: z.number(),
});
export type FileChange = z.infer<typeof FileChangeSchema>;

export const StatusSchema = z.object({
  currentBranch: z.string(),
  branches: z.array(BranchSchema),
  staged: z.array(FileChangeSchema),
  unstaged: z.array(FileChangeSchema),
  untracked: z.array(z.string()),
  ahead: z.number(),
  aheadOfParent: z.number(),
  behind: z.number(),
});
export type Status = z.infer<typeof StatusSchema>;

export const DiffResultSchema = z.object({
  repoId: z.string(),
  range: z.string(), // e.g. "HEAD~1..HEAD" or "staged" or "unstaged"
  files: z.array(FileChangeSchema),
  diff: z.string(), // raw unified diff text
  truncated: z.boolean(),
});
export type DiffResult = z.infer<typeof DiffResultSchema>;

/* -------------------------------------------------------------------------- */
/* Risk detection                                                             */
/* -------------------------------------------------------------------------- */

export const RiskSchema = z.object({
  level: z.enum(['info', 'warning', 'critical']),
  category: z.string(), // e.g. "migration", "dependency", "infra", "test", "config"
  file: z.string(),
  reason: z.string(),
});
export type Risk = z.infer<typeof RiskSchema>;

export const RiskReportSchema = z.array(RiskSchema);
export type RiskReport = z.infer<typeof RiskReportSchema>;

/* -------------------------------------------------------------------------- */
/* AI outputs                                                                 */
/* -------------------------------------------------------------------------- */

export const AISummarySchema = z.object({
  summary: z.string(),
  purpose: z.string(),
  businessImpact: z.string(),
  potentialBugs: z.array(z.string()),
  suggestedTests: z.array(z.string()),
  suggestedReviewer: z.string(),
  estimatedComplexity: z.enum(['trivial', 'low', 'medium', 'high', 'critical']),
  filesChanged: z.array(z.string()),
  risks: z.array(RiskSchema),
  rawMarkdown: z.string(),
});
export type AISummary = z.infer<typeof AISummarySchema>;

export const PRDescriptionSchema = z.object({
  markdown: z.string(),
});
export type PRDescription = z.infer<typeof PRDescriptionSchema>;

export const CommitMessageSchema = z.object({
  message: z.string(),
});
export type CommitMessage = z.infer<typeof CommitMessageSchema>;

/* -------------------------------------------------------------------------- */
/* Settings / LLM config                                                      */
/* -------------------------------------------------------------------------- */

export const LLMConfigSchema = z.object({
  baseUrl: z.string().url(),
  apiKey: z.string().default(''),
  model: z.string(),
  temperature: z.number().default(0.3),
  timeoutMs: z.number().default(120000),
});
export type LLMConfig = z.infer<typeof LLMConfigSchema>;
