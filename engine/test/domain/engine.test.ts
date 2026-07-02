import { describe, expect, it } from 'vitest';
import {
  BadRequestError,
  EMPTY_ANSWERS,
  EligibilityError,
  UnknownSlotError,
  ValueError,
  buildGraph,
  changeAnswer,
  frontier,
  isComplete,
  progress,
  slotStatuses,
  submit,
} from '../../src/domain/index.js';
import { seedSlots } from '../helpers/seed.js';

const graph = buildGraph(seedSlots);

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('frontier', () => {
  it('offers every dependency-free slot from the empty state, in declaration order', () => {
    expect(frontier(graph, EMPTY_ANSWERS)).toEqual(['vehicle.year', 'vehicle.usage']);
  });

  it('advances as dependencies resolve mid-flow', () => {
    const answers = submit(graph, EMPTY_ANSWERS, { 'vehicle.year': 2021 });
    expect(frontier(graph, answers)).toEqual(['vehicle.make', 'vehicle.usage']);
  });

  it('skips conditionally-unrequired slots instead of offering them', () => {
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
      'vehicle.usage': 'private',
    });
    expect(frontier(graph, answers)).toEqual([]);
    expect(slotStatuses(graph, answers).get('trailer.count')).toBe('skipped');
    expect(isComplete(graph, answers)).toBe(true);
  });

  it('keeps conditionally-required slots pending when the condition holds', () => {
    const answers = submit(graph, EMPTY_ANSWERS, { 'vehicle.usage': 'commercial' });
    expect(frontier(graph, answers)).toEqual(['vehicle.year', 'trailer.count']);
    expect(isComplete(graph, answers)).toBe(false);
  });

  it('re-opens invalidated slots after an upstream change', () => {
    const complete = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
      'vehicle.usage': 'private',
    });
    const changed = changeAnswer(graph, complete, 'vehicle.year', 2015);
    expect(frontier(graph, changed.answers)).toEqual(['vehicle.make']);
    expect(slotStatuses(graph, changed.answers).get('vehicle.model')).toBe('blocked');
    expect(isComplete(graph, changed.answers)).toBe(false);
  });
});

describe('submit batch semantics', () => {
  it('resolves intra-batch dependencies: {year, make, model} from the empty state', () => {
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
    });
    expect(answers).toEqual({
      'vehicle.year': 2021,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
    });
  });

  it('resolves intra-batch requiredness: trailer.count alongside the usage that requires it', () => {
    const answers = submit(graph, EMPTY_ANSWERS, {
      'vehicle.usage': 'commercial',
      'trailer.count': 2,
    });
    expect(answers['trailer.count']).toBe(2);
  });

  it('rejects out-of-order single submission with the blocked slot named', () => {
    const error = thrownBy(() => submit(graph, EMPTY_ANSWERS, { 'vehicle.model': 'Hilux' }));
    expect(error).toBeInstanceOf(EligibilityError);
    if (error instanceof EligibilityError) {
      expect(error.slot).toBe('vehicle.model');
      expect(error.reason).toBe('blocked');
    }
  });

  it('rejects answering a slot the flow has skipped', () => {
    const error = thrownBy(() =>
      submit(graph, EMPTY_ANSWERS, { 'vehicle.usage': 'private', 'trailer.count': 1 }),
    );
    expect(error).toBeInstanceOf(EligibilityError);
    if (error instanceof EligibilityError) {
      expect(error.slot).toBe('trailer.count');
      expect(error.reason).toBe('skipped');
    }
  });

  it('applies nothing when any value in the batch is invalid, and names every offender', () => {
    const before = submit(graph, EMPTY_ANSWERS, { 'vehicle.year': 2021 });
    const error = thrownBy(() =>
      submit(graph, before, { 'vehicle.make': 'Toyota', 'vehicle.usage': 'fleet' }),
    );
    expect(error).toBeInstanceOf(ValueError);
    if (error instanceof ValueError) {
      expect(error.issues.map((issue) => issue.slot)).toEqual(['vehicle.usage']);
    }
    // `submit` is pure: the failed call returned nothing, so `before` is still the state.
    expect(before).toEqual({ 'vehicle.year': 2021 });
    expect(frontier(graph, before)).toEqual(['vehicle.make', 'vehicle.usage']);
  });

  it('collects every invalid value in one error', () => {
    const error = thrownBy(() =>
      submit(graph, EMPTY_ANSWERS, { 'vehicle.year': 1900, 'vehicle.usage': 'fleet' }),
    );
    expect(error).toBeInstanceOf(ValueError);
    if (error instanceof ValueError) {
      expect(error.issues.map((issue) => issue.slot)).toEqual(['vehicle.year', 'vehicle.usage']);
    }
  });

  it('rejects an already-answered slot', () => {
    const answers = submit(graph, EMPTY_ANSWERS, { 'vehicle.year': 2021 });
    const error = thrownBy(() => submit(graph, answers, { 'vehicle.year': 2022 }));
    expect(error).toBeInstanceOf(EligibilityError);
    if (error instanceof EligibilityError) {
      expect(error.reason).toBe('already-answered');
    }
  });

  it('rejects an empty batch', () => {
    expect(() => submit(graph, EMPTY_ANSWERS, {})).toThrowError(BadRequestError);
  });

  it('rejects unknown slot ids', () => {
    const error = thrownBy(() => submit(graph, EMPTY_ANSWERS, { 'vehicle.colour': 'red' }));
    expect(error).toBeInstanceOf(UnknownSlotError);
    if (error instanceof UnknownSlotError) {
      expect(error.slots).toEqual(['vehicle.colour']);
    }
  });
});

describe('changeAnswer invalidation', () => {
  const complete = submit(graph, EMPTY_ANSWERS, {
    'vehicle.year': 2021,
    'vehicle.make': 'Toyota',
    'vehicle.model': 'Hilux',
    'vehicle.usage': 'commercial',
    'trailer.count': 2,
  });

  it('deletes transitive dependents and reports them in flow order', () => {
    const changed = changeAnswer(graph, complete, 'vehicle.year', 2015);
    expect(changed.invalidated).toEqual(['vehicle.make', 'vehicle.model']);
    expect(changed.answers).toEqual({
      'vehicle.year': 2015,
      'vehicle.usage': 'commercial',
      'trailer.count': 2,
    });
  });

  it('deletes nothing when a leaf changes', () => {
    const changed = changeAnswer(graph, complete, 'vehicle.model', 'Fortuner');
    expect(changed.invalidated).toEqual([]);
    expect(changed.answers['vehicle.model']).toBe('Fortuner');
    expect(isComplete(graph, changed.answers)).toBe(true);
  });

  it('destroys downstream answers even when the requiredness gate flips them to skipped', () => {
    const changed = changeAnswer(graph, complete, 'vehicle.usage', 'private');
    expect(changed.invalidated).toEqual(['trailer.count']);
    // trailer.count is gone AND now skipped — a stale "2 trailers" is impossible to retain.
    expect(changed.answers['trailer.count']).toBeUndefined();
    expect(slotStatuses(graph, changed.answers).get('trailer.count')).toBe('skipped');
    expect(isComplete(graph, changed.answers)).toBe(true);
  });

  it('is destructive even when re-submitting the identical value', () => {
    const changed = changeAnswer(graph, complete, 'vehicle.year', 2021);
    expect(changed.invalidated).toEqual(['vehicle.make', 'vehicle.model']);
  });

  it('rejects changing a slot that was never answered', () => {
    const error = thrownBy(() => changeAnswer(graph, EMPTY_ANSWERS, 'vehicle.year', 2020));
    expect(error).toBeInstanceOf(EligibilityError);
    if (error instanceof EligibilityError) {
      expect(error.reason).toBe('never-answered');
    }
  });

  it('re-parses the new value and rejects invalid ones without touching state', () => {
    expect(() => changeAnswer(graph, complete, 'vehicle.year', 1900)).toThrowError(ValueError);
    expect(complete['vehicle.year']).toBe(2021);
  });
});

describe('progress', () => {
  it('counts statuses over the whole graph', () => {
    const answers = submit(graph, EMPTY_ANSWERS, { 'vehicle.year': 2021, 'vehicle.usage': 'private' });
    expect(progress(graph, answers)).toEqual({
      answered: 2,
      skipped: 1,
      open: 1,
      blocked: 1,
      total: 5,
    });
  });
});
