const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { readFile } = require('node:fs/promises');

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const showsHints = viewport.width >= 768;
  const optionName = (label, key) => showsHints ? `${label} ${key}` : label;
  test.describe(`UX controls at ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: viewport.width === 390, hasTouch: viewport.width === 390 });
    test.beforeEach(async ({ page }) => {
      await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    });

    test('keeps only Search in the header and puts settings in the footer', async ({ page }) => {
      await page.goto('/');
      const buttons = page.locator('header').getByRole('button');
      await expect(buttons).toHaveCount(1);
      await expect(buttons.first()).toHaveAccessibleName('Search');
      const footer = page.getByRole('contentinfo');
      await expect(footer.getByRole('button', { name: 'Dark mode' })).toBeVisible();
      await expect(footer.getByRole('button', { name: 'Keyboard shortcuts' })).toBeVisible();
    });

    test('follows the system theme until an explicit choice is made', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto('/');
      const root = page.locator('html');
      const toggle = page.getByRole('button', { name: 'Dark mode' });
      await expect(root).toHaveAttribute('data-theme', 'dark');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await page.emulateMedia({ colorScheme: 'light' });
      await expect(root).toHaveAttribute('data-theme', 'light');
      await toggle.click();
      await expect(root).toHaveAttribute('data-theme', 'dark');
      await page.reload();
      await expect(root).toHaveAttribute('data-theme', 'dark');
      await toggle.click();
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.reload();
      await expect(root).toHaveAttribute('data-theme', 'light');
    });

    test('skips directly to main and keeps single-key shortcuts out of form fields', async ({ page }) => {
      await page.goto('/');
      const skip = page.getByRole('link', { name: 'Skip to main content' });
      const main = page.getByRole('main');
      const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
      await expect(skip).not.toBeInViewport();
      await page.keyboard.press('Tab');
      await expect(skip).toBeFocused();
      await expect(skip).toBeInViewport();
      await page.keyboard.press('Enter');
      await expect(main).toBeFocused();
      await page.keyboard.press('?');
      await expect(sheet).toBeVisible();
      if (showsHints) await expect(sheet.getByText('Go to Teams')).toBeVisible();
      else await expect(sheet.getByText('Go to Teams')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(main).toBeFocused();
      await page.keyboard.press('6');
      const teams = page.getByRole('button', { name: 'Teams', exact: true });
      await expect(teams).toBeFocused();
      await page.keyboard.press('1');
      const claim = page.getByRole('textbox', { name: 'What will happen' });
      await claim.focus();
      await page.keyboard.press('?');
      await page.keyboard.press('6');
      await expect(claim).toHaveValue('?6');
      await expect(sheet).toBeHidden();

      const help = page.getByRole('button', { name: 'Keyboard shortcuts' });
      await help.click();
      await sheet.getByRole('checkbox', { name: 'Enable single-key shortcuts' }).uncheck();
      await page.keyboard.press('Escape');
      await expect(help).toBeFocused();
      await page.reload();
      await help.focus();
      await page.keyboard.press('?');
      await page.keyboard.press('6');
      await expect(sheet).toBeHidden();
      await expect(claim).toBeVisible();
      await help.click();
      await expect(sheet.getByRole('checkbox')).not.toBeChecked();
    });

    test('fuzzy-searches views, decisions, and actions with keyboard and pointer', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('/');
      const claim = 'Sample decision: library opening';
      const claimInput = page.getByLabel('What will happen');
      await claimInput.fill(claim);
      const date = page.getByLabel('By when');
      await date.fill(await date.getAttribute('min'));
      await page.getByRole('button', { name: 'Save Quick Entry' }).click();

      const trigger = page.getByRole('button', { name: 'Search', exact: true });
      const dialog = page.getByRole('dialog', { name: 'Command palette' });
      const search = dialog.getByRole('combobox');
      const close = dialog.getByRole('button', { name: 'Close' });
      await trigger.focus();
      await page.keyboard.press('Control+k');
      await expect(search).toBeFocused();
      await expect(dialog.getByRole('option', { name: optionName('New Entry', '1'), exact: true })).toHaveAttribute('aria-selected', 'true');
      await search.press('ArrowDown');
      await expect(dialog.getByRole('option', { name: optionName('My Decisions', '2'), exact: true })).toHaveAttribute('aria-selected', 'true');
      await search.press('ArrowUp');
      await expect(dialog.getByRole('option', { name: optionName('New Entry', '1'), exact: true })).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(search).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();

      await page.keyboard.press('Meta+k');
      await search.fill('anltcs');
      await search.press('Enter');
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
      await trigger.click();
      await search.fill('lbry opng');
      await dialog.getByRole('option', { name: claim }).click();
      await expect(page.getByRole('heading', { name: claim })).toBeFocused();

      await trigger.click();
      await search.fill('no-such-command');
      await expect(dialog.getByRole('status')).toHaveText('No matching commands.');
      await search.press('Enter');
      await expect(dialog).toBeVisible();
      await search.fill('toggle theme');
      await search.press('Enter');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(trigger).toBeFocused();

      await trigger.click();
      await search.fill('export json');
      const downloadPromise = page.waitForEvent('download');
      await search.press('Enter');
      const download = await downloadPromise;
      expect(JSON.parse(await readFile(await download.path(), 'utf8')).entries).toMatchObject([{ claim }]);
      await trigger.click();
      await search.fill('open keyboard');
      await search.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    });

    test('keeps commands usable when the journal cannot be read', async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('dfEngine', '{unreadable'));
      await page.goto('/');
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Command palette' });
      await expect(dialog.getByRole('status')).toContainText('Saved decisions are unavailable.');
      await dialog.getByRole('option', { name: optionName('Practice', '4'), exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
    });

    for (const colorScheme of ['light', 'dark']) {
      test(`passes serious/critical axe and text contrast checks in ${colorScheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.goto('/');
        const nav = page.getByRole('navigation', { name: 'Decision views' });
        for (const button of await nav.getByRole('button').all()) {
          await button.click();
          await expectAccessible(page, await button.innerText(), viewport.width);
        }
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        await expectAccessible(page, 'Command palette', viewport.width);
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
        await expectAccessible(page, 'Keyboard shortcut sheet', viewport.width);
        await page.keyboard.press('Escape');

        expect(await page.evaluate(() => {
          const toast = document.createElement('div');
          toast.className = 'toast';
          document.body.append(toast);
          const duration = parseFloat(getComputedStyle(toast).transitionDuration);
          toast.remove();
          return duration;
        })).toBeLessThan(0.001);
      });
    }
  });
}

for (const { width, hasTouch, showsHints } of [
  { width: 767, hasTouch: false, showsHints: false },
  { width: 768, hasTouch: false, showsHints: true },
  { width: 1024, hasTouch: true, showsHints: false },
]) {
  test.describe(`Shortcut hints at ${width}px with touch ${hasTouch ? 'on' : 'off'}`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch });

    test('shows keyboard hints only for wide pointer-and-hover layouts', async ({ page }) => {
      await page.goto('/');
      const search = page.getByRole('button', { name: 'Search', exact: true });
      const help = page.getByRole('button', { name: 'Keyboard shortcuts' });
      if (showsHints) {
        await expect(search).toHaveAttribute('title', 'Search (Ctrl+K or Cmd+K)');
        await expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
        await expect(help).toHaveAttribute('aria-keyshortcuts', '?');
      } else {
        await expect(search).not.toHaveAttribute('title');
        await expect(search).not.toHaveAttribute('aria-keyshortcuts');
        await expect(help).not.toHaveAttribute('aria-keyshortcuts');
      }
      await search.click();
      const menuHint = page.locator('#commandResults kbd').first();
      if (showsHints) await expect(menuHint).toBeVisible();
      else await expect(menuHint).toBeHidden();
      await page.keyboard.press('Escape');
      await help.click();
      const helpHints = page.locator('#shortcutDialog kbd');
      if (showsHints) await expect(helpHints.first()).toBeVisible();
      else await expect(page.locator('#shortcutDialog kbd:visible')).toHaveCount(0);
    });
  });
}

async function expectAccessible(page, name, viewportWidth) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const failures = violations
    .filter(item => item.id === 'color-contrast' || ['serious', 'critical'].includes(item.impact))
    .map(item => ({ id: item.id, nodes: item.nodes.map(node => ({ target: node.target, summary: node.failureSummary })) }));
  expect(failures, name).toEqual([]);
  if (viewportWidth === 390) {
    const undersized = await page.locator('button:visible, summary:visible, a.btn:visible').evaluateAll(elements =>
      elements.filter(element => {
        const { width, height } = element.getBoundingClientRect();
        return width < 44 || height < 44;
      }).map(element => element.textContent.trim()));
    expect(undersized, name).toEqual([]);
    expect(await page.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth), name).toBe(true);
  }
}
