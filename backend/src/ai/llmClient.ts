/**
 * OpenAI-compatible chat-completions client.
 *
 * Works with:
 *   - Ollama  (http://localhost:11434/v1) — no API key required
 *   - LM Studio, vLLM, etc. (any OpenAI-compatible endpoint)
 *   - Cloud providers (GLM, Qwen, DeepSeek) — set LLM_API_KEY
 *
 * Uses only the global `fetch` available in Node 20+, so there's no
 * dependency on the OpenAI SDK.
 */
import { createLogger } from '../config/logger.js';
import { env } from '../config/env.js';

const log = createLogger('llm');
const OLLAMA_PORT_RE = /(^|:)11434(\/|$)/;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  model?: string;
  temperature?: number;
  timeoutMs?: number;
  // force the model to respond with valid JSON
  json?: boolean;
  maxTokens?: number;
}

interface LlmHealth {
  ok: boolean;
  model: string;
  error?: string;
}

/** Ensure the configured model exists in Ollama; pull it if `autoPull` is on. */
export async function ensureModelAvailable(): Promise<void> {
  const baseUrl = env.llm.baseUrl;
  // Only auto-pull when talking to Ollama's native tags endpoint (not /v1).
  const ollamaNative = baseUrl.replace(/\/v1\/?$/, '');
  if (!ollamaNative.includes('11434') || !env.llm.autoPull) {
    return;
  }
  try {
    const res = await fetch(`${ollamaNative}/api/tags`);
    if (!res.ok) return;
    const data = (await res.json()) as { models?: { name: string }[] };
    const installed = new Set((data.models ?? []).map((m) => m.name));
    if (!installed.has(env.llm.model)) {
      log.info(`model not installed, pulling ${env.llm.model} via Ollama (this may take a while)`);
      const pullRes = await fetch(`${ollamaNative}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: env.llm.model, stream: false }),
      });
      if (!pullRes.ok) {
        log.warn(`Ollama pull failed`, { status: pullRes.status });
      } else {
        log.info(`pull complete for ${env.llm.model}`);
      }
    }
  } catch (e) {
    log.warn(`could not verify model in Ollama`, { err: (e as Error).message });
  }
}

/**
 * Run a chat completion and return the assistant message text.
 * Throws on non-2xx or network failure so callers can surface errors.
 */
export async function chat(
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<string> {
  const model = opts.model ?? env.llm.model;
  const temperature = opts.temperature ?? env.llm.temperature;
  const timeoutMs = opts.timeoutMs ?? env.llm.timeoutMs;

  const body: Record<string, unknown> = {
    model,
    messages,
    temperature,
    stream: false,
  };
  if (opts.json) {
    body.format = 'json';
    // also nudge via system instruction in case the server ignores `format`
  }
  if (opts.maxTokens) {
    body.max_tokens = opts.maxTokens;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${env.llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(env.llm.apiKey ? { Authorization: `Bearer ${env.llm.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM request failed (${res.status}): ${text.slice(0, 400)}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('LLM returned an empty completion');
    }
    return content.trim();
  } catch (e) {
    if (controller.signal.aborted) {
      throw new Error(`LLM request timed out after ${timeoutMs}ms`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run a chat completion and parse the result as JSON. Slices out fenced
 * code blocks and trailing commentary to tolerate models that wrap JSON
 * in ```json ... ``` markdown. If the first reply is unparseable, makes
 * one repair attempt that feeds the bad output back and asks for JSON only.
 */
export async function chatJson<T>(messages: ChatMessage[], opts: ChatOptions = {}): Promise<T> {
  const raw = await chat(messages, { ...opts, json: true });

  // First attempt: extract whatever JSON we can find.
  const firstText = extractJson(raw);
  const firstResult = tryParse<T>(firstText);
  if (firstResult.ok) return firstResult.value;

  // Repair attempt: tell the model the previous output was not valid JSON
  // and ask it to reply with the JSON object only. Local models occasionally
  // drift into prose on the first pass and recover with this nudge.
  const repairMessages: ChatMessage[] = [
    ...messages,
    { role: 'assistant', content: raw },
    {
      role: 'user',
      content:
        'Your previous reply was not valid JSON. Reply now with ONLY the JSON object — no prose, no explanations, no markdown code fences — matching the schema described above.',
    },
  ];
  const repairRaw = await chat(repairMessages, { ...opts, json: true });
  const repairText = extractJson(repairRaw);
  const repairResult = tryParse<T>(repairText);
  if (repairResult.ok) return repairResult.value;

  log.error('failed to parse LLM JSON', {
    raw: raw.slice(0, 1000),
    retry: repairRaw.slice(0, 1000),
  });
  throw new Error('Model did not return valid JSON');
}

function tryParse<T>(text: string): { ok: true; value: T } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch {
    return { ok: false };
  }
}

/**
 * Pull a JSON payload out of a model reply that may contain surrounding
 * prose or markdown fences. Prefer an explicit ```json``` fence; otherwise
 * balance-scan for candidate objects, returning the first `{`...`}` span
 * that parses as valid JSON. This is robust to stray braces in prose and to
 * deeply nested payloads, where naive first-`{`-to-last-`}` slicing breaks.
 */
function extractJson(raw: string): string {
  const text = raw.trim();
  // An explicit fenced block is the cleanest signal — return it verbatim.
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  // Try each top-level `{` as the start of a candidate object, returning the
  // first one whose balance-matched span parses. Keeps trying past stray
  // braces in prose that precede the real payload.
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    const span = balancedObjectSlice(text, i);
    if (span !== null && tryParse(span).ok) {
      return span;
    }
  }
  return text; // no parseable object — let JSON.parse surface the error
}

/** Return the text from the `{` at `start` through its matching `}`, or null
 *  if unbalanced (e.g. truncated output). String literals and escapes are
 *  tracked so braces inside strings do not affect depth. */
function balancedObjectSlice(text: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null; // never closed
}

/** Quick model availability check used by the /api/health endpoint. */
export async function pingModel(): Promise<LlmHealth> {
  const baseUrl = stripTrailingSlash(env.llm.baseUrl);
  if (isOllamaBaseUrl(baseUrl)) {
    return checkOllamaModel(baseUrl);
  }

  const modelList = await checkOpenAiModelList(baseUrl);
  if (modelList.ok || modelList.error !== 'model list endpoint unavailable') {
    return modelList;
  }

  try {
    const out = await chat(
      [
        { role: 'system', content: 'You are a connectivity probe. Reply with the single word: ok' },
        { role: 'user', content: 'ping' },
      ],
      { temperature: 0, maxTokens: 8, timeoutMs: Math.min(env.llm.timeoutMs, 30000) },
    );
    return { ok: /ok/i.test(out), model: env.llm.model };
  } catch (e) {
    return { ok: false, model: env.llm.model, error: (e as Error).message };
  }
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function isOllamaBaseUrl(baseUrl: string): boolean {
  return OLLAMA_PORT_RE.test(new URL(baseUrl).host);
}

async function checkOllamaModel(baseUrl: string): Promise<LlmHealth> {
  const nativeBaseUrl = baseUrl.replace(/\/v1$/, '');
  try {
    const data = await fetchJson<{ models?: { name?: string; model?: string }[] }>(
      `${nativeBaseUrl}/api/tags`,
      5000,
    );
    const installed = new Set((data.models ?? []).flatMap((m) => [m.name, m.model].filter(Boolean)));
    if (!installed.has(env.llm.model)) {
      return { ok: false, model: env.llm.model, error: 'model is not installed in Ollama' };
    }
    return { ok: true, model: env.llm.model };
  } catch (e) {
    return { ok: false, model: env.llm.model, error: (e as Error).message };
  }
}

async function checkOpenAiModelList(baseUrl: string): Promise<LlmHealth> {
  try {
    const data = await fetchJson<{ data?: { id?: string }[] }>(`${baseUrl}/models`, 5000);
    const models = new Set((data.data ?? []).map((m) => m.id).filter(Boolean));
    if (!models.has(env.llm.model)) {
      return { ok: false, model: env.llm.model, error: 'model was not listed by the LLM backend' };
    }
    return { ok: true, model: env.llm.model };
  } catch {
    return { ok: false, model: env.llm.model, error: 'model list endpoint unavailable' };
  }
}

async function fetchJson<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: env.llm.apiKey ? { Authorization: `Bearer ${env.llm.apiKey}` } : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM health check failed (${res.status}): ${text.slice(0, 400)}`);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (controller.signal.aborted) {
      throw new Error(`LLM health check timed out after ${timeoutMs}ms`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
