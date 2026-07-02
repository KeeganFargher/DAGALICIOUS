import { describe, expect, it } from 'vitest';
import { checkConfig } from '../../src/bindings/index.js';
import { seedBindings } from '../helpers/seed-bindings.js';
import { seedSlots } from '../helpers/seed.js';

// Broken variants are handwritten `unknown` literals (checkConfig's real input type): each
// one mutates exactly one thing about the healthy seed fixture so a failure names one check.
function slots(mutate: (clone: Record<string, unknown>[]) => void): unknown {
  const clone: Record<string, unknown>[] = JSON.parse(JSON.stringify(seedSlots));
  mutate(clone);
  return clone;
}

function bindings(mutate: (clone: Record<string, unknown>) => void): unknown {
  const clone: Record<string, unknown> = JSON.parse(JSON.stringify(seedBindings));
  mutate(clone);
  return clone;
}

const healthy = { slots: seedSlots, bindings: seedBindings };

describe('config checks against broken fixtures', () => {
  it('the healthy seed fixture is clean', () => {
    expect(checkConfig(healthy)).toEqual([]);
  });

  it('check 1: a binding referencing an undefined slot id', () => {
    const broken = bindings((clone) => {
      const base = clone['base'];
      if (!Array.isArray(base)) throw new Error('fixture shape changed');
      base.push({
        intent: 'ghost',
        component: 'radio-cards',
        slots: ['vehicle.colour'],
        copy: { prompt: 'Ghost' },
      });
    });
    const problems = checkConfig({ slots: seedSlots, bindings: broken });
    expect(problems.some((p) => p.startsWith('binding-slot-refs:') && p.includes('vehicle.colour'))).toBe(
      true,
    );
  });

  it('check 2: an inherited base binding using a component outside the channel supports list', () => {
    const broken = bindings((clone) => {
      const channels = clone['channels'];
      if (!Array.isArray(channels)) throw new Error('fixture shape changed');
      const web = channels[0];
      if (typeof web !== 'object' || web === null) throw new Error('fixture shape changed');
      // Web inherits vehicle-composite from base; dropping it from supports must fail even
      // though no explicit web override mentions the component.
      Object.assign(web, { supports: ['radio-cards', 'number-stepper'] });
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
      const base = clone['base'];
      if (!Array.isArray(base)) throw new Error('fixture shape changed');
      const vehicle = base[0];
      if (typeof vehicle !== 'object' || vehicle === null) throw new Error('fixture shape changed');
      // Base drops vehicle.model; app/whatsapp overrides still cover it, so exactly the
      // inheriting channel (web) goes uncapturable.
      Object.assign(vehicle, { slots: ['vehicle.year', 'vehicle.make'] });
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
      const year = clone[0];
      if (year === undefined) throw new Error('fixture shape changed');
      year['dependsOn'] = ['vehicle.model'];
    });
    const problems = checkConfig({ slots: broken, bindings: seedBindings });
    expect(problems.some((p) => p.startsWith('graph:') && p.includes('vehicle.model'))).toBe(true);
  });

  it('check 4: an optionsSource param that does not resolve to an ancestor', () => {
    const broken = slots((clone) => {
      const make = clone[1];
      if (make === undefined) throw new Error('fixture shape changed');
      make['optionsSource'] = { endpoint: 'vehicle-makes', params: ['vehicle.usage'] };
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
        (p) => p.startsWith('option-labels:') && p.includes('vehicle.usage') && p.includes('commercial'),
      ),
    ).toBe(true);
  });

  it('override shape: overriding an intent that does not exist in base', () => {
    const broken = bindings((clone) => {
      const channels = clone['channels'];
      if (!Array.isArray(channels)) throw new Error('fixture shape changed');
      const app = channels[1];
      if (typeof app !== 'object' || app === null || !('overrides' in app))
        throw new Error('fixture shape changed');
      const overrides = app.overrides;
      if (typeof overrides !== 'object' || overrides === null) throw new Error('fixture shape changed');
      Object.assign(overrides, {
        extras: [
          {
            intent: 'extras',
            component: 'radio-cards',
            slots: ['vehicle.usage'],
            copy: { prompt: 'Extras?' },
          },
        ],
      });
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
