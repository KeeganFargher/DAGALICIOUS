import { quotingBindings } from '../../config/bindings.js';
import { slotConfig } from '../../config/slots.js';
import {
  bindingConfigSchema,
  checkConfig,
  type BindingConfig,
} from '../bindings/index.js';
import { buildGraph, ConfigError, type SlotGraph } from '../domain/index.js';

export interface QuotingRuntime {
  readonly graph: SlotGraph;
  readonly bindings: BindingConfig;
}

// Boot-time gate: the full config-check suite runs before the process serves anything, so a
// config defect can only ever be a failed boot / failed CI run — never a degraded runtime.
export function loadQuotingConfig(): QuotingRuntime {
  const problems = checkConfig({ slots: slotConfig, bindings: quotingBindings });
  if (problems.length > 0) {
    throw new ConfigError(`quoting config is broken:\n- ${problems.join('\n- ')}`);
  }
  return {
    graph: buildGraph(slotConfig),
    bindings: bindingConfigSchema.parse(quotingBindings),
  };
}
