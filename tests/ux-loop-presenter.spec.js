const { once } = require('node:events');
const { join } = require('node:path');
const { test, expect } = require('@playwright/test');
const { createRoomServer } = require('../server/room-server');

const practiceTab = page => page.getByRole('button', { name: 'Practice', exact: true });

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`Daily loop and presenter at ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: viewport.width === 390, hasTouch: viewport.width === 390,
      timezoneId: 'America/Los_Angeles' });

    test.beforeEach(async ({ page }) => {
      await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    });

    test('counts practice separately and offers a review and next steps when the pack ends', async ({ page }) => {
      await page.goto('/');
      const journal = await page.evaluate(() => localStorage.getItem('dfEngine'));
      await practiceTab(page).click();
      await page.getByRole('button', { name: 'Space and history warm-up' }).click();
      const summary = page.getByRole('region', { name: 'Session Summary' });
      await expect(summary).toBeHidden();
      for (let index = 0; index < 8; index++) {
        await page.getByRole('slider', { name: 'Probability the answer is yes' }).press(index > 1 && index % 2 ? 'Home' : 'End');
        await page.getByRole('button', { name: 'Lock in my answer' }).click();
        await page.getByRole('button', { name: index === 7 ? 'See how you did' : 'Next question' }).click();
      }
      await expect(summary.getByRole('heading', { name: 'Session Summary' })).toBeFocused();
      await expect(summary.getByRole('heading', { name: 'What went well' })).toBeVisible();
      await expect(summary).toContainText('7 of 8 forecasts favored the verified outcome.');
      await expect(summary.getByRole('heading', { name: 'What to review' })).toBeVisible();
      await expect(summary).toContainText('Did Voyager 1 launch in August 1977? You forecast 100% yes. Answer: No.');
      const screenshots = process.env.LOOP_PRESENTER_SCREENSHOT_DIR;
      if (screenshots) await page.screenshot({ path: join(screenshots, `loop-task-practice-${viewport.width}.png`), fullPage: true });
      await summary.getByRole('button', { name: 'Record a real decision' }).click();
      await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
      await page.reload();
      await practiceTab(page).click();
      await page.getByRole('button', { name: 'Space and history warm-up' }).click();
      await expect(summary).toBeVisible();
      page.once('dialog', dialog => dialog.accept());
      await summary.getByRole('button', { name: 'Practice again' }).click();
      await expect(summary).toBeHidden();
      await expect(page.getByRole('heading', { name: /Did Apollo 11/ })).toBeFocused();
      expect(await page.evaluate(() => localStorage.getItem('dfEngine'))).toBe(journal);
    });

    test('shows a join code and QR with results above collapsed details on Big Screen', async ({ page, context }) => {
      const server = createRoomServer();
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      let screen, phone;
      try {
        await page.goto('/?live=1');
        await page.getByRole('button', { name: 'Live Room' }).click();
        const endpoint = page.getByLabel('Room server URL');
        await expect(endpoint).toHaveValue('');
        await expect(page.getByLabel('Question pack').locator('option')).toHaveText(['Harder than they look', 'How many on the other side see you as an enemy?', 'Space and history warm-up']);
        await page.getByLabel('Question pack').selectOption({ label: 'Space and history warm-up' });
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
    await page.goto('/?live=1');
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
