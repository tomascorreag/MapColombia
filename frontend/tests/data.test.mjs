// Consistency of the shipped artifacts in data/processed/frontend, and of the
// contracts the frontend relies on without checking (sort order, index ranges,
// GLSL constants). Run: npm run test:data
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(here, '../../data/processed/frontend');
const json = (f) => JSON.parse(readFileSync(resolve(DATA, f), 'utf8'));
const DTYPES = {
  float32: Float32Array,
  int32: Int32Array,
  uint32: Uint32Array,
  uint16: Uint16Array,
  uint8: Uint8Array,
};
function columns(file, layouts) {
  const b = readFileSync(resolve(DATA, file));
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const out = {};
  for (const [k, l] of Object.entries(layouts)) out[k] = new DTYPES[l.dtype](buf, l.offset, l.length);
  return { out, bytes: b.byteLength };
}

const meta = json('violence_meta.json');
const munis = json('munis.json');
const { out: v } = columns('violence.bin', meta.buffers);
const { out: d } = columns('violence_details.bin', meta.details.buffers);
const EPOCH = Date.UTC(1958, 0, 1);
const dayOf = (iso) => (Date.parse(`${iso}T00:00:00Z`) - EPOCH) / 86_400_000;
const yearOfDay = (n) => new Date(EPOCH + n * 86_400_000).getUTCFullYear();

/** first few offenders, so a failure names records instead of a count */
function none(bad, what) {
  assert.equal(bad.length, 0, `${bad.length} × ${what}, e.g. ${JSON.stringify(bad.slice(0, 5))}`);
}
function scan(pred) {
  const bad = [];
  for (let i = 0; i < meta.n; i++) if (pred(i)) bad.push({ i, id: v.id[i], year: v.year[i] });
  return bad;
}

test('modality slices partition the events and are year-sorted (range draw relies on it)', () => {
  let at = 0;
  for (const m of meta.modalities) {
    assert.equal(m.start, at, m.code);
    assert.equal(m.end - m.start, m.n, m.code);
    for (let i = m.start + 1; i < m.end; i++)
      assert.ok(v.year[i] >= v.year[i - 1], `${m.code} unsorted at ${i}`);
    at = m.end;
  }
  assert.equal(at, meta.n);
});

test('yearCounts match the binary', () => {
  for (const m of meta.modalities) {
    const c = new Array(meta.yearMax - meta.yearMin + 1).fill(0);
    for (let i = m.start; i < m.end; i++) c[v.year[i] - meta.yearMin]++;
    assert.deepEqual(c, m.yearCounts, m.code);
  }
});

test('raw rows = shown + excluded, per modality', () => {
  for (const m of meta.modalities) {
    const ex = Object.values(m.excluded).reduce((a, b) => a + b, 0);
    assert.equal(m.n + ex, m.rows_raw, m.code);
  }
});

test('every event carries a CNMH record id, unique within its modality', () => {
  none(scan((i) => v.id[i] === 0), 'missing id');
  for (const m of meta.modalities)
    assert.equal(new Set(v.id.subarray(m.start, m.end)).size, m.n, m.code);
});

test('exact dates agree with the year column and stop at the data cut', () => {
  const cut = dayOf(meta.source.corte);
  none(scan((i) => v.day[i] >= 0 && yearOfDay(v.day[i]) !== v.year[i]), 'day/year mismatch');
  none(scan((i) => v.day[i] > cut), 'date past the cut');
  none(scan((i) => v.day[i] < -1), 'day below -1');
});

test('index columns stay inside their tables', () => {
  none(scan((i) => v.muni[i] !== 0xffff && v.muni[i] >= munis.codes.length), 'muni index');
  none(scan((i) => v.cat[i] >= meta.respCategories.length), 'cat index');
  none(scan((i) => v.grp[i] >= meta.respGroups.length), 'grp index');
  none(scan((i) => v.ga2[i] !== 255 && v.ga2[i] >= meta.respCategories.length), 'ga2 index');
  none(scan((i) => v.grp2[i] !== 255 && v.grp2[i] >= meta.respGroups.length), 'grp2 index');
  none(scan((i) => v.initiative[i] >= meta.initiatives.length), 'initiative index');
});

test('coordinates are finite and inside Colombia (islands and waters included)', () => {
  none(
    scan((i) => {
      const lon = v.pos[2 * i];
      const lat = v.pos[2 * i + 1];
      return !(lon > -82.5 && lon < -66 && lat > -4.6 && lat < 16);
    }),
    'coordinate outside'
  );
});

test('victim portrait never exceeds the individually recorded victims', () => {
  none(scan((i) => d.nMale[i] + d.nFemale[i] > d.vn[i]), 'sex > vn');
  none(scan((i) => d.nChild[i] + d.nAdolescent[i] + d.nAdult[i] + d.nElder[i] > d.vn[i]), 'age > vn');
  none(scan((i) => d.nFatal[i] + d.nNonFatal[i] > d.vn[i]), 'outcome > vn');
  none(scan((i) => d.occTop[i] !== 0xffff && d.occTop[i] >= meta.details.occupations.length), 'occupation');
});

test('each curated narrative matches exactly the record it cites', () => {
  for (const [key, a] of Object.entries(json('annotations.json'))) {
    assert.equal(String(a.idCaso), key);
    const m = meta.modalities.find((x) => x.code === a.match.modality);
    const hits = [];
    for (let i = m.start; i < m.end; i++) if (v.id[i] === a.idCaso) hits.push(i);
    assert.equal(hits.length, 1, `${key}: ${hits.length} rows`);
    const i = hits[0];
    assert.equal(v.day[i], dayOf(a.match.date), `${key} date`);
    assert.equal(v.victims[i], a.match.codedVictims, `${key} victims`);
    assert.equal(munis.codes[v.muni[i]], a.match.municipioDane, `${key} municipio`);
    const urls = a.sources.map((s) => s.url);
    assert.ok(urls.length > 0, `${key} has no source`);
    assert.equal(new Set(urls).size, urls.length, `${key} repeats a source url (keyed each)`);
    for (const f of ['title', 'narrative'])
      for (const l of ['es', 'en']) assert.ok(a[f][l], `${key} ${f}.${l}`);
  }
});

// ---- deforestation -----------------------------------------------------------
const def = json('deforestation.json');
const sum = (rows) => def.years.map((_, y) => rows.reduce((s, r) => s + r[y], 0));
const rel = (a, b) => Math.abs(a - b) / Math.max(1, b);

test('deforestation: one row per municipio, one figure per year, none negative', () => {
  assert.equal(def.m.length, def.loss.length);
  assert.equal(new Set(def.m).size, def.m.length);
  for (const [k, row] of def.loss.entries()) {
    assert.ok(def.m[k] < munis.codes.length);
    assert.equal(row.length, def.years.length);
    for (const x of row) assert.ok(Number.isFinite(x) && x >= 0);
  }
  def.years.forEach((y, i) => assert.equal(y, 2001 + i));
});

test('deforestation: municipios add up to the national series', () => {
  sum(def.loss).forEach((s, y) => {
    assert.ok(rel(s, def.national[y]) < 0.005, `${def.years[y]}: ${s} vs ${def.national[y]}`);
  });
});

test('deforestation: no breakdown exceeds the national loss', () => {
  for (const k of ['loss_by_driver', 'loss_by_agkind', 'loss_by_legality'])
    sum(Object.values(def[k])).forEach((s, y) => {
      assert.ok(s <= def.national[y] * 1.001, `${k} ${def.years[y]}: ${s} > ${def.national[y]}`);
    });
  // legality classifies every pixel (3 = no special restriction): it must be complete
  sum(Object.values(def.loss_by_legality)).forEach((s, y) => {
    assert.ok(rel(s, def.national[y]) < 0.005, `legality ${def.years[y]}: ${s} vs ${def.national[y]}`);
  });
});

test('deforestation: hard-coded years track the data', () => {
  const src = (f) => readFileSync(resolve(here, '../src/lib', f), 'utf8');
  const constant = (s, name) => Number(new RegExp(`${name} = (\\d+)`).exec(s)[1]);
  assert.equal(constant(src('LossRasterLayer.ts'), 'LAST_LOSS_CODE'), def.years.length);
  assert.equal(constant(src('state.svelte.ts'), 'DEF_FIRST_YEAR'), def.years[0]);
});
