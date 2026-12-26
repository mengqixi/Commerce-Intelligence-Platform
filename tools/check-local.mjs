import assert from 'node:assert/strict';
import { days, ranges, pacific, collect, tables } from '../src/google.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';
import { prepare } from '../src/live.mjs';
import { run } from '../src/fields.mjs';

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

const dates = days('2026-10-26', '2027-01-12');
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
    await p.getByText('请选择本机 JSON 文件。').waitFor();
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
