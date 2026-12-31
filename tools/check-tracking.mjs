import assert from 'node:assert/strict';
import { days, shift, cutoff } from '../src/google.mjs';
import { compareTracking, fillTracking, trackingNumber, trackingRange, trackingSearchIndex, trackingRowFilter } from '../src/tracking.mjs';
import { attribution, funnel, googleRows, periods, summarize } from '../src/tracking-data.mjs';

const end = shift(cutoff(), 3),
  start = shift(end, -44),
  gap = shift(end, -33);
const store = {
  day: gap,
  marketing_channel: 'google_ads',
  sessions: 20,
  orders__last_click: 2,
  total_sales__last_click: '119.50',
};
const product = {
  ...store,
  product_variant_sku: 'ABCDEF11111X',
  product_title: 'Blue',
  quantity_ordered__last_click: '3',
  net_items_sold__last_click: '2',
  gross_sales__last_click: 125,
  net_sales__last_click: 114,
  discounts__last_click: -11,
  sales_reversals__last_click: 0,
  taxes__last_click: 5.5,
};
const book = {
  starts: { 1: start, 2: start, 4: start },
  base: [
    { spu: '11111', slug: 'first', title: 'Green' },
    { spu: '11111', slug: 'second', title: 'Blue' },
  ],
  manual: Object.fromEntries([5, 6, 7, 8, 9, 12].map((i) => [i, new Map()])),
};
const variants = new Map();
{
  const values = ['10', '—', '$1,200.25', 0, -4, '2', '', null, '2.10%', '10.05%'].map(trackingNumber);
  assert.deepEqual([...values].sort((a,b) => compareTracking(a,b,true)),
    [-4, 0, 0.021, 0.1005, 2, 10, 1200.25, null, null, null]);
  assert.deepEqual([...values].sort((a,b) => compareTracking(a,b,false)),
    [1200.25, 10, 2, 0.1005, 0.021, 0, -4, null, null, null]);
  assert(compareTracking(Date.parse('2026-12-31'), Date.parse('2027-01-01'), true) < 0);
}
{
  const start = '2026-12-01', end = '2027-01-02';
  const mixed = { starts: { 1: start, 2: '2026-12-05', 4: '2026-12-15' } };
  const recent = { start, first: '2026-12-27', last: end };
  assert.deepEqual(trackingRange(mixed, end), recent);
  assert.deepEqual(trackingRange(mixed, end, { all: true }), { start, first: start, last: end });
  assert.deepEqual(trackingRange(mixed, end, { from: start, until: start }), { start, first: start, last: start });
  assert.deepEqual(trackingRange(mixed, end, { from: end, until: start }), recent);
  assert.deepEqual(trackingRange(mixed, end, { from: '2026-12-32', until: end }), recent);
  assert.deepEqual(trackingRange(mixed, '2026-12-02', { last: 7 }), { start, first: start, last: '2026-12-02' });
  const leap = { starts: { 1: '2028-02-01', 2: '2028-02-01', 4: '2028-02-01' } };
  const selected = { from: '2028-02-29', until: '2028-03-01' };
  assert.deepEqual(trackingRange(leap, '2028-03-10', selected),
    { start: '2028-02-01', first: selected.from, last: selected.until });
}
const searchText = trackingSearchIndex(new Map([[start, [
  { A: 'first', E: 'Test-001', D: 'Black' }, { A: '未匹配', E: 'unlinked' },
]]]), [{ handle: 'second', sku: 'Test-002', variant: 'White' }], variants);
assert.deepEqual([...variants.get('first')], [['Test-001', 'Black']]);
assert.deepEqual([...variants.get('second')], [['Test-002', 'White']]);
assert(!variants.has('未匹配'));
assert.match(searchText(book.base[0]), /11111 green first .*black test-001/);
assert.doesNotMatch(searchText(book.base[0]), /test-002|unlinked/);
assert.match(searchText(book.base[1]), /white test-002/);
assert.doesNotMatch(searchText(book.base[1]), /test-001|unlinked/);
assert(trackingRowFilter(' 11111  BLACK ')(searchText(book.base[0])));
assert(!trackingRowFilter('11111 BLACK')(searchText(book.base[1])));
assert(trackingRowFilter('周三 1,234.50')('2026-12-09 周三 $1234.50'));
assert(trackingRowFilter('')(''));
book.manual[5].set(start, [{ B: 'direct', C: 70, D: 3, E: 40 }]);
book.manual[12].set(gap, [
  { A: 'second', D: 'Paid', E: 'session_start', F: 8 },
  { A: 'second', D: 'Organic', E: 'session_start', F: 5 },
]);
const cache = new Map(),
  calls = [];
const api = async (action, { q }) => {
  const [, from, to] = q.match(/SINCE ([\d-]+) UNTIL ([\d-]+)/);
  assert(q.includes('WITH LAST_CLICK_ATTRIBUTION'));
  assert(days(from, to).length <= 28);
  calls.push([action, from, to]);
  return {
    shopifyqlQuery: {
      parseErrors: [],
      tableData: { rows: from <= gap && gap <= to ? [q.includes('SHOW sessions') ? store : product] : [] },
    },
  };
};
const google = {
  search: async (q) => {
    calls.push(q);
    const hourly = q.includes('segments.hour');
    if (!q.includes(start)) return [];
    return [
      {
        segments: { date: hourly ? shift(gap, 1) : gap, hour: 2 },
        campaign: { name: 'Example' },
        landingPageView: { unexpandedFinalUrl: 'https://example.com/products/second?color=blue' },
        metrics: { impressions: '100', clicks: '4', costMicros: '5000000', conversions: '44' },
      },
    ];
  },
  ga: async (_, q) => {
    calls.push(q);
    const event = q.dimensions.some((d) => d.name === 'eventName'),
      rows = [];
    if (event) {
      assert(!q.dimensions.some((d) => d.name === 'sessionDefaultChannelGroup'));
      assert.equal(q.dimensionFilter.filter.fieldName, 'eventName');
    }
    if (q.dateRanges[0].startDate === start)
      for (const [action, n] of event
        ? [
            ['session_start', 10],
            ['view_item', 5],
            ['add_to_cart', 3],
            ['begin_checkout', 2],
            ['purchase', 1],
            ['unrelated', 99],
          ]
        : [['', 20]]) {
        const dims = [gap.replaceAll('-', ''), '/products/second', event ? action : 'Search'];
        rows.push({
          dimensionValues: dims.map((value) => ({ value })),
          metricValues: (event ? [n] : [n, 0, 0, 0, 0, 0]).map((x) => ({ value: String(x) })),
        });
      }
    return {
      rows,
      rowCount: rows.length,
      metadata: { timeZone: 'America/Los_Angeles', currencyCode: 'USD' },
    };
  },
};
const deps = {
  storage: async (read, writes = []) => {
    for (const [k, v] of writes) cache.set(k, v);
    return read.map((k) => cache.get(k));
  },
  google: async () => google,
  shop: { connected: true, trackingApi: async () => api },
  progress: () => {},
};
const preview = await fillTracking(book, end, { ...deps, cacheOnly: true });
const mixedPreview = await fillTracking({ ...book, starts: { 1: start, 2: gap, 4: gap } }, end, { ...deps, cacheOnly: true });
assert(mixedPreview.coverage.every(c => c.total === 45));
assert(mixedPreview.coverage.at(-1).missing.includes(start));
assert.equal(calls.length, 0);
assert(preview.data[5].has(start));
assert(preview.coverage[0].missing.includes(gap));
assert.equal(funnel(preview.data, gap, 'second')[0], null);
const out = await fillTracking(book, end, deps);
assert.deepEqual(out.issues, []);
assert(out.coverage.every((c) => !c.missing.length));
assert.equal(summarize(out.data, [start])[0], 70);
assert.deepEqual(summarize(out.data, [gap]).slice(0, 11), [20, 3, 2, 0.1, 119.5, 100, 4, 0.04, 5, 2, 119.5]);
assert.deepEqual(
  summarize(out.data, [gap], 'second').slice(0, 11),
  [20, 3, 2, 0.1, 125, 100, 4, 0.04, 5, 2, 114],
);
assert.deepEqual(
  summarize(out.data, [gap], ['first', 'second']).slice(0, 11),
  [20, 3, 2, 0.1, 125, 100, 4, 0.04, 5, 2, 114],
);
assert.equal(summarize(out.data, [gap], 'first')[1], 0);
assert.deepEqual(funnel(out.data, gap, 'second').slice(0, 7), [10, 5, 3, 2, 1, 0.5, 0.6]);
assert.deepEqual(funnel(out.data, gap, ['first', 'second']).slice(0, 7), [10, 5, 3, 2, 1, 0.5, 0.6]);
assert.equal(funnel(out.data, end, 'second')[5], null);
assert.deepEqual(
  periods('2027-01-01').map((x) => x.length),
  [7, 1],
);
assert.deepEqual(
  periods('2028-02-29').map((x) => x.length),
  [7, 29],
);
calls.length = 0;
await fillTracking(book, end, deps);
assert.equal(calls.length, 0);
const recent = await fillTracking(book, end, { ...deps, recheckRecent: true });
assert.equal(recent.failed, false);
assert.equal(calls.length, 4);
assert(calls.every((q) => typeof q === 'string'
  ? q.includes(shift(end, -2))
  : q.dateRanges[0].startDate === shift(end, -2)));
const interrupted = await fillTracking(book, end, {
  ...deps, recheckRecent: true, google: async () => { throw Error('offline'); },
});
assert.equal(interrupted.failed, true);
assert.deepEqual(interrupted.data, recent.data);
calls.length = 0;
cache.get('tracking:1:5:' + gap).rows[0].D = 400;
await fillTracking(book, end, deps);
assert.deepEqual(calls, [['sales', gap, gap]]);
cache.set('tracking:1:12:' + gap, cache.get('tracking:2:12:' + gap));
cache.delete('tracking:2:12:' + gap);
const partial = await fillTracking(book, end, {
  ...deps,
  google: async () => {
    throw Error('offline');
  },
});
assert.deepEqual(partial.coverage.at(-1).missing, [gap]);
assert.equal(funnel(partial.data, gap, 'second')[0], null);
assert.equal(book.manual[12].get(gap).length, 2);
const paths = ['/products/second', '/en/products/second'];
const merged = await googleRows(
  {
    ga: async (_, q) => {
      const day = gap.replaceAll('-', '');
      const filtered = q.dimensionFilter.andGroup;
      if (filtered) assert.deepEqual(filtered.expressions[1].filter.inListFilter.values, paths);
      const rows = (filtered ? [[day, 'purchase']] : paths.map((url) => [day, url, 'purchase'])).map(
        (dims) => ({
          dimensionValues: dims.map((value) => ({ value })),
          metricValues: [{ value: '1' }],
        }),
      );
      return {
        rows,
        rowCount: rows.length,
        metadata: { timeZone: 'America/Los_Angeles', currencyCode: 'USD' },
      };
    },
  },
  12,
  gap,
  gap,
);
assert.equal(merged.rows.length, 1);
assert.equal(merged.rows[0].F, 1);
await assert.rejects(attribution(async () => ({ shopifyqlQuery: { parseErrors: ['bad'] } }), 5, start, end));
await assert.rejects(
  googleRows(
    {
      search: async () => {
        throw Error('network');
      },
    },
    8,
    start,
    end,
  ),
);
console.log(
  'PASS tracking: attribution, exact link, Pacific rollover, grouped funnel, manual days, cache, gaps, failures',
);
