const { once } = require('node:events');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { createRoomServer } = require('../server/room-server');

async function noSeriousViolations(page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(item => ['serious', 'critical'].includes(item.impact))).toEqual([]);
}

test('leaves rooms unconfigured and hides the proposed pack until requested', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Live Room' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Live Room' })).toBeVisible();
  await expect(page.getByLabel('Room server URL')).toHaveValue('');
  await expect(page.getByLabel('Question pack').locator('option')).toHaveText(['Calibration basics']);
  await page.getByRole('button', { name: 'Open Room' }).click();
  await expect(page.getByRole('alert')).toContainText('No room server configured');
  await expect(page.getByLabel('Room server URL')).toBeFocused();
  await page.routeWebSocket('ws://127.0.0.1:8787/rooms', socket => socket.close());
  await page.getByLabel('Room server URL').fill('ws://127.0.0.1:8787');
  await page.getByRole('button', { name: 'Open Room' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not reach the room server');
  await expect(page.locator('#roomStatus')).toHaveText('Room server offline.');
  await noSeriousViolations(page);
  await page.goto('/?showPendingPacks=1');
  await page.getByRole('button', { name: 'Live Room' }).click();
  await expect(page.getByLabel('Question pack').locator('option')).toHaveText([
    'Calibration basics', 'Proposed — pending Greg’s approval: How many on the other side see you as an enemy?',
  ]);
});

test('opens a room from a local file without sharing its filesystem path', async ({ page }) => {
  const server = createRoomServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(pathToFileURL(join(__dirname, '../index.html')).href);
    await page.getByRole('button', { name: 'Live Room' }).click();
    await page.getByLabel('Room server URL').fill('ws://127.0.0.1:' + server.address().port);
    await page.getByRole('button', { name: 'Open Room' }).click();
    await expect(page.getByRole('heading', { name: 'Host controls' })).toBeVisible();
    await expect(page.locator('#roomCodeDisplay')).toHaveText(/^[0-9A-F]{8}$/);
    await expect(page.getByText(/Share the room code and server URL manually/)).toBeVisible();
    await expect(page.getByLabel('Join link', { exact: true })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Big Screen' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    server.disconnectClients();
    await new Promise(resolve => server.close(resolve));
  }
});

test('runs an anonymous phone round on a separate big screen and restores the host after a drop', async ({ browser, page }) => {
  const server = createRoomServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Live Room' }).click();
    await page.getByLabel('Room server URL').fill('ws://127.0.0.1:' + server.address().port);
    await page.getByRole('button', { name: 'Open Room' }).click();
    await expect(page.getByRole('heading', { name: 'Host controls' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'QR code for the join link' }).locator('svg path')).toBeVisible();
    const joinUrl = await page.getByLabel('Join link', { exact: true }).inputValue();
    expect(new URL(joinUrl).searchParams.get('room')).toMatch(/^[0-9A-F]{8}$/);
    const [screen] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Open Big Screen' }).click(),
    ]);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await expect(phone.getByRole('heading', { name: 'Room question' })).toBeVisible();
    await expect(phone.getByRole('heading', { name: /Apollo 11/ })).toBeVisible();
    await expect(screen.locator('#roomParticipants')).toHaveText('1');
    await expect(screen.getByText('No answers yet.')).toBeVisible();
    await expect(screen.getByRole('heading', { name: 'Host controls' })).toBeHidden();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(phone.getByText('The host has paused the room.')).toBeVisible();
    await expect(phone.getByRole('button', { name: 'Submit answer' })).toBeHidden();
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await phone.getByRole('radio', { name: 'Yes' }).check();
    await phone.getByRole('slider', { name: 'Confidence in your answer' }).press('End');
    await noSeriousViolations(phone);
    await phone.getByRole('button', { name: 'Submit answer' }).click();
    await expect(phone.getByText(/Answer recorded/)).toBeVisible();
    await expect(screen.locator('#roomAverage')).toHaveText('100%');
    await expect(screen.locator('#roomAccuracy')).toHaveText('—');
    await page.locator('#roomStatus').evaluate(element => {
      window.roomReconnect = new Promise(resolve => {
        const changes = [];
        const observer = new MutationObserver(() => {
          changes.push(element.textContent);
          if (element.textContent === 'Room connected.' && changes.some(value => value.includes('Reconnecting'))) {
            observer.disconnect();
            resolve(changes);
          }
        });
        observer.observe(element, { childList: true });
      });
    });
    server.disconnectClients();
    expect(await page.evaluate(() => window.roomReconnect)).toContain('Connection lost. Reconnecting to the room…');
    await expect(phone.getByText(/Answer recorded/)).toBeVisible();
    await page.getByRole('button', { name: 'Reveal', exact: true }).click();
    await expect(screen.locator('#roomAccuracy')).toHaveText('100%');
    await screen.getByText('Question source and explanation', { exact: true }).click();
    await expect(screen.getByRole('link', { name: 'NASA · Apollo 11' })).toBeVisible();
    await expect(screen.getByText('We all do this', { exact: false })).toBeVisible();
    await noSeriousViolations(page);
    await noSeriousViolations(screen);
    if (process.env.ROOM_SCREENSHOT_DIR) {
      await page.setViewportSize({ width: 1440, height: 1080 });
      await page.screenshot({ path: join(process.env.ROOM_SCREENSHOT_DIR, 'phase2-live-room-1440.png'), fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: join(process.env.ROOM_SCREENSHOT_DIR, 'phase2-live-room-390.png'), fullPage: true });
    }
    await page.getByRole('button', { name: 'Hide', exact: true }).click();
    await expect(screen.locator('#roomGroup')).toBeHidden();
    await expect(phone.getByText('The host has hidden the screen.')).toBeVisible();
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await expect(screen.locator('#roomAccuracy')).toHaveText('100%');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(phone.getByRole('heading', { name: /Voyager 1/ })).toBeVisible();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(screen.getByRole('heading', { name: /Apollo 11/ })).toBeVisible();
    await expect(screen.locator('#roomResponses')).toHaveText('0');
    await expect(phone.getByRole('button', { name: 'Submit answer' })).toBeVisible();
  } finally {
    await context.close();
    server.disconnectClients();
    await new Promise(resolve => server.close(resolve));
  }
});
