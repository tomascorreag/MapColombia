<script lang="ts">
  import type { ViolenceData, ElectionsData, DeforestationData } from './data';
  import { MAX_DAY, formatMonthYear, yearProgress } from './memoria';
  import { app, DEF_FIRST_YEAR } from './state.svelte';
  import { t, ui, electionLabel } from './i18n.svelte';
  import { formatInt } from './data';

  // Per-page archives: the violence page passes `violence`, the deforestation
  // page passes `deforestation`; `elections` is never loaded today (no
  // reachable tab) and stays optional for the dormant strip below.
  let {
    violence = null,
    elections = null,
    deforestation = null,
  }: {
    violence?: ViolenceData | null;
    elections?: ElectionsData | null;
    deforestation?: DeforestationData | null;
  } = $props();

  // deforestation: national annual loss bars + the bar max (for the histogram)
  const defNatMax = $derived(
    deforestation ? Math.max(1, ...deforestation.national) : 1
  );
  const defYearMin = $derived(deforestation ? deforestation.years[0] : DEF_FIRST_YEAR);
  const defYearMax = $derived(
    deforestation ? deforestation.years[deforestation.years.length - 1] : 2024
  );
  // the scrub starts one below the first year (= its start; see app.defPos), so N
  // years span N units and the thumb sits exactly at the histogram's fill edge
  const defPosMin = $derived(defYearMin - 1);

  const yearMin = $derived(violence?.meta.yearMin ?? 1958);
  const yearMax = $derived(violence?.meta.yearMax ?? 2026);
  const nYears = $derived(yearMax - yearMin + 1);

  const electionList = $derived(elections?.bodies[app.body] ?? []);
  const electionSel = $derived(electionList[app.electionIdx[app.body]]);

  // memoria: VICTIMS per year summed across the enabled modalities (the wound
  // metric — area follows victims). Recomputes only when the enabled set
  // changes, not per playback frame.
  const maHist = $derived.by(() => {
    const out = new Array<number>(nYears).fill(0);
    if (!violence) return out;
    for (const m of violence.meta.modalities) {
      if (!app.enabled[m.code]) continue;
      for (let i = 0; i < m.n; i++) {
        out[violence.year[m.start + i] - yearMin] += violence.victims[m.start + i];
      }
    }
    return out;
  });
  const maHistMax = $derived(Math.max(1, ...maHist));

  // Seconds to advance for one frame. Capped at 100 ms so a stalled tab resumes
  // smoothly. Never negative: a rAF timestamp is when the frame was due, and on an
  // overloaded machine that is earlier than the click that started playback, which
  // used to send the timeline backwards.
  const frameSeconds = (ms: number) => Math.max(0, Math.min(ms, 100)) / 1000;

  // deforestation playback: continuous time via rAF so the loss raster dissolves
  // in and the playhead glides, instead of jumping a whole year per tick. Loops
  // back to the start once the present is reached (an exploration, not a memorial).
  const DEF_RATE = 1.6; // calendar years per real second
  $effect(() => {
    if (!app.playing || app.tab !== 'deforestation') return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = frameSeconds(now - last);
      last = now;
      const next = app.defPos + dt * DEF_RATE;
      app.defPos = next > defYearMax ? defPosMin : next;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  });

  // Histogram fill fraction: years already passed are full (1); the year
  // currently elapsing fills from the bottom up proportionally to the fractional
  // scrub position; future years are 0 (only the faint silhouette shows).
  function defBarFill(year: number): number {
    const f = app.defPos;
    const whole = Math.floor(f);
    if (year <= whole) return 1;
    if (year === whole + 1) return f - whole;
    return 0;
  }

  // elections playback: advance one election per tick
  $effect(() => {
    if (!app.playing || app.tab !== 'elections') return;
    const id = setInterval(() => {
      const idx = app.electionIdx[app.body];
      app.electionIdx[app.body] = idx >= electionList.length - 1 ? 0 : idx + 1;
    }, 420);
    return () => clearInterval(id);
  });

  // memoria playback: continuous time via rAF; stops at the window end (a
  // memorial should not loop). Scrubbing pauses.
  $effect(() => {
    if (!app.playing || app.tab !== 'memoria') return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      // the 100 ms cap: on a machine that
      // can't hold 10 fps, sim time slows down rather than lurching years
      // ahead in invisible jumps (a memorial must not skip eras silently)
      app.mday = Math.min(MAX_DAY, app.mday + frameSeconds(now - last) * app.mspeed);
      last = now;
      if (app.mday >= MAX_DAY) {
        app.playing = false;
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  });

  const SPEEDS = [
    { v: 90, label: '½×' },
    { v: 180, label: '1×' },
    { v: 720, label: '4×' },
  ];

  function togglePlay() {
    app.interacted = true;
    // playback stops at the window end, so Play there starts over (it used to
    // stop again on its first frame: a dead button)
    if (!app.playing && app.tab === 'memoria' && app.mday >= MAX_DAY) app.mday = 0;
    app.playing = !app.playing;
  }
  function scrubbed() {
    app.interacted = true;
    app.playing = false;
  }

  // year labels sit under their own histogram bar
  const AXIS_YEARS = [1975, 1990, 2005];
  const axisLeft = (y: number) => `${((y - yearMin + 0.5) / nYears) * 100}%`;

  // keyboard steps for the day slider: ±1 day per keypress over a 25k-day range
  // is unusable — arrows move a month, PageUp/Down a year
  function mdayKeys(ev: KeyboardEvent) {
    const step: Record<string, number> = {
      ArrowLeft: -30,
      ArrowDown: -30,
      ArrowRight: 30,
      ArrowUp: 30,
      PageDown: -365,
      PageUp: 365,
    };
    let next: number | null = null;
    if (ev.key in step) next = app.mday + step[ev.key];
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = MAX_DAY;
    if (next === null) return;
    ev.preventDefault();
    scrubbed();
    app.mday = Math.max(0, Math.min(MAX_DAY, next));
  }

  // step="any" is for the pointer; natively it makes an arrow key move 1% of the
  // range (a quarter of a year). Keys land on whole years instead.
  function defKeys(ev: KeyboardEvent) {
    const p = app.defPos;
    const to: Record<string, number> = {
      ArrowLeft: Math.ceil(p) - 1,
      ArrowDown: Math.ceil(p) - 1,
      ArrowRight: Math.floor(p) + 1,
      ArrowUp: Math.floor(p) + 1,
      PageDown: Math.ceil(p) - 5,
      PageUp: Math.floor(p) + 5,
      Home: defYearMin,
      End: defYearMax,
    };
    if (!(ev.key in to)) return;
    ev.preventDefault();
    scrubbed();
    app.defPos = Math.max(defYearMin, Math.min(defYearMax, to[ev.key]));
  }
</script>

<!-- SVG, not the ▶/❚❚ glyphs: a glyph's position comes from the font's
     baseline and side bearings, so it never sat at the circle's centre (and
     some platforms draw ▶ as an emoji). The triangle is nudged right of the
     box centre so its visual weight (centroid) is centred, not its bbox. -->
{#snippet playIcon(playing: boolean)}
  <svg class="pi" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    {#if playing}
      <rect x="3.5" y="2.5" width="3" height="11" rx="0.6" />
      <rect x="9.5" y="2.5" width="3" height="11" rx="0.6" />
    {:else}
      <path d="M5 2.4 L13.6 8 L5 13.6 Z" stroke-linejoin="round" />
    {/if}
  </svg>
{/snippet}

<div class="timebar">
  {#if app.tab === 'memoria'}
    <div class="readout">
      <button
        class="play mono"
        class:beckon={!app.interacted && !app.playing}
        onclick={togglePlay}
        aria-label={app.playing ? t('pause') : t('play')}
        title={app.playing ? t('pause') : t('play')}
      >
        {@render playIcon(app.playing)}
      </button>
      <span class="year mono">{yearProgress(app.mday).year}</span>
      <!-- how much of the year has passed — wordless, no month name -->
      <span class="yeardial" aria-hidden="true">
        <span class="yearfill" style:width="{yearProgress(app.mday).frac * 100}%"></span>
      </span>
      {#if app.playHint && !app.interacted && !app.playing}
        <span class="hint mono">{t('hint_play')}</span>
      {/if}
      <span class="speeds mono" role="group" aria-label={t('speed')}>
        {#each SPEEDS as s (s.v)}
          <button
            class="spd"
            class:active={app.mspeed === s.v}
            aria-pressed={app.mspeed === s.v}
            onclick={() => (app.mspeed = s.v)}
          >
            {s.label}
          </button>
        {/each}
      </span>
    </div>

    <div class="strip">
      <svg class="hist" viewBox="0 0 {nYears} 44" preserveAspectRatio="none" aria-hidden="true">
        {#each maHist as v, i (i)}
          <rect
            class="ma"
            x={i + 0.12}
            y={44 - Math.sqrt(v / maHistMax) * 44}
            width="0.76"
            height={Math.sqrt(v / maHistMax) * 44}
          />
        {/each}
      </svg>
      <input
        class="slider"
        type="range"
        min="0"
        max={MAX_DAY}
        step="1"
        bind:value={app.mday}
        oninput={scrubbed}
        onkeydown={mdayKeys}
        aria-label={t('date')}
        aria-valuetext={formatMonthYear(app.mday, ui.lang)}
      />
      <div class="axis mono dim" aria-hidden="true">
        <span>{yearMin}</span>
        {#each AXIS_YEARS as y (y)}<span class="at" style:left={axisLeft(y)}>{y}</span>{/each}
        <span>{yearMax}</span>
      </div>
    </div>
  {:else if app.tab === 'deforestation'}
    <div class="readout">
      <button
        class="play mono"
        onclick={togglePlay}
        aria-label={app.playing ? t('pause') : t('play')}
        title={app.playing ? t('pause') : t('play')}
      >
        {@render playIcon(app.playing)}
      </button>
      <span class="year mono">{app.defYear}</span>
      {#if deforestation}
        <span class="count mono dim">
          {formatInt(Math.round(deforestation.national[app.defYear - defYearMin]), ui.lang)}
          {t('def_ha')} · {t('def_hansen_series')}
        </span>
      {/if}
    </div>
    <div class="strip">
      {#if deforestation}
        <svg
          class="hist"
          viewBox="0 0 {deforestation.years.length} 44"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {#each deforestation.national as v, i (i)}
            {@const h = Math.sqrt(v / defNatMax) * 44}
            {@const f = defBarFill(defYearMin + i)}
            <!-- faint full-height silhouette: shows the spike that's coming -->
            <rect class="def track" x={i + 0.12} y={44 - h} width="0.76" height={h} />
            <!-- solid fill, grows from the bottom as the year elapses -->
            {#if f > 0}
              <rect class="def" x={i + 0.12} y={44 - h * f} width="0.76" height={h * f} />
            {/if}
          {/each}
        </svg>
      {/if}
      <input
        class="slider"
        type="range"
        min={defPosMin}
        max={defYearMax}
        step="any"
        bind:value={app.defPos}
        oninput={scrubbed}
        onkeydown={defKeys}
        aria-label={t('year')}
        aria-valuetext={String(app.defYear)}
      />
      <div class="axis mono dim" aria-hidden="true">
        <span>{defYearMin}</span><span>{defYearMax}</span>
      </div>
    </div>
  {:else}
    <div class="readout">
      <button
        class="play mono"
        onclick={() => (app.playing = !app.playing)}
        aria-label={app.playing ? t('pause') : t('play')}
      >
        {@render playIcon(app.playing)}
      </button>
      <span class="year mono">{electionSel ? electionLabel(electionSel) : ''}</span>
      <span class="count mono dim">{t(app.body)}</span>
    </div>
    <div class="strip elections-strip">
      <input
        class="slider"
        type="range"
        min="0"
        max={electionList.length - 1}
        step="1"
        bind:value={app.electionIdx[app.body]}
        oninput={() => (app.playing = false)}
        aria-label={t('year')}
      />
      <div class="ticks" aria-hidden="true">
        {#each electionList as e, i (e.label)}
          <button
            class="tick mono"
            class:active={i === app.electionIdx[app.body]}
            style:left="{(i / Math.max(1, electionList.length - 1)) * 100}%"
            onclick={() => {
              app.electionIdx[app.body] = i;
              app.playing = false;
            }}
            title={electionLabel(e)}
          >
            <span class="dot"></span>
          </button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .timebar {
    padding: 10px 16px 12px;
  }

  .readout {
    display: flex;
    /* narrow boxes: the speed buttons drop to a second row instead of
       overflowing the card (play + year + dial + 3 speeds is ~380px) */
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px 14px;
  }

  .play {
    font-size: 16px;
    color: var(--gold);
    border: 1px solid var(--gold);
    border-radius: 50%;
    width: 44px;
    height: 44px;
    padding: 0;
    flex: none;
    align-self: center;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .pi {
    width: 16px;
    height: 16px;
    display: block;
    fill: currentColor;
    stroke: currentColor;
    stroke-width: 0.8;
  }

  .play:hover {
    color: var(--ink);
    background: var(--gold);
  }

  /* attention affordance until the first interaction (loops until dismissed;
     the reduce-motion pref is ignored site-wide — see app.css) */
  .beckon {
    animation: beckon 2.6s ease-out infinite;
  }

  @keyframes beckon {
    0% {
      box-shadow: 0 0 0 0 rgba(201, 162, 39, 0.35);
    }
    70% {
      box-shadow: 0 0 0 10px rgba(201, 162, 39, 0);
    }
    100% {
      box-shadow: 0 0 0 0 rgba(201, 162, 39, 0);
    }
  }

  .hint {
    font-size: 10px;
    letter-spacing: 0.1em;
    color: var(--gold);
    align-self: center;
    animation: hintpulse 2.4s ease-in-out infinite;
  }

  @keyframes hintpulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 1;
    }
  }

  .year {
    font-size: 26px;
    font-weight: 500;
    color: var(--paper);
    letter-spacing: 0.04em;
    min-width: 4.2ch;
  }

  .count {
    font-size: 11px;
  }

  .strip {
    position: relative;
    margin-top: 6px;
  }

  .hist {
    display: block;
    width: 100%;
    height: 64px;
  }

  .hist rect {
    fill: rgba(232, 64, 58, 0.38);
  }

  .slider {
    -webkit-appearance: none;
    appearance: none;
    display: block;
    width: 100%;
    margin: 0;
    height: 24px;
    background: transparent;
    cursor: pointer;
  }

  .slider::-webkit-slider-runnable-track {
    height: 3px;
    background: var(--hairline);
  }

  .slider::-moz-range-track {
    height: 3px;
    background: var(--hairline);
  }

  .slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 7px;
    height: 22px;
    margin-top: -9.5px;
    border-radius: 2px;
    background: var(--gold);
    border: none;
  }

  .slider::-moz-range-thumb {
    width: 7px;
    height: 22px;
    border-radius: 2px;
    background: var(--gold);
    border: none;
  }

  .axis {
    display: flex;
    justify-content: space-between;
    font-size: 9px;
    margin-top: 2px;
    letter-spacing: 0.1em;
  }

  .axis {
    position: relative;
  }

  .axis .at {
    position: absolute;
    transform: translateX(-50%);
  }

  .elections-strip {
    padding-top: 16px;
  }

  /* ---------- memoria mode ---------- */
  .yeardial {
    align-self: center;
    width: 64px;
    height: 3px;
    border-radius: 2px;
    background: var(--hairline);
    overflow: hidden;
  }

  .yearfill {
    display: block;
    height: 100%;
    background: var(--gold);
  }

  .speeds {
    margin-left: auto;
    display: flex;
    gap: 4px;
    /* the row aligns on text baselines (year + count); the buttons are boxes,
       and baseline-aligned they sat ~4px above the play button's centre */
    align-self: center;
  }

  .spd {
    font-size: 11px;
    letter-spacing: 0.06em;
    color: var(--paper-faint);
    border: 1px solid var(--hairline);
    border-radius: 2px;
    padding: 4px 9px;
  }

  .spd:hover {
    color: var(--paper);
  }

  .spd.active {
    color: var(--gold);
    border-color: var(--gold);
  }

  .hist rect.ma {
    fill: rgba(255, 47, 64, 0.42);
  }

  .hist rect.def {
    fill: rgba(232, 130, 30, 0.62);
  }

  .hist rect.def.track {
    fill: rgba(232, 130, 30, 0.18);
  }

  .ticks {
    position: relative;
    height: 12px;
    margin: 2px 6px 0;
  }

  .tick {
    position: absolute;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    font-size: 8px;
    color: var(--paper-faint);
  }

  .tick .dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--hairline);
  }

  .tick.active {
    color: var(--gold);
  }

  .tick.active .dot {
    background: var(--gold);
  }

  .tick:hover {
    color: var(--paper);
  }

  /* stacked layouts: a shorter card leaves the map more rows */
  @media (max-width: 900px) {
    .timebar {
      padding: 8px 12px 10px;
    }

    .hist {
      height: 40px;
    }

    .play {
      width: 38px;
      height: 38px;
      font-size: 14px;
    }

    .year {
      font-size: 22px;
    }
  }

  /* touch: a taller slider box so the thumb can be grabbed with a finger */
  @media (pointer: coarse) {
    .slider {
      height: 34px;
    }

    .slider::-webkit-slider-thumb {
      width: 12px;
    }

    .slider::-moz-range-thumb {
      width: 12px;
    }

    .spd {
      padding: 8px 11px;
    }
  }
</style>
