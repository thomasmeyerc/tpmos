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
  for (const title of ['Stretch for 10 minutes', "Don't snack on weekdays", 'Fix the dripping kitchen tap', 'Send the survey summary to the team', 'Book physio check', 'Raise customer satisfaction to 90%', 'Answer customers within one working day']) {
    test(`${title} opens without sliding sideways`, async ({ page }) => {
      const errors = watchErrors(page);
      await openWithSample(page);
      await page.getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
      await page.keyboard.type(title.slice(0, 14));
      await page.getByRole('option', { name: new RegExp(title.slice(0, 14).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click();
      await expect(page.locator('.detail .detail-title')).toHaveValue(title);
      await expectNoSidewaysScroll(page);
      expect(errors).toEqual([]);
    });
  }

  // In a narrower window the panel floats as a fixed, scrolling layer, and Safari clips a dialog
  // inside it to the panel. The Move dialog has to open over the whole window instead.
  test('Move opens over the whole window, not inside the panel', async ({ page }) => {
    await page.setViewportSize({ width: Math.min(page.viewportSize()!.width, 1100), height: page.viewportSize()!.height });
    await openWithSample(page);
    await page.getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
    await page.keyboard.type('Send the surve');
    await page.getByRole('option', { name: /Send the surve/ }).first().click();
    await page.locator('.detail-actions').getByRole('button', { name: 'Move', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /^Move / });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => !el.closest('.detail'))).toBe(true);
    const box = (await dialog.boundingBox())!;
    const width = page.viewportSize()!.width;
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(2);
  });
});

test.describe('ongoing items', () => {
  test('have no rating: the row says Ongoing and the details ask nothing about how it is going', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByPlaceholder('Search the pyramid').fill('Answer customers');
    const row = page.locator('.tree .trow', { hasText: 'Answer customers within one working day' });
    await expect(row.locator('.ongoing-chip')).toHaveText('Ongoing');
    await row.locator('.trow-title').click();
    const detail = page.locator('.detail');
    await expect(detail.getByRole('radio', { name: 'Ongoing' })).toBeChecked();
    await expect(detail.getByText('How is it going?')).toHaveCount(0);
    await expect(detail.getByRole('radiogroup', { name: /going/ })).toHaveCount(0);
  });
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

  test('the tasks the badge counts are on top, with their circle in the accent colour', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    const badge = page.locator('.navcount, .tab-count').filter({ visible: true }).first();
    const n = Number(await badge.textContent());
    expect(n).toBeGreaterThan(0);
    const accent = await page.evaluate(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--now)';
      document.body.append(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
    const rows = await page.locator('.view > .sheet .row').evaluateAll((els) =>
      els.map((el) => ({ now: el.classList.contains('is-now'), ring: getComputedStyle(el.querySelector('.check')!).borderTopColor })),
    );
    // Exactly the counted tasks are marked, and they come first.
    expect(rows.map((r) => r.now)).toEqual(rows.map((_, i) => i < n));
    // The mark is the accent colour on the circle; the rest keep a grey one.
    for (const r of rows.slice(0, n)) expect(r.ring).toBe(accent);
    expect(rows[n].ring).not.toBe(accent);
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
    await expect(page.locator('.topbar').getByRole('button', { name: 'Search' })).toBeVisible();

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

test.describe('pyramid nested type', () => {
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

test.describe('overview', () => {
  const openOverview = async (page: import('@playwright/test').Page) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByRole('radio', { name: 'Overview' }).click();
    await expect(page.locator('.ov')).toBeVisible();
  };

  test('shows the goal, its objectives as tiles and what is under them, and opens what is tapped', async ({ page }) => {
    const errors = watchErrors(page);
    await openOverview(page);
    await expect(page.locator('.ov-head-goal')).toContainText('Happy life');
    await expect(page.locator('.ov-head-goal .ov-pct')).toHaveText(/^\d+%$/);
    await expect(page.locator('.ov-card > .ov-head .ov-head-title')).toHaveText(['Health', 'Wealth', 'Happiness']);
    // Under Current job, inside the Wealth tile: its initiatives, and the initiatives inside those.
    const wealth = page.locator('.ov-card', { hasText: 'Wealth' });
    const job = wealth.locator('.ov-node', { has: page.locator(':scope > .ov-row', { hasText: 'Current job' }) });
    await expect(job.locator(':scope > .ov-tree > .ov-node > .ov-row .ov-row-title')).toContainText([
      'Raise customer satisfaction to 90%',
      'Make monthly reporting',
      'Answer customers within one working day',
    ]);
    await expect(job.locator('.ov-row', { hasText: 'Customer feedback survey' })).toBeVisible();
    await expectNoSidewaysScroll(page);

    await wealth.locator('.ov-head-btn').click();
    await expect(page.locator('.detail-title')).toHaveValue('Wealth');
    await page.getByRole('button', { name: 'Close details' }).click();
    await page.getByRole('button', { name: /^Book physio check:/ }).click();
    await expect(page.locator('.detail-title')).toHaveValue('Book physio check');
    expect(errors).toEqual([]);
  });

  test('every task is a dot in the colour of how it stands, and every bar adds up to its count', async ({ page }) => {
    await openOverview(page);
    await expect(page.getByRole('button', { name: 'Book physio check: Late or blocked' })).toHaveClass(/ov-h-late/);
    await expect(page.getByRole('button', { name: 'Get read access to the data warehouse: Late or blocked' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send the survey summary to the team: Due now' })).toHaveClass(/ov-h-today/);
    await expect(page.getByRole('button', { name: 'Draft the new article structure: Not started' })).toHaveClass(/ov-h-todo/);
    // Habits are round.
    await expect(page.getByRole('button', { name: /^Long run, 12 km:/ })).toHaveClass(/is-habit/);
    // Finished tasks are dots only when finished work is shown.
    await expect(page.getByRole('button', { name: /^Analyse the October survey answers:/ })).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Show finished' }).check();
    await expect(page.getByRole('button', { name: 'Analyse the October survey answers: Done' })).toBeVisible();
    // The parts of each row's bar add up to the count beside it.
    const rows = await page.locator('.ov-row:has(.ov-bar)').evaluateAll((els) =>
      els.map((el) => ({
        count: el.querySelector('.ov-row-count')?.textContent ?? '',
        parts: [...el.querySelectorAll('.ov-bar i')].reduce((n, i) => n + Number((i as HTMLElement).style.flexGrow), 0),
      })),
    );
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows.filter((x) => x.count.includes('/'))) expect(String(r.parts)).toBe(r.count.split('/')[1]);
  });

  test('a filter dims what does not match and keeps the rest', async ({ page }) => {
    await openOverview(page);
    await page.getByLabel('Search the pyramid', { exact: true }).filter({ visible: true }).first().fill('survey');
    await expect(page.locator('.ov-row', { hasText: 'Customer feedback survey' })).not.toHaveClass(/is-dim/);
    await expect(page.locator('.ov-row', { hasText: 'Roll out the new help centre' })).toHaveClass(/is-dim/);
  });

  test('a phone or Mac that last showed the drawn pyramid opens on the overview', async ({ page }) => {
    await openWithSample(page);
    await page.evaluate(() => {
      const ui = JSON.parse(localStorage.getItem('workos.ui') ?? '{}');
      localStorage.setItem('workos.ui', JSON.stringify({ ...ui, view: 'pyramid', pyramidMode: 'pyramid' }));
    });
    await page.reload();
    await goTo(page, 'Pyramid');
    await expect(page.getByRole('radio', { name: 'Overview' })).toBeChecked();
    await expect(page.locator('.ov-head-goal')).toContainText('Happy life');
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
    await expect(top).toHaveText(['Happy life']);
    const below = page.locator('.tree [role="treeitem"][aria-level="2"] > .trow .trow-title');
    await expect(below.first()).toHaveText('Run a half marathon in May');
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
    // The top goal heads the overview.
    await page.getByRole('radio', { name: 'Overview' }).click();
    await page.locator('.ov-head-goal .ov-head-btn').click();
    await page.locator('.detail').getByRole('button', { name: 'Delete' }).click();
    await page.locator('.detail').getByRole('button', { name: /^Delete this/ }).click();
    await expect(page.locator('.ov-goal')).toHaveCount(0);
    await page.getByRole('radio', { name: 'Nested' }).click();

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

test.describe('search', () => {
  test('every view shows the whole pyramid, and search opens any item', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    // No focus: no path above the title, no shortcuts, no pin on an item.
    await expect(page.locator('.viewhead nav')).toHaveCount(0);
    await expect(page.getByText('Everything', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
    await page.getByRole('combobox', { name: 'Search the pyramid' }).fill('Current job');
    await page.keyboard.press('Enter');
    await expect(page.locator('.detail .detail-title')).toHaveValue('Current job');
    await expect(page.locator('.detail').getByRole('button', { name: /focus/i })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'To do', exact: true })).toBeVisible();
  });
});

test.describe('pyramid levels', () => {
  test('the nested list starts at the top goal, with the objectives one level in', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    const top = page.locator('.tree [role="treeitem"][aria-level="1"] > .trow .trow-title');
    await expect(top).toHaveText([/Happy life/]);
    const objectives = page.locator('.tree [role="treeitem"][aria-level="2"] > .trow .trow-title');
    await expect(objectives).toHaveText([/Health/, /Wealth/, /Happiness/]);
    // Branches open as deep as before: the objectives inside them are visible.
    await expect(page.locator('.tree .trow-title', { hasText: 'Current job' })).toBeVisible();
    await page.getByRole('radio', { name: 'Overview' }).click();
    await expect(page.locator('.ov-head-goal')).toContainText('Happy life');
  });

  test('with only a top goal, both the nested list and the overview show it', async ({ page }) => {
    await page.goto('/');
    await page.locator('.quickadd input').fill('Good life');
    await page.locator('.quickadd input').press('Enter');
    await goTo(page, 'Pyramid');
    await expect(page.locator('.tree .trow-title', { hasText: 'Good life' })).toBeVisible();
    await page.getByRole('radio', { name: 'Overview' }).click();
    await expect(page.locator('.ov-head-goal')).toContainText('Good life');
    await expect(page.locator('.ov-empty')).toContainText('Nothing under Good life yet');
  });

  test('every goal at the top gets an overview of its own', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByRole('button', { name: 'New item' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Goal', exact: true }).click();
    await expect(dialog.getByRole('radio', { name: 'At the top of the pyramid' })).toBeChecked();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Side project');
    await dialog.getByRole('textbox', { name: 'Name' }).press('Enter');
    await expect(dialog).toHaveCount(0);
    if (await page.locator('.detail').count()) await page.getByRole('button', { name: 'Close details' }).click();
    await page.getByRole('radio', { name: 'Overview' }).click();
    await expect(page.getByRole('region', { name: 'Overview of Happy life' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Overview of Side project' })).toBeVisible();
    await expect(page.locator('.ov-key')).toHaveCount(1);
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

  test('a long title wraps onto more lines and is shown in full, in the Pyramid and in To do', async ({ page }) => {
    const long = 'Send the survey summary to the team and follow up with every country manager before Friday';
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByPlaceholder('Search the pyramid').fill('Send the survey');
    await page.locator('.tree .trow-title', { hasText: 'Send the survey summary' }).click();
    const field = page.locator('.detail .detail-title');
    await field.fill(long);
    await field.press('Enter');
    await page.getByRole('button', { name: 'Close details' }).click();
    await page.getByPlaceholder('Search the pyramid').fill('country manager');

    const fits = (sel: string) =>
      page.locator(sel, { hasText: 'follow up with every country manager' }).first().evaluate((el) => {
        const span = el.querySelector('span')!;
        const r = span.getBoundingClientRect();
        const line = parseFloat(getComputedStyle(span).lineHeight) || 20;
        return { clipped: span.scrollWidth > span.clientWidth + 1, lines: Math.round(r.height / line), text: span.textContent };
      });

    const tree = await fits('.tree .trow-title');
    expect(tree.text).toBe(long);
    expect(tree.clipped, 'the title is cut off in the Pyramid').toBe(false);
    if (isPhone(page)) expect(tree.lines, 'the title wraps on a phone').toBeGreaterThan(1);

    await goTo(page, 'To do');
    const todo = await fits('.view .row-title');
    expect(todo.clipped, 'the title is cut off in To do').toBe(false);
    if (isPhone(page)) expect(todo.lines, 'the title wraps on a phone').toBeGreaterThan(1);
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

test.describe('reminders', () => {
  test('Settings has Reminders, and says what they need when this copy cannot send them', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Settings');
    await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible();
    const toggle = page.getByRole('switch', { name: 'Reminders on this device' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    // Signed out (or in a build without sync), the switch explains what is missing instead of
    // asking for permission. The publish script builds with sync, the CI build without.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    const group = page.locator('section', { has: page.getByRole('heading', { name: 'Reminders' }) });
    await expect(group.getByText(/^(Reminders need sync|Sign in to sync above|On iPhone, reminders work once)/)).toBeVisible();
  });

  test('a link from a reminder opens the view it is about', async ({ page }) => {
    await openWithSample(page);
    await page.goto('/?view=habits');
    await expect(page.getByRole('heading', { name: 'Habits', exact: true, level: 1 })).toBeVisible();
    await expect(page).not.toHaveURL(/view=/);
  });
});

test('a daily habit is under Today every day, even with an old date from when it was a task', async ({ page }) => {
  await openWithSample(page);
  await goTo(page, 'Habits');
  const today = page.locator('section', { has: page.getByRole('heading', { name: /^Today/ }) });
  await expect(today.getByText('Walk 8,000 steps a day')).toBeVisible();
  await expect(page.getByText(/Walk 8,000 steps a day/).locator('xpath=ancestor::*[contains(@class,"hcard")]').getByText(/next/)).toHaveCount(0);
});

test('the counts in the side menu look the same and line up on the right', async ({ page }) => {
  test.skip(isPhone(page), 'The side menu is for larger screens.');
  await openWithSample(page);
  const boxes = await page.locator('.rail .navcount').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { right: Math.round(r.right), height: Math.round(r.height), color: getComputedStyle(e).color };
    }),
  );
  expect(boxes.length).toBeGreaterThan(1);
  for (const b of boxes) expect(b).toEqual(boxes[0]);
});

test.describe('copying a note', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test('select all takes every line, copies the whole note, and typing replaces it', async ({ page }) => {
    test.skip(isPhone(page), 'Select all is a keyboard shortcut.');
    await openWithSample(page);
    await goTo(page, 'Notes');
    await page.locator('.notecard').first().click();
    const lines = page.locator('.noteed-body .nb textarea');
    const count = await lines.count();
    expect(count).toBeGreaterThan(2);
    const first = (await lines.nth(0).inputValue()).trim();
    const last = (await lines.nth(count - 1).inputValue()).trim() || (await lines.nth(count - 2).inputValue()).trim();
    await lines.nth(1).click();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('.noteed-body')).toHaveClass(/is-all/);
    await page.keyboard.press('ControlOrMeta+c');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(first);
    expect(copied).toContain(last);
    expect(copied.split('\n').length).toBeGreaterThan(2);
    // Typing replaces everything, like any editor.
    await page.keyboard.type('Fresh start');
    await expect(page.locator('.noteed-body')).not.toHaveClass(/is-all/);
    await expect(lines).toHaveCount(1);
    await expect(lines.first()).toHaveValue('Fresh start');
  });

  test('the copy button copies the title and every line', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Notes');
    // On iPhone the last note may already be open, with the list hidden.
    if (!(await page.locator('.noteed').count())) await page.locator('.notecard').first().click();
    const title = await page.getByRole('textbox', { name: 'Title' }).inputValue();
    await page.getByRole('button', { name: 'Copy note' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.startsWith(title.trim())).toBe(true);
    expect(copied.split('\n').length).toBeGreaterThan(3);
  });
});

test.describe('selecting over several lines in a note', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  const LINES = ['Alpha one', 'Bravo two', 'Charlie three', 'Delta four'];

  /** A new note with four known lines. */
  async function fourLines(page: import('@playwright/test').Page) {
    await openWithSample(page);
    await goTo(page, 'Notes');
    if (await page.locator('.noteed-back').isVisible()) await page.locator('.noteed-back').click();
    await page.getByRole('button', { name: /New note/ }).filter({ visible: true }).first().click();
    await page.getByLabel('Line 1').click();
    for (const [i, line] of LINES.entries()) {
      if (i) await page.keyboard.press('Enter');
      await page.keyboard.type(line);
    }
    const lines = page.locator('.noteed-body .nb textarea');
    await expect(lines).toHaveCount(4);
    return lines;
  }
  const texts = (page: import('@playwright/test').Page) => page.locator('.noteed-body .nb textarea').evaluateAll((els) => els.map((el) => (el as HTMLTextAreaElement).value));
  const selected = (page: import('@playwright/test').Page) => page.evaluate(() => document.getSelection()?.toString() ?? '');

  test('dragging with the mouse from one line into another selects across them, and copy and delete work on it', async ({ page }) => {
    test.skip(isPhone(page), 'a mouse drag');
    const lines = await fourLines(page);
    const a = (await lines.nth(0).boundingBox())!;
    const c = (await lines.nth(2).boundingBox())!;
    await page.mouse.move(a.x + 20, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 30, a.y + a.height + 6, { steps: 4 });
    await page.mouse.move(c.x + 30, c.y + c.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    const sel = await selected(page);
    expect(sel).toContain('Bravo two');
    expect(sel).not.toContain('Alpha');
    expect(sel).not.toContain('Delta');

    await page.keyboard.press('ControlOrMeta+c');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.split('\n')).toHaveLength(3);
    expect(copied.split('\n')[1]).toBe('Bravo two');

    await page.keyboard.press('Backspace');
    await expect(page.locator('.noteed-body')).not.toHaveClass(/is-selecting/);
    const after = await texts(page);
    expect(after).toHaveLength(2);
    expect(after[0]).toMatch(/^Al.*three$/);
    expect(after[1]).toBe('Delta four');
    // Writing goes on where the selection was.
    await page.keyboard.type('|');
    expect((await texts(page))[0]).toMatch(/^Al.*\|.*three$/);
  });

  test('Shift and a click, or Shift and an arrow, select from the cursor into other lines', async ({ page }) => {
    test.skip(isPhone(page), 'keyboard and mouse');
    const lines = await fourLines(page);
    await lines.nth(0).click();
    await page.keyboard.press('End');
    const c = (await lines.nth(2).boundingBox())!;
    await page.keyboard.down('Shift');
    await page.mouse.click(c.x + c.width - 40, c.y + c.height / 2);
    await page.keyboard.up('Shift');
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    expect(await selected(page)).toMatch(/Bravo two\s+Charlie three$/);
    await page.keyboard.type('X');
    expect(await texts(page)).toEqual(['Alpha oneX', 'Delta four']);

    // Shift and the down arrow at the end of a line carries the selection into the next line.
    const left = page.locator('.noteed-body .nb textarea');
    await left.nth(0).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    await page.keyboard.press('ControlOrMeta+x');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('\nDelta four');
    expect(await texts(page)).toEqual(['Alpha oneX']);
  });

  test('the Select button selects a line to widen, and formats apply to every selected line', async ({ page }) => {
    const lines = await fourLines(page);
    await lines.nth(1).click();
    await page.getByRole('button', { name: 'Select text' }).click();
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    expect(await selected(page)).toBe('Bravo two');
    // Widen it the way the handles on a phone do.
    await page.evaluate(() => {
      const t = document.querySelectorAll('.noteed-body .nb-text')[2].firstChild!;
      document.getSelection()!.extend(t, 7);
    });
    await expect.poll(() => selected(page)).toMatch(/^Bravo two\s+Charlie$/);
    await page.getByRole('button', { name: 'Bulleted list' }).click();
    await expect(page.locator('.noteed-body .nb-bullet')).toHaveCount(2);
    // Still selected after the format, so more can be done with it.
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    expect(await selected(page)).toMatch(/^Bravo two\s+Charlie$/);
    // A tap in the text puts the cursor there and the lines are fields again.
    await page.locator('.noteed-body .nb-text').nth(3).click();
    await expect(page.locator('.noteed-body')).not.toHaveClass(/is-selecting/);
    await expect(page.locator('.noteed-body .nb textarea').nth(3)).toBeFocused();
    expect(await texts(page)).toEqual(LINES);
    await expectNoSidewaysScroll(page);
  });

  test('a composed character (a dead key, or an Asian keyboard) replaces the selection and is kept', async ({ page, browserName }) => {
    test.skip(isPhone(page) || browserName !== 'chromium', 'composition is driven through Chromium');
    const lines = await fourLines(page);
    await lines.nth(0).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: '´', selectionStart: 1, selectionEnd: 1 });
    // The composition is not interrupted: a real keyboard would lose it if the focus moved now.
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    await expect(page.locator('.noteed-body')).toBeFocused();
    await cdp.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.insertText', { text: 'é' });
    await expect(page.locator('.noteed-body')).not.toHaveClass(/is-selecting/);
    expect(await texts(page)).toEqual(['Alpha oneé', 'Charlie three', 'Delta four']);
    // Writing goes on after it, in the line.
    await page.keyboard.type('!');
    expect(await texts(page)).toEqual(['Alpha oneé!', 'Charlie three', 'Delta four']);
  });

  test('the selected text looks the same as the lines it stands in for, and wraps the same', async ({ page }) => {
    const lines = await fourLines(page);
    // A long line that wraps, as in a real note, so a change in width would show as other wrapping.
    await lines.nth(3).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('I believe we are in the right place with the global procurement and have improved the collaboration across divisions, and the focus for next year is clear.');
    await expect(lines).toHaveCount(5);
    // Where each line sits, how wide its text is, and how many rows of text it takes.
    const measure = (sel: string) =>
      page.locator(sel).evaluateAll((els) =>
        els.map((el) => {
          const box = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const line = parseFloat(cs.lineHeight);
          const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
          let textHeight: number;
          if (el instanceof HTMLTextAreaElement) textHeight = el.scrollHeight - pad;
          else {
            const r = document.createRange();
            r.selectNodeContents(el);
            textHeight = r.getBoundingClientRect().height;
          }
          return { top: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width), rows: Math.round(textHeight / line) };
        }),
      );
    const before = await measure('.noteed-body .nb textarea');
    expect(before[4].rows, 'the long line wraps').toBeGreaterThan(1);
    await lines.nth(0).click();
    await page.getByRole('button', { name: 'Select text' }).click();
    await expect(page.locator('.noteed-body')).toHaveClass(/is-selecting/);
    expect(await measure('.noteed-body .nb-text')).toEqual(before);
  });
});

test.describe('date format', () => {
  test('date fields write dates as dd/mm/yyyy, or in the format chosen in Settings', async ({ page }) => {
    await openWithSample(page);
    const open = async () => {
      await page.getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
      await page.keyboard.type('Book physio');
      await page.getByRole('option', { name: /Book physio/ }).first().click();
    };
    await open();
    const planned = page.locator('.detail .dateinput', { has: page.getByLabel('Planned day') });
    await page.getByLabel('Planned day').fill('2027-03-05');
    await expect(planned).toHaveText('05/03/2027');
    await expect(planned).toHaveClass(/is-on/);

    await page.locator('.detail').getByRole('button', { name: 'Close details' }).first().click();
    await goTo(page, 'Settings');
    await page.getByLabel('Date format').selectOption('yyyy-mm-dd');
    await open();
    await expect(planned).toHaveText('2027-03-05');
  });
});

test.describe('Klar design', () => {
  test('blue is the accent for a new copy and for one that kept the old amber default', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue');
    // A copy saved before the redesign: amber was only the default then.
    await page.evaluate(() => localStorage.setItem('lifeos.settings', JSON.stringify({ accent: 'amber', expressiveHeadings: true })));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue');
    await openWithSample(page);
    await goTo(page, 'Settings');
    await expect(page.getByRole('radio', { name: 'Blue' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('Expressive headings')).toHaveCount(0);
    // Amber picked on purpose is kept, across a reload too.
    await page.getByRole('radio', { name: 'Amber' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'amber');
  });

  test('the five statuses sit on one line in the item panel', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'To do');
    await page.locator('.row .row-title', { hasText: 'Book physio check' }).click();
    const tops = await page
      .locator('.detail')
      .getByRole('radiogroup', { name: 'Status' })
      .getByRole('radio')
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(tops).toHaveLength(5);
    expect(new Set(tops).size).toBe(1);
    await expectNoSidewaysScroll(page);
  });

  test('a note line that became an item keeps room for its text, and a long title wraps', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Notes');
    if (await page.locator('.notecard', { hasText: 'Weekly sync' }).isVisible()) await page.locator('.notecard', { hasText: 'Weekly sync' }).click();
    const line = page.locator('.nb', { has: page.locator('.nb-link') }).first();
    const body = await page.locator('.noteed-body').boundingBox();
    const text = await line.locator('textarea').boundingBox();
    expect(text!.width).toBeGreaterThan(body!.width * 0.4);
    // The whole line still fits on one row of text on its own.
    expect(text!.height).toBeLessThan(40);
    const title = page.locator('.noteed-title');
    const one = (await title.boundingBox())!.height;
    await title.fill('A very long title for the weekly sync with the customer team and everyone else');
    // At least one more row (a row is 27.5px; the box also has a pixel to spare).
    expect((await title.boundingBox())!.height).toBeGreaterThan(one + 20);
    await expectNoSidewaysScroll(page);
  });
});

test.describe('measures', () => {
  test('add a key result to an objective, record a value, and see progress follow it', async ({ page }) => {
    const errors = watchErrors(page);
    await openWithSample(page);
    await page.getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
    await page.keyboard.type('Job search');
    await page.getByRole('option', { name: /Job search/ }).first().click();
    const detail = page.locator('.detail');
    await expect(detail.locator('.group-label', { hasText: 'Key results' })).toBeVisible();
    await detail.getByRole('button', { name: 'Add a key result' }).click();
    const form = detail.getByRole('form', { name: /New key result/ });
    await form.getByLabel('Name').fill('Interviews');
    await form.getByLabel('Starts at').fill('0');
    await form.getByLabel('Target').fill('4');
    await form.getByLabel('Unit').fill('interviews');
    await expectNoSidewaysScroll(page);
    await form.getByRole('button', { name: 'Add' }).click();
    const row = detail.locator('.measure', { hasText: 'Interviews' });
    await expect(row).toContainText('From 0 to 4 interviews');
    await expect(row.locator('.bar-label')).toHaveText('0%');
    await row.getByRole('button', { name: 'Update' }).click();
    await row.getByLabel('New value for Interviews').fill('1');
    await row.getByLabel('New value for Interviews').press('Enter');
    await expect(row.locator('.bar-label')).toHaveText('25%');
    await expect(row.locator('strong')).toHaveText('1 interviews');
    // The item's own progress follows its key results, and the reading shows in the log.
    await expect(detail.locator('.detail-progress .bar-label').first()).toHaveText('25%');
    await expect(detail.locator('.log-reading', { hasText: 'Interviews: 1 interviews' })).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(errors).toEqual([]);
  });

  test('a limit is kept or not, and Statistics lists every measure', async ({ page }) => {
    const errors = watchErrors(page);
    await openWithSample(page);
    await page.getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
    await page.keyboard.type('Answer customers');
    await page.getByRole('option', { name: /Answer customers/ }).first().click();
    const detail = page.locator('.detail');
    await expect(detail.locator('.group-label', { hasText: 'KPIs' })).toBeVisible();
    const kpi = detail.locator('.measure', { hasText: 'Average reply time' });
    await expect(kpi.locator('.mtag')).toHaveText('Kept');
    await kpi.getByRole('button', { name: 'Update' }).click();
    await kpi.getByLabel('New value for Average reply time').fill('9,5');
    await kpi.getByRole('button', { name: 'Save' }).click();
    await expect(kpi.locator('.mtag')).toHaveText('Not kept');
    await page.locator('.detail-close, .detail-back').filter({ visible: true }).first().click();
    await goTo(page, 'Statistics');
    const card = page.locator('.chart', { hasText: 'Key results and measures' });
    await expect(card).toBeVisible();
    await expect(card.locator('.mstats li')).toHaveCount(6);
    await expect(card.locator('.mstats li', { hasText: 'Average reply time' }).locator('.mtag')).toHaveText('Not kept');
    await expectNoSidewaysScroll(page);
    expect(errors).toEqual([]);
  });

  test('the nested list shows how many measures are reached, and Filter finds items with measures', async ({ page }) => {
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.getByRole('button', { name: /^Filter/ }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: /Has measures/ }).click();
    await page.keyboard.press('Escape');
    const rows = page.locator('.trow:not(.is-context)');
    await expect(rows).toHaveCount(5);
    await expect(page.locator('.trow', { hasText: 'Lose weight' }).locator('.mchip')).toHaveText('0/1');
    await expectNoSidewaysScroll(page);
  });
});

test.describe('closing the item panel', () => {
  test('a click on the empty background beside it closes it; a click on a row opens that item instead', async ({ page }) => {
    // On a phone the panel covers the whole screen, so there is no background beside it.
    test.skip(isPhone(page), 'no background beside the panel on a phone');
    await openWithSample(page);
    await goTo(page, 'Pyramid');
    await page.locator('.trow', { hasText: 'Job search' }).locator('.trow-title').click();
    await expect(page.locator('.detail .detail-title')).toHaveValue('Job search');
    // Another row switches the panel to that item.
    await page.locator('.trow', { hasText: 'Career development' }).click({ position: { x: 300, y: 10 } });
    await expect(page.locator('.detail .detail-title')).toHaveValue('Career development');
    // Typing in the search field and opening the filter keep it open.
    await page.getByPlaceholder('Search the pyramid').click();
    await page.getByRole('button', { name: /^Filter/ }).filter({ visible: true }).first().click();
    await page.locator('.main h1').click();
    await expect(page.locator('.detail')).toBeVisible();
    // The empty background closes it.
    await page.locator('.main h1').click();
    await expect(page.locator('.detail')).toHaveCount(0);
  });
});

test.describe('measures header', () => {
  test('the label and the hint beside it do not run together', async ({ page }) => {
    await openWithSample(page);
    await page.getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
    await page.keyboard.type('Job search');
    await page.getByRole('option', { name: /Job search/ }).first().click();
    const head = page.locator('.measures-head');
    const label = (await head.locator('.group-label').boundingBox())!;
    const hint = (await head.locator('.hint').boundingBox())!;
    // Either on the same line with room between them, or the hint on its own line below.
    expect(hint.x >= label.x + label.width + 8 || hint.y >= label.y + label.height - 1).toBe(true);
  });
});
