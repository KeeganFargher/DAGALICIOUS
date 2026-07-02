import { serve } from '@hono/node-server';
import { randomUUID } from 'node:crypto';
import { loadQuotingConfig } from '../config/load.js';
import { MemoryQuoteStore } from '../store/memory.js';
import { createApp } from './app.js';

// Composition root: real clock, real ids, in-memory store. loadQuotingConfig() runs the full
// config-check suite, so a broken config kills the boot right here.
const app = createApp({
  runtime: loadQuotingConfig(),
  store: new MemoryQuoteStore(),
  nowIso: () => new Date().toISOString(),
  newId: () => randomUUID(),
});

const port = Number(process.env['PORT'] ?? 3000);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`dagalicious quoting engine listening on http://localhost:${String(info.port)}`);
});
