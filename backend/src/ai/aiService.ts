/**
 * AI service. Orchestrates prompt building, LLM calls, post-processing,
 * risk detection, and caching. Exposes the three primary operations:
 * summarize(diff), generatePR(diff), suggestCommitMessage(diff).
 */
import { chatJson } from './llmClient.js';
import { buildCommitMessageMessages, buildPRMessages, buildSummaryMessages } from '../prompts/index.js';
import { detectRisks, summarizeRisks } from '../git/riskDetector.js';
import { latestCachedSummaryByScope, saveSummary } from '../db/repoStore.js';
import type { AISummary, CommitMessage, DiffResult, FileChange, Locale, PRDescription, RiskReport } from '@git-sense/shared';
import { createLogger } from '../config/logger.js';

const log = createLogger('ai');

interface DiffContextInput {
  repoId: string;
  repoName: string;
  branch: string;
  range: string;
  files: string[];
  diff: string;
}

function toContext(d: DiffResult, repoName: string, branch: string, rangeLabel: string): DiffContextInput {
  return {
    repoId: d.repoId,
    repoName,
    branch,
    range: rangeLabel,
    files: d.files.map((f) => f.file),
    diff: d.diff,
  };
}

const filesFromChange = (files: FileChange[]) => files.map((f) => f.file);

/* -------------------------------------------------------------------------- */
/* Diff summary                                                               */
/* -------------------------------------------------------------------------- */

export interface SummarizeInput {
  repoId: string;
  repoName: string;
  branch: string;
  diff: DiffResult;
  scope: string; // used as cache key, e.g. commit hash / "staged" / range
  forceRefresh?: boolean;
  locale?: Locale;
}

export async function summarizeDiff(input: SummarizeInput, risks?: RiskReport): Promise<AISummary> {
  const locale = input.locale ?? 'en';
  const cacheScope = localizedScope(locale, input.scope);
  if (!input.forceRefresh) {
    const cached = await latestCachedSummaryByScope(input.repoId, 'summary', cacheScope)
      ?? (locale === 'en' ? await latestCachedSummaryByScope(input.repoId, 'summary', input.scope) : null);
    if (cached) return cached as AISummary;
  }

  const ctx = toContext(input.diff, input.repoName, input.branch, input.scope);
  const messages = buildSummaryMessages(ctx, locale);

  const raw = await chatJson<{
    summary: string;
    purpose: string;
    businessImpact: string;
    potentialBugs: string[];
    suggestedTests: string[];
    suggestedReviewer: string;
    estimatedComplexity: AISummary['estimatedComplexity'];
    filesChanged: string[];
  }>(messages);

  const detectedRisks = risks ?? detectRisks(input.diff.files, locale);
  const validComplexity = ['trivial', 'low', 'medium', 'high', 'critical'].includes(raw.estimatedComplexity)
    ? raw.estimatedComplexity
    : 'medium';

  const summary: AISummary = {
    summary: raw.summary ?? '',
    purpose: raw.purpose ?? '',
    businessImpact: raw.businessImpact ?? 'none',
    potentialBugs: raw.potentialBugs ?? [],
    suggestedTests: raw.suggestedTests ?? [],
    suggestedReviewer: raw.suggestedReviewer ?? (locale === 'vi' ? 'Bất kỳ kỹ sư nào' : 'Any engineer'),
    estimatedComplexity: validComplexity,
    filesChanged: Array.isArray(raw.filesChanged) && raw.filesChanged.length ? raw.filesChanged : input.diff.files.map((f) => f.file),
    risks: detectedRisks,
    rawMarkdown: renderSummaryMarkdown(raw, detectedRisks, input.diff.files, locale),
  };

  await saveSummary(input.repoId, 'summary', cacheScope, summary).catch((e) =>
    log.warn('failed to cache summary', { err: e.message }),
  );

  return summary;
}

/* -------------------------------------------------------------------------- */
/* PR description                                                             */
/* -------------------------------------------------------------------------- */

export async function generatePR(input: SummarizeInput & { commits?: string[] }): Promise<PRDescription> {
  const locale = input.locale ?? 'en';
  const cacheScope = localizedScope(locale, input.scope);
  if (!input.forceRefresh) {
    const cached = await latestCachedSummaryByScope(input.repoId, 'pr', cacheScope)
      ?? (locale === 'en' ? await latestCachedSummaryByScope(input.repoId, 'pr', input.scope) : null);
    if (cached) return cached as PRDescription;
  }

  const ctx = toContext(input.diff, input.repoName, input.branch, input.scope);
  const messages = buildPRMessages(ctx, { commits: input.commits }, locale);
  const raw = await chatJson<{ markdown: string }>(messages);

  const result: PRDescription = { markdown: raw.markdown ?? '' };
  await saveSummary(input.repoId, 'pr', cacheScope, result).catch((e) =>
    log.warn('failed to cache pr', { err: e.message }),
  );
  return result;
}

/* -------------------------------------------------------------------------- */
/* Commit message                                                             */
/* -------------------------------------------------------------------------- */

export async function suggestCommitMessage(input: SummarizeInput): Promise<CommitMessage> {
  const ctx = toContext(input.diff, input.repoName, input.branch, input.scope);
  const messages = buildCommitMessageMessages(ctx);
  const raw = await chatJson<{ message: string }>(messages);
  return { message: raw.message ?? '' };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function renderSummaryMarkdown(
  raw: {
    summary: string;
    purpose: string;
    businessImpact: string;
    potentialBugs: string[];
    suggestedTests: string[];
    suggestedReviewer: string;
    estimatedComplexity: string;
  },
  risks: RiskReport,
  files: FileChange[],
  locale: Locale,
): string {
  const labels = MARKDOWN_LABELS[locale];
  const bugs = raw.potentialBugs?.length ? raw.potentialBugs.map((b) => `- ${b}`).join('\n') : `- ${labels.noneIdentified}`;
  const tests = raw.suggestedTests?.length ? raw.suggestedTests.map((t) => `- ${t}`).join('\n') : `- ${labels.noneSuggested}`;
  const riskLines = risks.length
    ? risks.map((r) => `- **${labels.riskLevels[r.level]}** — \`${r.file}\`: ${r.reason}`).join('\n')
    : `- ${labels.noRisks}`;
  const filesList = files.map((f) => `- ${f.file} (${labels.fileStatuses[f.status]})`).join('\n');
  const businessImpact = raw.businessImpact === 'none' ? labels.none : raw.businessImpact;
  const complexity = raw.estimatedComplexity as keyof typeof labels.complexity;
  return `## ${labels.summary}
${raw.summary}

## ${labels.purpose}
${raw.purpose}

## ${labels.businessImpact}
${businessImpact}

## ${labels.filesChanged}
${filesList}

## ${labels.potentialBugs}
${bugs}

## ${labels.suggestedTests}
${tests}

## ${labels.risks}
${riskLines}

## ${labels.suggestedReviewer}
${raw.suggestedReviewer}

## ${labels.estimatedComplexity}
**${labels.complexity[complexity] ?? labels.complexity.medium}**`;
}

function localizedScope(locale: Locale, scope: string): string {
  return `locale:${locale}:${scope}`;
}

const MARKDOWN_LABELS = {
  en: {
    summary: 'Summary', purpose: 'Purpose', businessImpact: 'Business impact', filesChanged: 'Files changed',
    potentialBugs: 'Potential bugs', suggestedTests: 'Suggested tests', risks: 'Risks',
    suggestedReviewer: 'Suggested reviewer', estimatedComplexity: 'Estimated complexity',
    none: 'None', noneIdentified: 'None identified', noneSuggested: 'None suggested', noRisks: 'No flagged risks',
    riskLevels: { critical: 'CRITICAL', warning: 'WARNING', info: 'INFO' },
    fileStatuses: { modified: 'modified', added: 'added', deleted: 'deleted', renamed: 'renamed', untracked: 'untracked', conflicted: 'conflicted' },
    complexity: { trivial: 'TRIVIAL', low: 'LOW', medium: 'MEDIUM', high: 'HIGH', critical: 'CRITICAL' },
  },
  vi: {
    summary: 'Tóm tắt', purpose: 'Mục đích', businessImpact: 'Tác động kinh doanh', filesChanged: 'Tệp đã thay đổi',
    potentialBugs: 'Lỗi tiềm ẩn', suggestedTests: 'Kiểm thử đề xuất', risks: 'Rủi ro',
    suggestedReviewer: 'Người review đề xuất', estimatedComplexity: 'Độ phức tạp ước tính',
    none: 'Không có', noneIdentified: 'Không phát hiện', noneSuggested: 'Không có đề xuất', noRisks: 'Không có rủi ro được cảnh báo',
    riskLevels: { critical: 'NGHIÊM TRỌNG', warning: 'CẢNH BÁO', info: 'THÔNG TIN' },
    fileStatuses: { modified: 'đã sửa', added: 'đã thêm', deleted: 'đã xóa', renamed: 'đã đổi tên', untracked: 'chưa theo dõi', conflicted: 'xung đột' },
    complexity: { trivial: 'KHÔNG ĐÁNG KỂ', low: 'THẤP', medium: 'TRUNG BÌNH', high: 'CAO', critical: 'NGHIÊM TRỌNG' },
  },
} as const;

export function getRiskSummary(files: FileChange[], locale: Locale = 'en') {
  return summarizeRisks(detectRisks(files, locale));
}
