import { describe, expect, it } from 'vitest';
import { buildGraph, ConfigError, transitiveDependentsOf } from '../../src/domain/index.js';
import { seedSlots } from '../helpers/seed.js';

function slot(overrides: Record<string, unknown>): Record<string, unknown> {
  return { constraints: { kind: 'int', min: 0, max: 10 }, dependsOn: [], ...overrides };
}

describe('buildGraph', () => {
  it('builds the seed fixture and derives answer schemas', () => {
    const graph = buildGraph(seedSlots);
    expect(graph.slots.map((s) => s.id)).toEqual([
      'vehicle.year',
      'vehicle.make',
      'vehicle.model',
      'vehicle.usage',
      'trailer.count',
    ]);
    expect(graph.byId.get('vehicle.year')?.schema.safeParse(2020).success).toBe(true);
    expect(graph.byId.get('vehicle.year')?.schema.safeParse(1979).success).toBe(false);
    expect(graph.byId.get('vehicle.usage')?.schema.safeParse('fleet').success).toBe(false);
  });

  it('rejects duplicate slot ids', () => {
    expect(() => buildGraph([slot({ id: 'a.b' }), slot({ id: 'a.b' })])).toThrowError(ConfigError);
    expect(() => buildGraph([slot({ id: 'a.b' }), slot({ id: 'a.b' })])).toThrowError(
      /duplicate slot id a\.b/,
    );
  });

  it('rejects self-dependency', () => {
    expect(() => buildGraph([slot({ id: 'a.b', dependsOn: ['a.b'] })])).toThrowError(
      /depends on itself/,
    );
  });

  it('rejects forward or dangling dependencies, which is what makes cycles unrepresentable', () => {
    // a.b -> a.c -> a.b would need a.b to reference a.c before a.c is declared.
    expect(() =>
      buildGraph([slot({ id: 'a.b', dependsOn: ['a.c'] }), slot({ id: 'a.c', dependsOn: ['a.b'] })]),
    ).toThrowError(/a\.b depends on a\.c, which is not declared before it/);
    expect(() => buildGraph([slot({ id: 'a.b', dependsOn: ['ghost.slot'] })])).toThrowError(
      ConfigError,
    );
  });

  it('rejects a dependency listed twice', () => {
    expect(() =>
      buildGraph([slot({ id: 'a.b' }), slot({ id: 'a.c', dependsOn: ['a.b', 'a.b'] })]),
    ).toThrowError(/lists a dependency twice/);
  });

  it('rejects requiredWhen over a slot that is not a declared dependency', () => {
    expect(() =>
      buildGraph([
        slot({ id: 'a.b' }),
        slot({ id: 'a.c', requiredWhen: { kind: 'equals', slot: 'a.b', value: 1 } }),
      ]),
    ).toThrowError(/requiredWhen reads a\.b, which is not a declared dependency/);
  });

  it('rejects optionsSource params that are not ancestors', () => {
    expect(() =>
      buildGraph([
        slot({ id: 'a.b' }),
        slot({ id: 'a.c', optionsSource: { endpoint: 'things', params: ['a.b'] } }),
      ]),
    ).toThrowError(/optionsSource param a\.b is not a transitive dependency/);
  });

  it('accepts optionsSource params that are transitive (not direct) dependencies', () => {
    const graph = buildGraph(seedSlots);
    expect(graph.byId.get('vehicle.model')?.optionsSource?.params).toEqual([
      'vehicle.year',
      'vehicle.make',
    ]);
  });

  it('rejects incoherent constraints at load', () => {
    expect(() =>
      buildGraph([slot({ id: 'a.b', constraints: { kind: 'int', min: 5, max: 1 } })]),
    ).toThrowError(/min 5 exceeds max 1/);
    expect(() =>
      buildGraph([
        slot({ id: 'a.b', constraints: { kind: 'text', minLength: 1, maxLength: 5, pattern: '(' } }),
      ]),
    ).toThrowError(/pattern does not compile/);
    expect(() =>
      buildGraph([slot({ id: 'a.b', constraints: { kind: 'enum', values: ['x', 'x'] } })]),
    ).toThrowError(/enum values contain duplicates/);
  });

  it('rejects non-namespaced slot ids at the Zod boundary', () => {
    expect(() => buildGraph([slot({ id: 'year' })])).toThrowError(/dot-namespaced/);
  });

  it('computes transitive dependents in declaration order', () => {
    const graph = buildGraph(seedSlots);
    expect(transitiveDependentsOf(graph, 'vehicle.year')).toEqual(['vehicle.make', 'vehicle.model']);
    expect(transitiveDependentsOf(graph, 'vehicle.model')).toEqual([]);
    expect(transitiveDependentsOf(graph, 'vehicle.usage')).toEqual(['trailer.count']);
  });
});
