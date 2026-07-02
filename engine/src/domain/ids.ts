import { z } from 'zod';

// Dot-namespacing is mandatory, not conventional: slot ids are the stable public contract
// shared by config, bindings, HTTP payloads and stored state, so we reject anything that
// does not look like `namespace.name` at the boundary instead of discovering it later.
export const slotIdSchema = z
  .string()
  .regex(
    /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/,
    'slot ids are dot-namespaced, e.g. "vehicle.year"',
  );

export type SlotId = z.infer<typeof slotIdSchema>;
