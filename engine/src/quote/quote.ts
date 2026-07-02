import {
  ageAt,
  isComplete,
  parseSaIdNumber,
  type AnswerMap,
  type SlotGraph,
} from '../domain/index.js';
import { estimatedValue, modelsForYearAndMake } from '../enatis/catalogue.js';
import { vehicleByRegistration } from '../enatis/enatis.js';

export interface QuoteLine {
  readonly label: string;
  readonly detail: string;
  // Signed ZAR delta applied to the running monthly premium at this step — the breakdown
  // replays the whole calculation, so surfaces can render it without re-deriving anything.
  readonly amount: number;
}

export interface QuoteVehicle {
  readonly description: string;
  readonly estimatedValue: number;
  readonly source: 'enatis' | 'declared';
}

export interface Quote {
  readonly reference: string;
  readonly currency: 'ZAR';
  readonly monthlyPremium: number;
  readonly annualPremium: number;
  readonly excess: number;
  readonly vehicle: QuoteVehicle;
  readonly riskProfile: {
    readonly driverAge: number;
    readonly postalRiskBand: 'low' | 'medium' | 'high';
  };
  readonly breakdown: readonly QuoteLine[];
}

export interface QuoteContext {
  readonly quoteId: string;
  // Injected clock: quoting is a pure function of (answers, quoteId, today), which is what
  // makes the cross-channel convergence tests able to assert byte-identical quotes.
  readonly today: string;
}

function stringAnswer(answers: AnswerMap, id: string): string {
  const value = answers[id];
  if (typeof value !== 'string') {
    throw new Error(`quote: expected answered string for ${id}`);
  }
  return value;
}

function intAnswer(answers: AnswerMap, id: string): number {
  const value = answers[id];
  if (typeof value !== 'number') {
    throw new Error(`quote: expected answered number for ${id}`);
  }
  return value;
}

function boolAnswer(answers: AnswerMap, id: string): boolean {
  const value = answers[id];
  if (typeof value !== 'boolean') {
    throw new Error(`quote: expected answered boolean for ${id}`);
  }
  return value;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function resolveVehicle(answers: AnswerMap): QuoteVehicle {
  const registration = stringAnswer(answers, 'vehicle.registration');
  if (registration === 'OTHER') {
    const year = intAnswer(answers, 'vehicle.year');
    const make = stringAnswer(answers, 'vehicle.make');
    const model = stringAnswer(answers, 'vehicle.model');
    const catalogueModel = modelsForYearAndMake(year, make).find(
      (candidate) => candidate.model === model,
    );
    // Option-membership is enforced at submission, so a missing catalogue entry means state
    // was tampered with — refuse to price it.
    if (catalogueModel === undefined) {
      throw new Error(`quote: declared vehicle ${String(year)} ${make} ${model} is not in the catalogue`);
    }
    return {
      description: `${String(year)} ${make} ${model}`,
      estimatedValue: estimatedValue(catalogueModel.baseValue, year),
      source: 'declared',
    };
  }
  const idNumber = stringAnswer(answers, 'applicant.idNumber');
  const vehicle = vehicleByRegistration(idNumber, registration);
  if (vehicle === undefined) {
    throw new Error(`quote: registration ${registration} is not an eNaTIS vehicle for this applicant`);
  }
  return {
    description: `${String(vehicle.year)} ${vehicle.make} ${vehicle.model} (${vehicle.colour}, ${vehicle.registration})`,
    estimatedValue: vehicle.estimatedValue,
    source: 'enatis',
  };
}

function postalRiskBand(postalCode: string): 'low' | 'medium' | 'high' {
  const digit = Number(postalCode.charAt(0));
  if ([0, 1, 2, 4].includes(digit)) {
    return 'high';
  }
  if ([3, 5, 6].includes(digit)) {
    return 'medium';
  }
  return 'low';
}

const COVER_FACTORS: Readonly<Record<string, { factor: number; label: string }>> = {
  comprehensive: { factor: 1, label: 'Comprehensive' },
  'third-party-fire-theft': { factor: 0.55, label: 'Third party, fire & theft' },
  'third-party': { factor: 0.32, label: 'Third party only' },
};

const NIGHT_PARKING_FACTORS: Readonly<Record<string, number>> = {
  'locked-garage': 0.94,
  carport: 1,
  driveway: 1.04,
  street: 1.16,
};

const DAY_PARKING_FACTORS: Readonly<Record<string, number>> = {
  'secure-lot': 0.97,
  'office-parking': 1,
  street: 1.06,
  home: 1,
};

const EXCESS_OPTIONS: Readonly<Record<string, { excess: number; factor: number; label: string }>> = {
  low: { excess: 3000, factor: 1.1, label: 'Lower excess' },
  standard: { excess: 5200, factor: 1, label: 'Standard excess' },
  high: { excess: 9500, factor: 0.88, label: 'Higher excess' },
};

function lookup<T>(table: Readonly<Record<string, T>>, key: string, context: string): T {
  const entry = table[key];
  if (entry === undefined) {
    throw new Error(`quote: no ${context} entry for "${key}"`);
  }
  return entry;
}

export function computeQuote(graph: SlotGraph, answers: AnswerMap, context: QuoteContext): Quote {
  if (!isComplete(graph, answers)) {
    throw new Error('quote: computeQuote called before every slot is answered or skipped');
  }

  const lines: QuoteLine[] = [];
  let monthly = 0;

  const flat = (label: string, detail: string, amount: number): void => {
    if (amount === 0) {
      return;
    }
    const rounded = round2(amount);
    monthly = round2(monthly + rounded);
    lines.push({ label, detail, amount: rounded });
  };
  const factor = (label: string, detail: string, multiplier: number): void => {
    if (multiplier === 1) {
      return;
    }
    const amount = round2(monthly * (multiplier - 1));
    monthly = round2(monthly + amount);
    lines.push({ label, detail: `${detail} (×${String(multiplier)})`, amount });
  };

  flat('Base premium', 'Underwriting and administration', 285);

  const vehicle = resolveVehicle(answers);
  flat(
    'Vehicle risk',
    `${vehicle.description}, insured value R${String(vehicle.estimatedValue)}`,
    (vehicle.estimatedValue * 0.032) / 12,
  );

  const cover = lookup(COVER_FACTORS, stringAnswer(answers, 'cover.type'), 'cover');
  factor('Cover level', cover.label, cover.factor);

  const idDetails = parseSaIdNumber(stringAnswer(answers, 'applicant.idNumber'), context.today);
  const driverAge = ageAt(idDetails.dateOfBirth, context.today);
  if (driverAge < 25) {
    factor('Driver age', 'Under 25', 1.35);
  } else if (driverAge < 30) {
    factor('Driver age', 'Under 30', 1.12);
  } else if (driverAge >= 65) {
    factor('Driver age', '65 or older', 1.15);
  }

  if (intAnswer(answers, 'driver.yearsLicensed') < 2) {
    factor('Licence tenure', 'Licensed under 2 years', 1.18);
  }
  const claims = intAnswer(answers, 'driver.claimsFiveYears');
  if (claims > 0) {
    factor('Claims history', `${String(claims)} claim(s) in 5 years`, Math.min(1 + claims * 0.11, 1.55));
  }
  if (boolAnswer(answers, 'driver.convicted')) {
    factor('Convictions', 'Driving-related conviction on record', 1.45);
  }

  const usage = stringAnswer(answers, 'vehicle.usage');
  if (usage === 'commercial') {
    factor('Usage', 'Business use', 1.2);
    // trailer.count is only ever answered on the commercial branch; on the private branch it
    // is skipped by the graph, so zero trailers is the explicit meaning of that branch.
    flat('Trailers', `${String(intAnswer(answers, 'trailer.count'))} trailer(s)`, intAnswer(answers, 'trailer.count') * 45);
  }

  if (boolAnswer(answers, 'vehicle.trackingDevice')) {
    factor('Tracking device', 'Recovery tracker installed', 0.93);
  }
  flat(
    'Accessories',
    `Aftermarket extras worth R${String(intAnswer(answers, 'vehicle.accessoriesValue'))}`,
    (intAnswer(answers, 'vehicle.accessoriesValue') * 0.045) / 12,
  );

  factor(
    'Overnight parking',
    stringAnswer(answers, 'parking.night'),
    lookup(NIGHT_PARKING_FACTORS, stringAnswer(answers, 'parking.night'), 'night parking'),
  );
  factor(
    'Daytime parking',
    stringAnswer(answers, 'parking.day'),
    lookup(DAY_PARKING_FACTORS, stringAnswer(answers, 'parking.day'), 'day parking'),
  );

  const band = postalRiskBand(stringAnswer(answers, 'address.postalCode'));
  factor(
    'Area risk',
    `Postal code ${stringAnswer(answers, 'address.postalCode')} (${band} risk band)`,
    band === 'high' ? 1.1 : band === 'medium' ? 1.03 : 0.96,
  );

  const excess = lookup(EXCESS_OPTIONS, stringAnswer(answers, 'cover.excess'), 'excess');
  factor('Excess selection', excess.label, excess.factor);

  if (monthly < 180) {
    flat('Minimum premium', 'Adjusted to policy minimum', round2(180 - monthly));
  }

  return {
    reference: `DAG-${context.quoteId.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    currency: 'ZAR',
    monthlyPremium: monthly,
    annualPremium: round2(monthly * 12 * 0.95),
    excess: excess.excess,
    vehicle,
    riskProfile: { driverAge, postalRiskBand: band },
    breakdown: lines,
  };
}
