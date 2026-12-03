import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

// The seed reloads the page when it is done; the test does that itself, so it knows when it ends.
const seed = readFileSync(new URL('../../scripts/preview-seed.js', import.meta.url), 'utf8').replace('location.reload();', '');

/** Loads the app with the sample pyramid, chores, habits and notes from scripts/preview-seed.js. */
export async function openWithSample(page: Page) {
  await page.goto('/');
  await expect(page.locator('.main')).toBeVisible();
  await page.evaluate(`(${seed})()`);
  await page.reload();
  await expect(page.locator('.main')).toBeVisible();
}

/** Collects uncaught errors and console errors, so a test can fail on any of them. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1000) < 760;

/** Goes to a view through the menu the screen size uses: the side rail, or the tab bar and More. */
export async function goTo(page: Page, label: string) {
  if (!isPhone(page)) {
    await page.locator('.rail').getByRole('button', { name: new RegExp(`^${label}`) }).first().click();
    return;
  }
  const tab = page.locator('.tabs .tab', { hasText: label });
  if (await tab.count()) {
    await tab.first().click();
    return;
  }
  await page.locator('.tabs .tab', { hasText: /More|Help|Settings|Timeline|Review|Statistics|Inbox/ }).last().click();
  await page.getByRole('menuitem', { name: new RegExp(label) }).click();
}

/** Nothing on the page is wider than the screen (no sideways scrolling on a phone). */
export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll<HTMLElement>('.main *, .modal, .modal *, .popover, .popover *')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || getComputedStyle(el).visibility === 'hidden') return false;
        // Inside an element that scrolls sideways on purpose (a toolbar, the timeline) is fine.
        for (let p = el.parentElement; p; p = p.parentElement) {
          const ox = getComputedStyle(p).overflowX;
          if ((ox === 'auto' || ox === 'scroll' || ox === 'hidden') && p.getBoundingClientRect().right <= w + 1) return false;
        }
        return r.right > w + 1;
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
    return { scroll: document.documentElement.scrollWidth - w, wide };
  });
  expect(overflow.scroll, 'page scrolls sideways').toBeLessThanOrEqual(0);
  expect(overflow.wide, 'elements wider than the screen').toEqual([]);
}
