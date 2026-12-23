// Counts the clicks a person on a site with no purchase requests needs, in a real browser against the mock bridge.
//   npm run build:web --prefix web && node web/scripts/clean-site-path.mjs
// PLAYWRIGHT and CHROME may point at another Playwright install and browser.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const PLAYWRIGHT = process.env.PLAYWRIGHT
  ?? '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs';
const { chromium } = await import(PLAYWRIGHT);
const root = fileURLToPath(new URL('..', import.meta.url));
const server = await preview({ root, configFile: `${root}/vite.config.js`, mode: 'web', preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const url = `http://127.0.0.1:${server.httpServer.address().port}/?shell=forge&jira=empty`;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

async function fresh() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  let clicks = 0;
  const click = async (locator) => { clicks += 1; await locator.click(); };
  const started = Date.now();
  await page.goto(url);
  // The app opens on Home; the rule and its result are one click away.
  await click(page.locator('.app-rail').getByRole('button', { name: /Rehearse/ }));
  const headline = page.getByTestId('preview-headline');
  await headline.waitFor();
  return { page, errors, click, headline, clicks: () => clicks, seconds: () => (Date.now() - started) / 1000 };
}

// The app focuses the box just after it opens; a person cannot type before that.
const write = async (page, text) => {
  await page.waitForFunction(() => document.activeElement?.matches('.rh-write textarea'));
  await page.locator('.rh-write textarea').fill(text);
};

try {
  // 1. First real result, then a changed decision.
  const a = await fresh();
  const first = await a.headline.textContent();
  assert.match(first, /of 48 past requests would change/);
  assert.match(await a.page.getByTestId('source-label').textContent(), /Sample data/);
  console.log(`First result: ${a.clicks()} clicks, ${a.seconds().toFixed(1)} s: ${first}`);
  await a.click(a.page.locator('.rh-token', { hasText: '$2,000' }).first());
  const value = a.page.locator('.rh-typed');
  await value.fill('100000');
  await value.press('Enter');
  await a.page.waitForFunction((was) => document.querySelector('[data-testid="preview-headline"]').textContent !== was, first);
  console.log(`Changed decision: ${a.clicks()} click(s), ${a.seconds().toFixed(1)} s: ${await a.headline.textContent()}`);
  assert.ok(a.clicks() <= 5 && a.seconds() < 180);
  assert.deepEqual(a.errors, []);

  // 2. A rule of their own.
  const b = await fresh();
  const before = await b.headline.textContent();
  await b.click(b.page.getByTestId('write-own'));
  await write(b.page, 'Purchases over $2,000 need VP approval.\nEverything else is auto-approved.');
  await b.page.waitForFunction((was) => document.querySelector('[data-testid="preview-headline"]')?.textContent !== was, before);
  console.log(`Own rule result: ${b.clicks()} click(s), ${b.seconds().toFixed(1)} s: ${await b.headline.textContent()}`);
  assert.ok(b.clicks() <= 5 && b.seconds() < 180);
  assert.deepEqual(b.errors, []);

  // 3. A sentence that is not read: no result, an offered wording, and one click to accept it.
  const c = await fresh();
  await c.click(c.page.getByTestId('write-own'));
  await write(c.page, 'Purchases over $5,000 should usually have VP approval.');
  await c.page.getByTestId('needs-wording').waitFor();
  assert.equal(await c.headline.count(), 0);
  if (process.env.SHOTS) await c.page.screenshot({ path: `${process.env.SHOTS}/unread-with-offer.png` });
  await c.click(c.page.getByRole('dialog').getByTestId('use-wording'));
  await c.headline.waitFor();
  assert.equal(await c.page.locator('.rh-write textarea').inputValue(), 'Requests over $5,000 need VP approval.');
  console.log(`Offered wording accepted: ${c.clicks()} clicks: ${await c.headline.textContent()}`);
  assert.deepEqual(c.errors, []);

  // 4. The long sentence that once left every request undecided.
  const d = await fresh();
  await d.click(d.page.getByTestId('write-own'));
  await write(d.page, 'All procurement requests over $25,000 require Finance Director approval and Legal sign-off within 48 hours.');
  await d.page.getByText('Every request has an answer').waitFor();
  console.log(`Long sentence: ${await d.headline.textContent()}, 0 undecided`);
  if (process.env.SHOTS) await d.page.screenshot({ path: `${process.env.SHOTS}/long-sentence.png` });
  assert.deepEqual(d.errors, []);
} finally {
  await browser.close();
  await new Promise((done) => server.httpServer.close(done));
}
