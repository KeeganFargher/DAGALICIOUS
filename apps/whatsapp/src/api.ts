import { z } from 'zod';

// The whatsapp surface's own copy of the wire contract (docs/API.md). Deliberately not imported
// from the engine: surfaces share nothing but HTTP, so this file drifting from the server is
// caught by Zod at runtime, loudly.
const CHANNEL = 'whatsapp';
const BASE = '/api';

export const answerValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export type AnswerValue = z.infer<typeof answerValueSchema>;

export const constraintsSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('int'), min: z.number(), max: z.number() }),
  z.object({
    kind: z.literal('text'),
    minLength: z.number(),
    maxLength: z.number(),
    pattern: z.string().optional(),
    format: z.enum(['email', 'phone-za', 'sa-id', 'date-iso']).optional(),
  }),
  z.object({ kind: z.literal('enum'), values: z.array(z.string()) }),
  z.object({ kind: z.literal('boolean') }),
]);
export type Constraints = z.infer<typeof constraintsSchema>;

export const optionChoiceSchema = z.object({
  value: answerValueSchema,
  label: z.string(),
  description: z.string().optional(),
  meta: z.record(z.string(), answerValueSchema).optional(),
});
export type OptionChoice = z.infer<typeof optionChoiceSchema>;

export const slotOptionsSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('static'), options: z.array(optionChoiceSchema) }),
  z.object({
    source: z.literal('endpoint'),
    endpoint: z.string(),
    params: z.array(z.object({ slot: z.string(), value: answerValueSchema.optional() })),
    href: z.string().optional(),
  }),
]);

export const slotSchema = z.object({
  id: z.string(),
  status: z.enum(['answered', 'open', 'skipped', 'blocked']),
  value: answerValueSchema.optional(),
  constraints: constraintsSchema,
  options: slotOptionsSchema.optional(),
});
export type Slot = z.infer<typeof slotSchema>;

export const screenSchema = z.object({
  intent: z.string(),
  component: z.string(),
  copy: z.object({ prompt: z.string(), help: z.string().optional() }),
  slots: z.array(slotSchema),
});
export type Screen = z.infer<typeof screenSchema>;

export const progressSchema = z.object({
  answered: z.number(),
  skipped: z.number(),
  open: z.number(),
  blocked: z.number(),
  total: z.number(),
  percent: z.number(),
});
export type Progress = z.infer<typeof progressSchema>;

export const quoteSchema = z.object({
  reference: z.string(),
  currency: z.literal('ZAR'),
  monthlyPremium: z.number(),
  annualPremium: z.number(),
  excess: z.number(),
  vehicle: z.object({
    description: z.string(),
    estimatedValue: z.number(),
    source: z.enum(['enatis', 'declared']),
  }),
  riskProfile: z.object({
    driverAge: z.number(),
    postalRiskBand: z.enum(['low', 'medium', 'high']),
  }),
  breakdown: z.array(z.object({ label: z.string(), detail: z.string(), amount: z.number() })),
});
export type Quote = z.infer<typeof quoteSchema>;

export const nextSchema = z.object({
  done: z.boolean(),
  quoteId: z.string(),
  screen: screenSchema.optional(),
  quote: quoteSchema.optional(),
  progress: progressSchema,
});
export type Next = z.infer<typeof nextSchema>;

export const changesSchema = z.object({
  invalidated: z.array(z.string()),
  next: nextSchema,
});
export type Changes = z.infer<typeof changesSchema>;

export const summaryItemSchema = screenSchema.extend({
  state: z.enum(['complete', 'active', 'upcoming', 'skipped']),
});
export type SummaryItem = z.infer<typeof summaryItemSchema>;

export const summarySchema = z.object({
  quoteId: z.string(),
  done: z.boolean(),
  items: z.array(summaryItemSchema),
  progress: progressSchema,
});
export type Summary = z.infer<typeof summarySchema>;

const errorPayloadSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
  issues: z.array(z.object({ slot: z.string(), message: z.string() })).optional(),
  slot: z.string().optional(),
  reason: z.string().optional(),
});

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues: readonly { slot: string; message: string }[];

  constructor(status: number, code: string, message: string, issues: readonly { slot: string; message: string }[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

async function request(path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(`${BASE}${path}`, init);
  const payload: unknown = await response.json();
  if (!response.ok) {
    const parsed = errorPayloadSchema.safeParse(payload);
    if (parsed.success) {
      throw new ApiError(
        response.status,
        parsed.data.error,
        parsed.data.message ?? parsed.data.error,
        parsed.data.issues ?? [],
      );
    }
    throw new ApiError(response.status, 'unknown', `HTTP ${String(response.status)}`, []);
  }
  return payload;
}

function quoteHeaders(): Record<string, string> {
  return { 'x-channel': CHANNEL, 'content-type': 'application/json' };
}

export async function createQuote(): Promise<string> {
  const payload = await request('/quotes', { method: 'POST' });
  return z.object({ quoteId: z.string() }).parse(payload).quoteId;
}

export async function getNext(quoteId: string): Promise<Next> {
  return nextSchema.parse(
    await request(`/quote/${quoteId}/next`, { method: 'GET', headers: quoteHeaders() }),
  );
}

export async function submitAnswers(
  quoteId: string,
  answers: Readonly<Record<string, AnswerValue>>,
): Promise<Next> {
  return nextSchema.parse(
    await request(`/quote/${quoteId}/answers`, {
      method: 'POST',
      headers: quoteHeaders(),
      body: JSON.stringify({ answers }),
    }),
  );
}

export async function changeAnswer(
  quoteId: string,
  id: string,
  value: AnswerValue,
): Promise<Changes> {
  return changesSchema.parse(
    await request(`/quote/${quoteId}/changes`, {
      method: 'POST',
      headers: quoteHeaders(),
      body: JSON.stringify({ id, value }),
    }),
  );
}

export async function getSummary(quoteId: string): Promise<Summary> {
  return summarySchema.parse(
    await request(`/quote/${quoteId}/summary`, { method: 'GET', headers: quoteHeaders() }),
  );
}

export async function fetchOptions(
  endpoint: string,
  params: Readonly<Record<string, AnswerValue>>,
): Promise<readonly OptionChoice[]> {
  const query = Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  const payload = await request(`/options/${endpoint}${query.length > 0 ? `?${query}` : ''}`, {
    method: 'GET',
  });
  return z.object({ options: z.array(optionChoiceSchema) }).parse(payload).options;
}

export async function fetchOptionsByHref(href: string): Promise<readonly OptionChoice[]> {
  const payload = await request(href.replace(/^\/options/, '/options'), { method: 'GET' });
  return z.object({ options: z.array(optionChoiceSchema) }).parse(payload).options;
}
