/**
 * Risk detector — simple, deterministic heuristics over the set of changed
 * files in a diff or status. No LLM involved; this catches the high-signal
 * signals (migrations, dependency files, infra-as-code) that an engineer
 * always wants to see flagged before a merge.
 */
import type { FileChange, Locale, Risk, RiskReport } from '@git-sense/shared';

interface Rule {
  category: Risk['category'];
  level: Risk['level'];
  reason: Record<Locale, string>;
  /** returns true if this file matches the rule */
  match: (file: string) => boolean;
}

const BASENAME_RULES: Array<{ patterns: RegExp } & Omit<Rule, 'match'>> = [
  {
    patterns: /(^|\/)schema\.rb$|migration.*\.(rb|sql|ts|js)$|flyway|liquibase|alembic/i,
    category: 'migration',
    level: 'warning',
    reason: {
      en: 'Database migration detected — review for backward compatibility and data loss.',
      vi: 'Phát hiện migration cơ sở dữ liệu — hãy kiểm tra tính tương thích ngược và nguy cơ mất dữ liệu.',
    },
  },
  {
    patterns: /\bpackage\.json$|requirements.*\.txt$|Gemfile(\.lock)?$|go\.mod$|go\.sum$|Cargo\.toml$|pom\.xml$|build\.gradle$|pnpm-lock\.yaml$|yarn\.lock$|package-lock\.json$/i,
    category: 'dependency',
    level: 'warning',
    reason: {
      en: 'Dependency file changed — check for version bumps, new transitive deps, and lockfile drift.',
      vi: 'Tệp dependency đã thay đổi — hãy kiểm tra phiên bản, dependency bắc cầu mới và độ lệch của lockfile.',
    },
  },
  {
    patterns: /Dockerfile$|docker-?compose.*\.(ya?ml|json)$|\.dockerfile$/i,
    category: 'infra',
    level: 'warning',
    reason: {
      en: 'Docker/container config changed — validate build is still reproducible.',
      vi: 'Cấu hình Docker/container đã thay đổi — hãy xác nhận bản dựng vẫn có thể tái tạo.',
    },
  },
  {
    patterns: /terraform\/.*\.(tf|hcl)$|\.tfvars$|main\.(tf|hcl)$/i,
    category: 'infra',
    level: 'critical',
    reason: {
      en: 'Terraform change detected — plan review required before apply.',
      vi: 'Phát hiện thay đổi Terraform — cần xem xét plan trước khi apply.',
    },
  },
  {
    patterns: /kubernetes\/.*\.(ya?ml|json)$|.*\.(kube)\.ya?ml$|^k8s\//i,
    category: 'infra',
    level: 'warning',
    reason: {
      en: 'Kubernetes manifest changed.',
      vi: 'Manifest Kubernetes đã thay đổi.',
    },
  },
  {
    patterns: /sidekiq|\/(jobs|workers)\/.*\.(rb|ts|js|py)$|celery|worker/i,
    category: 'worker',
    level: 'warning',
    reason: {
      en: 'Background job/worker changed — verify idempotency, retries, and queue placement.',
      vi: 'Background job/worker đã thay đổi — hãy kiểm tra tính idempotent, cơ chế thử lại và vị trí hàng đợi.',
    },
  },
  {
    patterns: /\/(aws|gcp|azure)\//i,
    category: 'infra',
    level: 'warning',
    reason: {
      en: 'Cloud config changed — review cost, IAM, and blast radius.',
      vi: 'Cấu hình cloud đã thay đổi — hãy xem xét chi phí, IAM và phạm vi ảnh hưởng.',
    },
  },
  {
    patterns: /\.(env|env\.local|env\.production)$/i,
    category: 'config',
    level: 'critical',
    reason: {
      en: 'Environment file changed — confirm no secrets are committed.',
      vi: 'Tệp môi trường đã thay đổi — hãy xác nhận không có secret nào được commit.',
    },
  },
  {
    patterns: /\.pem$|\.key$|id_rsa|credentials|secrets/i,
    category: 'config',
    level: 'critical',
    reason: {
      en: 'Possible secret/key file changed — STOP and review before merge.',
      vi: 'Có thể tệp secret/key đã thay đổi — DỪNG LẠI và kiểm tra trước khi merge.',
    },
  },
];

// files that look like tests should reduce alarm, but if a *test* file is deleted it's worth noting
const TEST_PATTERN = /(^|\/)(test|tests|__tests__|spec|specs)\//i;

export function detectRisks(files: FileChange[], locale: Locale = 'en'): RiskReport {
  const risks: Risk[] = [];
  const seen = new Set<string>();

  for (const change of files) {
    const file = change.file;

    // deletions of tests are a regression risk
    if (change.status === 'deleted' && TEST_PATTERN.test(file)) {
      const key = `deleted-test:${file}`;
      if (!seen.has(key)) {
        seen.add(key);
        risks.push({
          level: 'warning',
          category: 'test',
          file,
          reason: locale === 'vi'
            ? 'Tệp kiểm thử đã bị xóa — hãy xác nhận độ bao phủ kiểm thử không bị giảm.'
            : 'Test file deleted — verify coverage is not being dropped.',
        });
      }
    }

    // large file churn is an attention signal
    if (change.status === 'added' && /\.(png|jpg|jpeg|gif|mp4|zip|jar|wasm)$/i.test(file)) {
      risks.push({
        level: 'info',
        category: 'config',
        file,
        reason: locale === 'vi'
          ? 'Đã thêm tài nguyên nhị phân — hãy xác nhận tệp này thuộc repository (không phải LFS hoặc lưu trữ ngoài).'
          : 'Binary asset added — confirm it belongs in the repo (not LFS or external storage).',
      });
    }

    for (const rule of BASENAME_RULES) {
      if (rule.patterns.test(file)) {
        const key = `${rule.category}:${file}`;
        if (seen.has(key)) continue;
        seen.add(key);
        risks.push({
          level: rule.level,
          category: rule.category,
          file,
          reason: rule.reason[locale],
        });
      }
    }
  }

  // sort: critical first, then warning, then info; stable within level
  const order: Record<Risk['level'], number> = { critical: 0, warning: 1, info: 2 };
  return risks.sort((a, b) => order[a.level] - order[b.level]);
}

export function summarizeRisks(report: RiskReport) {
  return {
    total: report.length,
    critical: report.filter((r) => r.level === 'critical').length,
    warning: report.filter((r) => r.level === 'warning').length,
    info: report.filter((r) => r.level === 'info').length,
  };
}
