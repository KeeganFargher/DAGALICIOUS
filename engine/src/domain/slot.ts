import { z } from 'zod';
import type { AnswerPrimitive } from './answers.js';
import { slotConstraintsSchema } from './constraints.js';
import { slotIdSchema } from './ids.js';
import { requirementSchema } from './requirement.js';

// Parameterized options are graph structure: the params are slot ids whose answers feed the
// endpoint. Hiding the parameterization anywhere downstream would make it invisible to
// invalidation and to the config checks.
export const optionsSourceSchema = z
  .object({
    endpoint: z.string().regex(/^[a-z][a-z0-9-]*$/, 'endpoint ids are kebab-case names'),
    params: z.array(slotIdSchema),
  })
  .strict();

export type OptionsSource = z.infer<typeof optionsSourceSchema>;

export const slotSpecSchema = z
  .object({
    id: slotIdSchema,
    constraints: slotConstraintsSchema,
    dependsOn: z.array(slotIdSchema),
    optionsSource: optionsSourceSchema.optional(),
    requiredWhen: requirementSchema.optional(),
  })
  .strict();

// Slot config is pure data (JSON-able); the runtime answer schema is derived from
// constraints at graph build. That keeps "config is data" true for the domain too.
export type SlotSpec = z.infer<typeof slotSpecSchema>;

export interface SlotDefinition extends SlotSpec {
  readonly schema: z.ZodType<AnswerPrimitive>;
}
