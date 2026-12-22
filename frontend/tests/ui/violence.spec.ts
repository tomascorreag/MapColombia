import { test, expect, open, pause, scrub, sliderValue, playButton, isPlaying, holdClock, project, artifact, dayOf, num } from './fixtures';

const MAX_DAY = dayOf(2026, 12, 31);
// Soacha: dense in every decade, and clear of the panels at 1500x900
const SPOT = { lon: -74.22, lat: 4.58 };

test.describe('first visit', () => {
  test.use({ returning: false });

  test('welcome modal gates playback, once', async ({ page }) => {
    await open(page, 'violence');
    const card = page.locator('.backdrop .card');
    await expect(card).toBeVisible();
    expect(await isPlaying(page)).toBe(false);
    await page.getByRole('button', { name: 'Entrar al archivo' }).click();
    await expect(card).toHaveCount(0);
    await expect(playButton(page)).toHaveAttribute('aria-label', 'Pausa');

    await page.reload();
    await page.locator('main[data-ready]').waitFor();
    await expect(card).toHaveCount(0);
  });
});

test('reopening the welcome modal leaves a paused map paused', async ({ page }) => {
  await open(page, 'violence');
  await pause(page);
  await page.getByRole('button', { name: 'Acerca de este mapa' }).click();
  await page.getByRole('button', { name: 'Entrar al archivo' }).click();
  await page.waitForTimeout(300);
  expect(await isPlaying(page)).toBe(false);
});

test('play works again once the timeline has ended', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, MAX_DAY - 20);
  const tick = await holdClock(page);
  // Enter, not a click: a click waits for painted frames, and this is the
  // heaviest scene there is (every event on the map)
  await playButton(page).press('Enter');
  await tick();
  expect(await sliderValue(page)).toBe(MAX_DAY - 2); // 180 days/s
  // stops at the end by itself: a memorial does not loop
  await tick();
  await tick();
  expect(await sliderValue(page)).toBe(MAX_DAY);
  await expect(playButton(page)).toHaveAttribute('aria-label', 'Reproducir');
  await playButton(page).press('Enter');
  await tick();
  expect(await isPlaying(page)).toBe(true);
  expect(await sliderValue(page)).toBe(18); // from 1958 again
});

test('play never steps the timeline back when the browser is running late', async ({ page }) => {
  await open(page, 'violence');
  await pause(page);
  await scrub(page, dayOf(1980));
  const tick = await holdClock(page);
  // a frame that was due half a second before the key press
  await page.evaluate(() => {
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => raf((t) => cb(t - 500));
  });
  await playButton(page).press('Enter');
  await tick();
  expect(await sliderValue(page)).toBe(dayOf(1980));
  await tick();
  expect(await sliderValue(page)).toBe(dayOf(1980) + 18);
});

test('speed buttons change the playback rate', async ({ page }) => {
  await open(page, 'violence');
  await pause(page);
  await scrub(page, dayOf(1980));
  const tick = await holdClock(page);
  await playButton(page).press('Enter');
  const step = async () => {
    await tick();
    const a = await sliderValue(page);
    await tick();
    return (await sliderValue(page)) - a;
  };
  expect(await step()).toBe(18); // 1x: 180 days/s
  await page.getByRole('button', { name: '4×' }).press('Enter');
  await expect(page.getByRole('button', { name: '4×' })).toHaveAttribute('aria-pressed', 'true');
  expect(await step()).toBe(72);
});

test('day slider: arrows step a month, PageUp a year, Home/End the ends', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, dayOf(2000));
  const slider = page.locator('.timebar input[type="range"]');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  expect(await sliderValue(page)).toBe(dayOf(2000) + 30);
  await page.keyboard.press('PageUp');
  expect(await sliderValue(page)).toBe(dayOf(2000) + 395);
  await page.keyboard.press('End');
  expect(await sliderValue(page)).toBe(MAX_DAY);
  await page.keyboard.press('Home');
  expect(await sliderValue(page)).toBe(0);
});

test('axis labels sit under the histogram bar of their year', async ({ page }) => {
  await open(page, 'violence');
  const off = await page.evaluate(() => {
    const bars = [...document.querySelectorAll('.hist rect')].map((r) => r.getBoundingClientRect());
    const first = 1958;
    return [...document.querySelectorAll('.axis span')].slice(1, -1).map((s) => {
      const r = s.getBoundingClientRect();
      const b = bars[Number(s.textContent) - first];
      return Math.abs(r.x + r.width / 2 - (b.x + b.width / 2));
    });
  });
  expect(off.length).toBeGreaterThan(0);
  // one bar is ~8.5 px at this width
  for (const d of off) expect(d).toBeLessThan(5);
});

test('histogram bars are the victims of the enabled modalities', async ({ page }) => {
  await open(page, 'violence');
  await pause(page);
  const heights = () =>
    page.locator('.hist rect').evaluateAll((els) => els.map((e) => Number(e.getAttribute('height'))));
  const all = await heights();
  expect(all).toHaveLength(69);
  expect(Math.max(...all)).toBeCloseTo(44, 5);

  await page.locator('.bulk button').nth(1).click(); // none
  expect(Math.max(...(await heights()))).toBe(0);
  await expect(page.locator('.legend .row[aria-pressed="true"]')).toHaveCount(0);
  await page.locator('.bulk button').first().click(); // all
  await expect(page.locator('.legend .row[aria-pressed="true"]')).toHaveCount(11);
  expect(await heights()).toEqual(all);
});

test('clicking an event pins its record; Escape belongs to the open modal first', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, dayOf(2003));
  const p = project(page, SPOT.lon, SPOT.lat);
  await page.mouse.click(p.x, p.y);
  const panel = page.locator('[data-detail-panel]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('enero de 2003');
  await expect(panel.locator('.registro').first()).toHaveText(/Registro CNMH N\.º \d+/);
  await expect(page.locator('.tooltip')).toHaveCount(0);

  await page.locator('.credits-btn').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.backdrop')).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('the panel header counts every event under the click, not the listed cap', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, dayOf(2003));
  const p = project(page, SPOT.lon, SPOT.lat);
  await page.mouse.move(p.x - 1, p.y);
  await page.mouse.move(p.x, p.y);
  const hovered = num(await page.locator('.tooltip .title').textContent());
  await page.mouse.click(p.x, p.y);
  const title = page.locator('.detail .title');
  await expect(title).toBeVisible();
  const listed = await page.locator('.detail article').count();
  expect(hovered).toBeGreaterThan(listed);
  expect(num((await title.textContent())!.split('casos')[0])).toBe(hovered);
  expect(num(await title.locator('.shown').textContent())).toBe(listed);
});

test('scrubbing while the page fades in is not overridden by autoplay', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, dayOf(1990));
  await page.waitForTimeout(1200);
  expect(await isPlaying(page)).toBe(false);
  expect(await sliderValue(page)).toBe(dayOf(1990));
});

test('clicking empty map clears the selection', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, dayOf(2003));
  const p = project(page, SPOT.lon, SPOT.lat);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('[data-detail-panel]')).toBeVisible();
  const sea = project(page, -79.5, 2.5);
  await page.mouse.click(sea.x, sea.y);
  await expect(page.locator('[data-detail-panel]')).toHaveCount(0);
});

test('Bogotá reads once, and the sentence ends in one period', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, dayOf(2003));
  const p = project(page, -74.08, 4.61);
  await page.mouse.click(p.x, p.y);
  const text = (await page.locator('.detail .narrative').allTextContents()).filter((s) => s.includes('Bogotá'));
  expect(text.length).toBeGreaterThan(0);
  for (const s of text) {
    expect(s).not.toMatch(/Bogotá D\.C\., Bogotá/);
    expect(s).not.toMatch(/\.\.$/);
  }
});

test('the panel never claims coverage past the data cut', async ({ page }) => {
  const { source } = artifact<{ source: { corte: string } }>('violence_meta.json');
  expect(source.corte).toBe('2026-03-31');
  await open(page, 'violence');
  await scrub(page, MAX_DAY);
  const p = project(page, SPOT.lon, SPOT.lat);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('.detail .title')).toContainText('casos hasta marzo de 2026');
});

test('a curated event opens its documented narrative', async ({ page }) => {
  // the ambush at Puerres, 1996-04-15 (IdCaso 10134)
  const ann = artifact<Record<string, { title: { es: string }; sources: unknown[]; match: { municipioDane: number } }>>(
    'annotations.json'
  )['10134'];
  const munis = artifact<{ codes: number[]; lon: number[]; lat: number[] }>('munis.json');
  const i = munis.codes.indexOf(ann.match.municipioDane);
  await open(page, 'violence');
  await scrub(page, dayOf(1996, 4, 16));
  const p = project(page, munis.lon[i], munis.lat[i]);
  const more = page.locator('.readmore');
  // the event's own coordinate is near, not at, the municipio centroid
  for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [8, 8], [-8, -8], [8, -8], [-8, 8]]) {
    await page.mouse.click(p.x + dx, p.y + dy);
    await page.waitForTimeout(150);
    if (await more.count()) break;
  }
  await more.first().click();
  const story = page.getByRole('dialog', { name: ann.title.es });
  await expect(story).toBeVisible();
  await expect(story.locator('li')).toHaveCount(ann.sources.length);
  await page.keyboard.press('Escape');
  await expect(story).toHaveCount(0);
  await expect(page.locator('[data-detail-panel]')).toBeVisible();
});

test('hover card: appears on an event, goes away while dragging', async ({ page }) => {
  await open(page, 'violence');
  await scrub(page, dayOf(2003));
  const p = project(page, SPOT.lon, SPOT.lat);
  await page.mouse.move(p.x - 1, p.y);
  await page.mouse.move(p.x, p.y);
  const card = page.locator('.tooltip');
  await expect(card).toBeVisible();
  await page.mouse.down();
  await page.mouse.move(p.x + 60, p.y + 40, { steps: 4 });
  await expect(card).toHaveCount(0);
  await page.mouse.up();
});

test('hover card stays inside the viewport near the bottom edge', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 620 });
  await open(page, 'violence');
  await scrub(page, MAX_DAY);
  const cards = await page.evaluate(async () => {
    const out: { x: number; top: number; bottom: number }[] = [];
    const map = document.querySelector('.map')!;
    for (let x = 560; x <= 1000; x += 40) {
      for (let y = 100; y <= 610; y += 17) {
        if (document.elementFromPoint(x, y)?.closest('.ficha, footer')) continue;
        map.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, pointerType: 'mouse' }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const r = document.querySelector('.tooltip')?.getBoundingClientRect();
        if (r) out.push({ x, top: r.top, bottom: r.bottom });
      }
    }
    return out;
  });
  expect(cards.length).toBeGreaterThan(50);
  for (const c of cards) {
    expect(c.top).toBeGreaterThanOrEqual(0);
    expect(c.bottom).toBeLessThanOrEqual(620);
  }
});
