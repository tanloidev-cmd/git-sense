/**
 * Minimal structured console logger with levels and a component tag.
 * Keeps dependencies light and avoids coupling to any specific logger.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_COLORS: Record<Level, string> = {
  debug: '\x1b[90m',
  info: '\x1b[36m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
};
const RESET = '\x1b[0m';

const VERBOSE = process.env.LOG_LEVEL === 'debug';

export function createLogger(tag: string) {
  function emit(level: Level, msg: string, meta?: Record<string, unknown>) {
    if (level === 'debug' && !VERBOSE) return;
    const ts = new Date().toISOString();
    const metaStr = meta && Object.keys(meta).length ? ' ' + JSON.stringify(meta) : '';
    console[level === 'debug' ? 'log' : level](
      `${LEVEL_COLORS[level]}${level}${RESET} ${ts} ${tag} ${msg}${metaStr}`,
    );
  }
  return {
    debug: (m: string, meta?: Record<string, unknown>) => emit('debug', m, meta),
    info: (m: string, meta?: Record<string, unknown>) => emit('info', m, meta),
    warn: (m: string, meta?: Record<string, unknown>) => emit('warn', m, meta),
    error: (m: string, meta?: Record<string, unknown>) => emit('error', m, meta),
  };
}

export type Logger = ReturnType<typeof createLogger>;
