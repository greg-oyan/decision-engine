const { once } = require('node:events');
const { join } = require('node:path');
const { test, expect } = require('@playwright/test');
const { createRoomServer } = require('../server/room-server');

const todayDone = 'Today: Done';
const todayOpen = 'Today: 0 of 1 (save a decision or answer 1 practice question)';
const practiceTab = page => page.getByRole('button', { name: 'Practice', exact: true });
const todayStatus = (page, view) => page.locator('#view-' + view + ' .daily-activity');

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`Daily loop and presenter at ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: viewport.width === 390, hasTouch: viewport.width === 390,
      timezoneId: 'America/Los_Angeles' });

    test.beforeEach(async ({ page }) => {
      await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    });

    test('counts a decision once for its local day and resumes yesterday’s streak', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2029-03-11T07:30:00Z'));
      await page.goto('/');
      const entry = todayStatus(page, 'new-entry');
      await expect(entry).toContainText(todayOpen);
      await expect(entry).toContainText('No active streak yet');
      await page.getByLabel('What will happen').fill('Sample: The package arrives by the agreed date');
      await page.getByLabel('By when').fill('2029-03-31');
      await page.getByRole('button', { name: 'Save Quick Entry' }).click();
      await practiceTab(page).click();
      const practice = todayStatus(page, 'practice');
      await expect(practice).toContainText(todayDone);
      await expect(practice).toContainText('Streak: 1 day');
      await page.getByRole('button', { name: 'Submit practice forecast' }).click();
      await expect(practice).toContainText('Streak: 1 day');
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dfe_daily_activity')))).toEqual(['2029-03-10']);
      await page.reload();
      await expect(entry).toContainText(todayDone);
      await page.clock.setFixedTime(new Date('2029-03-11T21:00:00Z'));
      await practiceTab(page).click();
      await expect(practice).toContainText(todayOpen);
      await expect(practice).toContainText('Streak: 1 day');
      await page.getByRole('button', { name: 'Submit practice forecast' }).click();
      await expect(practice).toContainText('Streak: 2 days');
      await page.clock.setFixedTime(new Date('2029-03-13T21:00:00Z'));
      await page.reload();
      await expect(entry).toContainText(todayOpen);
      await expect(entry).toContainText('No active streak yet');
    });

    test('refreshes daily progress at local midnight without changing views', async ({ page }) => {
      await page.clock.install({ time: new Date('2029-03-11T07:58:00Z') });
      await page.clock.pauseAt(new Date('2029-03-11T07:59:00Z'));
      await page.goto('/');
      const entry = todayStatus(page, 'new-entry');
      await page.getByLabel('What will happen').fill('Sample: The package arrives by the agreed date');
      await page.getByLabel('By when').fill('2029-03-31');
      await page.getByRole('button', { name: 'Save Quick Entry' }).click();
      await page.getByRole('button', { name: '+ New Entry', exact: true }).click();
      await expect(entry).toContainText(todayDone);

      await page.clock.fastForward(60_000);
      await expect(entry).toContainText(todayOpen);
      await expect(entry).toContainText('Streak: 1 day');

      await page.clock.fastForward(23 * 60 * 60_000);
      await expect(entry).toContainText('No active streak yet');
    });

    test('counts practice separately and offers a review and next steps when the pack ends', async ({ page }) => {
      await page.goto('/');
      const journal = await page.evaluate(() => localStorage.getItem('dfEngine'));
      await practiceTab(page).click();
      const practice = todayStatus(page, 'practice');
      const summary = page.getByRole('region', { name: 'Session Summary' });
      await expect(practice).toContainText(todayOpen);
      await expect(summary).toBeHidden();
      for (let index = 0; index < 8; index++) {
        await page.getByRole('slider', { name: 'Probability the answer is yes' }).press(index > 1 && index % 2 ? 'Home' : 'End');
        await page.getByRole('button', { name: 'Submit practice forecast' }).click();
        await expect(practice).toContainText(todayDone);
        await expect(practice).toContainText('Streak: 1 day');
        await page.getByRole('button', { name: index === 7 ? 'Finish practice' : 'Next question' }).click();
      }
      await expect(summary.getByRole('heading', { name: 'Session Summary' })).toBeFocused();
      await expect(summary.getByRole('heading', { name: 'What went well' })).toBeVisible();
      await expect(summary).toContainText('7 of 8 forecasts favored the verified outcome.');
      await expect(summary.getByRole('heading', { name: 'What to review' })).toBeVisible();
      await expect(summary).toContainText('Did Voyager 1 launch in August 1977? You forecast 100% yes. Answer: No.');
      const screenshots = process.env.LOOP_PRESENTER_SCREENSHOT_DIR;
      if (screenshots) await page.screenshot({ path: join(screenshots, `loop-task-practice-${viewport.width}.png`), fullPage: true });
      await summary.getByRole('button', { name: 'Record a real decision' }).click();
      await expect(page.getByLabel('What will happen')).toBeFocused();
      await expect(todayStatus(page, 'new-entry')).toContainText(todayDone);
      await page.reload();
      await expect(todayStatus(page, 'new-entry')).toContainText('Streak: 1 day');
      await practiceTab(page).click();
      await expect(summary).toBeVisible();
      page.once('dialog', dialog => dialog.accept());
      await summary.getByRole('button', { name: 'Practice again' }).click();
      await expect(summary).toBeHidden();
      await expect(page.getByRole('heading', { name: /Did Apollo 11/ })).toBeFocused();
      await expect(practice).toContainText(todayDone);
      expect(await page.evaluate(() => localStorage.getItem('dfEngine'))).toBe(journal);
    });

    test('does not award daily progress for a practice forecast that failed to save', async ({ page }) => {
      await page.addInitScript(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
          if (key === 'dfEnginePractice') throw new Error('Storage failure');
          return setItem.call(this, key, value);
        };
      });
      await page.goto('/');
      await practiceTab(page).click();
      await page.getByRole('button', { name: 'Submit practice forecast' }).click();
      await expect(page.getByText('Could not save practice results in this browser.')).toBeVisible();
      await expect(todayStatus(page, 'practice')).toContainText(todayOpen);
    });

    test('shows a join code and QR with results above collapsed details on Big Screen', async ({ page, context }) => {
      const server = createRoomServer();
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      let screen, phone;
      try {
        await page.goto('/');
        await page.getByRole('button', { name: 'Live Room' }).click();
        const endpoint = page.getByLabel('Room server URL');
        await expect(endpoint).toHaveValue('');
        await expect(page.getByLabel('Question pack').locator('option')).toHaveText(['Calibration basics']);
        await expect(page.locator('#screenJoin')).toBeHidden();
        await endpoint.fill('ws://127.0.0.1:' + server.address().port);
        await page.getByRole('button', { name: 'Open Room' }).click();
        const joinLink = page.getByLabel('Join link', { exact: true });
        await expect(joinLink).toHaveValue(/^http/);
        const joinUrl = await joinLink.inputValue();
        [screen] = await Promise.all([
          page.waitForEvent('popup'),
          page.getByRole('link', { name: 'Open Big Screen' }).click(),
        ]);
        await expect(screen.getByText('Join Code', { exact: true })).toBeVisible();
        await expect(screen.locator('#screenJoinCode')).toHaveText(new URL(joinUrl).searchParams.get('room'));
        await expect(screen.getByRole('link', { name: 'Open the join page' })).toHaveAttribute('href', joinUrl);
        await expect(screen.getByRole('img', { name: 'QR code to join this room' }).locator('svg path')).toBeVisible();
        const round = screen.getByRole('region', { name: 'Big Screen' });
        await expect(round.locator('#roomResponses')).toHaveText('0');
        await expect(round.locator('#roomAverage')).toHaveText('—');
        await expect(round.locator('#roomAccuracy')).toHaveText('—');
        await expect(round.locator('#screenSourceDetails')).toBeHidden();

        phone = await context.newPage();
        await phone.goto(joinUrl);
        await phone.getByRole('radio', { name: 'Yes' }).check();
        await phone.getByRole('slider', { name: 'Confidence in your answer' }).press('End');
        await phone.getByRole('button', { name: 'Submit answer' }).click();
        await expect(round.locator('#roomResponses')).toHaveText('1');
        await page.getByRole('button', { name: 'Reveal' }).click();
        await expect(round.locator('#roomAverage')).toHaveText('100%');
        await expect(round.locator('#roomAccuracy')).toHaveText('100%');
        const calibration = round.locator('#screenCalibrationDetails');
        const source = round.locator('#screenSourceDetails');
        await expect(calibration.locator('summary')).toBeVisible();
        await expect(source.locator('summary')).toBeVisible();
        await expect(calibration).toHaveJSProperty('open', false);
        await expect(source).toHaveJSProperty('open', false);
        await expect(calibration.locator('table')).toBeHidden();
        await expect(source.getByRole('link', { name: 'NASA · Apollo 11' })).toBeHidden();
        expect((await round.locator('#roomResponses').boundingBox()).y).toBeLessThan((await source.boundingBox()).y);
        const screenshots = process.env.LOOP_PRESENTER_SCREENSHOT_DIR;
        if (screenshots) await screen.screenshot({ path: join(screenshots, `loop-task-presenter-${viewport.width}.png`), fullPage: true });
        await calibration.locator('summary').click();
        await expect(calibration.getByRole('row', { name: '90–100% 1 100% 100%' })).toBeVisible();
        await source.locator('summary').click();
        await expect(source.getByRole('link', { name: 'NASA · Apollo 11' })).toBeVisible();
      } finally {
        await screen?.close();
        await phone?.close();
        server.disconnectClients();
        await new Promise(resolve => server.close(resolve));
      }
    });
  });
}

test('provides a 44px Big Screen join link at 390px', async ({ page }) => {
  const server = createRoomServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let screen;
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Live Room' }).click();
    await page.getByLabel('Room server URL').fill('ws://127.0.0.1:' + server.address().port);
    await page.getByRole('button', { name: 'Open Room' }).click();
    [screen] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Open Big Screen' }).click(),
    ]);
    await screen.setViewportSize({ width: 390, height: 844 });
    const link = screen.getByRole('link', { name: 'Open the join page' });
    await expect(link).toBeVisible();
    const { width, height } = await link.boundingBox();
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
  } finally {
    await screen?.close();
    server.disconnectClients();
    await new Promise(resolve => server.close(resolve));
  }
});
