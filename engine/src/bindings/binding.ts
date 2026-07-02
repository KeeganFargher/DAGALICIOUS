import { z } from 'zod';
import { slotIdSchema } from '../domain/index.js';

const nameSchema = z.string().regex(/^[a-z][a-z0-9-]*$/, 'names are kebab-case');

export const componentIdSchema = nameSchema;
export const intentSchema = nameSchema;
export const channelIdSchema = nameSchema;

export const bindingCopySchema = z
  .object({
    prompt: z.string().min(1),
    help: z.string().min(1).optional(),
  })
  .strict();

// A binding maps one intent to one component over concrete slots. There are no conditionals
// inside bindings on purpose: divergence between channels is always an explicit override row,
// never logic hidden in presentation config.
export const bindingSchema = z
  .object({
    intent: intentSchema,
    component: componentIdSchema,
    slots: z.array(slotIdSchema).min(1),
    copy: bindingCopySchema,
  })
  .strict();

export const channelConfigSchema = z
  .object({
    id: channelIdSchema,
    supports: z.array(componentIdSchema).min(1),
    overrides: z.record(intentSchema, z.array(bindingSchema).min(1)),
  })
  .strict();

export const bindingConfigSchema = z
  .object({
    base: z.array(bindingSchema).min(1),
    channels: z.array(channelConfigSchema).min(1),
    // Option labels are copy, so they live in the binding layer — the domain stays blind to
    // wording. They are shared across channels (one table, not per binding) because a label
    // like "Locked garage" is channel-invariant; per-channel wording differences belong in
    // binding copy overrides.
    optionLabels: z.record(slotIdSchema, z.record(z.string().min(1), z.string().min(1))),
  })
  .strict();

export type BindingCopy = z.infer<typeof bindingCopySchema>;
export type Binding = z.infer<typeof bindingSchema>;
export type ChannelConfig = z.infer<typeof channelConfigSchema>;
export type BindingConfig = z.infer<typeof bindingConfigSchema>;
export type ComponentId = z.infer<typeof componentIdSchema>;
export type Intent = z.infer<typeof intentSchema>;
export type ChannelId = z.infer<typeof channelIdSchema>;
