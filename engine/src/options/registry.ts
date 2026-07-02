import { z } from 'zod';
import {
  BadRequestError,
  isValidSaIdNumber,
  type AnswerPrimitive,
  ConfigError,
  type SlotGraph,
} from '../domain/index.js';
import { makesForYear, modelsForYearAndMake } from '../enatis/catalogue.js';
import { licenceCodesForId, vehiclesForId, type LicenceCode } from '../enatis/enatis.js';

export interface OptionRow {
  readonly value: AnswerPrimitive;
  readonly label: string;
  readonly description?: string;
  readonly meta?: Readonly<Record<string, AnswerPrimitive>>;
}

// Params arrive as raw query strings; each endpoint owns a Zod schema that coerces and
// validates them (parse at the boundary), keyed by the slot ids declared in slot config.
export interface OptionsEndpoint {
  readonly id: string;
  readonly paramIds: readonly string[];
  readonly resolve: (rawParams: Readonly<Record<string, string>>) => readonly OptionRow[];
}

export class UnknownOptionsEndpointError extends Error {
  constructor(endpoint: string) {
    super(`unknown options endpoint: ${endpoint}`);
    this.name = 'UnknownOptionsEndpointError';
  }
}

const idNumberParam = z
  .string()
  .refine(isValidSaIdNumber, 'not a valid South African ID number');
const yearParam = z.coerce.number().int().min(1980).max(2027);

const LICENCE_DESCRIPTIONS: Readonly<Record<LicenceCode, string>> = {
  B: 'Light motor vehicle',
  EB: 'Light motor vehicle with trailer',
  C1: 'Minibus or light truck',
};

const enatisVehicles: OptionsEndpoint = {
  id: 'enatis-vehicles',
  paramIds: ['applicant.idNumber'],
  resolve: (rawParams) => {
    const params = z.object({ 'applicant.idNumber': idNumberParam }).parse(rawParams);
    const rows = vehiclesForId(params['applicant.idNumber']).map((vehicle) => ({
      value: vehicle.registration,
      label: `${String(vehicle.year)} ${vehicle.make} ${vehicle.model}`,
      description: `${vehicle.colour} · ${vehicle.registration}`,
      meta: {
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        estimatedValue: vehicle.estimatedValue,
      },
    }));
    // OTHER is a first-class option, not a fallback: picking it is what makes the manual
    // vehicle-details slots required (requiredWhen registration=OTHER).
    return [
      ...rows,
      {
        value: 'OTHER',
        label: 'My vehicle isn’t listed',
        description: 'Capture the details manually instead',
      },
    ];
  },
};

const enatisLicences: OptionsEndpoint = {
  id: 'enatis-licences',
  paramIds: ['applicant.idNumber'],
  resolve: (rawParams) => {
    const params = z.object({ 'applicant.idNumber': idNumberParam }).parse(rawParams);
    return licenceCodesForId(params['applicant.idNumber']).map((code) => ({
      value: code,
      label: `Code ${code}`,
      description: LICENCE_DESCRIPTIONS[code],
    }));
  },
};

const vehicleMakes: OptionsEndpoint = {
  id: 'vehicle-makes',
  paramIds: ['vehicle.year'],
  resolve: (rawParams) => {
    const params = z.object({ 'vehicle.year': yearParam }).parse(rawParams);
    return makesForYear(params['vehicle.year']).map((entry) => ({
      value: entry.make,
      label: entry.make,
    }));
  },
};

const vehicleModels: OptionsEndpoint = {
  id: 'vehicle-models',
  paramIds: ['vehicle.year', 'vehicle.make'],
  resolve: (rawParams) => {
    const params = z
      .object({ 'vehicle.year': yearParam, 'vehicle.make': z.string().min(1) })
      .parse(rawParams);
    const year = params['vehicle.year'];
    const make = params['vehicle.make'];
    if (!makesForYear(year).some((entry) => entry.make === make)) {
      throw new BadRequestError(`vehicle-models: no make "${make}" available in ${String(year)}`);
    }
    return modelsForYearAndMake(year, make).map((model) => ({
      value: model.model,
      label: model.model,
    }));
  },
};

const ENDPOINTS: readonly OptionsEndpoint[] = [
  enatisVehicles,
  enatisLicences,
  vehicleMakes,
  vehicleModels,
];

const registry: ReadonlyMap<string, OptionsEndpoint> = new Map(
  ENDPOINTS.map((endpoint) => [endpoint.id, endpoint]),
);

export function resolveOptions(
  endpointId: string,
  rawParams: Readonly<Record<string, string>>,
): readonly OptionRow[] {
  const endpoint = registry.get(endpointId);
  if (endpoint === undefined) {
    throw new UnknownOptionsEndpointError(endpointId);
  }
  return endpoint.resolve(rawParams);
}

// Boot-time completeness: every optionsSource declared in slot config must resolve to a
// registered endpoint with exactly the declared params. A missing handler is a config
// defect and must stop the process, not 404 at a user.
export function assertRegistryCoversGraph(graph: SlotGraph): void {
  for (const slot of graph.slots) {
    if (slot.optionsSource === undefined) {
      continue;
    }
    const endpoint = registry.get(slot.optionsSource.endpoint);
    if (endpoint === undefined) {
      throw new ConfigError(
        `slot ${slot.id} declares options endpoint ${slot.optionsSource.endpoint}, which is not registered`,
      );
    }
    const declared = [...slot.optionsSource.params].sort();
    const handled = [...endpoint.paramIds].sort();
    if (declared.join(',') !== handled.join(',')) {
      throw new ConfigError(
        `slot ${slot.id} options endpoint ${endpoint.id} expects params [${handled.join(', ')}] ` +
          `but config declares [${declared.join(', ')}]`,
      );
    }
  }
}
