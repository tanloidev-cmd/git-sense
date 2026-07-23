/**
 * Centralized environment loading. Reads .env from the project root and exports
 * a typed config object consumed by the rest of the backend.
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// backend/src/config/env.ts -> ../../.. = project root
const projectRoot = path.resolve(__dirname, '../../..');

dotenv.config({ path: path.join(projectRoot, '.env') });
dotenv.config({ path: path.join(projectRoot, '.env.example') }); // fallback defaults only if .env missing

function num(key: string, fallback: number): number {
  const v = process.env[key];
  if (!v) return fallback;
  const n = Number(v);
  return Number.isNaN(n) ? fallback : n;
}

function bool(key: string, fallback: boolean): boolean {
  const v = process.env[key];
  if (v === undefined) return fallback;
  return /^(1|true|yes|on)$/i.test(v);
}

export const env = {
  port: num('PORT', 4001),
  host: process.env.HOST ?? '0.0.0.0',
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  projectRoot,

  llm: {
    baseUrl: process.env.LLM_BASE_URL ?? 'http://localhost:11434/v1',
    apiKey: process.env.LLM_API_KEY ?? '',
    model: process.env.LLM_MODEL ?? 'qwen2.5:7b',
    temperature: num('LLM_TEMPERATURE', 0.3),
    timeoutMs: num('LLM_TIMEOUT_MS', 120000),
    autoPull: bool('LLM_AUTO_PULL', true),
  },

  watcher: {
    pollMs: num('WATCHER_POLL_MS', 8000),
  },

  maxDiffChars: num('MAX_DIFF_CHARS', 20000),
} as const;
