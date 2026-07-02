import type { z } from 'zod';
import { mustGet } from '../shared/maps.js';
import type { AnswerMap, AnswerPrimitive } from './answers.js';
import {
  BadRequestError,
  EligibilityError,
  UnknownSlotError,
  ValueError,
  type EligibilityReason,
  type SlotIssue,
} from './errors.js';
import { transitiveDependentsOf, type SlotGraph } from './graph.js';
import type { SlotId } from './ids.js';
import { isRequired } from './requirement.js';

export type SlotStatus = 'answered' | 'open' | 'skipped' | 'blocked';

// A skipped dependency counts as resolved for its dependents. Without this, skipping
// vehicle.year (because the vehicle came from eNaTIS) would leave vehicle.make blocked
// forever and the quote could never complete; with it, whole conditional groups cascade
// into "skipped" together.
export function slotStatuses(graph: SlotGraph, answers: AnswerMap): ReadonlyMap<SlotId, SlotStatus> {
  const statuses = new Map<SlotId, SlotStatus>();
  for (const slot of graph.slots) {
    if (answers[slot.id] !== undefined) {
      statuses.set(slot.id, 'answered');
      continue;
    }
    const dependenciesResolved = slot.dependsOn.every((dep) => {
      const status = mustGet(statuses, dep, 'slotStatuses');
      return status === 'answered' || status === 'skipped';
    });
    if (!dependenciesResolved) {
      statuses.set(slot.id, 'blocked');
      continue;
    }
    if (slot.requiredWhen !== undefined && !isRequired(slot.requiredWhen, answers)) {
      statuses.set(slot.id, 'skipped');
      continue;
    }
    statuses.set(slot.id, 'open');
  }
  return statuses;
}

// The only question the graph answers: which slots are askable right now.
export function frontier(graph: SlotGraph, answers: AnswerMap): readonly SlotId[] {
  const statuses = slotStatuses(graph, answers);
  return graph.slots
    .filter((slot) => mustGet(statuses, slot.id, 'frontier') === 'open')
    .map((slot) => slot.id);
}

export function isComplete(graph: SlotGraph, answers: AnswerMap): boolean {
  const statuses = slotStatuses(graph, answers);
  return graph.slots.every((slot) => {
    const status = mustGet(statuses, slot.id, 'isComplete');
    return status === 'answered' || status === 'skipped';
  });
}

export interface Progress {
  readonly answered: number;
  readonly skipped: number;
  readonly open: number;
  readonly blocked: number;
  readonly total: number;
}

export function progress(graph: SlotGraph, answers: AnswerMap): Progress {
  const statuses = slotStatuses(graph, answers);
  const counts = { answered: 0, skipped: 0, open: 0, blocked: 0 };
  for (const slot of graph.slots) {
    counts[mustGet(statuses, slot.id, 'progress')] += 1;
  }
  return { ...counts, total: graph.slots.length };
}

function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'invalid value';
}

function ineligibilityReason(status: Exclude<SlotStatus, 'open'>): EligibilityReason {
  switch (status) {
    case 'answered':
      return 'already-answered';
    case 'blocked':
      return 'blocked';
    case 'skipped':
      return 'skipped';
  }
}

// Batch submission is what lets a caller answer {year, make, model} in one go regardless of
// how the values were gathered upstream. Two-phase by design:
//   A. parse every value first — a batch with one bad value must change nothing;
//   B. apply in declaration (= topological) order, requiring each slot to be `open` against
//      the draft at its turn — an intra-batch dependency is applied before its dependent, so
//      eligibility and requiredness (which may hinge on a value from this very batch, e.g.
//      trailer.count needing usage=commercial) are evaluated against real values.
export function submit(
  graph: SlotGraph,
  answers: AnswerMap,
  batch: Readonly<Record<string, unknown>>,
): AnswerMap {
  const entries = Object.entries(batch);
  if (entries.length === 0) {
    throw new BadRequestError('empty batch: submit at least one answer');
  }
  const unknown = entries.map(([id]) => id).filter((id) => !graph.byId.has(id));
  if (unknown.length > 0) {
    throw new UnknownSlotError(unknown);
  }

  const issues: SlotIssue[] = [];
  const parsed = new Map<SlotId, AnswerPrimitive>();
  for (const [id, raw] of entries) {
    const definition = mustGet(graph.byId, id, 'submit');
    const result = definition.schema.safeParse(raw);
    if (result.success) {
      parsed.set(id, result.data);
    } else {
      issues.push({ slot: id, message: firstIssueMessage(result.error) });
    }
  }
  if (issues.length > 0) {
    throw new ValueError(issues);
  }

  let draft = answers;
  for (const slot of graph.slots) {
    const value = parsed.get(slot.id);
    if (value === undefined) {
      continue;
    }
    const status = mustGet(slotStatuses(graph, draft), slot.id, 'submit');
    if (status !== 'open') {
      throw new EligibilityError(slot.id, ineligibilityReason(status));
    }
    draft = { ...draft, [slot.id]: value };
  }
  return draft;
}

export interface ChangeResult {
  readonly answers: AnswerMap;
  readonly invalidated: readonly SlotId[];
}

// Invalidation is deliberately destructive and unconditional: even re-submitting the same
// value wipes downstream answers. Predictability beats cleverness here — "did my edit keep
// my later answers?" must never depend on value equality semantics.
export function changeAnswer(
  graph: SlotGraph,
  answers: AnswerMap,
  id: string,
  value: unknown,
): ChangeResult {
  const definition = graph.byId.get(id);
  if (definition === undefined) {
    throw new UnknownSlotError([id]);
  }
  if (answers[id] === undefined) {
    throw new EligibilityError(id, 'never-answered');
  }
  const result = definition.schema.safeParse(value);
  if (!result.success) {
    throw new ValueError([{ slot: id, message: firstIssueMessage(result.error) }]);
  }

  const invalidated = transitiveDependentsOf(graph, id).filter(
    (dependent) => answers[dependent] !== undefined,
  );
  const dropped = new Set(invalidated);
  const next: Record<string, AnswerPrimitive> = {};
  for (const slot of graph.slots) {
    if (slot.id === id) {
      next[slot.id] = result.data;
      continue;
    }
    const existing = answers[slot.id];
    if (existing !== undefined && !dropped.has(slot.id)) {
      next[slot.id] = existing;
    }
  }
  return { answers: next, invalidated };
}
