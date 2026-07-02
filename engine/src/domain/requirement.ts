import { z } from 'zod';
import { answerPrimitiveSchema, type AnswerMap } from './answers.js';
import { slotIdSchema, type SlotId } from './ids.js';

// Requiredness is data, not a predicate function. An opaque predicate would hide graph
// structure: the config-check suite could not verify that requiredness only reads declared
// dependencies, and config could no longer be serialized. The algebra is deliberately tiny
// (equals / oneOf over a single slot) — every conditional this product has needed so far is
// a single upstream discriminator, and a richer algebra can be added when a real flow needs
// it rather than scaffolded in advance.
export const requirementSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('equals'),
      slot: slotIdSchema,
      value: answerPrimitiveSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('oneOf'),
      slot: slotIdSchema,
      values: z.array(answerPrimitiveSchema).min(1),
    })
    .strict(),
]);

export type Requirement = z.infer<typeof requirementSchema>;

export function requirementSlot(requirement: Requirement): SlotId {
  return requirement.slot;
}

// Evaluated only by the engine, only once the slot's dependencies are resolved. A skipped
// dependency has no value; that reads as "not required", which is exactly the cascade we
// want (skipping vehicle.year must skip vehicle.make, not block it).
export function isRequired(requirement: Requirement, answers: AnswerMap): boolean {
  const actual = answers[requirement.slot];
  if (actual === undefined) {
    return false;
  }
  switch (requirement.kind) {
    case 'equals':
      return actual === requirement.value;
    case 'oneOf':
      return requirement.values.includes(actual);
  }
}
