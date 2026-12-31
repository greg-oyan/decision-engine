const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { readFile } = require('node:fs/promises');
const fixture = require('./fixtures/store-v1.json');

const sourceDates = [
  ['https://www.nasa.gov/mission/apollo-11/', '1969-07-20'],
  ['https://science.nasa.gov/mission/voyager/voyager-1/', '1977-09-05'],
  ['https://science.nasa.gov/mission/mars-2020-perseverance/', '2021-02-18'],
  ['https://science.nasa.gov/mission/webb/', '2021-12-25'],
  ['https://www.archives.gov/founding-docs/declaration-transcript', '1776-07-04'],
  ['https://www.nasa.gov/mission/artemis-i/', '2022-11-16'],
  ['https://science.nasa.gov/mission/voyager/voyager-2/', '1977-08-20'],
  ['https://www.nasa.gov/mission/apollo-17/', '1972-12-19'],
];

test.beforeEach(async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.goto('/');
});

async function addQuickEntry(page, claim, probabilityKey) {
  await page.getByRole('button', { name: '+ New Entry' }).click();
  await page.locator('#quickMode').click();
  await page.getByLabel('What will happen').fill(claim);
  await page.getByLabel('By when').fill(await page.locator('#quickResolveBy').getAttribute('min'));
  if (probabilityKey) await page.getByRole('slider', { name: 'How sure' }).press(probabilityKey);
  await page.getByRole('button', { name: 'Save quick log' }).click();
}

async function upload(page, contents) {
  const chosen = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import JSON' }).click();
  await (await chosen).setFiles({
    name: 'sample-journal.json',
    mimeType: 'application/json',
    buffer: Buffer.from(contents),
  });
}

test('opens on the full form and swaps to the quick log, one at a time', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Save Decision' })).toBeVisible();
  await expect(page.getByLabel('What will happen')).toBeHidden();
  await page.getByLabel('Claim statement').fill('We ship in March');
  await page.getByRole('button', { name: /Quick log/ }).press('Enter');
  await expect(page.getByLabel('What will happen')).toBeFocused();
  await expect(page.getByLabel('What will happen')).toHaveValue('We ship in March');
  await expect(page.locator('#entryTitle')).toBeHidden();
  await page.getByRole('button', { name: /Think it through/ }).click();
  await expect(page.locator('#entryTitle')).toBeFocused();

  const gap = page.locator('#baseRateGap');
  await page.locator('#forecastProbability').fill('80');
  await page.getByLabel(/Base rate estimate/).fill('75');
  await expect(gap).toBeHidden();
  await page.getByLabel(/Base rate estimate/).fill('30');
  await expect(gap).toHaveText(/You said 80%\. Your own base rate is 30%\..*50 points more likely/);

  await addQuickEntry(page, '   ');
  await expect(page.getByLabel('What will happen')).toHaveAccessibleDescription('Describe the outcome you expect.');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dfEngine')).entries)).toEqual([]);

  await addQuickEntry(page, 'Sample quick decision: the plan ships', 'End');
  await expect(page.getByRole('button', { name: 'Sample quick decision: the plan ships' })).toBeVisible();
  const entry = await page.evaluate(() => JSON.parse(localStorage.getItem('dfEngine')).entries[0]);
  expect(entry).toMatchObject({
    entryMode: 'quick', title: 'Sample quick decision: the plan ships', category: 'other',
    forecastProbability: 100, forecastConfidence: null, assumptions: [], counterfactuals: [],
    forecastHistory: [{ probability: 100, timestamp: entry.createdAt, note: '' }],
  });
});

test('answers all eight sourced practice questions, scores them separately and resets', async ({ page }) => {
  const original = await page.evaluate(() => localStorage.getItem('dfEngine'));
  await page.getByRole('button', { name: 'Practice' }).click();
  await page.getByRole('button', { name: 'Space and history warm-up' }).click();
  await expect(page.getByText('No practice forecasts yet.')).toBeVisible();
  for (const [i, [source, date]] of sourceDates.entries()) {
    await expect(page.locator('#practiceProgress')).toHaveText(i + ' of 8 answered');
    await expect(page.locator('#practiceFeedback')).toBeHidden();
    await page.getByRole('slider', { name: 'Probability the answer is yes' }).press('End');
    await page.getByRole('button', { name: 'Lock in my answer' }).click();
    const feedback = page.locator('#practiceFeedback');
    await expect(feedback.getByRole('heading')).toHaveText('Verified answer: ' + (i % 2 ? 'No' : 'Yes'));
    await expect(feedback.getByRole('link')).toHaveAttribute('href', source);
    await expect(feedback.locator('time')).toHaveAttribute('datetime', date);
    await expect(feedback).toContainText('Brier score: ' + (i % 2 ? '1.00' : '0.00'));
    await page.getByRole('button', { name: i === 7 ? 'See how you did' : 'Next question' }).click();
  }

  await expect(page.getByText('Average Brier score: 0.50 (8 scored)')).toBeVisible();
  await expect(page.getByRole('row', { name: /80–100%.*8.*100%.*50%/ })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('dfEngine'))).toBe(original);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dfEnginePractice')))).toHaveLength(8);
  await page.reload();
  await page.getByRole('button', { name: 'Practice' }).click();
  await page.getByRole('button', { name: 'Space and history warm-up' }).click();
  await expect(page.getByText(/You have finished this set/)).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export practice' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('decision-engine-practice.json');
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toHaveLength(8);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Reset this set' }).click();
  await expect(page.getByText('No practice forecasts yet.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('dfEngine'))).toBe(original);
  expect(await page.evaluate(() => localStorage.getItem('dfEnginePractice'))).toBeNull();
});

test('keeps a forecast timeline and resolves using the latest probability', async ({ page }) => {
  await addQuickEntry(page, 'Sample forecast history');
  await page.getByRole('button', { name: 'Sample forecast history' }).click();
  const history = page.getByRole('region', { name: 'Forecast history' });
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Update forecast' }).click();
  await expect(page.getByLabel('New probability (%)')).toBeFocused();
  await page.getByLabel('New probability (%)').fill('101');
  await page.getByRole('button', { name: 'Save forecast' }).click();
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('New probability (%)').fill('80');
  await page.getByLabel('Rationale (optional)').fill('Sample: new evidence arrived.');
  await page.getByRole('button', { name: 'Save forecast' }).click();
  await expect(history.getByRole('listitem')).toHaveCount(2);
  await expect(history.getByRole('listitem').first()).toContainText('80%');
  await expect(history).toContainText('Sample: new evidence arrived.');

  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await page.getByRole('radio', { name: 'Occurred', exact: true }).check();
  await expect(page.locator('#brierPreview')).toContainText('0.0400');
  await page.getByRole('button', { name: 'Confirm Resolution' }).click();
  await expect(page.locator('.detail-resolution')).toContainText('Brier score: 0.0400');
  await expect(page.getByRole('button', { name: 'Update forecast' })).toHaveCount(0);
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('dfEngine_backup')));
  expect(data.entries[0].forecastHistory.map(item => item.probability)).toEqual([50, 80]);
});

test('migrates the exact legacy store without changing any existing field', async ({ page }) => {
  await page.evaluate(data => localStorage.setItem('dfEngine', JSON.stringify(data)), fixture);
  await page.reload();
  await page.getByRole('button', { name: 'My Decisions' }).click();
  await page.getByRole('button', { name: fixture.entries[0].title }).click();
  await expect(page.getByRole('region', { name: 'Forecast history' })).toContainText('56%');
  const saved = await page.evaluate(() => ({
    raw: localStorage.getItem('dfEngine'), backup: localStorage.getItem('dfEngine_backup'),
  }));
  expect(saved.backup).toBe(saved.raw);
  expect(JSON.parse(saved.raw)).toEqual({
    schemaVersion: 2,
    entries: fixture.entries.map(entry => ({
      ...entry, entryMode: 'full',
      forecastHistory: [{ probability: entry.forecastProbability, timestamp: entry.createdAt, note: '' }],
    })),
  });
});

test('imports v1 decisions without replacing duplicates, rejects bad files and restores the backup', async ({ page }) => {
  await page.getByRole('button', { name: 'My Decisions' }).click();
  await upload(page, '{malformed');
  await expect(page.getByText(/Could not import this file/)).toBeVisible();
  await upload(page, JSON.stringify({ schemaVersion: 2, entries: [{}] }));
  await expect(page.getByText(/Could not import this file/)).toBeVisible();
  await upload(page, JSON.stringify(fixture));
  await expect(page.getByText('Import complete. Added: 2. Existing IDs skipped: 0.')).toBeVisible();
  await upload(page, JSON.stringify(fixture));
  await expect(page.getByText('Import complete. Added: 0. Existing IDs skipped: 2.')).toBeVisible();
  const backup = await page.evaluate(() => localStorage.getItem('dfEngine_backup'));
  await page.evaluate(() => localStorage.setItem('dfEngine', '{malformed!'));
  await page.reload();
  await page.getByRole('button', { name: 'My Decisions' }).click();
  await expect(page.getByRole('heading', { name: 'Recover your journal' })).toBeVisible();
  const promised = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download raw corrupted data' }).click();
  const download = await promised;
  expect(await readFile(await download.path(), 'utf8')).toBe('{malformed!');
  await page.getByRole('button', { name: 'Restore from automatic backup' }).click();
  await expect(page.getByText('Journal restored from automatic backup.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('dfEngine'))).toBe(backup);
  await expect(page.getByRole('button', { name: fixture.entries[0].title })).toBeVisible();
});

test('offers a confirmed reset when neither copy is valid', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('dfEngine', '{malformed');
    localStorage.setItem('dfEngine_backup', '{malformed backup');
  });
  await page.reload();
  await page.getByRole('button', { name: 'My Decisions' }).click();
  await expect(page.getByRole('button', { name: 'Restore from automatic backup' })).toBeHidden();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Reset store' }).click();
  await expect(page.getByText('Journal reset.')).toBeVisible();
  await expect(page.getByText('No decisions yet.', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('dfEngine_backup'))).toBe('{"schemaVersion":2,"entries":[]}');
});

test('shows uncertainty intervals and leaves the point estimate in its own cell', async ({ page }) => {
  await page.getByRole('button', { name: 'Analytics' }).click();
  await expect(page.getByText('Too early to tell')).toBeVisible();
  await expect(page.getByText('Too few to estimate uncertainty')).toBeVisible();
  await page.evaluate(data => localStorage.setItem('dfEngine', JSON.stringify(data)), {
    schemaVersion: 1,
    entries: [
      fixture.entries[1],
      {
        ...fixture.entries[1], id: 'sample-counterexample', archived: false,
        resolution: { ...fixture.entries[1].resolution, outcome: 'did_not_occur', brierScore: 0.2601 },
      },
    ],
  });
  await page.reload();
  await page.getByRole('button', { name: 'Analytics' }).click();
  await expect(page.getByText(/Based on 2 resolved binary forecasts/)).toBeVisible();
  await expect(page.getByText('± 0.010 standard error')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: '95% CI' })).toBeVisible();
  const bucket = page.getByRole('row').filter({ hasText: '40–60%' });
  await expect(bucket.getByRole('cell')).toHaveText(['40–60%', '2', '51%', '50%', '+1%', '9–91%']);
});

test('uses the deployed canonical URL and advertises no enabled sync service', async ({ page }) => {
  const url = 'https://greg-oyan.github.io/decision-engine/';
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', url);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', url);
  expect(JSON.parse(await page.locator('script[type="application/ld+json"]').textContent()).url).toBe(url);

  await page.getByRole('button', { name: 'My Decisions' }).click();
  await page.getByText('Sync & Reminders (Optional)').click();
  await expect(page.getByRole('checkbox', { name: /Enable sync and email reminders/ })).toBeDisabled();
});

test('has no serious or critical accessibility violations on changed views', async ({ page }) => {
  await addQuickEntry(page, 'Sample accessible decision');
  const verify = async label => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter(item => ['serious', 'critical'].includes(item.impact)), label).toEqual([]);
  };
  await verify('My Decisions');
  await page.getByRole('button', { name: 'Sample accessible decision' }).click();
  await page.getByRole('button', { name: 'Update forecast' }).click();
  await verify('Forecast detail and editor');
  await page.getByRole('button', { name: 'Analytics' }).click();
  await verify('Analytics');
  await page.getByRole('button', { name: 'Practice' }).click();
  await verify('Practice');
  await page.getByRole('button', { name: 'Lock in my answer' }).click();
  await verify('Practice answer');
  await page.getByRole('button', { name: '+ New Entry' }).click();
  await verify('New entry');
  await page.getByRole('button', { name: /Think it through/ }).click();
  await verify('Expanded full form');
});
