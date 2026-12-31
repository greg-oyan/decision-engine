const { test, expect } = require('@playwright/test');

test('keeps a quick decision available in the journal after reload', async ({ page }) => {
  await page.goto('/');
  await page.locator('#quickMode').click();
  await page.getByLabel('What will happen').fill('Sample decision for the journal workflow');
  await page.getByLabel('By when').fill(await page.locator('#quickResolveBy').getAttribute('min'));
  await page.getByRole('button', { name: 'Save quick log' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'My Decisions' }).click();
  await expect(page.getByRole('button', { name: 'Sample decision for the journal workflow' })).toBeVisible();
});
