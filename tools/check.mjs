import { chromium, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDemoSource, total, groupBy, dates } from '../src/data.mjs';
import { dateTicks, trendOptions } from '../src/trend.mjs';
import { shareColor, trendColor } from '../src/chart-colors.mjs';
{
  assert.equal(trendColor('cost'), '#c56c23');
  assert.equal(trendColor('cost'), trendColor('cost'));
  assert.notEqual(trendColor('cost'), trendColor('roas'));
  assert.deepEqual(
    ['手机', '平板', '电脑'].map(shareColor),
    ['#2563eb', '#7c3aed', '#f08c00'],
  );
  assert.equal(new Set(['手机', '平板', '电脑'].map(shareColor)).size, 3);
  const lines = [
    { name: '本期', labels: ['2026-12'], values: [0] },
    { name: '上期', labels: ['2026-10', '2026-11'], values: [2, 4] },
  ];
  const opts = trendOptions(lines, { format: String, axis: String });
  assert.deepEqual(opts.xAxis.data, ['2026-12', '上期 2026-11']);
  assert.match(opts.tooltip.formatter([{ marker: '', seriesIndex: 1, dataIndex: 1 }]), /2026-11.*4/);
  assert.equal(trendOptions(lines.slice(0, 1), {}).xAxis.boundaryGap, true);
  const values = [1, 2, null, 0, null, null, 3, 4];
  const sparse = trendOptions([{ labels: dates.slice(0, 8), values }], { format: String, missing: '未同步' });
  assert.equal(sparse.series[0].connectNulls, false);
  assert(sparse.series[0].symbolSize(0, { dataIndex: 3 }) > 0);
  const tip = (dataIndex) => sparse.tooltip.formatter([{ marker: '', seriesIndex: 0, dataIndex }]);
  assert.match(tip(2), /未同步/);
  assert.match(tip(3), /<b>0<\/b>/);
  assert.deepEqual([...dateTicks(28, 633, 62)], [0, 3, 6, 9, 12, 15, 18, 21, 24, 27]);
  for (const n of [1, 2, 7, 28, 31, 365, 730]) {
    const ticks = [...dateTicks(n, 388, 62)];
    assert.equal(ticks[0], 0);
    assert.equal(ticks.at(-1), n - 1);
    assert(ticks.every((i, j) => !j || (i - ticks[j - 1]) * 388 / (n - 1) >= 62));
  }
  const sample = [
    { labels: dates.slice(0, 3), values: [30, null, 53] },
    { labels: dates.slice(0, 3), values: [20, 58, 0], previous: true },
    { labels: dates.slice(0, 3), values: [0.036, 0.031, 0.027], axisIndex: 1 },
  ];
  const dual = trendOptions(sample, { axes: [{}, {}] });
  assert.deepEqual(dual.yAxis.map(({ max, interval }) => [max, interval]), [[60, 15], [0.04, 0.01]]);
  assert.deepEqual(dual.series.map((s) => s.data), sample.map((s) => s.values));
  assert.equal(dual.xAxis.axisLabel.interval, dual.xAxis.splitLine.interval);
  assert.equal(dual.tooltip.axisPointer.snap, true);
  const mixed = trendOptions([{ labels: dates.slice(0, 2), values: [-1, 2] }], { axes: [{}, {}] });
  assert.equal(mixed.yAxis[0].min, undefined);
  assert(mixed.yAxis[1].alignTicks);
  const relative = trendOptions([
    ['cost', [1000, 0, null]], ['cost', [2000, null, 0]],
    ['ctr', [0.03, 0.06, 0]], ['orders', [0, 0, 0]], ['value', [40, -80, null]],
  ].map(([metric, values]) => ({ metric, values, labels: dates.slice(0, 3) })), {
    relative: true, format: (v, axis, line) => `${line.metric}=${v}`,
  });
  assert.deepEqual(relative.series.map((s) => s.data), [
    [0.5, 0, null], [1, null, 0], [0.5, 1, 0], [0, 0, 0], [0.5, -1, null],
  ]);
  assert.equal(relative.yAxis.length, 1);
  assert.equal(relative.yAxis[0].min, -1);
  assert.match(relative.tooltip.formatter([{ marker: '', seriesIndex: 0, dataIndex: 0 }]), /cost=1000/);
  assert.match(relative.tooltip.formatter([{ marker: '', seriesIndex: 4, dataIndex: 1 }]), /value=-80/);
  assert.match(relative.tooltip.formatter([{ marker: '', seriesIndex: 0, dataIndex: 2 }]), /无数据/);
}
const db = createDemoSource();
assert.equal(new Set(db.catalog.map((p) => p.sku)).size, 18);
assert.equal(dates[0], '2026-09-26');
for (const [key, arr] of Object.entries(db.reports))
  for (const {
    a,
    labels: [date, camp],
  } of groupBy(arr, ['date', 'camp'])) {
    const ref = total(db.ads.filter((r) => r.date === date && r.camp === camp));
    for (const k of key === 'placement' ? ['imps'] : ['cost', 'value', 'imps', 'clicks', 'orders'])
      assert.ok(Math.abs(a[k] - ref[k]) < 1e-6, key + ' ' + k + ' ' + date);
  }
console.log('Data ok', db.ads.length, db.site.length);
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  const out = 'build/playwright/' + engine.name();
  let page;
  try {
    page = await browser.newPage({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (r.url().startsWith('http')) errors.push(r.url());
    });
    const q = (s) => page.locator(s),
      click = (sel) => q(sel).first().click(),
      act = (a, v) => click(`[data-act="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}`),
      nav = async (v) => {
        const parent = {
          site: 'sales',
          product: 'sales',
          hour: 'camp',
          region: 'camp',
          placement: 'camp',
          keyword: 'term',
          age: 'term',
        }[v];
        if (parent) await act('nav', parent);
        await act('nav', v);
      },
      snap = async (id) => page.screenshot({ path: out + id + '.png', fullPage: true });
    await page.goto(pathToFileURL('build/demo/梦柒兮工作台.html').href);
    await q('.kpi').first().waitFor();
    assert.equal(await q('tr[data-act]').count(), 6);
    assert.equal(await q('#side nav').first().locator('button').count(), 5);
    assert.equal(await q('.logo').innerText(), '梦柒兮');
    assert.equal(await q('.kpi').count(), 4);
    const sum = total(db.site.filter((r) => r.date >= dates[62]));
    assert.equal(await q('.kpi strong').first().innerText(), '$' + sum.sales.toLocaleString('en-US'));
    assert.equal(await q('.kpi strong').nth(2).innerText(), '$39,894.57');
    await snap('home');
    await nav('sales');
    await snap('products');
    const salesBefore = await q('.total').innerText();
    await act('level', 'sku');
    assert.equal(await q('tr[data-act]').count(), 10);
    assert.equal(await q('.total').innerText(), salesBefore);
    await act('level', 'spu');
    assert.equal(await q('tr[data-act]').count(), 6);
    await act('trendToggle');
    assert.equal(await q('#line svg').count(), 1);
    await act('level', 'sku');
    await page.evaluate(() => { window.originalChart = document.querySelector('#line svg'); });
    await act('sort', 'sales');
    const grid = q('.report-grid');
    await grid.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    assert.equal(await q('tr[data-act]').count(), 10);
    await grid.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForFunction(() => document.querySelectorAll('tr[data-act=detail]').length === 18);
    assert.deepEqual(await q('tr[data-act=detail]').evaluateAll(rows => rows.map(r => +r.dataset.v)),
      Array.from({ length: 18 }, (_, i) => i));
    assert.equal(await q('tbody tr.total:last-child').innerText(), salesBefore);
    await grid.evaluate(el => { el.scrollTop = 0; });
    await click('.pager [data-step=next]');
    assert.equal(await q('tr[data-act]').count(), 8);
    await click('.pager [data-step=prev]');
    assert(await page.evaluate(() => window.originalChart === document.querySelector('#line svg')));
    await nav('keyword');
    assert.equal(await q('.tab[aria-pressed=true]').innerText(), '关键词分组');
    await nav('pivot');
    assert.equal(await q('.matrix tbody tr').count(), 18);
    await q('#mrow').selectOption('color');
    assert.equal(await q('.matrix tbody tr').count(), 6);
    await act('choose');
    await act('none');
    await click('[data-all="B001"]');
    await click('[data-sku="B001-IV"]');
    await act('pickApply');
    assert.equal(await q('tr[data-act]').count(), 1);
    const before = await q('.total').innerText();
    await act('dims');
    await click('[data-field=spu]');
    await click('[data-field=color]');
    await click('[data-field=device]');
    await act('dimApply');
    assert.equal(await q('tr[data-act]').count(), 6);
    assert.equal(before, await q('.total').innerText());
    await act('cols');
    await click('[data-field=imps]');
    await act('colApply');
    await act('dates');
    await act('period', '7');
    await act('dateApply');
    await act('detail');
    await act('drill', 'camp');
    assert.equal(await q('.chips button').count(), 3);
    await act('back');
    assert.equal(await q('tr[data-act]').count(), 6);
    await q('#device').selectOption('手机');
    assert.equal(await q('tr[data-act]').count(), 2);
    await act('save');
    await q('#viewname').fill('测试-手机');
    await act('store');
    await page.reload();
    await nav('saved');
    await act('openView');
    assert.equal(await q('tr[data-act]').count(), 2);
    const downloading = page.waitForEvent('download');
    await act('export');
    const file = await downloading;
    const csv = fs.readFileSync(await file.path(), 'utf8');
    assert.match(file.suggestedFilename(), /^梦柒兮/);
    assert(
      csv.includes('手机') &&
        csv.includes('B001-BK') &&
        csv.split('\r\n')[3] === '' &&
        csv.includes('横向对比'),
    );
    await nav('saved');
    await act('delete');
    await act('confirmDelete');
    assert.equal(await q('[data-act=openView]').count(), 0);
    await act('preset', '0');
    assert.equal(await q('.matrix tbody tr').count(), 2);
    assert.match(await q('.matrix').innerText(), /8.42×/);
    assert.match(await q('.matrix').innerText(), /8.68×/);
    await snap('compare');
    await nav('saved');
    await act('preset', '1');
    assert.equal(await q('#heat').inputValue(), 'roas');
    await nav('saved');
    await act('preset', '2');
    assert.equal(await q('tr[data-act]').count(), 3);
    await nav('home');
    await act('reset');
    await nav('product');
    await click('.pager [data-step=next]');
    assert.equal(await q('tr[data-act]').count(), 8);
    await click('.pager [data-step=prev]');
    await act('filter');
    await q('#fl-color').selectOption('焦糖棕');
    await act('filterApply');
    await act('unfilter', 'color');
    await nav('hour');
    assert.equal(await q('.heat button').count(), 168);
    await snap('time');
    await act('cell', '周一|09:00');
    await act('back');
    await q('#heat').selectOption('roas');
    await nav('site');
    await snap('site');
    assert.equal(await q('.track').count(), 4);
    await nav('placement');
    assert.equal(await q('.kpi').count(), 1);
    await nav('age');
    await q('#aud').selectOption('interest');
    assert.equal(await q('tr[data-act]').count(), 4);
    for (const k of ['term', 'camp', 'region', 'source', 'home']) await nav(k);
    await act('dates');
    await act('period', '90');
    await act('dateApply');
    assert(await q('#compare').isDisabled());
    await act('reset');
    for (const w of [1024, 1280, 1512]) {
      await page.setViewportSize({ width: w, height: 880 });
      await page.waitForTimeout(200);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await snap(String(w));
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      engine.name(),
      'offline, filters, rollup, stored view, CSV, drill, heat, all pages, widths',
    );
  } catch (e) {
    await page.screenshot({ path: out + 'failure.png' });
    throw e;
  } finally {
    await browser.close();
  }
}
