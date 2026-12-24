const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');

const sampleTitle = 'Sample team decision: release readiness';
const privateNote = 'Sample private note that never appears in the team summary.';
const assumption = 'Sample assumption: vendor delivers the API by Q2.';
const review = 'Sample shared review: the API was available before the release.';

async function openTeams(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Teams', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Teams', exact: true })).toBeVisible();
}

async function createTeam(page) {
  await page.getByLabel('Team decision title').fill(sampleTitle);
  await page.getByLabel('Measurable claim').fill('Sample claim: the release ships by the end of Q2.');
  await page.getByLabel('Resolution date').fill('2030-06-30');
  await page.getByLabel('Team members').fill('Alex, Sam, Jordan');
  await page.getByRole('button', { name: 'Create team decision' }).click();
  await expect(page.getByRole('heading', { name: sampleTitle })).toBeFocused();
}

async function forecast(page, member, probability, note = '') {
  await page.getByLabel('Roster member').selectOption(member);
  await page.getByRole('spinbutton', { name: /Forecast probability/ }).fill(String(probability));
  if (note) await page.getByLabel('Private note (optional)').fill(note);
  await page.getByRole('button', { name: 'Submit private forecast' }).click();
}

async function exportTeam(page) {
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Team Data (JSON)' }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('decision-engine-teams.json');
  return JSON.parse(await readFile(await file.path(), 'utf8'));
}

async function noSeriousViolations(page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(item => ['serious', 'critical'].includes(item.impact))).toEqual([]);
}

test('seals forecasts until all three teammates submit and exports a resolved, anonymous summary', async ({ page }) => {
  await openTeams(page);
  await createTeam(page);
  await expect(page.getByText('0 of 3 submitted')).toBeVisible();
  await expect(page.getByText('No shared assumptions yet.')).toBeVisible();
  await forecast(page, 'Alex', 78, privateNote);
  await forecast(page, 'Sam', 12);
  await expect(page.getByText('2 of 3 submitted')).toBeVisible();
  await expect(page.getByText('Alex — Submitted')).toBeVisible();
  await expect(page.getByText('Sam — Submitted')).toBeVisible();
  await expect(page.getByText('Jordan — Pending')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Group forecast' })).toBeHidden();
  await expect(page.getByText(/78%|12%/)).toHaveCount(0);
  await expect(page.getByLabel('Private note (optional)')).toHaveValue('');
  await expect(page.getByRole('spinbutton', { name: /Forecast probability/ })).toHaveValue('');
  expect((await exportTeam(page)).decisions[0]).toMatchObject({ submittedCount: 2, forecast: null });
  await page.reload();
  await page.getByRole('button', { name: 'Teams', exact: true }).click();
  await expect(page.getByText('2 of 3 submitted')).toBeVisible();
  await noSeriousViolations(page);

  await forecast(page, 'Jordan', 60);
  await expect(page.getByText('3 of 3 submitted')).toBeVisible();
  const group = page.getByRole('region', { name: 'Group forecast' });
  await expect(group).toBeVisible();
  await expect(group.locator('dd')).toHaveText(['50%', '60%', '12%–78%']);
  await expect(group.getByRole('list', { name: 'Anonymized forecasts' }).getByRole('listitem')).toHaveText(['12%', '60%', '78%']);
  await expect(group).not.toContainText(/Alex|Sam|Jordan/);

  await page.getByLabel('New shared assumption').fill(assumption);
  await page.getByRole('button', { name: 'Add assumption' }).click();
  await expect(page.getByLabel('Assumption 1 text')).toHaveValue(assumption);
  await expect(page.getByLabel('Assumption 1 status')).toHaveValue('open');
  await page.getByLabel('Actual outcome').selectOption('yes');
  await page.getByLabel('Shared resolution review note').fill(review);
  await page.getByRole('button', { name: 'Save resolution review' }).click();
  await expect(page.getByRole('alert')).toContainText('Mark each shared assumption Held or Broke');
  await page.getByLabel('Assumption 1 status').selectOption('held');
  await page.getByRole('button', { name: 'Save assumption 1' }).click();
  await page.getByRole('button', { name: 'Save resolution review' }).click();
  const result = page.getByRole('region', { name: 'Resolution review' });
  await expect(result.getByText('Team Brier score')).toBeVisible();
  await expect(result.locator('dd')).toHaveText(['50%', 'Yes', '0.2500']);
  await expect(result.getByText(review)).toBeVisible();
  await expect(page.getByText(assumption + ' — Held')).toBeVisible();
  await expect(page.getByText('No individual rankings are shown to managers by default — team calibration stays focused on shared assumptions and group accuracy.')).toBeVisible();
  await expect(page.getByText(/leaderboard|individual Brier score|Alex.*Brier/)).toHaveCount(0);
  await expect(page.getByText(privateNote)).toHaveCount(0);

  const exported = await exportTeam(page);
  expect(exported.decisions[0]).toMatchObject({
    status: 'resolved',
    forecast: { mean: 50, median: 60, min: 12, max: 78, probabilities: [12, 60, 78] },
    assumptions: [{ text: assumption, status: 'held' }],
    resolution: { outcome: 'yes', teamBrierScore: 0.25, note: review },
  });
  expect(JSON.stringify(exported)).not.toMatch(/ranking|privateNotes|Sample private note/);
  await page.reload();
  await page.getByRole('button', { name: 'Teams', exact: true }).click();
  await expect(result.getByText('0.2500')).toBeVisible();
  await noSeriousViolations(page);

  if (process.env.TEAM_SCREENSHOT_DIR) {
    await page.setViewportSize({ width: 1440, height: 1080 });
    await page.screenshot({ path: join(process.env.TEAM_SCREENSHOT_DIR, 'phase3-teams-1440.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: join(process.env.TEAM_SCREENSHOT_DIR, 'phase3-teams-390.png'), fullPage: true });
  }
});

test('preserves sibling assumption drafts and saves their current assessments with the review', async ({ page }) => {
  await openTeams(page);
  await createTeam(page);
  await forecast(page, 'Alex', 78);
  await forecast(page, 'Sam', 12);
  await forecast(page, 'Jordan', 60);
  const second = 'Sample assumption: documentation ships on time.';
  for (const text of [assumption, second]) {
    await page.getByLabel('New shared assumption').fill(text);
    await page.getByRole('button', { name: 'Add assumption' }).click();
  }
  const firstStatus = page.getByLabel('Assumption 1 status');
  const secondStatus = page.getByLabel('Assumption 2 status');
  const secondText = page.getByLabel('Assumption 2 text');
  await secondStatus.selectOption('held');
  await page.getByRole('button', { name: 'Save assumption 2' }).click();

  const revisedSecond = 'Sample assumption: documentation is available before release.';
  await secondText.fill(revisedSecond);
  await secondStatus.selectOption('broke');
  await firstStatus.selectOption('held');
  await page.getByRole('button', { name: 'Save assumption 1' }).click();
  await expect(secondText).toHaveValue(revisedSecond);
  await expect(secondStatus).toHaveValue('broke');
  expect((await exportTeam(page)).decisions[0].assumptions).toMatchObject([
    { text: assumption, status: 'held' }, { text: second, status: 'held' },
  ]);

  await page.getByLabel('Actual outcome').selectOption('yes');
  await page.getByLabel('Shared resolution review note').fill(review);
  const saveReview = page.getByRole('button', { name: 'Save resolution review' });
  await secondStatus.selectOption('open');
  await saveReview.click();
  await expect(page.getByRole('alert')).toContainText('Mark each shared assumption Held or Broke');
  expect((await exportTeam(page)).decisions[0]).toMatchObject({
    status: 'open', assumptions: [{ status: 'held' }, { text: second, status: 'held' }],
  });

  await secondStatus.selectOption('broke');
  await saveReview.click();
  await expect(page.getByText(revisedSecond + ' — Broke')).toBeVisible();
  expect((await exportTeam(page)).decisions[0]).toMatchObject({
    status: 'resolved', assumptions: [{ status: 'held' }, { text: revisedSecond, status: 'broke' }],
  });
});

test('exports an empty team summary and rejects a duplicate roster', async ({ page }) => {
  await openTeams(page);
  await expect(page.getByText(/No team decisions yet/)).toBeVisible();
  await noSeriousViolations(page);
  expect(await exportTeam(page)).toEqual({ schemaVersion: 1, decisions: [] });
  await page.getByLabel('Team decision title').fill(sampleTitle);
  await page.getByLabel('Measurable claim').fill('Sample claim');
  await page.getByLabel('Resolution date').fill('2030-06-30');
  await page.getByLabel('Team members').fill('Alex, alex');
  await page.getByRole('button', { name: 'Create team decision' }).click();
  await expect(page.getByRole('alert')).toContainText('distinct member labels');
  await expect(page.getByText(/No team decisions yet/)).toBeVisible();
});

test('reports invalid team storage without overwriting it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('dfEngineTeams', 'invalid sample data'));
  await openTeams(page);
  await expect(page.getByRole('alert')).toContainText('Existing data was not changed.');
  await expect(page.getByRole('button', { name: 'Export Team Data (JSON)' })).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('dfEngineTeams'))).toBe('invalid sample data');
});
