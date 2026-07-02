import { describe, expect, it } from 'vitest';
import {
  call,
  changesResponseSchema,
  createQuote,
  nextResponseSchema,
  optionsResponseSchema,
  summaryResponseSchema,
  testApp,
} from '../helpers/api.js';
import { makeSaIdNumber } from '../helpers/sa-id.js';

const ID_NUMBER = makeSaIdNumber('900101', 5009, true);

async function completeQuote(app: ReturnType<typeof testApp>): Promise<string> {
  const quoteId = await createQuote(app);
  const vehicles = optionsResponseSchema.parse(
    (await call(app, 'GET', `/options/enatis-vehicles?applicant.idNumber=${ID_NUMBER}`)).body,
  );
  const registration = vehicles.options[0]?.value;
  const licences = optionsResponseSchema.parse(
    (await call(app, 'GET', `/options/enatis-licences?applicant.idNumber=${ID_NUMBER}`)).body,
  );
  const licence = licences.options[0]?.value;
  if (registration === undefined || licence === undefined) {
    throw new Error('fixture ID must have eNaTIS records');
  }
  // One giant batch from the empty state: every dependency is captured in the same batch,
  // which is itself a stress test of intra-batch resolution at full config size.
  const submitted = await call(app, 'POST', `/quote/${quoteId}/answers`, {
    channel: 'web',
    body: {
      answers: {
        'applicant.idNumber': ID_NUMBER,
        'applicant.fullName': 'Thandi Mokoena',
        'applicant.email': 'thandi@example.com',
        'applicant.phone': '0821234567',
        'vehicle.registration': registration,
        'vehicle.usage': 'commercial',
        'trailer.count': 1,
        'vehicle.financed': true,
        'vehicle.financeHouse': 'wesbank',
        'vehicle.trackingDevice': true,
        'vehicle.accessoriesValue': 15000,
        'parking.night': 'locked-garage',
        'parking.day': 'office-parking',
        'address.postalCode': '2196',
        'driver.licenceCode': licence,
        'driver.yearsLicensed': 8,
        'driver.claimsFiveYears': 1,
        'driver.convicted': false,
        'cover.type': 'comprehensive',
        'cover.excess': 'standard',
        'cover.startDate': '2026-08-01',
      },
    },
  });
  expect(submitted.status).toBe(200);
  expect(nextResponseSchema.parse(submitted.body).done).toBe(true);
  return quoteId;
}

describe('editing answers over HTTP', () => {
  it('changing usage to private destroys trailer.count, skips it, and re-prices immediately', async () => {
    const app = testApp();
    const quoteId = await completeQuote(app);
    const before = nextResponseSchema.parse(
      (await call(app, 'GET', `/quote/${quoteId}/next`, { channel: 'web' })).body,
    );

    const changed = await call(app, 'POST', `/quote/${quoteId}/changes`, {
      channel: 'web',
      body: { id: 'vehicle.usage', value: 'private' },
    });
    expect(changed.status).toBe(200);
    const payload = changesResponseSchema.parse(changed.body);
    expect(payload.invalidated).toEqual(['trailer.count']);
    // trailer.count flipped to skipped, so the flow is still complete — and cheaper.
    expect(payload.next.done).toBe(true);
    const beforePremium = before.quote?.monthlyPremium;
    const afterPremium = payload.next.quote?.monthlyPremium;
    if (beforePremium === undefined || afterPremium === undefined) {
      throw new Error('both payloads must carry quotes');
    }
    expect(afterPremium).toBeLessThan(beforePremium);
  });

  it('changing an upstream answer re-opens invalidated slots on whatever channel asks next', async () => {
    const app = testApp();
    const quoteId = await completeQuote(app);

    const changed = await call(app, 'POST', `/quote/${quoteId}/changes`, {
      channel: 'whatsapp',
      body: { id: 'vehicle.usage', value: 'commercial' },
    });
    const payload = changesResponseSchema.parse(changed.body);
    expect(payload.invalidated).toEqual(['trailer.count']);
    expect(payload.next.done).toBe(false);
    expect(payload.next.screen?.component).toBe('wa-text');
    expect(payload.next.screen?.slots[0]?.id).toBe('trailer.count');

    // The re-opened slot renders as the web number-stepper too — same hole, channel-shaped.
    const webNext = nextResponseSchema.parse(
      (await call(app, 'GET', `/quote/${quoteId}/next`, { channel: 'web' })).body,
    );
    expect(webNext.screen?.component).toBe('number-stepper');
  });

  it('changing the eNaTIS vehicle re-prices; a plate outside the applicant record is rejected', async () => {
    const app = testApp();
    const quoteId = await completeQuote(app);
    const vehicles = optionsResponseSchema.parse(
      (await call(app, 'GET', `/options/enatis-vehicles?applicant.idNumber=${ID_NUMBER}`)).body,
    );
    const other = vehicles.options.find(
      (option, index) => index > 0 && option.value !== 'OTHER',
    );
    if (other !== undefined) {
      const changed = await call(app, 'POST', `/quote/${quoteId}/changes`, {
        channel: 'web',
        body: { id: 'vehicle.registration', value: other.value },
      });
      const payload = changesResponseSchema.parse(changed.body);
      expect(payload.next.quote?.vehicle.description).toContain(String(other.value));
    }

    const forged = await call(app, 'POST', `/quote/${quoteId}/changes`, {
      channel: 'web',
      body: { id: 'vehicle.registration', value: 'ZZ 99 ZZ GP' },
    });
    expect(forged.status).toBe(422);
  });

  it('summary powers review-and-edit: complete items carry values on every channel', async () => {
    const app = testApp();
    const quoteId = await completeQuote(app);
    const summary = summaryResponseSchema.parse(
      (await call(app, 'GET', `/quote/${quoteId}/summary`, { channel: 'whatsapp' })).body,
    );
    expect(summary.done).toBe(true);
    const complete = summary.items.filter((item) => item.state === 'complete');
    expect(complete).toHaveLength(21);
    const skipped = summary.items.filter((item) => item.state === 'skipped');
    expect(skipped.map((item) => item.slots[0]?.id)).toEqual([
      'vehicle.year',
      'vehicle.make',
      'vehicle.model',
    ]);
    for (const item of complete) {
      expect(item.slots.every((slot) => slot.value !== undefined)).toBe(true);
    }
  });

  it('supports the full go-back-and-redo loop: change year on a declared vehicle, re-answer, re-quote', async () => {
    const app = testApp();
    const quoteId = await createQuote(app);
    const licences = optionsResponseSchema.parse(
      (await call(app, 'GET', `/options/enatis-licences?applicant.idNumber=${ID_NUMBER}`)).body,
    );
    await call(app, 'POST', `/quote/${quoteId}/answers`, {
      channel: 'web',
      body: {
        answers: {
          'applicant.idNumber': ID_NUMBER,
          'applicant.fullName': 'Thandi Mokoena',
          'applicant.email': 'thandi@example.com',
          'applicant.phone': '0821234567',
          'vehicle.registration': 'OTHER',
          'vehicle.year': 2016,
          'vehicle.make': 'Toyota',
          'vehicle.model': 'Hilux',
          'vehicle.usage': 'private',
          'vehicle.financed': false,
          'vehicle.trackingDevice': false,
          'vehicle.accessoriesValue': 0,
          'parking.night': 'driveway',
          'parking.day': 'street',
          'address.postalCode': '7700',
          'driver.licenceCode': licences.options[0]?.value,
          'driver.yearsLicensed': 12,
          'driver.claimsFiveYears': 0,
          'driver.convicted': false,
          'cover.type': 'third-party-fire-theft',
          'cover.excess': 'high',
          'cover.startDate': '2026-07-15',
        },
      },
    });

    // Go back: change the year. Make and model die with it (Suzuki didn't sell here in 2005).
    const changed = changesResponseSchema.parse(
      (
        await call(app, 'POST', `/quote/${quoteId}/changes`, {
          channel: 'web',
          body: { id: 'vehicle.year', value: 2005 },
        })
      ).body,
    );
    expect(changed.invalidated).toEqual(['vehicle.make', 'vehicle.model']);
    expect(changed.next.done).toBe(false);
    expect(changed.next.screen?.component).toBe('vehicle-composite');
    const makeSlot = changed.next.screen?.slots.find((slot) => slot.id === 'vehicle.make');
    expect(makeSlot?.status).toBe('open');

    // The interpolated options endpoint now reflects the new year; re-answer from it.
    const makes = optionsResponseSchema.parse(
      (await call(app, 'GET', '/options/vehicle-makes?vehicle.year=2005')).body,
    );
    expect(makes.options.map((option) => option.value)).not.toContain('Suzuki');
    const redone = await call(app, 'POST', `/quote/${quoteId}/answers`, {
      channel: 'web',
      body: { answers: { 'vehicle.make': 'Volkswagen', 'vehicle.model': 'Polo' } },
    });
    const final = nextResponseSchema.parse(redone.body);
    expect(final.done).toBe(true);
    expect(final.quote?.vehicle.description).toBe('2005 Volkswagen Polo');
  });
});

describe('error surfaces', () => {
  it('rejects out-of-order submission with 409 and the offending slot', async () => {
    const app = testApp();
    const quoteId = await createQuote(app);
    const result = await call(app, 'POST', `/quote/${quoteId}/answers`, {
      channel: 'web',
      body: { answers: { 'vehicle.model': 'Hilux' } },
    });
    expect(result.status).toBe(409);
    expect(result.body).toEqual({ error: 'ineligible', slot: 'vehicle.model', reason: 'blocked' });
  });

  it('rejects invalid values with 422 and every offending slot id', async () => {
    const app = testApp();
    const quoteId = await createQuote(app);
    const result = await call(app, 'POST', `/quote/${quoteId}/answers`, {
      channel: 'web',
      body: {
        answers: {
          'applicant.idNumber': '1234567890123',
          'applicant.fullName': 'T',
          'applicant.email': 'thandi@example.com',
          'applicant.phone': '0821234567',
        },
      },
    });
    expect(result.status).toBe(422);
    const body = result.body;
    if (typeof body !== 'object' || body === null || !('issues' in body)) {
      throw new Error('422 must carry issues');
    }
    const issues = body.issues;
    if (!Array.isArray(issues)) {
      throw new Error('issues must be an array');
    }
    expect(issues.map((issue: { slot?: unknown }) => issue.slot)).toEqual([
      'applicant.idNumber',
      'applicant.fullName',
    ]);
  });

  it('rejects unknown slots, unknown channels, and a missing channel header', async () => {
    const app = testApp();
    const quoteId = await createQuote(app);

    const unknownSlot = await call(app, 'POST', `/quote/${quoteId}/answers`, {
      channel: 'web',
      body: { answers: { 'vehicle.colour': 'red' } },
    });
    expect(unknownSlot.status).toBe(422);
    expect(unknownSlot.body).toEqual({ error: 'unknown-slots', slots: ['vehicle.colour'] });

    const unknownChannel = await call(app, 'GET', `/quote/${quoteId}/next`, { channel: 'kiosk' });
    expect(unknownChannel.status).toBe(400);
    expect(unknownChannel.body).toEqual({ error: 'unknown-channel', channel: 'kiosk' });

    const missingChannel = await call(app, 'GET', `/quote/${quoteId}/next`);
    expect(missingChannel.status).toBe(400);
  });

  it('404s unknown quotes and unknown options endpoints; 400s malformed bodies', async () => {
    const app = testApp();

    const missingQuote = await call(app, 'GET', '/quote/nope/next', { channel: 'web' });
    expect(missingQuote.status).toBe(404);

    const missingEndpoint = await call(app, 'GET', '/options/colours');
    expect(missingEndpoint.status).toBe(404);

    const quoteId = await createQuote(app);
    const emptyBatch = await call(app, 'POST', `/quote/${quoteId}/answers`, {
      channel: 'web',
      body: { answers: {} },
    });
    expect(emptyBatch.status).toBe(400);

    const badParam = await call(app, 'GET', '/options/vehicle-makes?vehicle.year=soon');
    expect(badParam.status).toBe(400);
  });

  it('rejects changing a never-answered slot with 409', async () => {
    const app = testApp();
    const quoteId = await createQuote(app);
    const result = await call(app, 'POST', `/quote/${quoteId}/changes`, {
      channel: 'web',
      body: { id: 'vehicle.usage', value: 'private' },
    });
    expect(result.status).toBe(409);
    expect(result.body).toEqual({
      error: 'ineligible',
      slot: 'vehicle.usage',
      reason: 'never-answered',
    });
  });
});
