import type { Hono } from 'hono';
import { z } from 'zod';
import { createApp } from '../../src/api/app.js';
import { loadQuotingConfig } from '../../src/config/load.js';
import { MemoryQuoteStore } from '../../src/store/memory.js';

// Deterministic composition root for tests: fixed clock (stable driver ages and quotes) and
// sequential uuid-shaped ids (stable quote references).
export function testApp(): Hono {
  let counter = 0;
  return createApp({
    runtime: loadQuotingConfig(),
    store: new MemoryQuoteStore(),
    nowIso: () => '2026-07-02T10:00:00.000Z',
    newId: () => {
      counter += 1;
      return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
    },
  });
}

export interface CallResult {
  readonly status: number;
  readonly body: unknown;
}

export async function call(
  app: Hono,
  method: 'GET' | 'POST',
  path: string,
  options: { readonly channel?: string; readonly body?: unknown } = {},
): Promise<CallResult> {
  const headers: Record<string, string> = {};
  if (options.channel !== undefined) {
    headers['x-channel'] = options.channel;
  }
  const init: RequestInit = { method, headers };
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  const response = await app.request(path, init);
  return { status: response.status, body: await response.json() };
}

// Wire-format schemas: the tests re-parse every response, so these double as executable
// documentation of the HTTP contract the three surfaces build against.
export const progressSchema = z
  .object({
    answered: z.number(),
    skipped: z.number(),
    open: z.number(),
    blocked: z.number(),
    total: z.number(),
    percent: z.number(),
  })
  .strict();

export const resolvedSlotSchema = z
  .object({
    id: z.string(),
    status: z.enum(['answered', 'open', 'skipped', 'blocked']),
    value: z.union([z.string(), z.number(), z.boolean()]).optional(),
    constraints: z.record(z.string(), z.unknown()),
    options: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const screenSchema = z
  .object({
    intent: z.string(),
    component: z.string(),
    copy: z.object({ prompt: z.string(), help: z.string().optional() }).strict(),
    slots: z.array(resolvedSlotSchema),
  })
  .strict();

export const quoteSchema = z
  .object({
    reference: z.string(),
    currency: z.literal('ZAR'),
    monthlyPremium: z.number(),
    annualPremium: z.number(),
    excess: z.number(),
    vehicle: z
      .object({
        description: z.string(),
        estimatedValue: z.number(),
        source: z.enum(['enatis', 'declared']),
      })
      .strict(),
    riskProfile: z
      .object({ driverAge: z.number(), postalRiskBand: z.enum(['low', 'medium', 'high']) })
      .strict(),
    breakdown: z.array(
      z.object({ label: z.string(), detail: z.string(), amount: z.number() }).strict(),
    ),
  })
  .strict();

export const nextResponseSchema = z
  .object({
    done: z.boolean(),
    quoteId: z.string(),
    screen: screenSchema.optional(),
    quote: quoteSchema.optional(),
    progress: progressSchema,
  })
  .strict();

export const changesResponseSchema = z
  .object({
    invalidated: z.array(z.string()),
    next: nextResponseSchema,
  })
  .strict();

export const summaryResponseSchema = z
  .object({
    quoteId: z.string(),
    done: z.boolean(),
    items: z.array(
      screenSchema
        .extend({ state: z.enum(['complete', 'active', 'upcoming', 'skipped']) })
        .strict(),
    ),
    progress: progressSchema,
  })
  .strict();

export const optionsResponseSchema = z
  .object({
    options: z.array(
      z
        .object({
          value: z.union([z.string(), z.number(), z.boolean()]),
          label: z.string(),
          description: z.string().optional(),
          meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
        })
        .strict(),
    ),
  })
  .strict();

export async function createQuote(app: Hono): Promise<string> {
  const result = await call(app, 'POST', '/quotes');
  if (result.status !== 201) {
    throw new Error(`quote creation failed with ${String(result.status)}`);
  }
  return z.object({ quoteId: z.string() }).parse(result.body).quoteId;
}
