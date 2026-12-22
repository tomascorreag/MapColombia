// What every page shares: routing, language, modals, failure states, phones.
import { test, expect, open, pause, scrub, painted, OPEN_MAP } from './fixtures';

test('landing links to both archives and keeps the language', async ({ page }) => {
  await page.goto('/?lang=en');
  for (const s of ['violence', 'deforestation'])
    await expect(page.locator(`a[href*="section=${s}"]`).first()).toHaveAttribute('href', /lang=en/);
});

test('an unknown section falls back to the landing', async ({ page }) => {
  await page.goto('/?section=nope');
  await expect(page.locator('.masthead h1')).toBeVisible();
});

for (const [name, query, es, en] of [
  ['landing', '', /archivos de la pérdida/, /archives of loss/],
  ['violence', '&section=violence', /Cicatrices de violencia/, /Scars of Violence/],
  ['deforestation', '&section=deforestation', /Cenizas de muerte/, /Ashes of Death/],
] as const) {
  test(`${name}: title and <html lang> follow the language`, async ({ page }) => {
    await page.goto(`/?lang=en${query}`);
    await expect(page).toHaveTitle(en);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    if (query) await page.locator('main[data-ready]').waitFor();
    await page.getByRole('button', { name: /switch language/ }).first().click();
    await expect(page).toHaveTitle(es);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    expect(new URL(page.url()).searchParams.get('lang')).toBe('es');
  });
}

for (const [name, opener] of [
  ['credits', '.credits-btn'],
  ['welcome', 'button[aria-label="Acerca de este mapa"]'],
] as const) {
  test(`${name} modal takes focus, keeps it, and gives it back`, async ({ page }) => {
    await open(page, 'violence');
    await pause(page);
    await page.locator(opener).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const inside = () => dialog.evaluate((d) => d.contains(document.activeElement));
    expect(await inside()).toBe(true);
    for (let i = 0; i < 24; i++) {
      await page.keyboard.press('Tab');
      expect(await inside()).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await inside()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(opener)).toBeFocused();
  });
}

test.describe('basemap host down', () => {
  test.use({ basemap: 'down', allowErrors: /cartocdn|Failed to load resource|Failed to fetch|ERR_FAILED|AJAXError/ });

  for (const section of ['violence', 'deforestation'] as const) {
    test(`${section}: the archive still draws`, async ({ page }) => {
      await open(page, section);
      const [at, colour] = section === 'violence' ? ([1000, 'warm'] as const) : ([2000, 'green'] as const);
      await scrub(page, at); // a still scene: screenshots of a playing one crawl without a GPU
      await expect.poll(async () => (await painted(page, colour, OPEN_MAP)).px).toBeGreaterThan(1000);
    });
  }
});

test.describe('no WebGL', () => {
  test.use({ allowErrors: /WebGL|webgl/ });

  test('says so instead of showing an empty map', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        return type.startsWith('webgl') ? null : (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof orig;
    });
    await page.goto('/?section=violence');
    await expect(page.locator('.veil')).toContainText('WebGL');
    await expect(page.locator('.veil')).toBeVisible();
  });
});

test.describe('data missing', () => {
  test.use({ allowErrors: /404|Failed to load resource/ });

  test('a failed download is reported on the veil', async ({ page }) => {
    await page.route('**/violence.bin', (r) => r.fulfill({ status: 404, body: '' }));
    await page.goto('/?section=violence');
    await expect(page.locator('.veil')).toContainText('Error al cargar los datos');
    await expect(page.locator('.veil')).toContainText('violence.bin 404');
  });
});

for (const [w, h] of [[360, 640], [390, 844], [844, 390]]) {
  test.describe(`map framing ${w}x${h}`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    test('Colombia is framed in the gap between header and timebar', async ({ page }) => {
      await open(page, 'deforestation');
      await pause(page);
      // the canopy backdrop is the only green on the page
      const chrome = await page.evaluate(() => {
        const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        return { gapTop: rect('.rail').bottom, gapBottom: rect('.timebar-wrap').top };
      });
      // with the panels up, whatever they cover is invisible and any framing passes
      await page.addStyleTag({ content: '.rail, .timebar-wrap, footer { visibility: hidden !important; }' });
      const box = { ...(await painted(page, 'green')), ...chrome };
      const gap = box.gapBottom - box.gapTop;
      expect(box.bottom - box.top).toBeGreaterThan(0.6 * gap); // and it is not tiny
      if (h > w) {
        // portrait: the country fits whole, give or take the tip of Leticia
        expect(box.top).toBeGreaterThanOrEqual(box.gapTop - 8);
        expect(box.bottom).toBeLessThanOrEqual(box.gapBottom + 8);
      } else {
        // landscape: taller than the gap even at the lowest zoom, so centred on it
        const off = (box.top + box.bottom) / 2 - (box.gapTop + box.gapBottom) / 2;
        expect(Math.abs(off)).toBeLessThan(15);
      }
    });
  });
}

for (const width of [360, 375]) {
  test.describe(`phone ${width}px`, () => {
    test.use({ viewport: { width, height: 640 }, hasTouch: true, isMobile: true });
    for (const section of ['violence', 'deforestation'] as const)
      for (const lang of ['es', 'en'])
        test(`${section} header fits its card (${lang})`, async ({ page }) => {
          await open(page, section, `&lang=${lang}`);
          const over = await page
            .locator('.head-row')
            .evaluate((el) => el.scrollWidth - el.clientWidth);
          expect(over).toBeLessThanOrEqual(0);
        });
  });
}
