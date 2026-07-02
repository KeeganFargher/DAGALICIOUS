import type { SlotId } from '../domain/index.js';

// The caller named a channel this deployment does not serve. A request-level error (the
// header is client input), not a config error.
export class UnknownChannelError extends Error {
  readonly channel: string;

  constructor(channel: string) {
    super(`unknown channel: ${channel}`);
    this.name = 'UnknownChannelError';
    this.channel = channel;
  }
}

// The frontier is non-empty but no resolved binding can render any of it. This is a config
// gap that the config-check suite exists to catch before deploy; at runtime it is a hard
// stop, never a generic-component fallback.
export class NoBindingCoverageError extends Error {
  readonly channel: string;
  readonly openSlots: readonly SlotId[];

  constructor(channel: string, openSlots: readonly SlotId[]) {
    super(
      `channel ${channel} has no binding covering open slots: ${openSlots.join(', ')} — ` +
        'fix the binding config; there is deliberately no fallback component',
    );
    this.name = 'NoBindingCoverageError';
    this.channel = channel;
    this.openSlots = openSlots;
  }
}
