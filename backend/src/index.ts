/**
 * git-sense backend entry point.
 *
 * Boots the Express server, ensures the LLM is reachable, and starts the
 * repository watcher. Designed to run under `tsx watch` in development.
 */
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { env } from './config/env.js';
import { router } from './api/router.js';
import { watcher } from './watcher/repoWatcher.js';
import { listRepos } from './db/repoStore.js';
import { ensureModelAvailable } from './ai/llmClient.js';
import { disconnect } from './db/prisma.js';
import { createLogger } from './config/logger.js';

const log = createLogger('server');

async function main() {
  const app = express();
  const frontendDist = path.join(env.projectRoot, 'frontend/dist');
  const frontendIndex = path.join(frontendDist, 'index.html');
  const serveFrontend = process.env.NODE_ENV === 'production' && fs.existsSync(frontendIndex);

  app.use(express.json({ limit: '2mb' }));
  app.use(
    cors({
      origin: env.frontendOrigin,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  app.use('/api', router);

  if (serveFrontend) {
    app.use(express.static(frontendDist));
    app.get('*', (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) return next();
      res.sendFile(frontendIndex);
    });
  } else {
    app.get('/', (_req, res) => res.json({ name: 'git-sense', ok: true }));
  }

  app.listen(env.port, env.host, async () => {
    log.info(`git-sense backend listening on http://${env.host}:${env.port}`);
    log.info(`LLM: ${env.llm.baseUrl} model=${env.llm.model}`);
    // non-blocking: try to ensure the model is installed for Ollama
    void ensureModelAvailable().catch((e) => log.warn('ensureModelAvailable failed', { err: e.message }));
    await watcher.start(listRepos).catch((e) => log.warn('watcher start failed', { err: e.message }));
  });

  const shutdown = async (sig: string) => {
    log.info(`received ${sig}, shutting down`);
    await watcher.stopAll();
    await disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((e) => {
  log.error('fatal', { err: e.message });
  process.exit(1);
});
