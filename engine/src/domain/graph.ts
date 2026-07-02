import { z } from 'zod';
import { mustGet } from '../shared/maps.js';
import { answerSchemaFor, assertCoherent } from './constraints.js';
import { ConfigError } from './errors.js';
import type { SlotId } from './ids.js';
import { requirementSlot } from './requirement.js';
import { slotSpecSchema, type SlotDefinition } from './slot.js';

export const slotConfigSchema = z.array(slotSpecSchema).min(1);

export interface SlotGraph {
  // Declaration order doubles as the canonical topological order (enforced below), so every
  // walk over `slots` visits dependencies before dependents.
  readonly slots: readonly SlotDefinition[];
  readonly byId: ReadonlyMap<SlotId, SlotDefinition>;
  readonly directDependents: ReadonlyMap<SlotId, readonly SlotId[]>;
}

function transitiveDependenciesOf(
  id: SlotId,
  byId: ReadonlyMap<SlotId, SlotDefinition>,
): ReadonlySet<SlotId> {
  const seen = new Set<SlotId>();
  const queue = [...mustGet(byId, id, 'transitiveDependenciesOf').dependsOn];
  while (queue.length > 0) {
    const next = queue.pop();
    if (next === undefined || seen.has(next)) {
      continue;
    }
    seen.add(next);
    queue.push(...mustGet(byId, next, 'transitiveDependenciesOf').dependsOn);
  }
  return seen;
}

// Config enters the engine here, so this is a Zod boundary (rule: parse at every boundary).
// Dependencies must be declared before dependents: one authoring rule that both keeps config
// readable and makes cycles unrepresentable — a cycle would require some edge to point at a
// later (or missing) declaration, which is rejected on the spot.
export function buildGraph(rawSpecs: unknown): SlotGraph {
  const specs = slotConfigSchema.parse(rawSpecs);

  const slots: SlotDefinition[] = [];
  const byId = new Map<SlotId, SlotDefinition>();
  const directDependents = new Map<SlotId, SlotId[]>();

  for (const spec of specs) {
    if (byId.has(spec.id)) {
      throw new ConfigError(`duplicate slot id ${spec.id}`);
    }
    if (new Set(spec.dependsOn).size !== spec.dependsOn.length) {
      throw new ConfigError(`slot ${spec.id} lists a dependency twice`);
    }
    for (const dep of spec.dependsOn) {
      if (dep === spec.id) {
        throw new ConfigError(`slot ${spec.id} depends on itself`);
      }
      if (!byId.has(dep)) {
        throw new ConfigError(
          `slot ${spec.id} depends on ${dep}, which is not declared before it — ` +
            'declare dependencies first; a cycle is impossible to declare under this rule',
        );
      }
    }
    assertCoherent(spec.constraints, spec.id);
    if (spec.requiredWhen !== undefined) {
      const gate = requirementSlot(spec.requiredWhen);
      if (!spec.dependsOn.includes(gate)) {
        throw new ConfigError(
          `slot ${spec.id} requiredWhen reads ${gate}, which is not a declared dependency — ` +
            'requiredness must be resolvable exactly when dependencies are',
        );
      }
    }

    const definition: SlotDefinition = { ...spec, schema: answerSchemaFor(spec.constraints) };
    byId.set(spec.id, definition);
    slots.push(definition);
    directDependents.set(spec.id, []);

    if (spec.optionsSource !== undefined) {
      const ancestors = transitiveDependenciesOf(spec.id, byId);
      for (const param of spec.optionsSource.params) {
        if (!ancestors.has(param)) {
          throw new ConfigError(
            `slot ${spec.id} optionsSource param ${param} is not a transitive dependency — ` +
              'parameterized options are graph structure, so every param must be an ancestor',
          );
        }
      }
    }

    for (const dep of spec.dependsOn) {
      mustGet(directDependents, dep, 'buildGraph dependents').push(spec.id);
    }
  }

  return { slots, byId, directDependents };
}

// Invalidation needs "everything downstream of X", in declaration order so error messages
// and invalidation lists read in flow order.
export function transitiveDependentsOf(graph: SlotGraph, id: SlotId): readonly SlotId[] {
  const seen = new Set<SlotId>();
  const queue = [...mustGet(graph.directDependents, id, 'transitiveDependentsOf')];
  while (queue.length > 0) {
    const next = queue.pop();
    if (next === undefined || seen.has(next)) {
      continue;
    }
    seen.add(next);
    queue.push(...mustGet(graph.directDependents, next, 'transitiveDependentsOf'));
  }
  return graph.slots.filter((slot) => seen.has(slot.id)).map((slot) => slot.id);
}
