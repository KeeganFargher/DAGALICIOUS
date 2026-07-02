// Fixture vehicle catalogue backing the makes/models options endpoints and eNaTIS records.
// The reference year is pinned so the fake registry is deterministic across calls, test runs
// and demo sessions — a real integration would price against a live valuation service.
export const REFERENCE_YEAR = 2026;

export interface CatalogueModel {
  readonly model: string;
  readonly from: number;
  readonly baseValue: number;
}

export interface CatalogueMake {
  readonly make: string;
  readonly from: number;
  readonly models: readonly CatalogueModel[];
}

export const CATALOGUE: readonly CatalogueMake[] = [
  {
    make: 'Toyota',
    from: 1980,
    models: [
      { model: 'Hilux', from: 1980, baseValue: 565000 },
      { model: 'Corolla', from: 1980, baseValue: 420000 },
      { model: 'Fortuner', from: 2006, baseValue: 690000 },
      { model: 'Starlet', from: 2020, baseValue: 280000 },
    ],
  },
  {
    make: 'Volkswagen',
    from: 1980,
    models: [
      { model: 'Polo', from: 1996, baseValue: 365000 },
      { model: 'Polo Vivo', from: 2010, baseValue: 270000 },
      { model: 'Amarok', from: 2010, baseValue: 820000 },
      { model: 'T-Cross', from: 2019, baseValue: 430000 },
    ],
  },
  {
    make: 'Ford',
    from: 1980,
    models: [
      { model: 'Ranger', from: 2000, baseValue: 640000 },
      { model: 'Fiesta', from: 1980, baseValue: 310000 },
      { model: 'Everest', from: 2009, baseValue: 860000 },
    ],
  },
  {
    make: 'Nissan',
    from: 1980,
    models: [
      { model: 'NP200', from: 2008, baseValue: 240000 },
      { model: 'Navara', from: 2005, baseValue: 680000 },
      { model: 'Magnite', from: 2021, baseValue: 320000 },
    ],
  },
  {
    make: 'BMW',
    from: 1980,
    models: [
      { model: '3 Series', from: 1980, baseValue: 850000 },
      { model: '1 Series', from: 2004, baseValue: 620000 },
      { model: 'X3', from: 2004, baseValue: 1050000 },
    ],
  },
  {
    make: 'Mercedes-Benz',
    from: 1980,
    models: [
      { model: 'C-Class', from: 1994, baseValue: 950000 },
      { model: 'A-Class', from: 1998, baseValue: 720000 },
      { model: 'GLA', from: 2014, baseValue: 880000 },
    ],
  },
  {
    make: 'Hyundai',
    from: 1995,
    models: [
      { model: 'i20', from: 2009, baseValue: 330000 },
      { model: 'Tucson', from: 2004, baseValue: 600000 },
      { model: 'Grand i10', from: 2014, baseValue: 260000 },
    ],
  },
  {
    make: 'Kia',
    from: 1998,
    models: [
      { model: 'Picanto', from: 2004, baseValue: 270000 },
      { model: 'Sportage', from: 1998, baseValue: 580000 },
      { model: 'Sonet', from: 2021, baseValue: 380000 },
    ],
  },
  {
    make: 'Suzuki',
    from: 2008,
    models: [
      { model: 'Swift', from: 2008, baseValue: 250000 },
      { model: 'Jimny', from: 2018, baseValue: 400000 },
      { model: 'Baleno', from: 2016, baseValue: 290000 },
    ],
  },
  {
    make: 'Haval',
    from: 2017,
    models: [
      { model: 'Jolion', from: 2021, baseValue: 400000 },
      { model: 'H6', from: 2021, baseValue: 520000 },
    ],
  },
];

export function makesForYear(year: number): readonly CatalogueMake[] {
  return CATALOGUE.filter(
    (entry) => entry.from <= year && entry.models.some((model) => model.from <= year),
  );
}

export function modelsForYearAndMake(year: number, make: string): readonly CatalogueModel[] {
  const entry = CATALOGUE.find((candidate) => candidate.make === make);
  if (entry === undefined || entry.from > year) {
    throw new Error(`catalogue has no make "${make}" for year ${String(year)}`);
  }
  return entry.models.filter((model) => model.from <= year);
}

// Straight-line-ish depreciation with a floor: crude, but explainable in a breakdown line,
// and identical wherever a value is needed (eNaTIS record, declared vehicle, premium calc).
export function estimatedValue(baseValue: number, vehicleYear: number): number {
  const age = Math.max(0, REFERENCE_YEAR - vehicleYear);
  const depreciated = baseValue * 0.92 ** age;
  const floored = Math.max(depreciated, baseValue * 0.12);
  return Math.round(floored / 500) * 500;
}
