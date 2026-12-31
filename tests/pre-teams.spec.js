const { test, expect } = require('@playwright/test');

test('keeps a draft quick entry when switching through practice and live rooms', async ({ page }) => {
  await page.goto('/?live=1');
  await page.locator('#quickMode').click();
  const draft = page.getByLabel('What will happen');
  await draft.fill('Sample draft for the decision workflow');
  await page.getByRole('button', { name: 'Practice' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Live Room' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Live Room', exact: true })).toBeVisible();
  await expect(page.getByLabel('Room server URL')).toHaveValue('');
  await page.getByRole('button', { name: '+ New Entry' }).press('Enter');
  await expect(draft).toHaveValue('Sample draft for the decision workflow');
});
