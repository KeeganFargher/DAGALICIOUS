import type { SlotSpec } from '../src/domain/index.js';

// The production slot DAG: a South African motor-quote flow, ~20 questions deep.
//
// Structure worth noticing:
// - vehicle.registration's options come from a (fake) eNaTIS lookup parameterized on the
//   applicant's ID number — parameterized options as graph structure, not component magic.
// - vehicle.year/make/model are only required when the applicant picks "OTHER" (vehicle not
//   in eNaTIS); picking a registered vehicle skips all three and the quote pulls the vehicle
//   record from eNaTIS instead.
// - Declaration order is the canonical topological order (dependencies first), which is
//   also why bindings, not this file, decide what a user sees first.
export const slotConfig = [
  {
    id: 'applicant.idNumber',
    constraints: { kind: 'text', minLength: 13, maxLength: 13, format: 'sa-id' },
    dependsOn: [],
  },
  {
    id: 'applicant.fullName',
    constraints: { kind: 'text', minLength: 2, maxLength: 80 },
    dependsOn: [],
  },
  {
    id: 'applicant.email',
    constraints: { kind: 'text', minLength: 5, maxLength: 120, format: 'email' },
    dependsOn: [],
  },
  {
    id: 'applicant.phone',
    constraints: { kind: 'text', minLength: 10, maxLength: 12, format: 'phone-za' },
    dependsOn: [],
  },
  {
    id: 'vehicle.registration',
    constraints: { kind: 'text', minLength: 2, maxLength: 12, pattern: '[A-Z][A-Z0-9 -]{1,11}' },
    dependsOn: ['applicant.idNumber'],
    optionsSource: { endpoint: 'enatis-vehicles', params: ['applicant.idNumber'] },
  },
  {
    id: 'vehicle.year',
    constraints: { kind: 'int', min: 1980, max: 2027 },
    dependsOn: ['vehicle.registration'],
    requiredWhen: { kind: 'equals', slot: 'vehicle.registration', value: 'OTHER' },
  },
  {
    // vehicle.registration is a direct dependency (not just transitive via year) because the
    // requiredness gate must be readable exactly when this slot's dependencies resolve.
    id: 'vehicle.make',
    constraints: { kind: 'text', minLength: 1, maxLength: 40 },
    dependsOn: ['vehicle.year', 'vehicle.registration'],
    requiredWhen: { kind: 'equals', slot: 'vehicle.registration', value: 'OTHER' },
    optionsSource: { endpoint: 'vehicle-makes', params: ['vehicle.year'] },
  },
  {
    id: 'vehicle.model',
    constraints: { kind: 'text', minLength: 1, maxLength: 60 },
    dependsOn: ['vehicle.make', 'vehicle.registration'],
    requiredWhen: { kind: 'equals', slot: 'vehicle.registration', value: 'OTHER' },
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
  {
    id: 'vehicle.financed',
    constraints: { kind: 'boolean' },
    dependsOn: [],
  },
  {
    id: 'vehicle.financeHouse',
    constraints: {
      kind: 'enum',
      values: ['absa', 'mfc-nedbank', 'standard-bank', 'wesbank', 'other'],
    },
    dependsOn: ['vehicle.financed'],
    requiredWhen: { kind: 'equals', slot: 'vehicle.financed', value: true },
  },
  {
    id: 'vehicle.trackingDevice',
    constraints: { kind: 'boolean' },
    dependsOn: [],
  },
  {
    id: 'vehicle.accessoriesValue',
    constraints: { kind: 'int', min: 0, max: 250000 },
    dependsOn: [],
  },
  {
    id: 'parking.night',
    constraints: { kind: 'enum', values: ['locked-garage', 'carport', 'driveway', 'street'] },
    dependsOn: [],
  },
  {
    id: 'parking.day',
    constraints: { kind: 'enum', values: ['secure-lot', 'office-parking', 'street', 'home'] },
    dependsOn: [],
  },
  {
    id: 'address.postalCode',
    constraints: { kind: 'text', minLength: 4, maxLength: 4, pattern: '[0-9]{4}' },
    dependsOn: [],
  },
  {
    // The licence lookup is the second eNaTIS call: options are the codes eNaTIS has on
    // record for this ID. The enum constraint still bounds what the engine will accept.
    id: 'driver.licenceCode',
    constraints: { kind: 'enum', values: ['B', 'EB', 'C1'] },
    dependsOn: ['applicant.idNumber'],
    optionsSource: { endpoint: 'enatis-licences', params: ['applicant.idNumber'] },
  },
  {
    id: 'driver.yearsLicensed',
    constraints: { kind: 'int', min: 0, max: 70 },
    dependsOn: [],
  },
  {
    id: 'driver.claimsFiveYears',
    constraints: { kind: 'int', min: 0, max: 10 },
    dependsOn: [],
  },
  {
    id: 'driver.convicted',
    constraints: { kind: 'boolean' },
    dependsOn: [],
  },
  {
    id: 'cover.type',
    constraints: { kind: 'enum', values: ['comprehensive', 'third-party-fire-theft', 'third-party'] },
    dependsOn: [],
  },
  {
    id: 'cover.excess',
    constraints: { kind: 'enum', values: ['low', 'standard', 'high'] },
    dependsOn: [],
  },
  {
    id: 'cover.startDate',
    constraints: { kind: 'text', minLength: 10, maxLength: 10, format: 'date-iso' },
    dependsOn: [],
  },
] satisfies readonly SlotSpec[];
