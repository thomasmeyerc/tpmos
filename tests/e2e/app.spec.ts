import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { expectNoSidewaysScroll, goTo, isPhone, openWithSample, watchErrors } from './helpers';

const VIEWS = ['Pyramid', 'To do', 'Habits', 'Timeline', 'Statistics', 'Notes', 'How it works', 'Settings'];

test.describe('every screen', () => {
  for (const view of VIEWS) {
    test(`${view} opens without errors and fits the screen`, async ({ page }) => {
      const errors = watchErrors(page);
      await openWithSample(page);
      await goTo(page, view);
      // On a phone, Notes opens straight into the last note; check it, then go back to the list.
      if (view === 'Notes' && (await page.locator('.noteed-back').isVisible())) {
        await expectNoSidewaysScroll(page);
        await page.locator('.noteed-back').click();
      }
      await expect(page.locator('.viewhead h1, .about h1, .settings h1').first()).toBeVisible();
      await expectNoSidewaysScroll(page);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('item panel', () => {
  // One of each kind from the sample data: two habits, a chore, a goal task, a dated goal task.
  for (const title of ['Stretch for 10 minutes', "Don't snack on weekdays", 'Fix the dripping kitchen tap', 'Send the survey summary to the team', 'Book physio check']) {
    test(`${title} opens without sliding sideways`, async ({ page }) => {
      const errors = watchErrors(page);
      await openWithSample(page);
      await page.getByRole('button', { name: /Jump to/ }).first().click();
      await page.keyboard.type(title.slice(0, 14));
      await page.getByRole('option', { name: new RegExp(title.slice(0, 14).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click();
      await expect(page.locator('.detail .detail-title')).toHaveValue(title);
      await expectNoSidewaysScroll(page);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('To do', () => {
  test('lists goal tasks and chores, never habits', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    const titles = page.locator('.view .row-title');
    await expect(titles.filter({ hasText: 'Fix the dripping kitchen tap' })).toBeVisible();
    await expect(titles.filter({ hasText: 'Send the survey summary to the team' })).toBeVisible();
    await expect(titles.filter({ hasText: 'Stretch for 10 minutes' })).toHaveCount(0);
    await expect(titles.filter({ hasText: "Don't snack on weekdays" })).toHaveCount(0);
  });

  test('quick add makes a chore, and ticking it moves it to done today', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    await page.locator('.quickadd input').fill('Replace the hallway bulb');
    await page.locator('.quickadd input').press('Enter');
    await page.getByRole('radio', { name: /Chores/ }).click();
    const row = page.locator('.row', { hasText: 'Replace the hallway bulb' });
    await expect(row).toContainText('Chore');
    await row.getByRole('checkbox').click();
    await expect(page.locator('.view > .sheet .row', { hasText: 'Replace the hallway bulb' })).toHaveCount(0);
    await page.getByRole('button', { name: /Show done today/ }).click();
    await expect(page.locator('.row', { hasText: 'Replace the hallway bulb' })).toBeVisible();
  });

  test('the tasks the badge counts are on top, in the badge colour', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    const badge = page.locator('.navcount-now, .tab-count').filter({ visible: true }).first();
    const n = Number(await badge.textContent());
    expect(n).toBeGreaterThan(0);
    const rows = await page.locator('.view > .sheet .row').evaluateAll((els) =>
      els.map((el) => ({ now: el.classList.contains('is-now'), bg: getComputedStyle(el).backgroundColor, bar: getComputedStyle(el).boxShadow })),
    );
    // Exactly the counted tasks are marked, and they come first.
    expect(rows.map((r) => r.now)).toEqual(rows.map((_, i) => i < n));
    // The mark uses the badge's colour: its tint as the row background, or its solid colour as the bar.
    const badgeBg = await badge.evaluate((el) => getComputedStyle(el).backgroundColor);
    for (const r of rows.slice(0, n)) expect(r.bg === badgeBg || r.bar.includes(badgeBg)).toBe(true);
    expect(rows[n].bg).not.toBe(rows[0].bg);
  });

  test('a task shows only the level right above it, not the whole path', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    const row = page.locator('.view > .sheet .row', { hasText: 'Send the survey summary to the team' });
    const crumbs = row.locator('.crumbs');
    await expect(crumbs).toHaveText('Customer feedback survey');
    await expect(crumbs).toHaveAttribute('title', /Current job › .*Customer feedback survey$/);
  });

  test('the Goals filter leaves chores out', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    await page.getByRole('radio', { name: /Goals/ }).click();
    await expect(page.locator('.row-title', { hasText: 'Fix the dripping kitchen tap' })).toHaveCount(0);
    await expect(page.locator('.row-title', { hasText: 'Send the survey summary to the team' })).toBeVisible();
  });
});

test.describe('Habits', () => {
  test('ticking a habit counts it, and the tick can be undone', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Habits');
    const row = page.locator('.hrow', { hasText: 'Stretch for 10 minutes' });
    const check = row.getByRole('checkbox');
    await expect(check).toHaveAttribute('aria-checked', 'false');
    await check.click();
    await expect(row.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
    await row.getByRole('checkbox').click();
    await expect(row.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
  });

  test('an earlier day can be ticked from the day row, and the week strip and history show it', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Habits');
    const row = page.locator('.hrow', { hasText: 'Weekly status mail' });
    const first = row.locator('.hday').first();
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    // Ticking an earlier day leaves today open.
    await expect(row.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.hhero .hweek-day')).toHaveCount(7);
    await expect(page.locator('.hgrid')).toBeVisible();
  });

  test('a new habit appears under Today, with the chosen frequency', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Habits');
    await page.getByLabel('New habit').fill('Drink water');
    await page.getByLabel('New habit').press('Enter');
    await expect(page.locator('.section', { hasText: 'Today' }).locator('.hrow', { hasText: 'Drink water' })).toBeVisible();
    await page.getByLabel('How often').selectOption('weekly');
    await page.getByLabel('New habit').fill('Call mum');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('.hrow', { hasText: 'Call mum' })).toContainText('Weekly');
  });

  test('a habit shows only what a habit needs: streaks, how often, notes and log', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Habits');
    await page.locator('.hrow .row-title', { hasText: 'Stretch for 10 minutes' }).click();
    const detail = page.locator('.detail');
    await expect(detail.locator('.habit-panel')).toBeVisible();
    for (const gone of ['Status', 'Timing']) await expect(detail.getByRole('radiogroup', { name: gone })).toHaveCount(0);
    await expect(detail.getByText('How is it going?')).toHaveCount(0);
    await expect(detail.getByText('Work on it')).toHaveCount(0);
    await expect(detail.getByLabel('Planned day')).toHaveCount(0);
    // Ticks show in the day row and history, not as Done lines in the log.
    await expect(detail.locator('.log-done')).toHaveCount(0);
    await detail.getByRole('radio', { name: 'Weekly' }).click();
    await expect(page.locator('.hrow', { hasText: 'Stretch for 10 minutes' })).toContainText('Weekly');
  });

  test('a habit can be paused and resumed', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Habits');
    const paused = page.locator('.section', { hasText: 'Paused' });
    await expect(paused.getByText('Meditate')).toBeVisible();
    await page.locator('.hrow .row-title', { hasText: 'Stretch for 10 minutes' }).click();
    await page.locator('.detail').getByRole('button', { name: 'Pause' }).click();
    await page.locator('.detail').getByRole('button', { name: 'Close details' }).first().click();
    await expect(paused.getByText('Stretch for 10 minutes')).toBeVisible();
    await expect(page.locator('.hcard', { hasText: 'Stretch for 10 minutes' })).toHaveCount(0);
    await paused.locator('.hrow-paused', { hasText: 'Meditate' }).getByRole('button', { name: 'Resume' }).click();
    await expect(page.locator('.section', { hasText: 'Today' }).locator('.hcard', { hasText: 'Meditate' })).toBeVisible();
  });
});

test.describe('Notes', () => {
  test('Make item works with only a title written', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Notes');
    if (await page.locator('.noteed-back').isVisible()) await page.locator('.noteed-back').click();
    await page.getByRole('button', { name: /New note/ }).filter({ visible: true }).first().click();
    await page.locator('.noteed-title').fill('Plan the garden');
    const make = page.getByRole('button', { name: 'Make item' });
    await expect(make).toBeEnabled();
    await make.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('textbox').first()).toHaveValue('Plan the garden');
    await expectNoSidewaysScroll(page);
  });
});

test.describe('Notes, title after a line', () => {
  test('Make item takes the title when it was tapped after a line lost focus', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Notes');
    if (await page.locator('.noteed-back').isVisible()) await page.locator('.noteed-back').click();
    await page.getByRole('button', { name: /New note/ }).filter({ visible: true }).first().click();
    await page.locator('.noteed-title').fill('Plan the garden');
    await page.getByLabel('Line 1').fill('Buy seeds');
    // Leave the line first, so no line has focus when the title is tapped (and not typed in).
    await page.getByLabel('Line 1').blur();
    await page.locator('.noteed-title').click();
    await page.getByRole('button', { name: 'Make item' }).click();
    await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('Plan the garden');
  });
});

test.describe('phone menu', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 1000) >= 760, 'phone only');

  test('the top bar has only search; How it works and Settings are in More', async ({ page }) => {
    await openWithSample(page);
    expect(isPhone(page)).toBe(true);
    await expect(page.locator('.topbar').getByRole('button', { name: /How the pyramid works/ })).toHaveCount(0);
    await expect(page.locator('.topbar').getByRole('button', { name: /settings/i })).toHaveCount(0);
    await expect(page.locator('.topbar').getByRole('button', { name: /Jump to/ })).toBeVisible();

    await page.locator('.tabs .tab', { hasText: 'More' }).click();
    await page.getByRole('menuitem', { name: /How it works/ }).click();
    await expect(page.getByRole('heading', { name: 'How the pyramid works' })).toBeVisible();

    await page.locator('.tabs .tab', { hasText: 'Help' }).click();
    await page.getByRole('menuitem', { name: /Settings/ }).click();
    await expect(page.locator('.tabs .tab', { hasText: 'Settings' })).toHaveClass(/is-on/);
  });
});

test.describe('pull to refresh', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 1000) >= 760, 'phone only');

  /** Sends touch events to the page, as a finger pulling down from the top would. */
  const touch = (page: import('@playwright/test').Page, type: string, y: number) =>
    page.evaluate(
      ([type, y]) => {
        const el = document.querySelector('.main')!;
        const t = new Touch({ identifier: 1, target: el, clientX: 200, clientY: y as number });
        const list = type === 'touchend' ? [] : [t];
        el.dispatchEvent(new TouchEvent(type as string, { touches: list, targetTouches: list, changedTouches: [t], bubbles: true, cancelable: true }));
      },
      [type, y] as const,
    );

  test('the page follows the finger, shows the spinner, and springs back on a short pull', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    await touch(page, 'touchstart', 300);
    await touch(page, 'touchmove', 340);
    await touch(page, 'touchmove', 380);
    const ptr = page.getByRole('status').filter({ hasText: /refresh/ });
    await expect(ptr).toHaveText('Pull to refresh');
    const moved = await page.locator('.main > .topbar').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42);
    expect(moved).toBeGreaterThan(20);

    await touch(page, 'touchmove', 600);
    await expect(ptr).toHaveText('Release to refresh');
    await touch(page, 'touchmove', 330);
    await touch(page, 'touchend', 330);
    await expect(ptr).toHaveCount(0);
    await expect(page.locator('.main')).not.toHaveClass(/ptr-on/);
  });

  test('a long pull reloads the app', async ({ page }) => {
    await openWithSample(page);
    await touch(page, 'touchstart', 300);
    await touch(page, 'touchmove', 450);
    await touch(page, 'touchmove', 650);
    const reloaded = page.waitForEvent('load');
    await touch(page, 'touchend', 650);
    await expect(page.getByRole('status').filter({ hasText: 'Refreshing' })).toBeVisible();
    await reloaded;
    await expect(page.locator('.main')).toBeVisible();
  });
});

test.describe('pyramid outline type', () => {
  test('no line is bigger or bolder than the line it sits under', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    const rows = await page.locator('.tree [role="treeitem"]').evaluateAll((items) =>
      items.map((it) => {
        const t = it.querySelector(':scope > .trow .trow-title') as HTMLElement;
        const cs = getComputedStyle(t);
        return { level: Number(it.getAttribute('aria-level')), size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight), title: t.textContent };
      }),
    );
    expect(rows.length).toBeGreaterThan(5);
    const parents: typeof rows = [];
    const wrong: string[] = [];
    for (const r of rows) {
      parents.length = r.level - 1;
      const p = parents[r.level - 2];
      if (p && (r.size > p.size || r.weight > p.weight)) wrong.push(`${r.title} (${r.size}px/${r.weight}) under ${p.title} (${p.size}px/${p.weight})`);
      parents[r.level - 1] = r;
    }
    expect(wrong).toEqual([]);
  });

  test('each level of nesting steps in by a small, even amount', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    const steps = await page.locator('.tree [role="treeitem"]').evaluateAll((items) => {
      const left = (it: Element) => (it.querySelector(':scope > .trow .trow-title') as HTMLElement).getBoundingClientRect().left;
      const byLevel = new Map<number, number>();
      for (const it of items) {
        const level = Number(it.getAttribute('aria-level'));
        if (!byLevel.has(level)) byLevel.set(level, left(it));
      }
      const levels = [...byLevel.keys()].sort((a, b) => a - b);
      return levels.slice(1).map((l) => Math.round(byLevel.get(l)! - byLevel.get(l - 1)!));
    });
    // The outline opens two levels (objectives and what sits in them), so there is at least one step.
    expect(steps.length).toBeGreaterThan(0);
    for (const s of steps) expect(s).toBe(16);
  });
});

test.describe('How it works', () => {
  test('the pyramid figure has the levels and icons of the real Pyramid', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    const icons = await page.locator('.tree .kind').evaluateAll((els) =>
      Object.fromEntries(els.map((el) => [el.getAttribute('aria-label'), el.querySelector('svg')!.innerHTML])),
    );
    await goTo(page, 'How it works');
    const bars = page.locator('.pyrfig-bars li');
    // The levels as the app names them, from the one goal down; there are no areas.
    await expect(bars).toHaveText(['Goal', 'Objective', 'Initiative', 'Task']);
    for (const bar of await bars.all()) {
      const kind = bar.locator('.kind');
      const name = (await kind.getAttribute('aria-label'))!;
      if (icons[name]) expect(await kind.locator('svg').innerHTML()).toBe(icons[name]);
    }
    // No bar is singled out: they all look the same, as rows do in the Pyramid.
    const bgs = await bars.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
    expect(new Set(bgs).size).toBe(1);
    // Names of things that are no longer in the app.
    await expect(page.locator('.view')).not.toContainText('Graph');
    await expect(page.locator('.view')).not.toContainText('Map');
  });
});

test.describe('stacked pyramid', () => {
  test('draws the pyramid as a triangle, and a block opens its item', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByRole('radio', { name: 'Stacked' }).click();
    const tip = page.locator('.stk-block[aria-label^="Goal Happy life"]');
    await expect(tip).toBeVisible();
    await expect(page.locator('.stk-block')).not.toHaveCount(0);
    await expectNoSidewaysScroll(page);
    await page.locator('.stk-block[aria-label^="Objective Wealth"]').click();
    await expect(page.locator('.detail')).toBeVisible();
    await expect(page.locator('.detail-title')).toHaveValue('Wealth');
  });
});

test.describe('moving to one goal without areas', () => {
  test('an old pyramid with areas is moved on load: areas gone, every level one down', async ({ page }) => {
    // The sample data as it looked before: areas, and goals inside them.
    const old = readFileSync(new URL('../../scripts/preview-seed.js', import.meta.url), 'utf8')
      .replace('location.reload();', '')
      .replace(/mk\('(a[123])', 'g1', 'objective'/g, "mk('$1', 'g1', 'area'")
      .replace(/mk\('(h1|h2|w1|w2|w3)', '(\w+)', 'objective'/g, "mk('$1', '$2', 'goal'")
      .replace(/mk\('(o1|o2|o3|w3o1)', '(\w+)', 'initiative'/g, "mk('$1', '$2', 'objective'");
    expect(old).toContain("'area', 'Health'");
    await page.goto('/');
    await expect(page.locator('.main')).toBeVisible();
    await page.evaluate(`(${old})()`);
    await page.reload();
    await goTo(page, 'Pyramid');
    const top = page.locator('.tree [role="treeitem"][aria-level="1"] > .trow .trow-title');
    await expect(top.first()).toHaveText('Run a half marathon in May');
    await expect(page.locator('.tree .trow-title', { hasText: /^Health$/ })).toHaveCount(0);
    const kind = (title: string) =>
      page.locator('.tree .trow', { hasText: title }).first().locator('.kind').getAttribute('aria-label');
    expect(await kind('Current job')).toBe('Objective');
    await goTo(page, 'Settings');
    await expect(page.locator('.deleted-list li', { hasText: 'Health' })).toHaveCount(0);
    await expect(page.getByText('Area', { exact: true })).toHaveCount(0);
  });
});

test.describe('Recently deleted', () => {
  test('deleting the whole pyramid can be undone from Settings', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    // The top goal is the tip of the stacked pyramid.
    await page.getByRole('radio', { name: 'Stacked' }).click();
    await page.locator('.stk-block[aria-label^="Goal Happy life"]').click();
    await page.locator('.detail').getByRole('button', { name: 'Delete' }).click();
    await page.locator('.detail').getByRole('button', { name: /^Delete this/ }).click();
    await expect(page.locator('.stk-block')).toHaveCount(0);
    await page.getByRole('radio', { name: 'Outline' }).click();

    await goTo(page, 'Settings');
    const row = page.locator('.deleted-list li', { hasText: 'Happy life' });
    await expect(row).toContainText(/and \d+ items below it/);
    await row.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Restored' })).toBeVisible();

    await goTo(page, 'Pyramid');
    await expect(page.locator('.tree .trow-title', { hasText: 'Health' }).first()).toBeVisible();
    await expect(page.locator('.tree .trow-title', { hasText: 'Current job' }).first()).toBeVisible();
  });
});

test.describe('where you are', () => {
  test('the path says Everything only at the top', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    const loc = page.locator('nav.loc .loc-path');
    await expect(loc).toContainText('Everything');
    await page.locator('.scope', { hasText: 'Current job' }).filter({ visible: true }).first().click();
    await expect(loc).not.toContainText('Everything');
    await expect(loc.locator('.loc-step').first()).toContainText('Happy life');
    await expect(loc.locator('[aria-current="location"]')).toContainText('Current job');
  });
});

test.describe('Focus order', () => {
  const focusNames = (page: import('@playwright/test').Page) =>
    page.locator(isPhone(page) ? '.scopes [data-reorder-id]' : '.rail [data-reorder-id]').allTextContents();

  test('drag a Focus item to a new place, and it stays there after a reload', async ({ page }) => {
    await openWithSample(page);
    expect(await focusNames(page)).toEqual(['Health', 'Current job']);
    const list = isPhone(page) ? '.scopes' : '.rail';
    const from = page.locator(`${list} [data-reorder-id]`, { hasText: 'Current job' });
    const to = page.locator(`${list} [data-reorder-id]`, { hasText: 'Health' });
    const a = (await from.boundingBox())!;
    const b = (await to.boundingBox())!;

    if (isPhone(page)) {
      // Press and hold, then drag: a quick swipe would scroll the row instead.
      await from.dispatchEvent('pointerdown', { pointerType: 'touch', button: 0, clientX: a.x + a.width / 2, clientY: a.y + a.height / 2, isPrimary: true });
      await page.waitForTimeout(450);
      await page.evaluate(([x, y]) => window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'touch', clientX: x, clientY: y })), [b.x + 4, b.y + b.height / 2]);
      await page.evaluate(([x, y]) => window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: x, clientY: y })), [b.x + 4, b.y + b.height / 2]);
    } else {
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2, b.y + 6, { steps: 8 });
      await page.mouse.up();
    }
    await expect.poll(() => focusNames(page)).toEqual(['Current job', 'Health']);
    // The drag did not also count as a tap on the item.
    await expect(page.locator(`${list} .scope.is-on`)).toHaveText('Everything');

    await page.reload();
    await expect.poll(() => focusNames(page)).toEqual(['Current job', 'Health']);
  });

  test('after a drag that ends without a click, the next activation still works', async ({ page }) => {
    test.skip(isPhone(page), 'mouse only');
    await openWithSample(page);
    const item = (name: string) => page.locator('.rail [data-reorder-id]', { hasText: name });
    const a = (await item('Health').boundingBox())!;
    const b = (await item('Current job').boundingBox())!;
    // A drag whose release does not end in a click on any item (as when it lands on another
    // element): pointer events only, so no click follows.
    await item('Health').dispatchEvent('pointerdown', { pointerType: 'mouse', button: 0, clientX: a.x + 10, clientY: a.y + a.height / 2, isPrimary: true });
    await page.evaluate(([x, y]) => window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: x, clientY: y })), [b.x + 10, b.y + b.height + 30]);
    await page.evaluate(([x, y]) => window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse', clientX: x, clientY: y })), [b.x + 10, b.y + b.height + 30]);
    await expect.poll(() => focusNames(page)).toEqual(['Current job', 'Health']);
    // A click without a press first: the keyboard (Enter on a focused item).
    await item('Current job').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.rail .scope.is-on')).toHaveText('Current job');
  });

  test('a quick tap still opens the focus', async ({ page }) => {
    await openWithSample(page);
    const list = isPhone(page) ? '.scopes' : '.rail';
    await page.locator(`${list} [data-reorder-id]`, { hasText: 'Health' }).click();
    await expect(page.locator(`${list} .scope.is-on`)).toHaveText('Health');
  });
});

test.describe('pyramid levels', () => {
  const openStacked = async (page: import('@playwright/test').Page) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByRole('radio', { name: 'Stacked' }).click();
    await expect(page.locator('.stk')).toBeVisible();
  };

  test('the outline starts at the objectives; the top goal is the tip of the stacked pyramid', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    const top = page.locator('.tree [role="treeitem"][aria-level="1"] > .trow .trow-title');
    await expect(top).toHaveText([/Health/, /Wealth/, /Happiness/]);
    await expect(page.locator('.tree .trow-title', { hasText: 'Happy life' })).toHaveCount(0);
    // Branches open as deep as before: the objectives inside them are visible.
    await expect(page.locator('.tree .trow-title', { hasText: 'Current job' })).toBeVisible();
    await page.getByRole('radio', { name: 'Stacked' }).click();
    await expect(page.locator('.stk-block[aria-label^="Goal Happy life"]')).toBeVisible();
  });

  test('with only a top goal, the stacked pyramid shows it and the outline says what to add', async ({ page }) => {
    await page.goto('/');
    await page.locator('.quickadd input').fill('Good life');
    await page.locator('.quickadd input').press('Enter');
    await goTo(page, 'Pyramid');
    await expect(page.getByText('Nothing under Good life yet')).toBeVisible();
    await page.getByRole('radio', { name: 'Stacked' }).click();
    await expect(page.locator('.stk-block[aria-label^="Goal Good life"]')).toBeVisible();
  });

  test('names that do not fit show on hover (Mac) or on a first tap (iPhone)', async ({ page }) => {
    await openStacked(page);
    const peek = page.locator('.stk-peek');
    const cut = page.locator('.stk-block[aria-label^="Initiative Raise customer satisfaction"]');
    if (isPhone(page)) {
      await cut.tap();
      await expect(peek).toHaveText('Raise customer satisfaction to 90%');
      await expect(page.locator('.detail')).toHaveCount(0);
      await cut.tap();
      await expect(page.locator('.detail')).toBeVisible();
    } else {
      await cut.hover();
      await expect(peek).toHaveText('Raise customer satisfaction to 90%');
      await page.mouse.move(0, 0);
      await expect(peek).toHaveCount(0);
    }
  });
});

test.describe('pyramid on a narrow screen', () => {
  test('the new-item field under a nested item stays inside the list', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByRole('button', { name: 'Add under Run a half marathon in May' }).click();
    const kind = page.getByRole('menuitem').first();
    if (await kind.isVisible().catch(() => false)) await kind.click();
    const field = page.locator('.trow-adding .quickadd');
    await expect(field).toBeVisible();
    const box = await page.evaluate(() => {
      const tree = document.querySelector('.tree') as HTMLElement;
      const add = document.querySelector('.trow-adding .quickadd') as HTMLElement;
      return { treeRight: tree.getBoundingClientRect().right, addRight: add.getBoundingClientRect().right, scrolled: tree.scrollLeft };
    });
    expect(box.addRight).toBeLessThanOrEqual(box.treeRight + 1);
    expect(box.scrolled, 'the list slid sideways').toBe(0);
    await expectNoSidewaysScroll(page);
  });

  test('when rows are too wide to fit, the list scrolls sideways and the page does not', async ({ page }) => {
    test.skip(!isPhone(page), 'phone only');
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.setViewportSize({ width: 300, height: 700 });
    const tree = page.locator('.tree');
    const { sw, cw } = await tree.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(sw, 'the list can scroll to show the deep rows').toBeGreaterThan(cw);
    await tree.evaluate((el) => (el.scrollLeft = el.scrollWidth));
    // The last thing on a deep row (its add button) is reachable inside the list.
    const add = page.getByRole('button', { name: 'Add under Current job' });
    const a = (await add.boundingBox())!;
    const t = (await tree.boundingBox())!;
    expect(a.x + a.width).toBeLessThanOrEqual(t.x + t.width + 1);
    await expectNoSidewaysScroll(page);
  });
});
