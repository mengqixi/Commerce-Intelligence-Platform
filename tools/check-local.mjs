import assert from 'node:assert/strict';
import { readInsight, syncInsights, reports, priceRows } from '../src/insights.mjs';
import { days, ranges, pacific, collect, tables, digest } from '../src/google.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';
import { liveDefaults, prepare } from '../src/live.mjs';
import { run } from '../src/fields.mjs';
import { productImageButton, thumbnail, thumbnailURL } from '../src/product-images.mjs';
import { dateRange } from '../src/preferences.mjs';
import { adsRange, endDate } from '../src/pacific.mjs';

{
  const b = { day: '2026-12-17', ids: ['US:1'], rows: [['1', '托特包', 'USD 19', 'USD 18']] };
  const s = { day: b.day, ids: ['US:1'], rows: [['1', '托特包', 'USD 19', 'USD 17', '高']] };
  assert.deepEqual(priceRows(b, s), [['1', '托特包', 'USD 19', 'USD 18', 'USD 17', '高']]);
  assert.deepEqual(priceRows(undefined, s), [['1', '托特包', 'USD 19', null, 'USD 17', '高']]);
  assert.deepEqual(priceRows(b, undefined), [[...b.rows[0], null, null]]);
  for (const different of [
    { day: '2026-12-18' }, { ids: ['CA:1'] }, { ids: undefined },
    { rows: [['1', '托特包', 'USD 21', 'USD 17', '高']] },
  ]) assert.equal(priceRows(b, { ...s, ...different }).length, 2);
  const duplicate = (r) => ({ ...r, ids: [...r.ids, ...r.ids], rows: [...r.rows, ...r.rows] });
  assert.equal(priceRows(duplicate(b), s).length, 3);
  assert.equal(priceRows(b, duplicate(s)).length, 3);
}

// A stale snapshot remains visible while two consumers share a single fetch.
{
  const pending = new Map(), values = new Map();
  const storage = async (read, writes = []) => {
    for (const [key, value] of writes) values.set(key, value);
    return read.map((key) => values.get(key));
  };
  const account = await digest('accounts/1');
  let calls = 0, cached = 0;
  const read = (extra = {}) => readInsight('best', '2026-12-01', '2026-12-28', {}, account, null, storage, false, {
    pending,
    merchant: () => ({
      account: 'accounts/1', base: '',
      get: async () => { calls++; return { results: [{ bestSellersProductClusterView: { title: 'new' } }] }; },
    }),
    ...extra,
  });
  await read();
  const key = [...values.keys()][0];
  values.set(key, { day: '2025-01-01', rows: [['old']] });
  const onCached = ({ rows }) => { assert.equal(rows[0][0], 'old'); cached++; };
  const [a, b] = await Promise.all([read({ onCached }), read({ onCached })]);
  assert.equal(cached, 2);
  assert.equal(a.rows[0][1], 'new');
  assert.deepEqual(a, b);
  assert.equal(pending.size, 0);
  await read();
  assert.equal(calls, 2);
  await read({ fields: Object.keys(reports.best.fields) });
  assert.equal(values.size, 2);
  const visited = [];
  const fake = {
    dates: ['2026-12-01', '2026-12-28'], from: 0, to: 1, gmc: { account },
    insight: async (id, from, to, refresh, options) => {
      visited.push(id);
      assert.equal(options.fields, undefined);
      if (id === 'brands') throw Error('no permission');
    },
  };
  assert.deepEqual(await syncInsights(fake, null, false, false), ['brands']);
  assert.deepEqual(visited.sort(), Object.keys(reports).sort());
  assert.equal(visited.length, 11);
  visited.length = 0;
  delete fake.gmc;
  await syncInsights(fake, null, false, false);
  assert.equal(visited.length, 4);
}

for (const page of ['camp', 'adGroup']) {
  const state = { page, chartsOpen: false };
  liveDefaults(state);
  assert.equal(state.chartsOpen, true);
}
const site = ['未标注', '红色', '蓝色', '绿色'].map((color, i) => ({
  sku: i < 3 ? 'a' : 'b',
  color,
  sales: i + 1,
}));
const catalog = ['a', 'b', 'c'].map((sku) => ({ sku, spu: '款式' }));
const ads = catalog.map(({ sku }) => ({ sku }));
global.window = {};
prepare({ site, ads, catalog, reports: { hour: [] } });
delete global.window;
assert.deepEqual(
  site.map((r) => r.color),
  ['未标注', '红色', '蓝色', '绿色'],
);
assert.deepEqual(
  ads.map((r) => r.color),
  ['未标注', '绿色', '未标注'],
);
assert.equal(catalog[0].color, '多种规格');
await assert.rejects(
  run(
    {
      gaURL: 'test',
      ga: async (url) => {
        assert.equal(url, 'test:checkCompatibility');
        return {
          metricCompatibilities: [
            { compatibility: 'INCOMPATIBLE', metricMetadata: { apiName: 'activeUsers' } },
          ],
        };
      },
    },
    'GA4',
    '',
    '2026-12-01',
    '2026-12-01',
    ['itemName'],
    ['activeUsers'],
  ),
  /字段不兼容/,
);

global.window = { __local: { insight: async () => ({ rows: [['cached']], problem: 'network' }) } };
try {
  await assert.rejects(
    run({}, 'GMC', 'best', '2026-12-01', '2026-12-28', ['title'], []),
    /GMC 查询失败/,
  );
} finally {
  delete global.window;
}

const dates = days('2026-10-26', '2027-01-12');
assert.deepEqual(dateRange(dates, { last: -2 }), { from: 51, to: 78 });
assert.deepEqual(dateRange(dates, { all: true }), { from: 0, to: 78 });
assert.deepEqual(dateRange(dates, { from: dates[3], to: dates[6] }), { from: 3, to: 6 });
assert.equal(dates.length, 79);
assert.deepEqual(ranges(dates[0], dates.at(-1), new Set(dates)), []);
const missing = [dates[0], dates[18], dates[19], dates.at(-1)];
assert.deepEqual(ranges(dates[0], dates.at(-1), new Set(dates.filter((d) => !missing.includes(d)))), [
  [dates[0], dates[0]],
  [dates[18], dates[19]],
  [dates.at(-1), dates.at(-1)],
]);
assert.deepEqual(
  ranges(dates[0], dates.at(-1), new Set()).flatMap(([a, b]) => days(a, b)),
  dates,
);
assert.equal(pacific('2026-11-01', 1), '2026-10-31 22:00');
assert.equal(pacific('2026-11-01', 3), '2026-11-01 01:00');
assert.equal(pacific('2027-03-14', 3), '2027-03-13 23:00');
assert.equal(pacific('2027-01-01', 2), '2026-12-31 23:00');
assert.equal(adsRange('2027-01-01', '2027-01-01'), '美西 2026-12-31 21:00 至 2027-01-01 20:59:59');
for (const day of ['2026-11-01', '2027-03-14', '2026-06-01']) {
  assert.equal(endDate(day, true), day + ' 20:59:59');
  assert.equal(endDate(day), day + ' 23:59:59');
}
for (const resource of ['campaign', 'ad_group']) {
  const api = { search: async (q) => {
    assert.match(q, /segments.hour/);
    assert.match(q, /BETWEEN '2026-12-31' AND '2027-01-01'/);
    return [['2026-12-31', 2], ['2026-12-31', 3], ['2027-01-01', 2], ['2027-01-01', 3]]
      .map(([date, hour]) => ({ segments: { date, hour }, metrics: { clicks: 2, costMicros: '250000' } }));
  } };
  const result = await run(api, 'Google Ads', resource, '2026-12-31', '2026-12-31',
    ['segments.date'], ['metrics.clicks', 'metrics.cost_micros']);
  assert.deepEqual(result.rows, [['2026-12-31', 4, 0.5]]);
}
const recent = ranges(dates[0], dates.at(-1), new Set(missing), true);
assert.deepEqual(
  recent.flatMap(([a, b]) => days(a, b)).sort(),
  dates.filter((d) => !missing.includes(d)),
);
assert.deepEqual(ranges('2026-12-01', '2027-01-13', new Set(), true)[0], ['2026-12-17', '2027-01-13']);
const fixture = {
  ga: async () => ({ metadata: { currencyCode: 'USD', timeZone: 'America/Los_Angeles' }, rows: [] }),
  search: async () => [],
  gsc: async () => ({ rows: [] }),
};
const [empty] = await collect(fixture, dates[0], dates[0], () => {});
assert.deepEqual(Object.keys(empty.rows), tables);
assert.equal(thumbnailURL('https://cdn.shopify.com/a.jpg?v=1'), 'https://cdn.shopify.com/a.jpg?v=1&width=96');
assert.equal(thumbnailURL('https://cdn.shopify.com.invalid/a.jpg'), '');
assert.equal(thumbnailURL('http://cdn.shopify.com/a.jpg'), '');
{
  const item = { sku: '未标注', variantId: '101' };
  globalThis.window = { __local: {
    shop: { inv: { rows: [item], images: { 101: 'https://cdn.shopify.com/a.jpg' } } },
    gmc: { images: { abc: 'https://cdn.shopify.com/b.jpg' } },
    productImages: { 未标注: 'wrong-image' },
  } };
  assert.match(productImageButton(item, String), /a\.jpg\?width=96/);
  assert.doesNotMatch(productImageButton(item, String), /has-image/);
  assert.match(productImageButton({ sku: 'abc' }, String), /b\.jpg\?width=96/);
  assert.equal(thumbnail('未标注', String), '');
  window.__local.productImages['101'] = 'local-photo';
  assert.match(productImageButton(item, String), /has-image.*local-photo/);
  assert.doesNotMatch(productImageButton(item, String), /cdn\.shopify/);
  delete globalThis.window;
}
const sample = {
  ...fixture,
  search: async (query) => {
    if (query.includes('FROM ad_group_ad ')) {
      assert.doesNotMatch(query, /segments.hour/);
      assert.match(query, /BETWEEN '2026-12-01' AND '2026-12-01'/);
      return ['10', '11'].map((id) => ({
        campaign: { id: '1', name: 'A' }, adGroup: { id: '2', name: 'B' },
        adGroupAd: { ad: { id, type: 'SHOPPING_PRODUCT_AD' } },
        segments: { date: '2026-12-01', device: 'DESKTOP' }, metrics: { costMicros: '500000' },
      }));
    }
    if (!query.includes('FROM ad_group ')) return [];
    assert.match(query, /BETWEEN '2026-12-01' AND '2026-12-02'/);
    return [['2026-12-01', 2], ['2026-12-01', 3], ['2026-12-02', 2], ['2026-12-02', 3]]
      .map(([date, hour]) => ({
        campaign: { id: '1', name: 'A' }, adGroup: { id: '2', name: 'B' },
        segments: { date, hour, device: 'DESKTOP' }, metrics: { costMicros: '1000000' },
      }));
  },
};
const [pt] = await collect(sample, '2026-12-01', '2026-12-01', () => {});
assert.deepEqual(pt.rows.adGroup.map(r => r.hour), ['00:00', '23:00']);
assert.deepEqual(pt.rows.ad.map(r => r.ad), ['SHOPPING_PRODUCT_AD · 10', 'SHOPPING_PRODUCT_AD · 11']);
const legacy = structuredClone(pt);
delete legacy.rows.ad;
const requests = [];
const [upgraded] = await collect(sample, pt.date, pt.date, k => requests.push(k), new Map([[pt.date, legacy]]), ['ad']);
assert.deepEqual(requests, ['ad']);
assert.equal(upgraded.hash, pt.hash);
assert.equal(upgraded.rows.ad[0].cost, 0.5);
const old = structuredClone(pt);
old.rows.adGroup = [];
const replaced = [];
const [fixed] = await collect(sample, pt.date, pt.date, k => replaced.push(k), new Map([[pt.date, old]]));
assert.deepEqual(replaced, ['adGroup']);
assert.equal(fixed.hash, pt.hash);
assert.equal(old.rows.adGroup.length, 0);
await assert.rejects(
  collect(
    {
      ...fixture,
      search: async () => {
        throw Error('network');
      },
    },
    dates[0],
    dates[0],
    () => {},
  ),
  /network/,
);
const file = 'build/client/梦柒兮工作台.html';
const page = readFileSync(file, 'utf8');
assert(
  !/shpss_|BEGIN PRIVATE KEY-----|@[^\s]*\.iam\.gserviceaccount\.com|const packed = Uint8Array/.test(page),
);
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => {
      if (r.url().startsWith('http')) errors.push('unexpected network request');
    });
    await p.goto(pathToFileURL(file).href);
    await p.getByRole('button', { name: /导入 Google 服务账号 JSON/ }).waitFor();
    assert(
      await p
        .locator('#welcome .brandIcon')
        .evaluate((el) => getComputedStyle(el).backgroundImage.includes('data:image/png;base64,')),
    );
    await p.locator('#keyInput').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"token_uri":"https://example.invalid/"}'),
    });
    await p.locator('.problem').waitFor();
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'PASS local startup, invalid file rejection, no network');
  } finally {
    await browser.close();
  }
}
