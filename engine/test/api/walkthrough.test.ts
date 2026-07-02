import { describe, expect, it } from 'vitest';
import {
  call,
  createQuote,
  nextResponseSchema,
  optionsResponseSchema,
  testApp,
} from '../helpers/api.js';
import { makeSaIdNumber } from '../helpers/sa-id.js';

const ID_NUMBER = makeSaIdNumber('900101', 5009, true);

type Plan = Readonly<Record<string, unknown>>;

// One channel-agnostic answer plan; the eNaTIS-dependent values (registration, licence) are
// fetched from the options endpoints exactly like a surface would.
async function buildPlan(
  app: ReturnType<typeof testApp>,
  overrides: Readonly<Record<string, unknown>> = {},
): Promise<Plan> {
  const vehicles = optionsResponseSchema.parse(
    (await call(app, 'GET', `/options/enatis-vehicles?applicant.idNumber=${ID_NUMBER}`)).body,
  );
  const firstVehicle = vehicles.options[0];
  if (firstVehicle === undefined || firstVehicle.value === 'OTHER') {
    throw new Error('fixture ID must have at least one eNaTIS vehicle');
  }
  const licences = optionsResponseSchema.parse(
    (await call(app, 'GET', `/options/enatis-licences?applicant.idNumber=${ID_NUMBER}`)).body,
  );
  const firstLicence = licences.options[0];
  if (firstLicence === undefined) {
    throw new Error('fixture ID must have at least one licence code');
  }
  return {
    'applicant.idNumber': ID_NUMBER,
    'applicant.fullName': 'Thandi Mokoena',
    'applicant.email': 'thandi@example.com',
    'applicant.phone': '0821234567',
    'vehicle.registration': firstVehicle.value,
    'vehicle.usage': 'commercial',
    'trailer.count': 1,
    'vehicle.financed': true,
    'vehicle.financeHouse': 'wesbank',
    'vehicle.trackingDevice': true,
    'vehicle.accessoriesValue': 15000,
    'parking.night': 'locked-garage',
    'parking.day': 'office-parking',
    'address.postalCode': '2196',
    'driver.licenceCode': firstLicence.value,
    'driver.yearsLicensed': 8,
    'driver.claimsFiveYears': 1,
    'driver.convicted': false,
    'cover.type': 'comprehensive',
    'cover.excess': 'standard',
    'cover.startDate': '2026-08-01',
    ...overrides,
  };
}

interface WalkResult {
  readonly components: readonly string[];
  readonly quote: NonNullable<ReturnType<typeof nextResponseSchema.parse>['quote']>;
}

// Drives a quote to completion through HTTP alone, the way a surface does: read the next
// screen, submit a batch for every capturable (non-answered, non-skipped) slot on it. A
// composite screen therefore submits {financed, financeHouse} together — intra-batch
// dependency semantics under real conditions.
async function walkthrough(
  app: ReturnType<typeof testApp>,
  quoteId: string,
  channel: string,
  plan: Plan,
): Promise<WalkResult> {
  const components: string[] = [];
  for (let step = 0; step < 40; step += 1) {
    const next = nextResponseSchema.parse(
      (await call(app, 'GET', `/quote/${quoteId}/next`, { channel })).body,
    );
    if (next.done) {
      if (next.quote === undefined) {
        throw new Error('done payload must carry the quote');
      }
      return { components, quote: next.quote };
    }
    if (next.screen === undefined) {
      throw new Error('not-done payload must carry a screen');
    }
    components.push(next.screen.component);
    const batch: Record<string, unknown> = {};
    for (const slot of next.screen.slots) {
      if (slot.status === 'answered' || slot.status === 'skipped') {
        continue;
      }
      if (!(slot.id in plan)) {
        throw new Error(`plan has no value for ${slot.id}`);
      }
      batch[slot.id] = plan[slot.id];
    }
    const submitted = await call(app, 'POST', `/quote/${quoteId}/answers`, {
      channel,
      body: { answers: batch },
    });
    expect(submitted.status, `submitting ${JSON.stringify(batch)}`).toBe(200);
  }
  throw new Error('walkthrough did not complete in 40 steps');
}

function comparable(quote: WalkResult['quote']): Omit<WalkResult['quote'], 'reference'> {
  const { reference, ...rest } = quote;
  expect(reference).toMatch(/^DAG-[0-9A-F]{8}$/);
  return rest;
}

describe('full HTTP walkthroughs', () => {
  it('all three channels converge on the identical quote despite different chunking', async () => {
    const app = testApp();
    const plan = await buildPlan(app);

    const web = await walkthrough(app, await createQuote(app), 'web', plan);
    const mobile = await walkthrough(app, await createQuote(app), 'app', plan);
    const whatsapp = await walkthrough(app, await createQuote(app), 'whatsapp', plan);

    // Different surface, different screen count — web composites, app splits, whatsapp one
    // message per slot (24 slots minus the 3 skipped manual vehicle-details).
    expect(web.components).toEqual([
      'contact-form',
      'enatis-picker',
      'radio-cards',
      'number-stepper',
      'finance-form',
      'security-form',
      'parking-form',
      'driver-form',
      'cover-form',
    ]);
    expect(mobile.components).toEqual([
      'id-capture',
      'contact-card',
      'enatis-picker',
      'radio-cards',
      'number-stepper',
      'finance-form',
      'boolean-cards',
      'amount-slider',
      'option-list',
      'option-list',
      'postcode-pad',
      'driver-form',
      'cover-cards',
      'cover-tuner',
    ]);
    expect(whatsapp.components).toHaveLength(21);
    expect(new Set(whatsapp.components)).toEqual(new Set(['wa-text', 'wa-buttons', 'wa-list']));

    // The engine state — and therefore the quote — is channel-independent.
    expect(comparable(mobile.quote)).toEqual(comparable(web.quote));
    expect(comparable(whatsapp.quote)).toEqual(comparable(web.quote));
    expect(web.quote.vehicle.source).toBe('enatis');
    expect(web.quote.monthlyPremium).toBeGreaterThan(0);
  });

  it('the OTHER path captures manual vehicle details and prices them as declared', async () => {
    const app = testApp();
    const plan = await buildPlan(app, {
      'vehicle.registration': 'OTHER',
      'vehicle.year': 2016,
      'vehicle.make': 'Toyota',
      'vehicle.model': 'Hilux',
    });
    const result = await walkthrough(app, await createQuote(app), 'web', plan);
    expect(result.components).toContain('vehicle-composite');
    expect(result.quote.vehicle.description).toBe('2016 Toyota Hilux');
    expect(result.quote.vehicle.source).toBe('declared');
    expect(result.quote.vehicle.estimatedValue).toBeGreaterThan(0);
  });

  it('a quote can hop between channels mid-flow and still converge', async () => {
    const app = testApp();
    const plan = await buildPlan(app);
    const quoteId = await createQuote(app);

    // Start on web: the composite contact form.
    const onWeb = nextResponseSchema.parse(
      (await call(app, 'GET', `/quote/${quoteId}/next`, { channel: 'web' })).body,
    );
    expect(onWeb.screen?.component).toBe('contact-form');
    expect(
      (
        await call(app, 'POST', `/quote/${quoteId}/answers`, {
          channel: 'web',
          body: {
            answers: {
              'applicant.idNumber': plan['applicant.idNumber'],
              'applicant.fullName': plan['applicant.fullName'],
              'applicant.email': plan['applicant.email'],
              'applicant.phone': plan['applicant.phone'],
            },
          },
        })
      ).status,
    ).toBe(200);

    // Same quote, now over WhatsApp: the very next open slot, one message at a time.
    const onWhatsapp = nextResponseSchema.parse(
      (await call(app, 'GET', `/quote/${quoteId}/next`, { channel: 'whatsapp' })).body,
    );
    expect(onWhatsapp.screen?.component).toBe('wa-list');
    expect(onWhatsapp.screen?.slots[0]?.id).toBe('vehicle.registration');
    expect(
      (
        await call(app, 'POST', `/quote/${quoteId}/answers`, {
          channel: 'whatsapp',
          body: { answers: { 'vehicle.registration': plan['vehicle.registration'] } },
        })
      ).status,
    ).toBe(200);

    // Finish on the app; the quote must be indistinguishable from a single-channel run.
    const finished = await walkthrough(app, quoteId, 'app', plan);
    const pureWeb = await walkthrough(app, await createQuote(app), 'web', plan);
    expect(comparable(finished.quote)).toEqual(comparable(pureWeb.quote));
  });

  it('progress percent reaches 100 and the quote carries a full breakdown', async () => {
    const app = testApp();
    const plan = await buildPlan(app);
    const quoteId = await createQuote(app);
    await walkthrough(app, quoteId, 'web', plan);

    const done = nextResponseSchema.parse(
      (await call(app, 'GET', `/quote/${quoteId}/next`, { channel: 'whatsapp' })).body,
    );
    expect(done.done).toBe(true);
    expect(done.progress.percent).toBe(100);
    const labels = done.quote?.breakdown.map((line) => line.label);
    expect(labels).toContain('Base premium');
    expect(labels).toContain('Vehicle risk');
    expect(labels).toContain('Usage');
    expect(labels).toContain('Trailers');
  });
});
