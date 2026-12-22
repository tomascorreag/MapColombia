import { test, expect, open, pause, scrub, sliderValue, playButton, holdClock, project, artifact, num, painted, OPEN_MAP } from './fixtures';

interface Def {
  years: number[];
  national: number[];
  m: number[];
  loss: number[][];
  loss_by_agkind: Record<string, number[]>;
  loss_by_legality: Record<string, number[]>;
  loss_by_driver: Record<string, number[]>;
}
const def = artifact<Def>('deforestation.json');
const munis = artifact<{ codes: number[]; names: string[]; lon: number[]; lat: number[] }>('munis.json');
const sumThru = (a: number[], year: number) => a.slice(0, year - 2000).reduce((s, v) => s + v, 0);

const label = (page: import('playwright/test').Page) => page.locator('.timebar .year').textContent().then(Number);

test('starts by itself, with no welcome modal', async ({ page }) => {
  await page.goto('/?section=deforestation');
  // read in the frame the veil lifts: playback starts 0.7 s later
  const first = await page.waitForFunction(
    () => document.querySelector('main[data-ready]') && document.querySelector('.timebar .year')?.textContent
  );
  expect(Number(await first.jsonValue())).toBe(2001);
  await expect(page.locator('.backdrop')).toHaveCount(0);
  await expect(playButton(page)).toHaveAttribute('aria-label', 'Pausa');
});

test('playback shows the last year for a whole year, then loops', async ({ page }) => {
  await open(page, 'deforestation');
  await scrub(page, 2023.9);
  const tick = await holdClock(page);
  await playButton(page).press('Enter');
  // how much of the slider each year label covers, from here to past the wrap
  const seen: Record<number, number[]> = {};
  for (let i = 0; i < 10; i++) {
    await tick(); // 0.16 of a year
    (seen[await label(page)] ??= []).push(await sliderValue(page));
  }
  const of2025 = seen[2025] ?? [];
  // a full year is 1, less up to one step at either end
  expect(Math.max(...of2025) - Math.min(...of2025)).toBeGreaterThan(0.7);
  expect(Object.keys(seen)).toEqual(['2001', '2025']); // looped, nothing in between
});

for (const pos of [2001, 2010, 2010.5, 2016.9, 2025]) {
  test(`every figure is the whole-year sum for the year on screen (slider ${pos})`, async ({ page }) => {
    await open(page, 'deforestation');
    await scrub(page, pos);
    const y = await label(page);
    expect(y).toBe(Math.ceil(pos)); // 2010 = the end of 2010; 2010.5 is burning 2011
    expect(num(await page.locator('.timebar .count').textContent().then((s) => s!.split('ha')[0]))).toBe(
      Math.round(def.national[y - 2001])
    );
    expect(num(await page.locator('.legend .figs .v').first().textContent())).toBe(
      Math.round(sumThru(def.national, y))
    );
    for (const [tab, series] of [
      [/Agricultura/, def.loss_by_agkind],
      [/Legalidad/, def.loss_by_legality],
      [/Motores/, def.loss_by_driver],
    ] as const) {
      await page.getByRole('tab', { name: tab }).click();
      const shown = (await page.locator('.rows .drow .ha').allTextContents()).map(num).sort((a, b) => a - b);
      const want = Object.values(series).map((s) => Math.round(sumThru(s, y))).sort((a, b) => a - b);
      expect(shown).toEqual(want);
    }
    await page.getByRole('tab', { name: 'Año' }).click();
    const shown = (await page.locator('.rows .drow .ha').allTextContents()).map(num).sort((a, b) => a - b);
    const want = Object.values(def.loss_by_driver).map((s) => Math.round(s[y - 2001])).sort((a, b) => a - b);
    expect(shown).toEqual(want);
  });
}

test('the loss raster draws: nothing at the start, plenty by 2004', async ({ page }) => {
  await open(page, 'deforestation');
  await scrub(page, 2000);
  await expect.poll(async () => (await painted(page, 'green', OPEN_MAP)).px).toBeGreaterThan(1000);
  const before = (await painted(page, 'warm', OPEN_MAP)).px;
  await scrub(page, 2004); // the largest cohorts are still burning
  await expect.poll(async () => (await painted(page, 'warm', OPEN_MAP)).px).toBeGreaterThan(before + 1000);
  expect(before).toBeLessThan(50);
});

test('the histogram fills up to the year in the readout, never past it', async ({ page }) => {
  await open(page, 'deforestation');
  for (const pos of [2004.4, 2010.5, 2019.9]) {
    await scrub(page, pos);
    const lit = await page.locator('.hist rect.def:not(.track)').count();
    expect(2000 + lit).toBe(await label(page));
  }
});

test('year slider: arrow keys land on whole years', async ({ page }) => {
  await open(page, 'deforestation');
  await scrub(page, 2010.4);
  await page.locator('.timebar input[type="range"]').focus();
  await page.keyboard.press('ArrowRight');
  expect(await sliderValue(page)).toBe(2011);
  await page.keyboard.press('ArrowRight');
  expect(await sliderValue(page)).toBe(2012);
  expect(await label(page)).toBe(2012);
  await page.keyboard.press('ArrowLeft');
  expect(await label(page)).toBe(2011);
  await page.keyboard.press('End');
  expect(await label(page)).toBe(2025);
  await page.keyboard.press('ArrowRight');
  expect(await label(page)).toBe(2025);
  await page.keyboard.press('Home');
  expect(await label(page)).toBe(2001);
});

test('municipio readout matches the data, survives a modal Escape, closes on empty map', async ({ page }) => {
  const i = munis.codes.indexOf(95001); // San José del Guaviare
  const row = def.loss[def.m.indexOf(i)];
  await open(page, 'deforestation');
  await scrub(page, 2018);
  const p = project(page, munis.lon[i], munis.lat[i]);
  await page.mouse.click(p.x, p.y);
  const card = page.locator('.readout.ficha');
  await expect(card.locator('h3')).toHaveText(munis.names[i]);
  const figs = card.locator('.figs .v');
  expect(num(await figs.nth(0).textContent())).toBe(Math.round(row[17]));
  expect(num(await figs.nth(1).textContent())).toBe(Math.round(sumThru(row, 2018)));

  await page.locator('.credits-btn').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.backdrop')).toHaveCount(0);
  await expect(card).toBeVisible();

  const sea = project(page, -79.5, 2.5);
  await page.mouse.click(sea.x, sea.y);
  await expect(card).toHaveCount(0);
});

test('hover card follows the year under a still cursor', async ({ page }) => {
  await open(page, 'deforestation');
  await pause(page);
  const i = munis.codes.indexOf(95001);
  const p = project(page, munis.lon[i], munis.lat[i]);
  await page.mouse.move(p.x - 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect(page.locator('.tooltip')).toBeVisible();
  await scrub(page, 2015);
  await expect(page.locator('.tooltip')).toContainText('2015');
});

test('legend rows toggle a class, and hovering one does not', async ({ page }) => {
  await open(page, 'deforestation');
  await scrub(page, 2020);
  const rows = page.locator('.rows .drow');
  await expect(rows).toHaveCount(3);
  await rows.first().hover();
  await expect(page.locator('.rows .drow[aria-pressed="true"]')).toHaveCount(3);
  await rows.first().click();
  await expect(page.locator('.rows .drow[aria-pressed="false"]')).toHaveCount(1);
  await page.locator('.bulk button').nth(1).click();
  await expect(page.locator('.rows .drow[aria-pressed="false"]')).toHaveCount(3);
  await page.locator('.bulk button').first().click();
  await expect(page.locator('.rows .drow[aria-pressed="true"]')).toHaveCount(3);
});

test.describe('loss tiles unavailable', () => {
  test.use({ allowErrors: /Failed to (load|fetch)|TypeError/ });
  test('the legend says the map is missing its loss layer', async ({ page }) => {
    await page.route('**/*.pmtiles', (r) => r.abort());
    await open(page, 'deforestation');
    await expect(page.locator('.legend [role="status"]')).toContainText('No se pudo descargar');
  });
});

test('credits name every source this page draws on', async ({ page }) => {
  await open(page, 'deforestation');
  await page.locator('.credits-btn').click();
  const card = page.getByRole('dialog');
  for (const s of ['Hansen', 'IDEAM', 'WRI', 'CORINE', 'SIMCI', 'ICA', 'RUNAP', 'Ley 2ª', 'DANE'])
    await expect(card).toContainText(s);
});
