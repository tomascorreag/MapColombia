import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Page } from 'playwright/test';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '../../../data/processed/frontend');

/** the shipped artifact, read from disk: the UI is checked against the data
 * itself, never against numbers copied into a test */
export const artifact = <T>(file: string): T => JSON.parse(readFileSync(resolve(DATA, file), 'utf8')) as T;

export const EPOCH = Date.UTC(1958, 0, 1);
export const dayOf = (y: number, m = 1, d = 1) => (Date.UTC(y, m - 1, d) - EPOCH) / 86_400_000;

const BLANK_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0b0d11' } }],
};

type Fixtures = {
  /** what the basemap host answers: a blank style (default), or a failure */
  basemap: 'blank' | 'down';
  /** false = a first-time visitor (the welcome modal latch is unset) */
  returning: boolean;
  /** console errors the test expects (matched against the message text) */
  allowErrors: RegExp | null;
};

export const test = base.extend<Fixtures & { guard: void }>({
  basemap: ['blank', { option: true }],
  returning: [true, { option: true }],
  allowErrors: [null, { option: true }],

  // Hermetic (no third-party tiles) and strict: any page error fails the test.
  guard: [
    async ({ page, basemap, returning, allowErrors }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.route(/cartocdn\.com/, (r) =>
        basemap === 'down' ? r.abort() : r.fulfill({ json: BLANK_STYLE })
      );
      if (returning) await page.addInitScript(() => localStorage.setItem('mdv:welcome:v1', '1'));
      await use();
      expect(errors.filter((e) => !allowErrors?.test(e))).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** open an archive and wait for the loading veil to lift */
export async function open(page: Page, section: 'violence' | 'deforestation', query = '') {
  await page.goto(`/?section=${section}${query}`);
  await page.locator('main[data-ready]').waitFor({ timeout: 60_000 });
}

export const playButton = (page: Page) => page.locator('.timebar .play');
export const isPlaying = async (page: Page) =>
  /Pausa|Pause/.test((await playButton(page).getAttribute('aria-label')) ?? '');

export async function pause(page: Page) {
  // autoplay starts one veil fade (0.7 s) after the reveal
  await expect(playButton(page)).toHaveAttribute('aria-label', /Pausa|Pause/);
  await playButton(page).click();
  await expect(playButton(page)).toHaveAttribute('aria-label', /Reproducir|Play/);
}

/** move the timeline the way a drag does (an input event, which also pauses) */
export async function scrub(page: Page, value: number) {
  await page.locator('.timebar input[type="range"]').evaluate((el, v) => {
    (el as HTMLInputElement).value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

/** Take the page's clock: timers and animation frames then run only when the
 * returned function is called, one frame per call, however slowly the machine
 * paints. (A hosted runner needs seconds per map frame, and playback advances at
 * most 100 ms per frame, so waiting for it in real time is a race.) */
export async function holdClock(page: Page) {
  const t = Date.now();
  await page.clock.install({ time: t });
  await page.clock.pauseAt(t + 60_000);
  return (ms = 100) => page.clock.fastForward(ms);
}

export const sliderValue = (page: Page) =>
  page.locator('.timebar input[type="range"]').evaluate((el) => Number((el as HTMLInputElement).value));

/** lon/lat -> viewport px under the map's opening desktop camera (MapView) */
export function project(page: Page, lon: number, lat: number) {
  const { width, height } = page.viewportSize()!;
  const world = 512 * 2 ** 5.1;
  const mx = (l: number) => ((l + 180) / 360) * world;
  const my = (l: number) =>
    (0.5 - Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)) / (2 * Math.PI)) * world;
  // whole px: click events carry integer coordinates, pointermove fractional ones
  return {
    x: Math.round(width / 2 + mx(lon) - mx(-73.6)),
    y: Math.round(height / 2 + my(lat) - my(4.4)),
  };
}

type Rect = { x: number; y: number; width: number; height: number };
/** the part of the map no panel covers at 1500x900 */
export const OPEN_MAP: Rect = { x: 560, y: 120, width: 500, height: 480 };

/** What is actually painted: how many px of a colour, and between which rows.
 *  warm = events and burning loss, green = the canopy backdrop. */
export async function painted(page: Page, colour: 'warm' | 'green', clip?: Rect) {
  const png = (await page.screenshot({ scale: 'css', clip })).toString('base64');
  return page.evaluate(
    async ([b64, colour]) => {
      const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(im.width, im.height).getContext('2d')!;
      c.drawImage(im, 0, 0);
      const { data } = c.getImageData(0, 0, im.width, im.height);
      const out = { px: 0, top: im.height, bottom: 0 };
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (colour === 'warm' ? !(r > 90 && r - b > 40 && r > g) : !(g > 60 && g > 1.8 * r && g > 1.8 * b)) continue;
        const y = Math.floor(i / 4 / im.width);
        out.px++;
        out.top = Math.min(out.top, y);
        out.bottom = Math.max(out.bottom, y);
      }
      return out;
    },
    [png, colour] as const
  );
}

/** digits of a localized figure: "1.234 ha" / "1,234 ha" -> 1234 */
export const num = (s: string | null) => Number((s ?? '').replace(/\D/g, ''));
