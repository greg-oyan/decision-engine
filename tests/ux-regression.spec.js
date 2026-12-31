const { test, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');

async function saveQuickDecision(page, claim) {
  await page.locator('#quickMode').click();
  await page.getByLabel('What will happen').fill(claim);
  await page.getByRole('slider', { name: 'How sure' }).press('ArrowRight');
  const date = page.getByLabel('By when');
  await date.fill(await date.getAttribute('min'));
  await page.getByRole('button', { name: 'Save quick log' }).click();
}

async function openView(page, name) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?live=1', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name, exact: true }).click();
  return errors;
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`UX regression at ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: viewport.width === 390, hasTouch: viewport.width === 390 });

    test('saves a quick forecast and lists it in My Decisions', async ({ page }) => {
      await page.goto('/');
      const claim = 'Sample decision: the library opens on time';
      await saveQuickDecision(page, claim);
      await page.getByRole('button', { name: 'My Decisions', exact: true }).click();
      await expect(page.getByRole('button', { name: claim, exact: true })).toBeVisible();
      await expect(page.getByText('51% forecast', { exact: true })).toBeVisible();
    });

    test('filters, archives, restores, and round-trips a journal entry as JSON', async ({ page, browser }) => {
      await page.goto('/');
      const claim = 'Sample decision: the library closes on time';
      await saveQuickDecision(page, claim);
      await page.getByRole('button', { name: 'My Decisions', exact: true }).click();
      const entry = page.getByRole('button', { name: claim, exact: true });
      const search = page.getByRole('textbox', { name: 'Search decisions' });
      const status = page.getByRole('combobox', { name: 'Filter by status' });
      await expect(entry).toBeVisible();
      await search.fill('no matching claim');
      await expect(entry).toBeHidden();
      await search.fill('library');
      await expect(entry).toBeVisible();
      await search.clear();
      await entry.click();
      page.once('dialog', dialog => dialog.accept());
      await page.getByRole('button', { name: 'Archive', exact: true }).click();
      await expect(entry).toBeHidden();
      await status.selectOption({ label: 'Archived' });
      await expect(entry).toBeVisible();
      await entry.click();
      await page.getByRole('button', { name: 'Unarchive', exact: true }).click();
      await page.getByRole('button', { name: 'My Decisions', exact: true }).click();
      await expect(entry).toBeHidden();
      await status.selectOption({ label: 'Open only' });
      await expect(entry).toBeVisible();

      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export data', exact: true }).click();
      const download = await downloadPromise;
      const exportBytes = await readFile(await download.path());
      expect(JSON.parse(exportBytes)).toMatchObject({
        entries: [{ claim, archived: false, status: 'open', forecastProbability: 51 }],
      });

      const freshContext = await browser.newContext({ viewport, isMobile: viewport.width === 390, hasTouch: viewport.width === 390 });
      try {
        const imported = await freshContext.newPage();
        await imported.goto(page.url());
        await imported.getByRole('button', { name: 'My Decisions', exact: true }).click();
        const importedEntry = imported.getByRole('button', { name: claim, exact: true });
        await expect(importedEntry).toBeHidden();
        const chooserPromise = imported.waitForEvent('filechooser');
        await imported.getByRole('button', { name: 'Import JSON', exact: true }).click();
        await (await chooserPromise).setFiles({
          name: download.suggestedFilename(), mimeType: 'application/json', buffer: exportBytes,
        });
        await expect(importedEntry).toBeVisible();
        await expect(imported.getByText('51% forecast', { exact: true })).toBeVisible();
      } finally {
        await freshContext.close();
      }
    });

    test('opens Analytics cleanly for a new journal', async ({ page }) => {
      const errors = await openView(page, 'Analytics');
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
      await expect(page.getByText(/Resolve at least 5 binary decisions/)).toBeVisible();
      await expect(page.getByRole('alert')).toBeHidden();
      expect(errors).toEqual([]);
    });

    test('shows sourced feedback immediately after a practice forecast', async ({ page }) => {
      await openView(page, 'Practice');
      await page.getByRole('button', { name: 'Space and history warm-up' }).click();
      const source = page.getByRole('link', { name: 'NASA · Apollo 11' });
      await expect(page.getByRole('heading', { name: /Did Apollo 11 land/ })).toBeVisible();
      await expect(source).toBeHidden();
      await page.getByRole('slider', { name: 'Probability the answer is yes' }).press('End');
      await page.getByRole('button', { name: 'Lock in my answer', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Verified answer: Yes' })).toBeVisible();
      await expect(source).toBeVisible();
      await expect(source).toHaveAttribute('href', 'https://www.nasa.gov/mission/apollo-11/');
    });

    test('shows Live Room setup without an active room or a pending pack', async ({ page }) => {
      const sockets = [];
      page.on('websocket', socket => sockets.push(socket.url()));
      const errors = await openView(page, 'Live Room');
      await expect(page.getByRole('heading', { name: 'Live Room', exact: true })).toBeVisible();
      await expect(page.getByLabel('Room server URL')).toHaveValue('');
      await expect(page.getByRole('combobox', { name: 'Question pack' }).getByRole('option')).toHaveText(['Harder than they look', 'How many on the other side see you as an enemy?', 'Space and history warm-up']);
      await expect(page.getByRole('button', { name: 'Open Room', exact: true })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Room code', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Join Room', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Host controls' })).toBeHidden();
      await expect(page.getByRole('heading', { name: 'Big Screen' })).toBeHidden();
      expect(sockets).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('shows the controls to create a team decision', async ({ page }) => {
      const errors = await openView(page, 'Teams');
      await expect(page.getByRole('heading', { name: 'Teams', exact: true })).toBeVisible();
      for (const label of ['Team decision title', 'Resolution date', 'Measurable claim', 'Team members']) {
        await expect(page.getByLabel(label, { exact: true })).toBeVisible();
      }
      const create = page.getByRole('button', { name: 'Create team decision', exact: true });
      await expect(create).toBeVisible();
      await expect(create).toBeEnabled();
      await expect(page.getByRole('alert')).toBeHidden();
      expect(errors).toEqual([]);
    });
  });
}
