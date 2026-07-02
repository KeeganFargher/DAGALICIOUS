import { z } from 'zod';
import { answerMapSchema } from '../domain/index.js';

export const quoteRecordSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: z.string().datetime(),
    answers: answerMapSchema,
  })
  .strict();

export type QuoteRecord = z.infer<typeof quoteRecordSchema>;

// Persistence port. Narrow and async so a MySQL adapter can be dropped in without touching
// the engine: the domain never sees this interface — only the HTTP layer composes store and
// engine. `get` returns undefined (not throw) because absence is a normal outcome the HTTP
// boundary turns into a 404; create/put treat misuse as programmer error and throw.
export interface QuoteStore {
  create(record: QuoteRecord): Promise<void>;
  get(id: string): Promise<QuoteRecord | undefined>;
  put(record: QuoteRecord): Promise<void>;
}
