import { buildGraph, slotConfigSchema, type SlotSpec } from '../domain/index.js';
import {
  bindingConfigSchema,
  type Binding,
  type BindingConfig,
} from './binding.js';
import { resolveChannelBindings } from './resolve.js';

export interface QuotingConfigInput {
  readonly slots: unknown;
  readonly bindings: unknown;
}

// Pure static analysis over config data — no engine runtime, no IO — so it can gate CI and
// run before boot. Returns every problem it can see (prefixed with the check name) instead
// of stopping at the first, because config authors fix batches, not single lines.
export function checkConfig(input: QuotingConfigInput): readonly string[] {
  const errors: string[] = [];

  const slotsParse = slotConfigSchema.safeParse(input.slots);
  if (!slotsParse.success) {
    errors.push(`config-shape: slots config is malformed: ${slotsParse.error.issues[0]?.message ?? 'unknown issue'}`);
  }
  const bindingsParse = bindingConfigSchema.safeParse(input.bindings);
  if (!bindingsParse.success) {
    errors.push(
      `config-shape: binding config is malformed: ${bindingsParse.error.issues[0]?.message ?? 'unknown issue'}`,
    );
  }
  if (!slotsParse.success || !bindingsParse.success) {
    return errors;
  }
  const slots = slotsParse.data;
  const bindings = bindingsParse.data;

  // Check 4 — the slot graph itself: acyclicity, dependency/options-param/requiredWhen
  // references. buildGraph is already the single validator for this; reuse it rather than
  // re-implementing the rules and letting them drift.
  try {
    buildGraph(slots);
  } catch (error) {
    errors.push(`graph: ${error instanceof Error ? error.message : String(error)}`);
  }

  errors.push(...checkBindingSlotReferences(slots, bindings));
  errors.push(...checkOverrideShape(bindings));
  errors.push(...checkComponentSupport(bindings));
  errors.push(...checkChannelCoverage(slots, bindings));
  errors.push(...checkOptionLabels(slots, bindings));
  return errors;
}

function* allBindings(config: BindingConfig): Generator<readonly [Binding, string]> {
  for (const binding of config.base) {
    yield [binding, `base intent ${binding.intent}`];
  }
  for (const channel of config.channels) {
    for (const [intent, overrideBindings] of Object.entries(channel.overrides)) {
      for (const binding of overrideBindings) {
        yield [binding, `channel ${channel.id} override for intent ${intent}`];
      }
    }
  }
}

// Check 1 — every binding references only slot ids the DAG defines.
function checkBindingSlotReferences(
  slots: readonly SlotSpec[],
  config: BindingConfig,
): readonly string[] {
  const known = new Set(slots.map((slot) => slot.id));
  const errors: string[] = [];
  for (const [binding, where] of allBindings(config)) {
    for (const slotId of binding.slots) {
      if (!known.has(slotId)) {
        errors.push(`binding-slot-refs: ${where} references undefined slot ${slotId}`);
      }
    }
    if (new Set(binding.slots).size !== binding.slots.length) {
      errors.push(`binding-slot-refs: ${where} lists the same slot twice`);
    }
  }
  return errors;
}

// Overrides must target real base intents and restate the intent they replace; a typo here
// would otherwise silently leave the base binding in effect — inheritance by accident.
function checkOverrideShape(config: BindingConfig): readonly string[] {
  const errors: string[] = [];
  const baseIntents = new Set<string>();
  for (const binding of config.base) {
    if (baseIntents.has(binding.intent)) {
      errors.push(`override-shape: base declares intent ${binding.intent} twice`);
    }
    baseIntents.add(binding.intent);
  }
  for (const channel of config.channels) {
    for (const [intent, overrideBindings] of Object.entries(channel.overrides)) {
      if (!baseIntents.has(intent)) {
        errors.push(
          `override-shape: channel ${channel.id} overrides intent ${intent}, which does not exist in base`,
        );
      }
      for (const binding of overrideBindings) {
        if (binding.intent !== intent) {
          errors.push(
            `override-shape: channel ${channel.id} override keyed ${intent} contains a binding ` +
              `declaring intent ${binding.intent}`,
          );
        }
      }
    }
  }
  return errors;
}

// Check 2 — every resolved binding per channel uses only supported components, including
// inherited base bindings (the easy one to forget).
function checkComponentSupport(config: BindingConfig): readonly string[] {
  const errors: string[] = [];
  for (const channel of config.channels) {
    const supports = new Set(channel.supports);
    for (const binding of resolveChannelBindings(config, channel.id)) {
      if (!supports.has(binding.component)) {
        errors.push(
          `component-support: channel ${channel.id} resolves intent ${binding.intent} to ` +
            `component ${binding.component}, which is not in its supports list`,
        );
      }
    }
  }
  return errors;
}

// Check 3 — every slot is capturable in every channel: it must appear in at least one
// resolved binding whose component the channel supports, or some user will hit a dead end.
function checkChannelCoverage(
  slots: readonly SlotSpec[],
  config: BindingConfig,
): readonly string[] {
  const errors: string[] = [];
  for (const channel of config.channels) {
    const supports = new Set(channel.supports);
    const capturable = new Set<string>();
    for (const binding of resolveChannelBindings(config, channel.id)) {
      if (supports.has(binding.component)) {
        for (const slotId of binding.slots) {
          capturable.add(slotId);
        }
      }
    }
    for (const slot of slots) {
      if (!capturable.has(slot.id)) {
        errors.push(
          `channel-coverage: slot ${slot.id} is not capturable in channel ${channel.id} — ` +
            'no renderable resolved binding includes it',
        );
      }
    }
  }
  return errors;
}

// Check 5 — static options are labelled copy. Every enum/boolean slot bound anywhere needs a
// complete label set (booleans label "true"/"false"); labels for values that do not exist
// are dead config and equally fatal.
function checkOptionLabels(
  slots: readonly SlotSpec[],
  config: BindingConfig,
): readonly string[] {
  const errors: string[] = [];
  const byId = new Map(slots.map((slot) => [slot.id, slot]));
  const boundSlotIds = new Set<string>();
  for (const [binding] of allBindings(config)) {
    for (const slotId of binding.slots) {
      boundSlotIds.add(slotId);
    }
  }
  for (const slotId of boundSlotIds) {
    const slot = byId.get(slotId);
    if (slot === undefined || slot.optionsSource !== undefined) {
      continue;
    }
    const expected =
      slot.constraints.kind === 'enum'
        ? slot.constraints.values
        : slot.constraints.kind === 'boolean'
          ? ['true', 'false']
          : undefined;
    if (expected === undefined) {
      continue;
    }
    const labels = config.optionLabels[slotId];
    if (labels === undefined) {
      errors.push(`option-labels: slot ${slotId} renders static options but has no optionLabels entry`);
      continue;
    }
    for (const value of expected) {
      if (labels[value] === undefined) {
        errors.push(`option-labels: slot ${slotId} is missing a label for value "${value}"`);
      }
    }
    for (const labelled of Object.keys(labels)) {
      if (!expected.includes(labelled)) {
        errors.push(`option-labels: slot ${slotId} labels unknown value "${labelled}"`);
      }
    }
  }
  return errors;
}
