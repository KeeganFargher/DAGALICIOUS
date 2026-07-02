import {
  ConfigError,
  frontier,
  slotStatuses,
  type AnswerMap,
  type AnswerPrimitive,
  type SlotConstraints,
  type SlotDefinition,
  type SlotGraph,
  type SlotId,
  type SlotStatus,
} from '../domain/index.js';
import { mustGet } from '../shared/maps.js';
import type {
  Binding,
  BindingConfig,
  BindingCopy,
  ChannelConfig,
  ChannelId,
} from './binding.js';
import { NoBindingCoverageError, UnknownChannelError } from './errors.js';

export interface OptionChoice {
  readonly value: AnswerPrimitive;
  readonly label: string;
}

export interface EndpointParam {
  readonly slot: SlotId;
  readonly value?: AnswerPrimitive;
}

// Options either come from copy-labelled static values (enum/boolean) or from a declared
// endpoint. For endpoints, `href` is only present once every param is answered; a composite
// screen capturing a param and its consumer together re-fetches as the user fills fields,
// using the param descriptors to build the query itself.
export type ResolvedOptions =
  | { readonly source: 'static'; readonly options: readonly OptionChoice[] }
  | {
      readonly source: 'endpoint';
      readonly endpoint: string;
      readonly params: readonly EndpointParam[];
      readonly href?: string;
    };

export interface ResolvedSlot {
  readonly id: SlotId;
  readonly status: SlotStatus;
  readonly value?: AnswerPrimitive;
  readonly constraints: SlotConstraints;
  readonly options?: ResolvedOptions;
}

export interface ResolvedScreen {
  readonly intent: string;
  readonly component: string;
  readonly copy: BindingCopy;
  readonly slots: readonly ResolvedSlot[];
}

export function channelById(config: BindingConfig, channelId: string): ChannelConfig {
  const channel = config.channels.find((candidate) => candidate.id === channelId);
  if (channel === undefined) {
    throw new UnknownChannelError(channelId);
  }
  return channel;
}

// The whole meaning of "channel": pick the override rows where they exist, the base binding
// where they don't. Nothing else in the system may branch on channel.
export function resolveChannelBindings(
  config: BindingConfig,
  channelId: ChannelId,
): readonly Binding[] {
  const channel = channelById(config, channelId);
  const resolved: Binding[] = [];
  for (const base of config.base) {
    const override = channel.overrides[base.intent];
    resolved.push(...(override ?? [base]));
  }
  return resolved;
}

function staticOptionsFor(
  definition: SlotDefinition,
  optionLabels: BindingConfig['optionLabels'],
): ResolvedOptions | undefined {
  const { constraints } = definition;
  if (constraints.kind !== 'enum' && constraints.kind !== 'boolean') {
    return undefined;
  }
  const labels = optionLabels[definition.id];
  if (labels === undefined) {
    throw new ConfigError(
      `slot ${definition.id} renders static options but has no optionLabels entry — ` +
        'labels are copy and must be explicit; there is no value-as-label fallback',
    );
  }
  const values: readonly AnswerPrimitive[] =
    constraints.kind === 'enum' ? constraints.values : [true, false];
  const options = values.map((value) => {
    const label = labels[String(value)];
    if (label === undefined) {
      throw new ConfigError(`slot ${definition.id} is missing an option label for "${String(value)}"`);
    }
    return { value, label };
  });
  return { source: 'static', options };
}

function endpointOptionsFor(
  definition: SlotDefinition,
  answers: AnswerMap,
): ResolvedOptions | undefined {
  const source = definition.optionsSource;
  if (source === undefined) {
    return undefined;
  }
  const params = source.params.map((slot) => {
    const value = answers[slot];
    return value === undefined ? { slot } : { slot, value };
  });
  const unresolved = params.some((param) => param.value === undefined);
  if (unresolved) {
    return { source: 'endpoint', endpoint: source.endpoint, params };
  }
  const query = params
    .map((param) => `${encodeURIComponent(param.slot)}=${encodeURIComponent(String(param.value))}`)
    .join('&');
  return {
    source: 'endpoint',
    endpoint: source.endpoint,
    params,
    href: `/options/${source.endpoint}${query.length > 0 ? `?${query}` : ''}`,
  };
}

function resolveSlot(
  definition: SlotDefinition,
  status: SlotStatus,
  answers: AnswerMap,
  optionLabels: BindingConfig['optionLabels'],
): ResolvedSlot {
  const value = answers[definition.id];
  const options = definition.optionsSource
    ? endpointOptionsFor(definition, answers)
    : staticOptionsFor(definition, optionLabels);
  return {
    id: definition.id,
    status,
    constraints: definition.constraints,
    ...(value === undefined ? {} : { value }),
    ...(options === undefined ? {} : { options }),
  };
}

function resolveScreen(
  binding: Binding,
  graph: SlotGraph,
  answers: AnswerMap,
  statuses: ReadonlyMap<SlotId, SlotStatus>,
  optionLabels: BindingConfig['optionLabels'],
): ResolvedScreen {
  return {
    intent: binding.intent,
    component: binding.component,
    copy: binding.copy,
    slots: binding.slots.map((id) =>
      resolveSlot(
        mustGet(graph.byId, id, 'resolveScreen'),
        mustGet(statuses, id, 'resolveScreen'),
        answers,
        optionLabels,
      ),
    ),
  };
}

// A binding is renderable when at least one of its slots is open and every dependency of its
// capturable (open or blocked) slots is answered, skipped, or captured by this same binding —
// the rule that lets one composite screen take {year, make, model} in one go.
function isRenderable(
  binding: Binding,
  graph: SlotGraph,
  statuses: ReadonlyMap<SlotId, SlotStatus>,
): boolean {
  const captured = new Set(binding.slots);
  const open = binding.slots.filter((id) => mustGet(statuses, id, 'isRenderable') === 'open');
  if (open.length === 0) {
    return false;
  }
  return binding.slots.every((id) => {
    const status = mustGet(statuses, id, 'isRenderable');
    if (status === 'answered' || status === 'skipped') {
      return true;
    }
    return mustGet(graph.byId, id, 'isRenderable').dependsOn.every((dep) => {
      const depStatus = mustGet(statuses, dep, 'isRenderable');
      return depStatus === 'answered' || depStatus === 'skipped' || captured.has(dep);
    });
  });
}

function assertSupported(binding: Binding, channel: ChannelConfig): void {
  if (!channel.supports.includes(binding.component)) {
    throw new ConfigError(
      `channel ${channel.id} resolved binding for intent ${binding.intent} uses component ` +
        `${binding.component}, which the channel does not support — the config-check suite ` +
        'should have caught this before boot',
    );
  }
}

// Returns the resolved screen a channel should show next, or undefined when the quote is
// complete. Frontier slots with no renderable binding are a thrown error: silence here would
// strand the user mid-flow, which is strictly worse than failing loudly.
export function nextScreen(
  graph: SlotGraph,
  config: BindingConfig,
  channelId: ChannelId,
  answers: AnswerMap,
): ResolvedScreen | undefined {
  const channel = channelById(config, channelId);
  const statuses = slotStatuses(graph, answers);
  for (const binding of resolveChannelBindings(config, channelId)) {
    if (!isRenderable(binding, graph, statuses)) {
      continue;
    }
    assertSupported(binding, channel);
    return resolveScreen(binding, graph, answers, statuses, config.optionLabels);
  }
  const open = frontier(graph, answers);
  if (open.length > 0) {
    throw new NoBindingCoverageError(channelId, open);
  }
  return undefined;
}

export type ScreenState = 'complete' | 'active' | 'upcoming' | 'skipped';

export interface SummaryItem extends ResolvedScreen {
  readonly state: ScreenState;
}

// The channel-shaped view of the whole flow, powering review screens, edit affordances and
// "go back" on every surface. Same resolution rules as nextScreen; `active` is exactly the
// binding nextScreen would return.
export function summarize(
  graph: SlotGraph,
  config: BindingConfig,
  channelId: ChannelId,
  answers: AnswerMap,
): readonly SummaryItem[] {
  const channel = channelById(config, channelId);
  const statuses = slotStatuses(graph, answers);
  const bindings = resolveChannelBindings(config, channelId);
  const activeIndex = bindings.findIndex((binding) => isRenderable(binding, graph, statuses));

  return bindings.map((binding, index) => {
    if (index === activeIndex) {
      assertSupported(binding, channel);
    }
    const slotStates = binding.slots.map((id) => mustGet(statuses, id, 'summarize'));
    const state: ScreenState =
      index === activeIndex
        ? 'active'
        : slotStates.every((status) => status === 'skipped')
          ? 'skipped'
          : slotStates.every((status) => status === 'answered' || status === 'skipped')
            ? 'complete'
            : 'upcoming';
    return { ...resolveScreen(binding, graph, answers, statuses, config.optionLabels), state };
  });
}
