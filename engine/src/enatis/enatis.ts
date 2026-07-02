import { isValidSaIdNumber } from '../domain/index.js';
import { CATALOGUE, estimatedValue, REFERENCE_YEAR, type CatalogueModel } from './catalogue.js';

// A fake eNaTIS (national vehicle & driving-licence register). Everything is derived
// deterministically from the ID number so the same applicant always sees the same vehicles —
// across requests, channels and test runs — without any storage. A real integration would be
// an HTTP client behind this same module boundary.

export interface EnatisVehicle {
  readonly registration: string;
  readonly year: number;
  readonly make: string;
  readonly model: string;
  readonly colour: string;
  readonly estimatedValue: number;
}

export type LicenceCode = 'B' | 'EB' | 'C1';

function fnv1a(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Vowels excluded so generated plates never spell words; format mirrors Gauteng plates.
const PLATE_LETTERS = 'BCDFGHJKLMNPRSTVWXYZ';
const COLOURS = ['White', 'Silver', 'Grey', 'Black', 'Blue', 'Red'];

function assertValidId(idNumber: string, context: string): void {
  if (!isValidSaIdNumber(idNumber)) {
    throw new Error(`${context}: not a valid South African ID number`);
  }
}

interface FlatModel {
  readonly make: string;
  readonly model: CatalogueModel;
}

const FLAT_MODELS: readonly FlatModel[] = CATALOGUE.flatMap((entry) =>
  entry.models.map((model) => ({ make: entry.make, model })),
);

function pick<T>(items: readonly T[], roll: number): T {
  const item = items[Math.min(items.length - 1, Math.floor(roll * items.length))];
  if (item === undefined) {
    throw new Error('pick: empty list');
  }
  return item;
}

function plateFor(random: () => number): string {
  const letter = (): string => pick([...PLATE_LETTERS], random());
  const digit = (): string => String(Math.floor(random() * 10));
  return `${letter()}${letter()} ${digit()}${digit()} ${letter()}${letter()} GP`;
}

export function vehiclesForId(idNumber: string): readonly EnatisVehicle[] {
  assertValidId(idNumber, 'enatis vehiclesForId');
  const random = mulberry32(fnv1a(idNumber));
  // A minority of applicants have nothing registered to them — the flow must survive an
  // options list that is only "OTHER".
  if (random() < 0.12) {
    return [];
  }
  const count = 1 + Math.floor(random() * 3);
  const vehicles: EnatisVehicle[] = [];
  while (vehicles.length < count) {
    const flat = pick(FLAT_MODELS, random());
    const newestYear = REFERENCE_YEAR - 1;
    const span = newestYear - flat.model.from + 1;
    const year = flat.model.from + Math.floor(random() * span);
    const registration = plateFor(random);
    if (vehicles.some((existing) => existing.registration === registration)) {
      continue;
    }
    vehicles.push({
      registration,
      year,
      make: flat.make,
      model: flat.model.model,
      colour: pick(COLOURS, random()),
      estimatedValue: estimatedValue(flat.model.baseValue, year),
    });
  }
  return vehicles;
}

export function licenceCodesForId(idNumber: string): readonly LicenceCode[] {
  assertValidId(idNumber, 'enatis licenceCodesForId');
  const random = mulberry32(fnv1a(`licence:${idNumber}`));
  const roll = random();
  if (roll < 0.5) {
    return ['B'];
  }
  if (roll < 0.85) {
    return ['EB'];
  }
  return ['EB', 'C1'];
}

export function vehicleByRegistration(
  idNumber: string,
  registration: string,
): EnatisVehicle | undefined {
  return vehiclesForId(idNumber).find((vehicle) => vehicle.registration === registration);
}
