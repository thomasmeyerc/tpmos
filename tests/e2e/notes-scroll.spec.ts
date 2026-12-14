import { expect, test } from '@playwright/test';
import { goTo, openWithSample } from './helpers';

test.describe('Notes, scrolling', () => {
  test('the page stays where it is while clicking and typing in a long note', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Notes');
    if (await page.locator('.noteed-back').isVisible()) await page.locator('.noteed-back').click();
    await page.getByRole('button', { name: /New note/ }).filter({ visible: true }).first().click();
    // A title and lines long enough to wrap, and enough lines to scroll.
    await page.locator('.noteed-title').fill('A long title for the note that wraps onto a second row on any screen size we test with here');
    const long = 'This line is long enough that it wraps onto more than one row in the editor, on a phone and on a desktop alike.';
    await page.getByLabel('Line 1').fill(long);
    for (let i = 2; i <= 30; i++) {
      await page.getByLabel(`Line ${i - 1}`).press('End');
      await page.getByLabel(`Line ${i - 1}`).press('Enter');
      await page.getByLabel(`Line ${i}`).fill(`${i} ${long}`);
    }
    const main = page.locator('.main');
    await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.waitForTimeout(100);
    // Record every scroll position seen, so a jump that is put back still counts.
    await main.evaluate((el) => {
      const w = window as unknown as { seen: number[] };
      w.seen = [el.scrollTop];
      el.addEventListener('scroll', () => w.seen.push(el.scrollTop));
    });
    const start = await main.evaluate((el) => el.scrollTop);
    expect(start).toBeGreaterThan(0);

    // Lines fully in view, so the test itself never has to scroll to reach one.
    const height = page.viewportSize()?.height ?? 0;
    const inView: number[] = [];
    for (let n = 30; n >= 1 && inView.length < 4; n--) {
      const box = await page.getByLabel(`Line ${n}`, { exact: true }).boundingBox();
      if (box && box.y > 60 && box.y + box.height < height - 80) inView.push(n);
    }
    expect(inView.length).toBeGreaterThan(1);
    for (const n of [...inView, ...inView.reverse()]) {
      await page.getByLabel(`Line ${n}`, { exact: true }).click();
      await page.keyboard.type('x');
      await page.keyboard.press('Backspace');
      await page.keyboard.type('yz');
    }
    await page.waitForTimeout(100);
    const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen);
    for (const s of seen) expect(Math.abs(s - start)).toBeLessThanOrEqual(1);
  });
});

test.describe('Notes, lines and title fit their text', () => {
  test('each box has room to spare for its text, so it never moves its text to show the cursor', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Notes');
    if (await page.locator('.noteed-back').isVisible()) await page.locator('.noteed-back').click();
    await page.getByRole('button', { name: /New note/ }).filter({ visible: true }).first().click();
    await page.locator('.noteed-title').fill('A title long enough to wrap onto a second row on a phone, and maybe on a desktop too');
    const long = 'This line is long enough that it wraps onto more than one row in the editor, on a phone and on a desktop alike.';
    await page.getByLabel('Line 1').fill(long);
    await page.getByLabel('Line 1').press('Enter');
    await page.getByLabel('Line 2', { exact: true }).fill('Short');
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLTextAreaElement>('.noteed textarea')].map((t) => {
        // What the text needs: the box's scrollHeight while it is shorter than its text.
        const height = t.style.height;
        const client = t.clientHeight;
        t.style.height = '0px';
        const needs = t.scrollHeight;
        t.style.height = height;
        return {
          label: t.getAttribute('aria-label'),
          room: client - needs,
          // The pixel to spare is taken back by the margin, so the page does not change.
          margin: parseFloat(getComputedStyle(t).marginBottom),
        };
      }),
    );
    expect(boxes.length).toBe(3);
    for (const b of boxes) {
      expect(b.room, b.label ?? '').toBe(1);
    }
    const lines = boxes.filter((b) => b.label?.startsWith('Line'));
    for (const b of lines) expect(b.margin).toBe(-1);
  });
});

test.describe('Notes, Safari scroll anchoring', () => {
  test('the page does not anchor its scroll while a note is open', async ({ page }) => {
    // Safari moved the page by a pixel or two on each click in a note, through scroll anchoring.
    // Chromium does not show it, so the test checks that anchoring is off where notes are edited.
    await openWithSample(page);
    await goTo(page, 'Notes');
    if (await page.locator('.noteed-back').isVisible()) await page.locator('.noteed-back').click();
    await page.getByRole('button', { name: /New note/ }).filter({ visible: true }).first().click();
    await expect(page.locator('.noteed-title')).toBeVisible();
    expect(await page.locator('.main').evaluate((el) => getComputedStyle(el).overflowAnchor)).toBe('none');
  });
});
