import { z } from 'zod';
import { slotIdSchema } from './ids.js';

// Answers are JSON-serializable primitives only. Structured answers would smuggle multi-slot
// screens into the domain; a "composite" answer is always several slots submitted as a batch.
export const answerPrimitiveSchema = z.union([z.string(), z.number(), z.boolean()]);

export type AnswerPrimitive = z.infer<typeof answerPrimitiveSchema>;

// `.readonly()` freezes on parse, so anything crossing a boundary (store, HTTP) arrives
// genuinely immutable — the engine's pure functions can rely on that instead of cloning.
export const answerMapSchema = z.record(slotIdSchema, answerPrimitiveSchema).readonly();

export type AnswerMap = z.infer<typeof answerMapSchema>;

export const EMPTY_ANSWERS: AnswerMap = {};
