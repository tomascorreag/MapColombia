// Drop-in `chromium` for the smoke / probe scripts. Playwright pins an exact
// Chromium build per release, so after an `npm install` bumps it every script
// dies with "Executable doesn't exist" until ~150 MB is re-downloaded. Any recent
// Chromium runs these checks, so fall back to the installed Chrome, then Edge.
//   PW_CHANNEL=msedge node scripts/smoke.mjs   # force one
import { chromium as pw } from 'playwright';

const CHANNELS = process.env.PW_CHANNEL
  ? [process.env.PW_CHANNEL]
  : [undefined, 'chrome', 'msedge'];

/** launch() options that work on this machine: `{}` or `{ channel }`. Only a
 * missing browser moves on to the next candidate; any other failure is real. */
export async function resolveLaunch(options = {}) {
  let last;
  for (const channel of CHANNELS) {
    const opts = channel ? { ...options, channel } : options;
    try {
      return { browser: await pw.launch(opts), channel };
    } catch (e) {
      if (!/Executable doesn't exist|is not found at/.test(String(e))) throw e;
      last = e;
    }
  }
  throw last;
}

export const chromium = {
  launch: async (options) => (await resolveLaunch(options)).browser,
};
