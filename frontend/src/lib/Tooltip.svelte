<script lang="ts">
  import { app } from './state.svelte';

  // The UI panels occlude the map canvas without the pointer ever leaving it,
  // so deck.gl never reports !picked — clear any stale tooltip when the
  // pointer moves onto chrome.
  $effect(() => {
    const clear = (ev: PointerEvent) => {
      if (app.hover && (ev.target as Element | null)?.closest('.ficha:not(.tooltip)')) {
        app.hover = null;
      }
    };
    document.addEventListener('pointerover', clear);
    return () => document.removeEventListener('pointerover', clear);
  });

  // Keep the card inside the viewport. Its height is measured: it runs from 2 short
  // rows to 7 wrapping ones, and the fixed 180px this assumed put a busy point's
  // card up to 200px below the fold.
  let h = $state(0);
  const pos = $derived.by(() => {
    if (!app.hover) return null;
    const { x, y } = app.hover;
    const w = 280;
    const flipX = x + w + 24 > window.innerWidth;
    // below the cursor, else above it, else wherever it fits (beside the cursor)
    const below = y + 12;
    const room = window.innerHeight - h - 8;
    const top = below <= room ? below : y - h - 12 >= 8 ? y - h - 12 : room;
    // clamped: on a narrow viewport the flipped position can go negative
    return { left: Math.max(8, flipX ? x - w - 14 : x + 14), top: Math.max(8, top) };
  });
</script>

{#if app.hover && pos}
  <div
    class="tooltip ficha"
    style:left="{pos.left}px"
    style:top="{pos.top}px"
    bind:offsetHeight={h}
    style:--accent-c={app.hover.accent}
  >
    <div class="title">{app.hover.title}</div>
    <dl>
      <!-- index key: rows are rebuilt wholesale per hover and labels can repeat
           (several massacres sharing a date in the multi-massacre card) -->
      {#each app.hover.rows as row, i (i)}
        <dt class="mono">{row.label}</dt>
        <dd>{row.value}</dd>
      {/each}
    </dl>
  </div>
{/if}

<style>
  .tooltip {
    position: fixed;
    z-index: 30;
    width: 280px;
    padding: 10px 12px 11px;
    pointer-events: none;
    border-left: 3px solid var(--accent-c);
  }

  .title {
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 600;
    margin-bottom: 6px;
  }

  dl {
    margin: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 10px;
  }

  dt {
    font-size: 9px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--paper-faint);
    align-self: baseline;
    padding-top: 2px;
  }

  dd {
    margin: 0;
    font-size: 11.5px;
    color: var(--paper);
  }
</style>
