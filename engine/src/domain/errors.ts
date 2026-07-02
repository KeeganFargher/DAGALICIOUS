import type { SlotId } from './ids.js';

// Configuration is wrong: the process should never have booted / the config-check suite
// must fail. Never thrown in response to user input.
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export interface SlotIssue {
  readonly slot: SlotId;
  readonly message: string;
}

// One or more submitted values failed their slot schema. Carries every offending slot so the
// HTTP layer can return them all at once instead of drip-feeding failures.
export class ValueError extends Error {
  readonly issues: readonly SlotIssue[];

  constructor(issues: readonly SlotIssue[]) {
    super(`invalid value for ${issues.map((issue) => issue.slot).join(', ')}`);
    this.name = 'ValueError';
    this.issues = issues;
  }
}

export type EligibilityReason = 'already-answered' | 'blocked' | 'skipped' | 'never-answered';

// The value may be fine but the flow state forbids the operation (answering out of order,
// answering a skipped slot, changing a slot that was never answered).
export class EligibilityError extends Error {
  readonly slot: SlotId;
  readonly reason: EligibilityReason;

  constructor(slot: SlotId, reason: EligibilityReason) {
    super(`slot ${slot} is not eligible: ${reason}`);
    this.name = 'EligibilityError';
    this.slot = slot;
    this.reason = reason;
  }
}

export class UnknownSlotError extends Error {
  readonly slots: readonly SlotId[];

  constructor(slots: readonly SlotId[]) {
    super(`unknown slot ${slots.join(', ')}`);
    this.name = 'UnknownSlotError';
    this.slots = slots;
  }
}

// Request shape errors that are not about any particular slot (e.g. an empty batch).
export class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}
