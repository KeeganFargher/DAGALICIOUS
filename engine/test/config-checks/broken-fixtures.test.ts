import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { checkConfig } from '../../src/bindings/index.js';
import { seedBindings } from '../helpers/seed-bindings.js';
import { seedSlots } from '../helpers/seed.js';

// Broken variants are built by cloning the healthy seed fixture and mutating exactly one
// thing, so each failing test names one check. Clones are narrowed through permissive Zod
// schemas — the tests hold to the same no-`any`, no-cast rules as production code.
const looseArray = z.array(z.record(z.string(), z.unknown()));
const looseRecord = z.record(z.string(), z.unknown());

function slots(mutate: (clone: Record<string, unknown>[]) => void): unknown {
  const clone = looseArray.parse(structuredClone(seedSlots));
  mutate(clone);
  return clone;
}

function bindings(mutate: (clone: Record<string, unknown>) => void): unknown {
  const clone = looseRecord.parse(structuredClone(seedBindings));
  mutate(clone);
  return clone;
}

function element(clone: Record<string, unknown>[], index: number): Record<string, unknown> {
  const item = clone[index];
  if (item === undefined) {
    throw new Error('fixture shape changed');
  }
  return item;
}

const healthy = { slots: seedSlots, bindings: seedBindings };

describe('config checks against broken fixtures', () => {
  it('the healthy seed fixture is clean', () => {
    expect(checkConfig(healthy)).toEqual([]);
  });

  it('check 1: a binding referencing an undefined slot id', () => {
    const broken = bindings((clone) => {
      const base = looseArray.parse(clone['base']);
      base.push({
        intent: 'ghost',
        component: 'radio-cards',
        slots: ['vehicle.colour'],
        copy: { prompt: 'Ghost' },
      });
      clone['base'] = base;
    });
    const problems = checkConfig({ slots: seedSlots, bindings: broken });
    expect(
      problems.some((p) => p.startsWith('binding-slot-refs:') && p.includes('vehicle.colour')),
    ).toBe(true);
  });

  it('check 2: an inherited base binding using a component outside the channel supports list', () => {
    const broken = bindings((clone) => {
      const channels = looseArray.parse(clone['channels']);
      // Web inherits vehicle-composite from base; dropping it from supports must fail even
      // though no explicit web override mentions the component.
      element(channels, 0)['supports'] = ['radio-cards', 'number-stepper'];
      clone['channels'] = channels;
    });
    const problems = checkConfig({ slots: seedSlots, bindings: broken });
    expect(
      problems.some(
        (p) =>
          p.startsWith('component-support:') &&
          p.includes('channel web') &&
          p.includes('vehicle-composite'),
      ),
    ).toBe(true);
  });

  it('check 3: a slot that a channel can never capture', () => {
    const broken = bindings((clone) => {
      const base = looseArray.parse(clone['base']);
      // Base drops vehicle.model; app/whatsapp overrides still cover it, so exactly the
      // inheriting channel (web) goes uncapturable.
      element(base, 0)['slots'] = ['vehicle.year', 'vehicle.make'];
      clone['base'] = base;
    });
    const problems = checkConfig({ slots: seedSlots, bindings: broken });
    expect(
      problems.some(
        (p) =>
          p.startsWith('channel-coverage:') &&
          p.includes('vehicle.model') &&
          p.includes('channel web'),
      ),
    ).toBe(true);
    expect(problems.some((p) => p.includes('channel app'))).toBe(false);
  });

  it('check 4: a dependency cycle (forward reference) in the slot graph', () => {
    const broken = slots((clone) => {
      element(clone, 0)['dependsOn'] = ['vehicle.model'];
    });
    const problems = checkConfig({ slots: broken, bindings: seedBindings });
    expect(problems.some((p) => p.startsWith('graph:') && p.includes('vehicle.model'))).toBe(true);
  });

  it('check 4: an optionsSource param that does not resolve to an ancestor', () => {
    const broken = slots((clone) => {
      element(clone, 1)['optionsSource'] = { endpoint: 'vehicle-makes', params: ['vehicle.usage'] };
    });
    const problems = checkConfig({ slots: broken, bindings: seedBindings });
    expect(problems.some((p) => p.startsWith('graph:') && p.includes('vehicle.usage'))).toBe(true);
  });

  it('check 5: a static-option slot with an incomplete label set', () => {
    const broken = bindings((clone) => {
      clone['optionLabels'] = { 'vehicle.usage': { private: 'Private use' } };
    });
    const problems = checkConfig({ slots: seedSlots, bindings: broken });
    expect(
      problems.some(
        (p) =>
          p.startsWith('option-labels:') && p.includes('vehicle.usage') && p.includes('commercial'),
      ),
    ).toBe(true);
  });

  it('override shape: overriding an intent that does not exist in base', () => {
    const broken = bindings((clone) => {
      const channels = looseArray.parse(clone['channels']);
      const app = element(channels, 1);
      const overrides = looseRecord.parse(app['overrides']);
      overrides['extras'] = [
        {
          intent: 'extras',
          component: 'radio-cards',
          slots: ['vehicle.usage'],
          copy: { prompt: 'Extras?' },
        },
      ];
      app['overrides'] = overrides;
      clone['channels'] = channels;
    });
    const problems = checkConfig({ slots: seedSlots, bindings: broken });
    expect(problems.some((p) => p.startsWith('override-shape:') && p.includes('extras'))).toBe(true);
  });

  it('config shape: malformed binding config is one loud error, not a crash', () => {
    const problems = checkConfig({ slots: seedSlots, bindings: { base: [] } });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^config-shape:/);
  });
});
