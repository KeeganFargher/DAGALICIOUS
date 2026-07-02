// End-to-end visual verification of all three surfaces against the live engine:
//  1. drive the first real interactions on each surface (fetch layer + rendering),
//  2. pre-complete a quote via the raw API and confirm every surface renders its
//     done-state (which is itself the cross-channel claim), capturing screenshots.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const OUT = process.argv[2] ?? '.';
mkdirSync(OUT, { recursive: true });
const ID = '9001015009086';
const API = 'http://localhost:3000';
let failures = 0;

async function api(method, path, body, channel) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(channel ? { 'x-channel': channel } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

async function completedQuoteId() {
  const { quoteId } = await api('POST', '/quotes');
  const vehicles = await api('GET', `/options/enatis-vehicles?applicant.idNumber=${ID}`);
  const registration = vehicles.options[0].value;
  const licences = await api('GET', `/options/enatis-licences?applicant.idNumber=${ID}`);
  await api('POST', `/quote/${quoteId}/answers`, {
    answers: {
      'applicant.idNumber': ID,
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
      'driver.licenceCode': licences.options[0].value,
      'driver.yearsLicensed': 8,
      'driver.claimsFiveYears': 1,
      'driver.convicted': false,
      'cover.type': 'comprehensive',
      'cover.excess': 'standard',
      'cover.startDate': '2026-08-01',
    },
  }, 'web');
  return quoteId;
}

// The sandbox pre-installs a chromium build that may not match this playwright version's
// expected build number; pointing at the binary directly sidesteps the mismatch.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
});

async function page(viewport, storageKey, quoteId) {
  const context = await browser.newContext({ viewport });
  if (storageKey && quoteId) {
    await context.addInitScript(([key, value]) => {
      window.localStorage.setItem(key, value);
    }, [storageKey, quoteId]);
  }
  const p = await context.newPage();
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
  return { p, errors, context };
}

function report(name, errors) {
  if (errors.length > 0) {
    failures += 1;
    console.log(`[${name}] CONSOLE ERRORS:\n  ${errors.join('\n  ')}`);
  } else {
    console.log(`[${name}] ok`);
  }
}

// ---- WEB: contact form -> eNaTIS picker -> pick vehicle -> usage screen ----
{
  const { p, errors, context } = await page({ width: 1440, height: 960 });
  await p.goto('http://localhost:5173', { waitUntil: 'networkidle' });
  await p.waitForSelector('.card__title');
  await p.screenshot({ path: `${OUT}/web-1-contact.png` });
  const inputs = p.locator('.input');
  await inputs.nth(0).fill(ID);
  await inputs.nth(1).fill('Thandi Mokoena');
  await inputs.nth(2).fill('thandi@example.com');
  await inputs.nth(3).fill('0821234567');
  await p.locator('.button--primary').click();
  await p.waitForSelector('.choice-card', { timeout: 8000 });
  await p.screenshot({ path: `${OUT}/web-2-enatis.png` });
  await p.locator('.choice-card').first().click();
  await p.locator('.button--primary').click();
  await p.waitForFunction(() => {
    const t = document.querySelector('.card__title');
    return t !== null && t.textContent !== null && t.textContent.includes('used');
  }, undefined, { timeout: 8000 });
  await p.waitForTimeout(450);
  await p.screenshot({ path: `${OUT}/web-3-usage.png` });
  report('web flow', errors);
  await context.close();
}

// ---- APP: id-capture -> contact card ----
{
  const { p, errors, context } = await page({ width: 620, height: 980 });
  await p.goto('http://localhost:5174', { waitUntil: 'networkidle' });
  await p.waitForSelector('.screen__title');
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/app-1-id.png` });
  await p.locator('.tin').fill(ID);
  await p.locator('.cta').click();
  await p.waitForFunction(() => {
    const t = document.querySelector('.screen__title');
    return t !== null && t.textContent !== null && t.textContent.includes('reach');
  }, undefined, { timeout: 8000 });
  await p.waitForTimeout(450);
  await p.screenshot({ path: `${OUT}/app-2-contact.png` });
  report('app flow', errors);
  await context.close();
}

// ---- WHATSAPP: welcome -> ID -> name prompt ----
{
  const { p, errors, context } = await page({ width: 620, height: 980 });
  await p.goto('http://localhost:5175', { waitUntil: 'networkidle' });
  await p.waitForSelector('.bubble--in', { timeout: 8000 });
  await p.waitForTimeout(2200);
  await p.locator('.bar__input').fill(ID);
  await p.press('.bar__input', 'Enter');
  await p.waitForFunction(() => {
    const bubbles = [...document.querySelectorAll('.bubble--in')];
    return bubbles.some((b) => b.textContent !== null && b.textContent.includes('full name'));
  }, undefined, { timeout: 9000 });
  await p.locator('.bar__input').fill('Thandi Mokoena');
  await p.press('.bar__input', 'Enter');
  await p.waitForTimeout(1600);
  await p.screenshot({ path: `${OUT}/wa-1-chat.png` });
  report('whatsapp flow', errors);
  await context.close();
}

// ---- Completed quote (submitted via raw API) rendered by each surface ----
const doneId = await completedQuoteId();
{
  const { p, errors, context } = await page({ width: 1440, height: 1160 }, 'dag-web-quote', doneId);
  await p.goto('http://localhost:5173', { waitUntil: 'networkidle' });
  await p.waitForSelector('.quote__premium', { timeout: 8000 });
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/web-4-quote.png`, fullPage: false });
  report('web quote render', errors);
  await context.close();
}
{
  const { p, errors, context } = await page({ width: 620, height: 980 }, 'dag-app-quote', doneId);
  await p.goto('http://localhost:5174', { waitUntil: 'networkidle' });
  await p.waitForSelector('.review__row', { timeout: 8000 });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/app-3-review.png` });
  await p.locator('.cta').click();
  await p.waitForSelector('.q__premium', { timeout: 8000 });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/app-4-quote.png` });
  report('app quote render', errors);
  await context.close();
}
{
  const { p, errors, context } = await page({ width: 620, height: 980 }, 'dag-wa-quote', doneId);
  await p.goto('http://localhost:5175', { waitUntil: 'networkidle' });
  await p.waitForSelector('.bubble--card', { timeout: 10000 });
  await p.waitForTimeout(1400);
  await p.screenshot({ path: `${OUT}/wa-2-quote.png` });
  report('whatsapp quote render', errors);
  await context.close();
}

await browser.close();
console.log(failures > 0 ? `FAILURES: ${failures}` : 'ALL SMOKE PASSED');
process.exit(failures > 0 ? 1 : 0);
