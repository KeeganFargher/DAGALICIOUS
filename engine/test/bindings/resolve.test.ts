import { describe, expect, it } from 'vitest';
import {
  bindingConfigSchema,
  NoBindingCoverageError,
  nextScreen,
  resolveChannelBindings,
  summarize,
  UnknownChannelError,
} from '../../src/bindings/index.js';
import {
  buildGraph,
  ConfigError,
  EMPTY_ANSWERS,
  frontier,
  submit,
} from '../../src/domain/index.js';
import { seedBindings } from '../helpers/seed-bindings.js';
import { seedSlots } from '../helpers/seed.js';

const graph = buildGraph(seedSlots);
const config = bindingConfigSchema.parse(seedBindings);

describe('resolveChannelBindings', () => {
  it('web inherits every base binding untouched', () => {
    const resolved = resolveChannelBindings(config, 'web');
    expect(resolved.map((b) => b.component)).toEqual([
      'vehicle-composite',
      'radio-cards',
      'number-stepper',
    ]);
  });

  it('app replaces the vehicle intent with a split, in position', () => {
    const resolved = resolveChannelBindings(config, 'app');
    expect(resolved.map((b) => b.component)).toEqual([
      'year-wheel',
      'make-model-search',
      'radio-cards',
      'number-stepper',
    ]);
  });

  it('whatsapp overrides every intent into single-slot bindings', () => {
    const resolved = resolveChannelBindings(config, 'whatsapp');
    expect(resolved.every((b) => b.slots.length === 1)).toBe(true);
    expect(resolved).toHaveLength(5);
  });

  it('rejects unknown channels', () => {
    expect(() => resolveChannelBindings(config, 'kiosk')).toThrowError(UnknownChannelError);
  });
});

describe('nextScreen', () => {
  it('web gets the composite covering year+make+model, with intra-binding dependencies allowed', () => {
    const screen = nextScreen(graph, config, 'web', EMPTY_ANSWERS);
    expect(screen?.component).toBe('vehicle-composite');
    expect(screen?.slots.map((slot) => slot.id)).toEqual([
      'vehicle.year',
      'vehicle.make',
      'vehicle.model',
    ]);
    // make's options endpoint is declared but unresolved: its param is captured by this
    // same screen, so the client interpolates as the user picks a year.
    const make = screen?.slots.find((slot) => slot.id === 'vehicle.make');
    expect(make?.options).toEqual({
      source: 'endpoint',
      endpoint: 'vehicle-makes',
      params: [{ slot: 'vehicle.year' }],
    });
  });

  it('the same answer state yields different screens per channel while the frontier is identical', () => {
    const screens = {
      web: nextScreen(graph, config, 'web', EMPTY_ANSWERS),
      app: nextScreen(graph, config, 'app', EMPTY_ANSWERS),
      whatsapp: nextScreen(graph, config, 'whatsapp', EMPTY_ANSWERS),
    };
    expect(screens.web?.component).toBe('vehicle-composite');
    expect(screens.app?.component).toBe('year-wheel');
    expect(screens.whatsapp?.component).toBe('wa-text');
    // Channel never touches the domain: one frontier, three renderings.
    expect(frontier(graph, EMPTY_ANSWERS)).toEqual(['vehicle.year', 'vehicle.usage']);
  });

  it('app advances through its split and interpolates resolved options endpoints', () => {
    const answers = submit(graph, EMPTY_ANSWERS, { 'vehicle.year': 2021 });
    const screen = nextScreen(graph, config, 'app', answers);
    expect(screen?.component).toBe('make-model-search');
    const make = screen?.slots.find((slot) => slot.id === 'vehicle.make');
    expect(make?.options).toEqual({
      source: 'endpoint',
      endpoint: 'vehicle-makes',
      params: [{ slot: 'vehicle.year', value: 2021 }],
      href: '/options/vehicle-makes?vehicle.year=2021',
    });
  });

  it('carries copy-only overrides', () => {
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
    });
    expect(nextScreen(graph, config, 'web', answers)?.copy.prompt).toBe('How is the vehicle used?');
    expect(nextScreen(graph, config, 'app', answers)?.copy.prompt).toBe(
      'Mostly personal trips, or work?',
    );
  });

  it('labels static options from the shared copy table', () => {
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
    });
    const screen = nextScreen(graph, config, 'whatsapp', answers);
    expect(screen?.component).toBe('wa-buttons');
    expect(screen?.slots[0]?.options).toEqual({
      source: 'static',
      options: [
        { value: 'private', label: 'Private use' },
        { value: 'commercial', label: 'Business use' },
      ],
    });
  });

  it('returns undefined when the quote is complete', () => {
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
      'vehicle.usage': 'private',
    });
    expect(nextScreen(graph, config, 'web', answers)).toBeUndefined();
  });

  it('throws NoBindingCoverageError when the frontier has no renderable binding', () => {
    const gappy = bindingConfigSchema.parse({
      ...seedBindings,
      base: seedBindings.base.filter((binding) => binding.intent !== 'trailers'),
      channels: seedBindings.channels.map((channel) => ({
        ...channel,
        overrides: Object.fromEntries(
          Object.entries(channel.overrides).filter(([intent]) => intent !== 'trailers'),
        ),
      })),
    });
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
      'vehicle.usage': 'commercial',
    });
    const attempt = (): unknown => nextScreen(graph, gappy, 'web', answers);
    expect(attempt).toThrowError(NoBindingCoverageError);
    expect(attempt).toThrowError(/trailer\.count/);
  });

  it('throws when a resolved binding uses an unsupported component instead of degrading', () => {
    const broken = bindingConfigSchema.parse({
      ...seedBindings,
      channels: seedBindings.channels.map((channel) =>
        channel.id === 'web' ? { ...channel, supports: ['radio-cards', 'number-stepper'] } : channel,
      ),
    });
    expect(() => nextScreen(graph, broken, 'web', EMPTY_ANSWERS)).toThrowError(ConfigError);
  });

  it('missing option labels are a thrown ConfigError, not a value-as-label fallback', () => {
    const unlabelled = bindingConfigSchema.parse({ ...seedBindings, optionLabels: {} });
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
    });
    expect(() => nextScreen(graph, unlabelled, 'web', answers)).toThrowError(
      /no optionLabels entry/,
    );
  });
});

describe('summarize', () => {
  it('reports complete/active/upcoming/skipped per resolved binding', () => {
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
      'vehicle.usage': 'private',
    });
    const items = summarize(graph, config, 'web', answers);
    expect(items.map((item) => [item.intent, item.state])).toEqual([
      ['vehicle', 'complete'],
      ['usage', 'complete'],
      ['trailers', 'skipped'],
    ]);
  });

  it('marks the nextScreen binding as active and includes answered values for edit UIs', () => {
    const answers = submit(graph, EMPTY_ANSWERS, { 'vehicle.year': 2021 });
    const items = summarize(graph, config, 'app', answers);
    expect(items.map((item) => [item.component, item.state])).toEqual([
      ['year-wheel', 'complete'],
      ['make-model-search', 'active'],
      ['radio-cards', 'upcoming'],
      ['number-stepper', 'upcoming'],
    ]);
    expect(items[0]?.slots[0]?.value).toBe(2021);
  });
});
