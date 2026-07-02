// Hono over Fastify: it speaks web-standard Request/Response, so the whole API is testable
// via app.request() without opening sockets, it has zero transitive dependencies, and its
// types are strict enough to survive this repo's lint rules. Routes stay thin on purpose:
// parse, call the engine, serialize.
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { z, ZodError } from 'zod';
import {
  NoBindingCoverageError,
  nextScreen,
  summarize,
  UnknownChannelError,
  channelById,
  type BindingConfig,
} from '../bindings/index.js';
import type { QuotingRuntime } from '../config/load.js';
import {
  BadRequestError,
  changeAnswer,
  ConfigError,
  EligibilityError,
  isComplete,
  progress,
  submit,
  UnknownSlotError,
  ValueError,
  type AnswerMap,
  type SlotGraph,
} from '../domain/index.js';
import {
  assertRegistryCoversGraph,
  resolveOptions,
  UnknownOptionsEndpointError,
} from '../options/registry.js';
import { computeQuote } from '../quote/quote.js';
import type { QuoteRecord, QuoteStore } from '../store/store.js';

export interface ApiDeps {
  readonly runtime: QuotingRuntime;
  readonly store: QuoteStore;
  readonly nowIso: () => string;
  readonly newId: () => string;
}

class QuoteNotFoundError extends Error {
  constructor(id: string) {
    super(`quote ${id} not found`);
    this.name = 'QuoteNotFoundError';
  }
}

const answersBodySchema = z
  .object({
    answers: z
      .record(z.string(), z.unknown())
      .refine((batch) => Object.keys(batch).length > 0, 'answers must not be empty'),
  })
  .strict();

const changeBodySchema = z
  .object({
    id: z.string(),
    value: z.unknown(),
  })
  .strict();

function progressPayload(graph: SlotGraph, answers: AnswerMap): Record<string, number> {
  const counts = progress(graph, answers);
  return {
    ...counts,
    percent: Math.round(((counts.answered + counts.skipped) / counts.total) * 100),
  };
}

// Option-membership is boundary validation, so it lives here and not in the pure engine:
// slots fed by an options endpoint only accept values that endpoint currently offers, which
// closes the "hand-crafted registration plate" hole for every channel at once. Params are
// always answered by this point because they are transitive dependencies of the slot.
function assertOptionsMembership(
  graph: SlotGraph,
  answers: AnswerMap,
  changedSlotIds: readonly string[],
): void {
  for (const slotId of changedSlotIds) {
    const definition = graph.byId.get(slotId);
    if (definition === undefined || definition.optionsSource === undefined) {
      continue;
    }
    const rawParams: Record<string, string> = {};
    for (const param of definition.optionsSource.params) {
      const value = answers[param];
      if (value === undefined) {
        throw new Error(`options guard: param ${param} for slot ${slotId} is unanswered`);
      }
      rawParams[param] = String(value);
    }
    const rows = resolveOptions(definition.optionsSource.endpoint, rawParams);
    const value = answers[slotId];
    if (!rows.some((row) => row.value === value)) {
      throw new ValueError([
        { slot: slotId, message: 'value is not one of the available options for this quote' },
      ]);
    }
  }
}

export function createApp(deps: ApiDeps): Hono {
  const { graph } = deps.runtime;
  const bindings: BindingConfig = deps.runtime.bindings;
  // Fail at construction, not first request: a slot pointing at an unregistered options
  // endpoint is broken config.
  assertRegistryCoversGraph(graph);

  const app = new Hono();
  // Permissive CORS because the three demo surfaces run on their own dev origins; a real
  // deployment pins origins at the gateway.
  app.use('*', cors());

  // Channel comes from a header for now; production derives it from client credentials
  // (each surface gets its own API key, and the key maps to exactly one channel).
  function requireChannel(c: Context): string {
    const channel = c.req.header('x-channel');
    if (channel === undefined || channel.length === 0) {
      throw new BadRequestError('missing X-Channel header');
    }
    channelById(bindings, channel);
    return channel;
  }

  async function loadRecord(id: string): Promise<QuoteRecord> {
    const record = await deps.store.get(id);
    if (record === undefined) {
      throw new QuoteNotFoundError(id);
    }
    return record;
  }

  function nextPayload(record: QuoteRecord, channel: string): Record<string, unknown> {
    const screen = nextScreen(graph, bindings, channel, record.answers);
    const prog = progressPayload(graph, record.answers);
    if (screen !== undefined) {
      return { done: false, quoteId: record.id, screen, progress: prog };
    }
    const quote = computeQuote(graph, record.answers, {
      quoteId: record.id,
      today: deps.nowIso().slice(0, 10),
    });
    return { done: true, quoteId: record.id, quote, progress: prog };
  }

  app.post('/quotes', async (c) => {
    const record: QuoteRecord = { id: deps.newId(), createdAt: deps.nowIso(), answers: {} };
    await deps.store.create(record);
    return c.json({ quoteId: record.id }, 201);
  });

  app.get('/quote/:id/next', async (c) => {
    const channel = requireChannel(c);
    const record = await loadRecord(c.req.param('id'));
    return c.json(nextPayload(record, channel));
  });

  app.post('/quote/:id/answers', async (c) => {
    const channel = requireChannel(c);
    const record = await loadRecord(c.req.param('id'));
    const body = answersBodySchema.parse(await c.req.json());
    const answers = submit(graph, record.answers, body.answers);
    assertOptionsMembership(graph, answers, Object.keys(body.answers));
    const updated: QuoteRecord = { ...record, answers };
    await deps.store.put(updated);
    return c.json(nextPayload(updated, channel));
  });

  app.post('/quote/:id/changes', async (c) => {
    const channel = requireChannel(c);
    const record = await loadRecord(c.req.param('id'));
    const body = changeBodySchema.parse(await c.req.json());
    const result = changeAnswer(graph, record.answers, body.id, body.value);
    assertOptionsMembership(graph, result.answers, [body.id]);
    const updated: QuoteRecord = { ...record, answers: result.answers };
    await deps.store.put(updated);
    return c.json({ invalidated: result.invalidated, next: nextPayload(updated, channel) });
  });

  app.get('/quote/:id/summary', async (c) => {
    const channel = requireChannel(c);
    const record = await loadRecord(c.req.param('id'));
    return c.json({
      quoteId: record.id,
      done: isComplete(graph, record.answers),
      items: summarize(graph, bindings, channel, record.answers),
      progress: progressPayload(graph, record.answers),
    });
  });

  app.get('/options/:endpoint', (c) => {
    return c.json({ options: resolveOptions(c.req.param('endpoint'), c.req.query()) });
  });

  app.get('/health', (c) => c.json({ ok: true }));

  app.notFound((c) => c.json({ error: 'not-found' }, 404));

  app.onError((error, c) => {
    if (error instanceof ValueError) {
      return c.json({ error: 'invalid-values', issues: error.issues }, 422);
    }
    if (error instanceof UnknownSlotError) {
      return c.json({ error: 'unknown-slots', slots: error.slots }, 422);
    }
    if (error instanceof EligibilityError) {
      return c.json({ error: 'ineligible', slot: error.slot, reason: error.reason }, 409);
    }
    if (error instanceof UnknownChannelError) {
      return c.json({ error: 'unknown-channel', channel: error.channel }, 400);
    }
    if (error instanceof BadRequestError) {
      return c.json({ error: 'bad-request', message: error.message }, 400);
    }
    if (error instanceof QuoteNotFoundError) {
      return c.json({ error: 'not-found', message: error.message }, 404);
    }
    if (error instanceof UnknownOptionsEndpointError) {
      return c.json({ error: 'unknown-options-endpoint', message: error.message }, 404);
    }
    if (error instanceof ZodError) {
      return c.json(
        { error: 'malformed-request', message: error.issues[0]?.message ?? 'invalid request' },
        400,
      );
    }
    if (error instanceof SyntaxError) {
      return c.json({ error: 'malformed-request', message: 'body is not valid JSON' }, 400);
    }
    // Config gaps (no binding coverage, broken config) are 500s on purpose: they are our
    // defect, not the caller's, and must page rather than degrade.
    if (error instanceof NoBindingCoverageError || error instanceof ConfigError) {
      return c.json({ error: 'config-error', message: error.message }, 500);
    }
    return c.json({ error: 'internal', message: error.message }, 500);
  });

  return app;
}
