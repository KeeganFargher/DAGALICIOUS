import { z } from 'zod';
import type { AnswerPrimitive } from './answers.js';
import { ConfigError } from './errors.js';
import { isValidSaIdNumber } from './sa-id.js';

// Constraints are the single source of truth for a slot's value shape. The runtime Zod
// schema is derived from them (below) and clients receive them verbatim as render hints, so
// the validator and the UI affordance can never drift apart.
export const slotConstraintsSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('int'),
      min: z.number().int(),
      max: z.number().int(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('text'),
      minLength: z.number().int().min(0),
      maxLength: z.number().int().min(1),
      // Matched against the entire value (anchored in code); authors write the bare pattern.
      pattern: z.string().optional(),
      format: z.enum(['email', 'phone-za', 'sa-id', 'date-iso']).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('enum'),
      values: z.array(z.string().min(1)).min(2),
    })
    .strict(),
  z.object({ kind: z.literal('boolean') }).strict(),
]);

export type SlotConstraints = z.infer<typeof slotConstraintsSchema>;

const DATE_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Landlines are deliberately excluded: every surface in this product confirms via mobile.
const PHONE_ZA_PATTERN = /^(\+27|0)[6-8][0-9]{8}$/;

function isRealCalendarDate(value: string): boolean {
  if (!DATE_ISO_PATTERN.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function textSchemaFor(
  constraints: Extract<SlotConstraints, { kind: 'text' }>,
): z.ZodType<AnswerPrimitive> {
  let schema = z.string().min(constraints.minLength).max(constraints.maxLength);
  if (constraints.pattern !== undefined) {
    schema = schema.regex(new RegExp(`^(?:${constraints.pattern})$`), 'does not match the expected format');
  }
  switch (constraints.format) {
    case undefined:
      return schema;
    case 'email':
      return schema.email('not a valid email address');
    case 'phone-za':
      return schema.regex(PHONE_ZA_PATTERN, 'not a valid South African mobile number');
    case 'sa-id':
      return schema.refine(isValidSaIdNumber, 'not a valid South African ID number');
    case 'date-iso':
      return schema.refine(isRealCalendarDate, 'not a real calendar date (expected YYYY-MM-DD)');
  }
}

export function answerSchemaFor(constraints: SlotConstraints): z.ZodType<AnswerPrimitive> {
  switch (constraints.kind) {
    case 'int':
      return z.number().int().min(constraints.min).max(constraints.max);
    case 'text':
      return textSchemaFor(constraints);
    case 'enum':
      // `z.enum` needs a compile-time tuple; config enums are runtime data, so membership is
      // a refinement. The error message carries the allowed values because channel surfaces
      // relay engine messages verbatim.
      return z
        .string()
        .refine(
          (value) => constraints.values.includes(value),
          `must be one of: ${constraints.values.join(', ')}`,
        );
    case 'boolean':
      return z.boolean();
  }
}

// Boundary parsing for constraint pairs that Zod's discriminated union cannot express
// (cross-field relations). Called by graph construction so broken config dies at load.
export function assertCoherent(constraints: SlotConstraints, slotId: string): void {
  if (constraints.kind === 'int' && constraints.min > constraints.max) {
    throw new ConfigError(
      `slot ${slotId}: int min ${String(constraints.min)} exceeds max ${String(constraints.max)}`,
    );
  }
  if (constraints.kind === 'text') {
    if (constraints.minLength > constraints.maxLength) {
      throw new ConfigError(
        `slot ${slotId}: text minLength ${String(constraints.minLength)} exceeds maxLength ${String(constraints.maxLength)}`,
      );
    }
    if (constraints.pattern !== undefined) {
      try {
        new RegExp(constraints.pattern);
      } catch {
        throw new ConfigError(`slot ${slotId}: pattern does not compile: ${constraints.pattern}`);
      }
    }
  }
  if (constraints.kind === 'enum') {
    const unique = new Set(constraints.values);
    if (unique.size !== constraints.values.length) {
      throw new ConfigError(`slot ${slotId}: enum values contain duplicates`);
    }
  }
}
