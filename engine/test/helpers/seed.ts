import type { SlotSpec } from '../../src/domain/index.js';

// The five-slot seed from the original spec, kept verbatim as the unit-test fixture: small
// enough to reason about a whole test in your head, while the production config in config/
// exercises the same machinery at ~24 slots.
export const seedSlots = [
  {
    id: 'vehicle.year',
    constraints: { kind: 'int', min: 1980, max: 2027 },
    dependsOn: [],
  },
  {
    id: 'vehicle.make',
    constraints: { kind: 'text', minLength: 1, maxLength: 40 },
    dependsOn: ['vehicle.year'],
    optionsSource: { endpoint: 'vehicle-makes', params: ['vehicle.year'] },
  },
  {
    id: 'vehicle.model',
    constraints: { kind: 'text', minLength: 1, maxLength: 60 },
    dependsOn: ['vehicle.make'],
    optionsSource: { endpoint: 'vehicle-models', params: ['vehicle.year', 'vehicle.make'] },
  },
  {
    id: 'vehicle.usage',
    constraints: { kind: 'enum', values: ['private', 'commercial'] },
    dependsOn: [],
  },
  {
    id: 'trailer.count',
    constraints: { kind: 'int', min: 0, max: 10 },
    dependsOn: ['vehicle.usage'],
    requiredWhen: { kind: 'equals', slot: 'vehicle.usage', value: 'commercial' },
  },
] satisfies readonly SlotSpec[];
