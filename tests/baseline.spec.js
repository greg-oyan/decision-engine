const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { readFile } = require('node:fs/promises');
const legacyFixture = require('./fixtures/store-v1.json');

const chartCdn = 'https://cdn.jsdelivr.net/**';

async function seedCalibration(page) {
  await page.addInitScript(legacyResolved => {
    localStorage.setItem('dfEngine', JSON.stringify({
      schemaVersion: 1,
      entries: Array.from({ length: 5 }, (_, i) => ({
        ...legacyResolved,
        id: 'sample-' + i,
        title: 'Sample decision ' + (i + 1),
        archived: false,
      })),
    }));
  }, legacyFixture.entries[1]);
}

async function createDecision(page, title) {
  await page.getByRole('button', { name: '+ New Entry' }).click();
  if (await page.getByRole('button', { name: /Think it through/ }).isVisible()) await page.getByRole('button', { name: /Think it through/ }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Claim statement (measurable outcome)').fill('Sample claim for automated testing.');
  await page.getByLabel('Category', { exact: true }).selectOption('other');
  await page.getByLabel('Resolve by').fill(await page.locator('#resolveBy').getAttribute('min'));
  await page.locator('#forecastProbability').press('ArrowRight');
  await expect(page.locator('#probValue')).toHaveText('51%');
  for (let i = 1; i <= 3; i++) await page.getByPlaceholder('Assumption ' + i).fill('Sample assumption ' + i);
  for (let i = 1; i <= 2; i++) await page.getByPlaceholder('Failure mode ' + i).fill('Sample failure mode ' + i);
  await page.getByLabel('Key stakeholders').fill('Sample stakeholders');
  await page.getByLabel("Who benefits if you're wrong?").fill('Sample beneficiaries');
  await page.getByLabel('What evidence would change your mind?').fill('Sample evidence');
  await page.getByRole('button', { name: 'Save Decision' }).click();
}

async function resolveDecision(page, title) {
  const entry = page.locator('.entry-card').filter({ hasText: title });
  await expect(entry).toContainText('Open');
  await entry.getByText(title, { exact: true }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await page.getByRole('radio', { name: 'Occurred', exact: true }).check();
  await expect(page.locator('#brierPreview')).toContainText('0.2401');
  await page.getByRole('button', { name: 'Confirm Resolution' }).click();
  await expect(page.locator('.detail-resolution')).toContainText('Outcome: Occurred');
  await expect(page.locator('.detail-resolution')).toContainText('Brier score: 0.2401');
  await page.getByRole('button', { name: 'Back to list' }).click();
  await expect(entry).toContainText('Occurred · Brier 0.24');
}

test('creates and resolves decisions and shows their calibration', async ({ page }) => {
  await page.goto('/');

  for (let i = 1; i <= 5; i++) {
    const title = 'Sample decision ' + i;
    await createDecision(page, title);
    await resolveDecision(page, title);
  }

  await page.reload();
  await page.getByRole('button', { name: 'Analytics' }).click();
  for (const [label, value] of Object.entries({
    'Total entries': '5', Resolved: '5', 'Avg Brier': '0.24', 'Binary resolved': '5',
  })) {
    const card = page.locator('.stat-card').filter({ has: page.getByText(label, { exact: label !== 'Avg Brier' }) });
    await expect(card.locator('.stat-number')).toHaveText(value);
  }
  await expect(page.getByRole('heading', { name: /Calibration by Bin/ })).toBeVisible();
  const bucket = page.getByRole('row').filter({ hasText: '40–60%' });
  await expect(bucket.getByRole('cell').and(bucket.locator('td:not(:last-child)'))).toHaveText(['40–60%', '5', '51%', '100%', '-49%']);
});

test('exports the entire saved JSON store', async ({ page }) => {
  await page.goto('/');
  await createDecision(page, 'Sample export decision');
  const raw = await page.evaluate(() => localStorage.getItem('dfEngine'));
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export data' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('decision-engine-data.json');
  expect(await readFile(await download.path(), 'utf8')).toBe(raw);
  expect(JSON.parse(raw)).toMatchObject({
    schemaVersion: 2,
    entries: [{ title: 'Sample export decision', status: 'open' }],
  });
});

test('shows an empty state and exports an empty journal', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'My Decisions' }).click();
  await expect(page.getByText('No decisions yet.', { exact: false })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export data' }).click();
  const download = await downloadPromise;
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toEqual({ schemaVersion: 2, entries: [] });

  await page.getByRole('button', { name: 'Analytics' }).click();
  await expect(page.getByText(/Resolve at least 5 binary decisions.*You have 0/)).toBeVisible();
});

test('reports a storage error without touching corrupted data', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('dfEngine', '{invalid JSON'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Could not read or save decisions');
  await createDecision(page, 'Sample unsaved decision');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Sample unsaved decision');
  await page.getByRole('button', { name: 'My Decisions' }).click();
  await expect(page.getByRole('alert')).toContainText('export your data');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export data' }).click();
  const download = await downloadPromise;
  expect(await readFile(await download.path(), 'utf8')).toBe('{invalid JSON');
  expect(await page.evaluate(() => localStorage.getItem('dfEngine'))).toBe('{invalid JSON');
  expect(errors).toEqual([]);
});

test('shows loading and fallback messages when the chart CDN is unavailable', async ({ page }) => {
  await seedCalibration(page);
  let failRequest;
  const delayed = new Promise(resolve => { failRequest = resolve; });
  await page.route(chartCdn, async route => {
    await delayed;
    await route.abort('internetdisconnected');
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Analytics' }).click();
    await expect(page.locator('#calibrationChartContainer').getByRole('status')).toContainText('Loading chart');
  } finally {
    failRequest();
  }
  await expect(page.locator('#calibrationChartContainer').getByRole('status')).toContainText('Chart unavailable');
  await expect(page.getByRole('heading', { name: /Calibration by Bin/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('navigates and activates controls from the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Think it through/ }).press('Enter');
  await page.getByRole('button', { name: 'Save Decision' }).press('Enter');
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Title', { exact: true })).toHaveAccessibleDescription('Title is required.');
  const glossary = page.getByRole('button', { name: 'About forecast probability' });
  await glossary.press('Enter');
  await expect(page.getByRole('tooltip')).toBeVisible();
  await glossary.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);

  await createDecision(page, 'Sample keyboard decision');
  const decision = page.getByRole('button', { name: 'Sample keyboard decision' });
  await decision.press('Enter');
  await expect(page.getByRole('heading', { name: 'Sample keyboard decision' })).toBeFocused();
  await page.getByRole('button', { name: 'Resolve', exact: true }).press('Enter');
  const occurred = page.getByRole('radio', { name: 'Occurred', exact: true });
  await expect(occurred).toBeFocused();
  await occurred.press('Space');
  await page.getByRole('button', { name: 'Confirm Resolution' }).press('Enter');
  await expect(page.locator('.detail-resolution')).toContainText('Outcome: Occurred');
  await page.getByRole('button', { name: 'Back to list' }).press('Enter');
  await expect(decision).toBeFocused();
});

test('has no serious or critical axe violations on the three main views', async ({ page }) => {
  await page.route(chartCdn, route => route.abort());
  await page.goto('/');
  await createDecision(page, 'Sample accessibility decision');

  for (const name of ['My Decisions', '+ New Entry', 'Analytics']) {
    if (name === 'Analytics') {
      await seedCalibration(page);
      await page.reload();
    }
    await page.getByRole('button', { name, exact: true }).click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    const failures = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
    expect(failures, name).toEqual([]);
  }
});

test.describe('mobile performance', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('shows readable main content within 2.5 seconds on Fast 3G', async ({ context, page }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 1_600_000 / 8,
      uploadThroughput: 750_000 / 8,
      connectionType: 'cellular3g',
    });

    await page.addInitScript(() => {
      function measure() {
        const content = document.querySelector('#fullEntryForm .form-section-title');
        const field = document.getElementById('entryTitle');
        const paint = performance.getEntriesByName('first-contentful-paint')[0];
        if (paint && content?.getBoundingClientRect().height && field?.getBoundingClientRect().bottom <= innerHeight) {
          window.mainContentReadableMs = performance.now();
        } else {
          requestAnimationFrame(measure);
        }
      }
      requestAnimationFrame(measure);
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const sample = await page.waitForFunction(() => window.mainContentReadableMs);
    const readableMs = Math.round(await sample.jsonValue());
    console.log('Mobile main content readable (390×844, 4× CPU, Fast 3G): ' + readableMs + ' ms');
    expect(readableMs).toBeLessThan(2500);
  });
});
