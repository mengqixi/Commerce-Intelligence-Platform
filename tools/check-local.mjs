import assert from 'node:assert/strict';
import { readInsight, syncInsights, reports, priceRows } from '../src/insights.mjs';
import { days, ranges, pacific, collect, tables, digest, missingAdTables } from '../src/google.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';
import { liveDefaults, prepare } from '../src/live.mjs';
import { run, fieldName } from '../src/fields.mjs';
import { productImageButton, thumbnail, thumbnailURL } from '../src/product-images.mjs';
import { dateRange } from '../src/preferences.mjs';
import { adsRange, endDate } from '../src/pacific.mjs';
import { adChartData, adOptions, breakdownRows, hourMetrics, hourlyData } from '../src/ad-breakdowns.mjs';
import { productValue } from '../src/product-fields.mjs';
import { productCodes } from '../src/product-codes.mjs';
import { googleGaps, freshness } from '../src/raw-view.mjs';
import { trendOptions, trendPeriod, periodsOverlap } from '../src/trend.mjs';

{
  const missing = days('2026-10-26', '2026-12-24');
  const repairs = new Map(missing.slice(0, -1).map(d => [d, 'adGroup']));
  const local = { missing, repairs, googleConnected: true, googleBusy: true,
    dates: missing.slice(0, -1), cutoff: () => missing.at(-1) };
  assert.equal(googleGaps(local).note, '2026-12-24 日报待补 · 广告明细待补 59 天');
  const previous = globalThis.document;
  try {
    globalThis.document = { createElement: () => ({}) };
    const el = { replaceChildren() {}, append(part) { this.part = part; } };
    const draw = () => freshness(el, {}, local, { page: 'home', dimensions: [], filters: {} }, false, '2026-12-23');
    draw();
    assert.equal(el.part.textContent, 'Google 日报至美西 2026-12-23 23:59:59');
    assert(!el.part.className);
    local.googleBusy = false;
    draw();
    assert.match(el.part.textContent, /2026-12-24 日报待补 · 广告明细待补 59 天/);
    local.dates = missing;
    local.missing = [];
    draw();
    assert(!el.part.className);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}
{
  const sku = 'E06F1226384BK', spu = '26384';
  const base = [{ slug: 'test-bag', spu }, { slug: 'another-link', spu }];
  const item = { productId: '100', variantId: '101', handle: 'test-bag', sku };
  const lookup = productCodes([item], base, [{ H: '201', E: 'old', B: spu }]);
  for (const key of ['shopify_ZZ_100_101', 'shopify_US_100_101', sku, '101'])
    assert.deepEqual(lookup(key), { sku, spu });
  assert.deepEqual(lookup('100'), { sku: '', spu });
  assert.deepEqual(lookup('shopify_ZZ_200_201'), { sku: 'old', spu });
  assert.deepEqual(lookup('shopify_ZZ_200_101'), {});
  assert.deepEqual(lookup('unknown'), { sku: '', spu: '' });
  assert.deepEqual(productCodes([item])('101'), { sku, spu: '' });
  assert.equal(productCodes([{ ...item, handle: undefined }], base)('101').spu, spu);
  assert.equal(productCodes([item], [...base, { slug: item.handle, spu: '43210' }])('101').spu, '');
  assert.deepEqual(productCodes([item, { ...item, sku: 'different' }], base)('101'), {});
  assert.deepEqual(productCodes([item, { ...item, variantId: '102', sku: '101' }], base)('101'), {});
}
{
  const current = { name: '本期', metric: 'sales', values: [10, 20], labels: ['2027-01-01', '2027-01-02'] };
  const previous = { name: '上期', metric: 'sales', previous: true, values: [5, 10], labels: ['2026-12-30', '2026-12-31'] };
  const options = { format: String, relative: true };
  const both = trendOptions([current, previous], options);
  assert.deepEqual(both.xAxis.data, current.labels);
  assert.deepEqual(both.series[1].data, [0.25, 0.5]);
  assert.match(both.tooltip.formatter([0, 1].map(seriesIndex => ({ seriesIndex, dataIndex: 0, marker: '' }))),
    /本期 · 2027-01-01.*>10<.*上期 · 2026-12-30.*>5</);
  const prior = trendOptions([previous], options);
  assert.deepEqual(prior.xAxis.data, previous.labels);
  assert.deepEqual(prior.series[0].data, [0.5, 1]);
  assert.equal(trendPeriod('previous', false), 'current');
  assert.equal(trendPeriod('previous', true), 'previous');
  assert.equal(trendPeriod('invalid', true), 'both');
  assert(periodsOverlap([current, { ...previous, values: [10, 20] }]));
  assert(!periodsOverlap([current, { ...previous, values: [20, 10] }]));
  assert(!periodsOverlap([current, { ...previous, values: [10, null] }]));
  assert(!periodsOverlap([{ values: [null] }, { values: [null] }]));
  assert(!periodsOverlap([current]));
  const paired = trendOptions([current, previous].map(line => ({ ...line, caption: '销售额' })), options);
  assert.match(paired.tooltip.formatter([{ dataIndex: 0 }]), /2027-01-01.*2026-12-30.*销售额.*<b>10<\/b><b>5<\/b>/);
}

{
  const sample = { date: '2026-12-10', camp: 'A', cost: 20, clicks: 2, imps: 30, value: 40 };
  const reports = {hour: [{ ...sample, hour: '18:00' }, { ...sample, hour: '18:00', imps: 70, value: 20 }],
    region: [{ ...sample, region: 'Texas' }], placement: [{ ...sample, placement: 'test' }],
    adGroup: ['Bag · 1', 'Bag · 2', '未提供广告组'].map((adGroup, i) => ({ ...sample, hour: '18:00', cost: i + 1, adGroup })) };
  reports.groupRegion = [{ ...reports.adGroup[1], region: 'Nevada' }];
  assert.deepEqual(hourMetrics({}), ['imps','clicks']);
  assert.deepEqual(hourMetrics({adMetric:'cost'}), ['cost']);
  assert.deepEqual(hourMetrics({hourMetrics:['cost','bogus','cost','imps']}), ['imps','cost']);
  const chart = hourlyData([...reports.hour, {hour:'00:00', imps:0, clicks:0}]);
  assert.equal(chart.length,24);
  assert.equal(chart[18].label,'18:00');
  assert.equal(chart[18].values.cost,40);
  assert.equal(chart[0].values.clicks,0);
  assert.equal(chart[0].values.ctr,null);
  assert.equal(chart[1].values.clicks,undefined);
  assert.equal(chart[18].values.roas,1.5);
  assert.equal(chart[18].values.ctr,0.04);
  const ranked = adChartData(Array.from({length: 8}, (_, i) => ({region: String(i), imps: i})), 'region', 'imps');
  assert.equal(ranked.ranked, true);
  assert.deepEqual(ranked.points.map(p => p.value), [7, 6, 5, 4, 3]);
  assert.deepEqual(adOptions([reports.adGroup], 'A').availGroups, ['Bag · 1', 'Bag · 2']);
  assert(adOptions([reports.adGroup], 'B', 'Missing').availGroups.includes('Missing'));
  assert.equal(breakdownRows(reports,'hour','Bag · 2'),reports.adGroup);
  assert.equal(breakdownRows(reports,'region','Bag · 2'),reports.groupRegion);
  assert.equal(breakdownRows(reports,'region',''),reports.region);
  assert.deepEqual(breakdownRows(reports,'placement','Bag · 2'),[]);
  assert.equal(fieldName('segments.product_category_level4'),'商品四级类目');
  assert.equal(fieldName('segments.product_type_l4'),'商品四级类型');
  assert.equal(fieldName('segments.product_custom_attribute0'),'商品自定义标签 0');
  assert.equal(fieldName('metrics.average_cart_size'),'每单平均件数');
  assert.equal(fieldName('customEvent:bag_style', {names:{'customEvent:bag_style':'女包款式'}}),'女包款式');
  assert.notEqual(fieldName('metrics.unknown_a'),fieldName('metrics.unknown_b'));
  assert.equal(fieldName('customEvent:constructor'), '事件·constructor');
}

{
  const product = 'shopping_performance_view';
  const api = { search: async q => {
    if (q.includes('FROM product_category_constant')) return [{ productCategoryConstant: {
      resourceName: 'productCategoryConstants/LEVEL1~1',
      localizations: [{languageCode:'en', value:'Bags'}, {languageCode:'zh', regionCode:'CN', value:'箱包'}],
    } }];
    if (q.includes('FROM language_constant')) throw Error('unavailable');
    assert(q.includes('FROM shopping_performance_view'));
    return [{ segments: { productCategoryLevel1: 'productCategoryConstants/LEVEL1~1',
      productLanguage: 'languageConstants/1000', productCondition: 'NEW', productTypeL1: 'Tote' },
      metrics: {costMicros: '1250000', clicks: '0'} }];
  } };
  const dims = ['product_category_level1','product_language','product_condition','product_type_l1','product_type_l2'].map(k => 'segments.'+k);
  const {rows, names} = await run(api, 'Google Ads', product, '2026-12-10', '2026-12-10', dims, ['metrics.cost_micros','metrics.clicks']);
  assert.deepEqual(rows[0].map((v,i) => productValue(dims[i] || '',v,names)), ['箱包','languageConstants/1000','全新','Tote','—',1.25,0]);
  for (const metric of ['metrics.cost_of_goods_sold_micros', 'metrics.all_cost_of_goods_sold_micros'])
    await assert.rejects(run({}, 'Google Ads', product, '2026-12-10','2026-12-10',['segments.product_store_id'],[metric]), /门店 ID/);
}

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
  assert.deepEqual(visited.sort(), ['arrivals', 'benchmark', 'best', 'brands', 'channels', 'diagnosis', 'exposure', 'rivals', 'suggested']);
  const retried = [];
  const original = fake.insight;
  fake.insight = async (id, from, to, refresh) => { if (refresh) retried.push(id); };
  assert.deepEqual(await syncInsights(fake, null, false, false), []);
  assert.deepEqual(retried, ['brands']);
  await syncInsights(fake, null, false, false);
  assert.deepEqual(retried, ['brands']);
  fake.insight = original;
  visited.length = 0;
  delete fake.gmc;
  await syncInsights(fake, null, false, false);
  assert.deepEqual(visited, ['channels', 'arrivals']);
}

// A pair of dimensions must come from the same GA4 row, never from two cached totals.
for (const [page, dims, first, second] of [
  ['channels', ['sessionDefaultChannelGroup', 'sessionSourceMedium'], 'Organic Search', ['bing / organic', 'google / organic']],
  ['arrivals', ['landingPage', 'deviceCategory'], '/bags', ['mobile', 'desktop']],
]) {
  const metrics = ['activeUsers', 'newUsers', 'sessions', 'engagedSessions', 'engagementRate',
    'bounceRate', 'screenPageViews', 'ecommercePurchases', 'purchaseRevenue'];
  assert.deepEqual(Object.keys(reports[page].fields), [...dims, ...metrics]);
  const old = `insight:2:${page}:2026-12-01:2026-12-28:${[dims[0], ...metrics].join(',')}`;
  const data = new Map([[old, { rows: [['single dimension']] }]]);
  const storage = async (keys, writes = []) => {
    for (const [k, v] of writes) data.set(k, v);
    return keys.map((k) => data.get(k));
  };
  let calls = 0;
  const login = () => ({
    gaURL: 'test',
    ga: async (url, args) => {
      calls++;
      assert.equal(url, 'test:runReport');
      assert.deepEqual(args.dimensions.map((v) => v.name), dims);
      assert.deepEqual(args.metrics.map((v) => v.name), metrics);
      if (calls === 2) throw Error('network');
      return {
        metadata: { currencyCode: 'USD', timeZone: 'America/Los_Angeles' },
        rows: second.map((name, i) => ({
          dimensionValues: [{ value: first }, { value: name }],
          metricValues: metrics.map((_, j) => ({ value: String(i * 10 + j) })),
        })),
      };
    },
  });
  const read = (refresh) => readInsight(page, '2026-12-01', '2026-12-28', {}, '', login, storage, refresh);
  const report = await read(false);
  assert.deepEqual(report.rows.map((r) => [r[0], r[1], r[2], r.at(-1)]),
    [[first, second[1], 10, 18], [first, second[0], 0, 8]]);
  assert.deepEqual(await read(false), report);
  assert.equal(calls, 1);
  assert.deepEqual(await read(true), { ...report, problem: 'network' });
  assert.equal(calls, 2);
  assert.equal(data.size, 2);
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
  assert.match(thumbnail('shopify_ZZ_100_101', String), /a\.jpg\?width=96/);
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
    if (/FROM (geographic_view|search_term_view|age_range_view|gender_view) /.test(query)) {
      const grouped = query.includes('ad_group.id, ad_group.name');
      if (query.includes('FROM geographic_view')) assert.match(query, /LOCATION_OF_PRESENCE/);
      else assert(grouped);
      return [{
        campaign: { id: '1', name: 'A' }, ...(grouped ? { adGroup: { id: '2', name: 'B' } } : {}),
        segments: { date: '2026-12-01', geoTargetRegion: 'Texas' }, metrics: { costMicros: '2000000' },
        searchTermView: { searchTerm: 'Tote' },
        adGroupCriterion: { gender: { type: 'FEMALE' }, ageRange: { type: 'AGE_RANGE_25_34' } },
      }];
    }
    if (query.includes('FROM performance_max_placement_view')) assert.doesNotMatch(query, /ad_group\./);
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
{
  const old = structuredClone(pt), meta = { groupsPT: true };
  assert.equal(old.rows.region[0].adGroup, undefined);
  assert.equal(old.rows.groupRegion[0].region, 'Texas');
  const keys = ['groupRegion', 'term', 'age', 'gender'];
  for (const key of keys) {
    assert.equal(old.rows[key][0].adGroup, 'B · 2');
    delete old.rows[key][0].adGroup;
  }
  delete old.rows.groupRegion;
  const repair = missingAdTables(old.rows, meta);
  assert.deepEqual(repair, keys);
  const requested = [];
  const [fixed] = await collect(sample, pt.date, pt.date, k => requested.push(k), new Map([[pt.date, old]]), repair);
  assert.deepEqual(requested.sort(), keys.sort());
  assert.deepEqual(missingAdTables(fixed.rows, meta), []);
  assert.equal(fixed.hash, pt.hash);
  old.rows.ads.push({ sku: 'TEST' });
  assert(missingAdTables(old.rows, meta).includes('ads'));
}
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
async function checkTrackingSort(p) {
  await p.clock.setFixedTime(new Date('2027-01-04T20:00:00Z'));
  await p.addInitScript(() => {
    window.__desktop = true;
    window.chrome ??= {};
    window.chrome.webview = { addEventListener() {}, postMessage() {} };
  });
  await p.evaluate(async () => {
    const dates = Array.from({length:7}, (_,i) => new Date(Date.UTC(2026,11,28+i)).toISOString().slice(0,10));
    const products = [7, 2, 10, 3, 1, 6, 5, 8, 4, 9].map((n,i) =>
      ({slug:'bag-'+n, title:'示例商品 '+n, spu:String(12000+n), sort:String(n), year:'2026'}));
    const manual = Object.fromEntries([5,6,7,8,9,12].map(k => [k, new Map()]));
    const funnelDays = new Map();
    for (const [i,date] of dates.entries()) {
      const n = [0,2,10,3,100,26,12][i];
      manual[5].set(date, [{B:'google_ads', C:100+n, D:n, E:n*20}]);
      manual[7].set(date, [{M:200+n, N:2*n, P:n*13}]);
      manual[6].set(date, products.map(({slug,sort},j) => ({
        A:slug, E:'TESTSKU'+sort, F:'google_ads', K:n*j*4, N:n*j, Q:j && n ? j : 0, R:n+j
      })));
      manual[8].set(date, products.map(({slug},j) => ({A:slug,E:500+j*110,F:j*5,H:2+j*12})));
      manual[9].set(date, products.map(({slug},j) => ({B:slug,F:70+10*j+n})));
      funnelDays.set(date,['session_start','view_item','add_to_cart','begin_checkout','purchase'].map((E,j) =>
        ({A:products[0].slug,E,F:[300,200,n*2,n,Math.floor(n/2)][j]})));
    }
    const parsedV3 = {starts:{1:dates[0],2:dates[0],4:dates[0]}, products, base:products, manual, funnelDays,
      chosen:{2:products[1].slug,4:products[0].slug}, extras:{}, originalSlug:products[0].slug};
    const db = await new Promise((ok,fail) => {
      const r = indexedDB.open('mqx-local-v1',1);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    await new Promise((ok,fail) => {
      const tr = db.transaction('cache','readwrite'), s = tr.objectStore('cache');
      s.put({id:'test',opened:'2026-11-01',all:true},'shop');
      s.put({name:'示例.xlsx',parsedV3},'trackingBook');
      tr.oncomplete = () => ok();
      tr.onabort = () => fail(tr.error);
    });
    db.close();
  });
  const enter = async () => {
    await p.reload();
    await p.waitForFunction(() => window.__local?.tracking?.productHistory);
    await p.click('#side [data-v=tracking]');
    await p.waitForSelector('.trackList tbody tr:not([hidden])');
  };
  const tab = n => p.click('[data-track="'+n+'"]');
  const sort = i => p.click('[data-track-sort="'+i+'"]');
  const data = i => p.locator('.trackList tbody tr:not([hidden]) td:nth-child('+(i+1)+')').allTextContents();
  await enter();
  await tab(1);
  await sort(0);
  assert.equal((await data(0))[0],'2026-12-28');
  await sort(0);
  assert.equal((await data(0))[0],'2027-01-03');
  await sort(6);
  assert.equal((await data(6))[0],'$2,000.00');
  await tab(2);
  await sort(2);
  assert.equal((await data(2))[0],'180');
  await tab(4);
  await sort(6);
  assert.deepEqual(await data(6),['50','13','6','5','1','1','0']);
  await sort(9);
  assert.equal((await data(9)).at(-1),'—');
  await sort(9);
  assert.equal((await data(9)).at(-1),'—');
  await p.click('#side [data-v=productTraffic]');
  const original = await data(1);
  for (let i=5; i<20; i++) {
    for (const asc of [false,true]) {
      await sort(i);
      const numbers = (await data(i)).map(s => s === '—' ? null : Number(s.replace(/[$,%]/g,'')));
      assert(numbers.some(Number.isFinite));
      assert.deepEqual(numbers,[...numbers].sort((a,b) => a == null || b == null
        ? Number(a == null) - Number(b == null) : asc ? a-b : b-a), 'traffic column '+i);
    }
    await sort(i);
    assert.deepEqual(await data(1),original);
  }
  await sort(5);
  assert.equal((await data(1))[0],'bag-10');
  await p.click('#trackProduct');
  await p.fill('#trackSearch','TESTSKU7');
  await p.click('[data-rows]');
  assert.deepEqual(await data(1),['bag-7']);
  await p.click('#trackClear');
  await enter();
  assert.equal(await p.locator('.trackList [aria-sort=ascending] button').getAttribute('data-track-sort'),'9');
  await tab(2);
  assert.equal((await data(2))[0],'180');
  await tab(1);
  assert.equal((await data(6))[0],'$2,000.00');
  await p.click('#side [data-v=productTraffic]');
  assert.equal((await data(1))[0],'bag-10');
}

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
    // The startup claim must be atomic even if two windows share the same cache.
    const schedule = readFileSync('src/auto-sync.mjs', 'utf8').replaceAll('export ', '');
    await p.addScriptTag({ content: '(() => {' + schedule + '; window.claimTest = claimStartup;})();' });
    const attempts = await p.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('daily-check', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('cache');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const claim = day => window.claimTest(db, day);
      const first = await Promise.all([claim('2026-12-31'), claim('2026-12-31')]);
      const next = await claim('2027-01-01');
      const repeat = await claim('2027-01-01');
      db.close();
      return [...first, next, repeat];
    });
    assert.deepEqual(attempts, [true, false, true, false]);
    await checkTrackingSort(p);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'PASS local startup, invalid file rejection, no network, daily claim, rollover and four tracking sort views');
  } finally {
    await browser.close();
  }
}
