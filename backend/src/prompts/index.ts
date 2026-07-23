/**
 * Prompt templates for git-sense. Each builder returns ChatMessage[]
 * ready to pass to the LLM client. Prompts are intentionally specific
 * about the EXACT JSON shape expected, which measurably improves
 * structured-output reliability from local models.
 */
import type { ChatMessage } from '../ai/llmClient.js';
import type { Locale } from '@git-sense/shared';
import { env } from '../config/env.js';

interface DiffContext {
  repoName: string;
  branch: string;
  range: string; // human description, e.g. "commit a1b2c3"
  files: string[];
  diff: string;
}

const truncate = (s: string, max: number) =>
  s.length > max ? s.slice(0, max) + `\n\n...(diff truncated at ${max} chars)` : s;

/* -------------------------------------------------------------------------- */
/* Diff summary                                                               */
/* -------------------------------------------------------------------------- */

export function buildSummaryMessages(ctx: DiffContext, locale: Locale = 'en'): ChatMessage[] {
  const diff = truncate(ctx.diff, env.maxDiffChars);
  const languageInstruction = locale === 'vi'
    ? 'Write every human-readable value in Vietnamese. Keep JSON property names, estimatedComplexity enum values, and the exact businessImpact sentinel "none" in English.'
    : 'Write every human-readable value in English. Keep JSON property names and enum values exactly as specified.';
  const system = `You are git-sense, an expert senior software engineer who reviews changes to Git repositories and explains them clearly for an engineering audience.
You analyze diffs and explain WHY changes matter, not just what changed.
You are concise, specific, and never invent details that are not supported by the diff.

${languageInstruction}

You MUST respond with a single valid JSON object and nothing else, matching EXACTLY this TypeScript type:

type Response = {
  summary: string;            // one or two sentence plain-language summary of the whole change
  purpose: string;            // the intent / goal of the change
  businessImpact: string;     // user-facing or business consequence; "none" if internal
  potentialBugs: string[];    // concrete risks introduced by this change (may be [])
  suggestedTests: string[];   // test cases that would verify this change (may be [])
  suggestedReviewer: string; // which role/expertise should review, e.g. "Backend engineer", "DBA", "Frontend engineer"
  estimatedComplexity: "trivial" | "low" | "medium" | "high" | "critical";
  filesChanged: string[];     // the files touched by this change
};

Do not wrap the JSON in markdown fences. Output JSON only.`;

  const user = `Repository: ${ctx.repoName}
Branch: ${ctx.branch}
Change: ${ctx.range}

Files changed (${ctx.files.length}):
${ctx.files.map((f) => ' - ' + f).join('\n')}

Unified diff:
\`\`\`diff
${diff}
\`\`\``;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/* -------------------------------------------------------------------------- */
/* PR description                                                             */
/* -------------------------------------------------------------------------- */

export function buildPRMessages(ctx: DiffContext, extraContext: { commits?: string[] } = {}, locale: Locale = 'en'): ChatMessage[] {
  const diff = truncate(ctx.diff, env.maxDiffChars);
  const sections = locale === 'vi'
    ? `## Tóm tắt
Tổng quan trong 2-3 câu.

## Lý do
Động lực / vấn đề cần giải quyết.

## Thay đổi
Danh sách gạch đầu dòng (- ) về các thay đổi quan trọng, được nhóm hợp lý.

## Kiểm thử
Danh sách gạch đầu dòng về cách kiểm thử hoặc những gì đã kiểm thử (kiểm thử hiện có, bước thủ công, trường hợp biên).`
    : `## Summary
A 2-3 sentence overview.

## Why
The motivation / problem being solved.

## Changes
A bullet list (- ) of the meaningful changes, grouped logically.

## Testing
A bullet list of how to test or what was tested (existing tests, manual steps, edge cases).`;
  const languageInstruction = locale === 'vi'
    ? 'Write all prose and Markdown headings in Vietnamese.'
    : 'Write all prose and Markdown headings in English.';
  const system = `You are git-sense, a senior engineer who writes clear, structured GitHub Pull Request descriptions in Markdown.
You write professional, scannable PR descriptions. You never invent details not supported by the diff.

${languageInstruction}

Respond with a single JSON object matching this type:

type Response = { markdown: string };

The markdown field MUST contain exactly these sections, each a level-2 heading (\`## \`), in order:

${sections}

Do not wrap the JSON in markdown fences. Output JSON only.`;

  const commitBlock = (extraContext.commits?.length ?? 0)
    ? `\nCommits in this PR:\n${extraContext.commits!.map((c) => ' - ' + c).join('\n')}`
    : '';

  const user = `Repository: ${ctx.repoName}
Branch: ${ctx.branch}
Change: ${ctx.range}${commitBlock}

Files changed (${ctx.files.length}):
${ctx.files.map((f) => ' - ' + f).join('\n')}

Unified diff:
\`\`\`diff
${diff}
\`\`\``;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/* -------------------------------------------------------------------------- */
/* Commit message                                                             */
/* -------------------------------------------------------------------------- */

export function buildCommitMessageMessages(ctx: DiffContext): ChatMessage[] {
  const diff = truncate(ctx.diff, env.maxDiffChars);
  const system = `You are git-sense, an engineer who writes excellent conventional Git commit messages.
- Use the imperative mood ("Add", not "Added")
- First line <= 72 characters, no period
- Optionally add a blank line then a short body explaining the why
- Never invent file names or facts not present in the diff

Respond with a single JSON object matching:

type Response = { message: string };

Do not wrap the JSON in markdown fences. Output JSON only.`;

  const user = `Repository: ${ctx.repoName}
Branch: ${ctx.branch}
Change: ${ctx.range}

Files changed (${ctx.files.length}):
${ctx.files.map((f) => ' - ' + f).join('\n')}

Staged / unstaged diff:
\`\`\`diff
${diff}
\`\`\``;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/* -------------------------------------------------------------------------- */
/* "Continue where I left off" weekly-style session summary (stretch)        */
/* -------------------------------------------------------------------------- */

export function buildRecapMessages(ctx: {
  repoName: string;
  branch: string;
  recentCommits: { hash: string; message: string; date: string }[];
}): ChatMessage[] {
  const system = `You are git-sense. Summarize recent repository activity so an engineer can pick up where they left off.
Respond with a single JSON object:

type Response = {
  recap: string;          // a short paragraph summarizing what's been happening
  nextSteps: string[];    // 1-4 likely next things to do based on the activity
  openThreads: string[];  // incomplete or in-progress work inferred from recent commits (may be [])
};

Do not wrap the JSON in markdown fences. Output JSON only.`;

  const user = `Repository: ${ctx.repoName}
Branch: ${ctx.branch}

Recent commits (most recent first):
${ctx.recentCommits.map((c) => ` - ${c.hash.slice(0, 7)} (${c.date}) ${c.message.split('\n')[0]}`).join('\n')}`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}
