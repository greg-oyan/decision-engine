const { test, expect } = require('@playwright/test');

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`Decision UX at ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: viewport.width === 390, hasTouch: viewport.width === 390 });
    test.beforeEach(async ({ page }) => {
      await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    });

    test('loads three clearly labeled samples as drafts and saves only on request', async ({ page }) => {
      await page.clock.setFixedTime(new Date(2029, 0, 20, 12));
      await page.goto('/');
      await page.getByText('New here? Load an example').click();
      const samples = page.getByRole('group', { name: 'Try a sample decision' });
      const note = page.getByText('Sample loaded — edit to make it yours or save to try the flow');
      await page.locator('#quickMode').click();
      const claim = page.getByLabel('What will happen');
      const probability = page.getByRole('slider', { name: 'How sure' });
      const date = page.getByLabel('By when');
      await expect(samples.getByRole('button')).toHaveCount(3);
      for (const [button, fragment, odds, due] of [
        ['Ship a feature', 'onboarding flow', '65', '2029-02-19'],
        ['Hire a contractor', 'agreed milestone', '70', '2029-03-06'],
        ['Study goal', 'focused study sessions', '60', '2029-02-19'],
      ]) {
        await samples.getByRole('button', { name: button }).click();
        await expect(claim).toHaveValue(new RegExp('^Sample: .*' + fragment));
        await expect(probability).toHaveValue(odds);
        await expect(date).toHaveValue(due);
        await expect(note).toBeVisible();
      }
      expect(await page.evaluate(() => getAllEntries())).toEqual([]);
      await page.reload();
      await expect(note).toBeVisible();
      await page.getByRole('button', { name: /Think it through/ }).click();
      await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Sample: Study goal');
      await expect(page.getByRole('slider', { name: 'Probability this happens' })).toHaveValue('60');
      await expect(page.getByLabel('Assumption 1', { exact: true })).not.toBeEmpty();
      await page.getByRole('button', { name: 'Save Decision', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Sample: Study goal', exact: true })).toBeVisible();
      await page.getByRole('button', { name: '+ New Entry', exact: true }).click();
      await page.locator('#quickMode').click();
      await expect(claim).toHaveValue(/^Sample: .*focused study sessions/);
      await expect(note).toBeVisible();
      await page.reload();
      await expect(claim).toHaveValue(/^Sample: .*focused study sessions/);
      await page.getByRole('button', { name: 'Save quick log', exact: true }).click();
      await page.getByRole('button', { name: '+ New Entry', exact: true }).click();
      await expect(claim).toBeEmpty();
      await expect(note).toBeHidden();
      await page.reload();
      await expect(page.getByText('Not saved yet', { exact: true })).toBeVisible();
    });

    test('clears only the submitted form and preserves the opposite draft across reloads', async ({ page }) => {
      await page.goto('/');
      const newEntry = page.getByRole('button', { name: '+ New Entry', exact: true });
      const openFull = page.getByRole('button', { name: /Think it through/ });
      const title = page.getByLabel('Title', { exact: true });
      await page.locator('#quickMode').click();
      const claim = page.getByLabel('What will happen');
      await openFull.click();
      await title.fill('Sample full-form draft');
      await page.getByRole('button', { name: /Quick log/ }).click();

      await saveQuick(page, 'Sample quick decision');
      await newEntry.click();
      await expect(claim).toBeEmpty();
      await openFull.click();
      await expect(title).toHaveValue('Sample full-form draft');
      await page.reload();
      await expect(title).toHaveValue('Sample full-form draft');
      await expect(claim).toBeEmpty();

      await page.getByText('New here? Load an example').click();
      await page.getByRole('button', { name: 'Study goal' }).click();
      await page.locator('#quickMode').click();
      await claim.fill('Sample unrelated quick draft');
      await openFull.click();
      await page.getByRole('button', { name: 'Save Decision', exact: true }).click();
      await newEntry.click();
      await expect(claim).toHaveValue('Sample unrelated quick draft');
      await page.reload();
      await expect(claim).toHaveValue('Sample unrelated quick draft');
      await openFull.click();
      await expect(title).toBeEmpty();
    });

    test('restores quick and full fields including dynamic rows, then clears the draft', async ({ page }) => {
      await page.goto('/');
      await page.locator('#quickMode').click();
      const claim = page.getByLabel('What will happen');
      const title = page.getByLabel('Title', { exact: true });
      const date = page.getByLabel('By when');
      const dateValue = await date.getAttribute('min');
      await claim.fill('Sample draft: a delivery arrives by the agreed date');
      await page.getByRole('slider', { name: 'How sure' }).press('ArrowRight');
      await date.fill(dateValue);
      await expect(page.getByText('Draft saved', { exact: true })).toBeVisible();
      await page.reload();
      await expect(claim).toHaveValue('Sample draft: a delivery arrives by the agreed date');
      await expect(date).toHaveValue(dateValue);
      await expect(page.locator('#quickProbabilityValue')).toHaveText('51%');
      await page.getByRole('button', { name: /Think it through/ }).click();
      await title.fill('Sample full draft');
      await page.getByRole('button', { name: 'Add assumption' }).click();
      await page.getByLabel('Assumption 4', { exact: true }).fill('Sample assumption: the date stays fixed.');
      await page.getByRole('button', { name: 'Practice', exact: true }).click();
      await page.getByRole('button', { name: '+ New Entry', exact: true }).click();
      await expect(title).toHaveValue('Sample full draft');
      await page.reload();
      await expect(title).toHaveValue('Sample full draft');
      await expect(page.getByLabel('Assumption 4', { exact: true })).toHaveValue('Sample assumption: the date stays fixed.');
      await page.getByRole('button', { name: 'Remove assumption 4' }).click();
      await page.reload();
      await expect(page.getByLabel('Assumption 4', { exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Clear draft', exact: true }).click();
      await expect(title).toBeFocused();
      await expect(title).toBeEmpty();
      await expect(claim).toBeEmpty();
      await page.reload();
      await expect(claim).toBeEmpty();
      await expect(date).toBeEmpty();
      await expect(page.getByText('Not saved yet', { exact: true })).toBeVisible();
    });

    test('reports unavailable draft storage without discarding input', async ({ page }) => {
      await page.addInitScript(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
          if (key === 'dfe_entry_draft') throw new Error('Sample storage failure');
          return setItem.call(this, key, value);
        };
      });
      await page.goto('/');
      await page.locator('#quickMode').click();
      const claim = page.getByLabel('What will happen');
      await claim.fill('Sample draft when storage is unavailable');
      await expect(page.getByText('Draft not saved — browser storage is unavailable.')).toBeVisible();
      await expect(claim).toHaveValue('Sample draft when storage is unavailable');
    });

    test('archives immediately, undoes using the toast, and allows dismissal', async ({ page }) => {
      await page.goto('/');
      const claim = 'Sample decision: the planned delivery arrives';
      await saveQuick(page, claim);
      const entry = page.getByRole('button', { name: claim, exact: true });
      const archive = page.getByRole('button', { name: 'Archive', exact: true });
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      const dialogs = [];
      page.on('dialog', dialog => {
        dialogs.push(dialog.type());
        return dialog.accept();
      });
      await entry.click();
      await archive.press('Enter');
      await expect(entry).toBeHidden();
      await expect(undo).toBeFocused();
      await expect(page.getByText('Decision archived.', { exact: true })).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(undo).toBeHidden();
      await expect(entry).toBeFocused();
      await page.reload();
      await page.getByRole('button', { name: 'My Decisions', exact: true }).click();
      await entry.click();
      await archive.click();
      await page.getByRole('button', { name: 'Dismiss archive notification' }).click();
      await expect(undo).toBeHidden();
      await page.getByRole('combobox', { name: 'Filter by status' }).selectOption('archived');
      await expect(entry).toBeVisible();
      expect(dialogs).toEqual([]);
    });

    test('wraps long unbroken claims in the decision list and detail', async ({ page }) => {
      await page.goto('/');
      const claim = 'Z'.repeat(400);
      await saveQuick(page, claim);
      const card = page.locator('.entry-card-link');
      await expect(card).toBeVisible();
      const fitsViewport = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      expect(await fitsViewport()).toBe(true);
      await card.click();
      await expect(page.getByText(claim, { exact: true })).toBeVisible();
      expect(await fitsViewport()).toBe(true);
    });

    test('offers direct next steps from empty Decisions and insufficient Analytics', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'My Decisions', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Export data' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Import JSON' })).toBeVisible();
      await page.getByRole('button', { name: 'Record your first decision' }).click();
      await expect(page.getByLabel('Title', { exact: true })).toBeFocused();

      const analytics = page.getByRole('button', { name: 'Analytics', exact: true });
      await analytics.click();
      const record = page.getByRole('button', { name: 'Record a decision', exact: true });
      expect((await record.boundingBox()).y).toBeLessThan((await page.getByText('Total entries', { exact: true }).boundingBox()).y);
      await record.click();
      await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
      await saveQuick(page, 'Sample decision: the library opens on schedule');
      await analytics.click();
      await page.getByRole('button', { name: 'Resolve a pending decision' }).click();
      await expect(page.getByRole('heading', { name: 'Sample decision: the library opens on schedule', exact: true })).toBeVisible();
      await expect(page.getByRole('radio', { name: 'Occurred', exact: true })).toBeFocused();
      await expect(page.getByRole('button', { name: 'Record your first decision' })).toBeHidden();
    });

    test('puts the team creation form before export on first run', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Teams', exact: true }).click();
      const create = page.getByRole('button', { name: 'Create team decision' });
      const exportButton = page.getByRole('button', { name: 'Export Team Data (JSON)' });
      await expect(create).toBeVisible();
      await expect(exportButton).toBeEnabled();
      expect((await create.boundingBox()).y).toBeLessThan((await exportButton.boundingBox()).y);
    });
  });
}

async function saveQuick(page, claim) {
  await page.locator('#quickMode').click();
  await page.getByLabel('What will happen').fill(claim);
  const date = page.getByLabel('By when');
  await date.fill(await date.getAttribute('min'));
  await page.getByRole('button', { name: 'Save quick log', exact: true }).click();
}
