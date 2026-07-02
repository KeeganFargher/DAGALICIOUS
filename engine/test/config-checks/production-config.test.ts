import { describe, expect, it } from 'vitest';
import { quotingBindings } from '../../config/bindings.js';
import { slotConfig } from '../../config/slots.js';
import { checkConfig, resolveChannelBindings } from '../../src/bindings/index.js';
import { loadQuotingConfig } from '../../src/config/load.js';

// The CI gate: if this file fails, the config is undeployable — the API refuses to boot on
// the same checks.
describe('production config', () => {
  it('passes every config check', () => {
    expect(checkConfig({ slots: slotConfig, bindings: quotingBindings })).toEqual([]);
  });

  it('loads into a runtime with the full 24-slot flow', () => {
    const runtime = loadQuotingConfig();
    expect(runtime.graph.slots).toHaveLength(24);
    expect(runtime.bindings.channels.map((channel) => channel.id)).toEqual([
      'web',
      'app',
      'whatsapp',
    ]);
  });

  it('whatsapp resolves every intent into single-slot bindings covering all 24 slots', () => {
    const runtime = loadQuotingConfig();
    const resolved = resolveChannelBindings(runtime.bindings, 'whatsapp');
    expect(resolved.every((binding) => binding.slots.length === 1)).toBe(true);
    expect(resolved).toHaveLength(24);
  });

  it('web inherits the base bindings untouched', () => {
    const runtime = loadQuotingConfig();
    const resolved = resolveChannelBindings(runtime.bindings, 'web');
    expect(resolved).toEqual(runtime.bindings.base);
  });
});
