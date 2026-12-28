import { chromium, webkit } from 'playwright';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const snap = JSON.parse(fs.readFileSync('build/private/snapshot.json', 'utf8'));
const start = snap.dates.at(-28),
  end = snap.dates.at(-1);
const sum = (items, key) =>
  items.filter((r) => r.date >= start && r.date <= end).reduce((n, x) => n + x[key], 0);
const file = 'build/private/offline/梦柒兮工作台.html';
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 940 }, acceptDownloads: true });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 80)));
    p.on('request', (r) => {
      if (r.url().startsWith('http')) errors.push('Unexpected external request');
    });
    p.setDefaultTimeout(7000);
    const q = (s) => p.locator(s),
      act = (a, v) =>
        q(`[data-act="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}`)
          .first()
          .click(),
      nav = (v) => act('nav', v);
    const screenshot = async (n) => {
      if (engine === chromium) await p.screenshot({ path: `build/private/${n}.png` });
    };
    const kpi = async (i) => Number((await q('.kpi strong').nth(i).innerText()).replace(/[$,×%]/g, ''));
    const csv = async () => {
      const downloaded = p.waitForEvent('download');
      await act('export');
      const f = await downloaded;
      return fs.readFileSync(await f.path(), 'utf8');
    };
    await p.goto(pathToFileURL(file).href);
    await q('.kpi').first().waitFor();
    assert.equal(await kpi(0), +sum(snap.site, 'sales').toFixed(2));
    assert.equal(await kpi(2), +sum(snap.reports.hour, 'cost').toFixed(2));
    assert.equal(
      await kpi(3),
      +(sum(snap.reports.hour, 'value') / sum(snap.reports.hour, 'cost')).toFixed(2),
    );
    await screenshot('overview');
    await q('#device').selectOption('手机');
    assert.equal(
      await kpi(2),
      +sum(
        snap.reports.hour.filter((r) => r.device === '手机'),
        'cost',
      ).toFixed(2),
    );
    const exported = await csv();
    assert(
      exported.includes('手机') && exported.includes('开始时间 PT') && exported.includes(start + ' 00:00'),
    );
    await act('reset');
    await nav('sales');
    await act('level', 'sku');
    await screenshot('items');
    await act('choose');
    await act('none');
    await q('[data-sku]').first().click();
    await act('pickApply');
    await act('reset');
    await nav('site');
    assert.equal(await q('.track').count(), 4);
    await nav('product');
    assert.equal(await kpi(0), +sum(snap.ads, 'cost').toFixed(2));
    assert((await csv()).includes(snap.boundaries.at(-29)));
    await nav('camp');
    assert.equal(await kpi(0), +sum(snap.reports.hour, 'cost').toFixed(2));
    await nav('hour');
    assert.equal(await q('.heat button').count(), 168);
    assert.equal(await q('.heat small').first().innerText(), 'PT');
    await q('.heat button:enabled').first().click();
    await act('back');
    await screenshot('hours');
    await nav('region');
    await nav('placement');
    if (await q('[data-act=allDates]').count()) await act('allDates');
    if (snap.reports.placement.length) assert.equal(await q('.kpi').count(), 1);
    await act('reset');
    await nav('term');
    await screenshot('terms');
    await q('#rowSearch').fill('bag');
    await act('rowSearch');
    await act('clearSearch');
    await nav('age');
    await q('#aud').selectOption('gender');
    await nav('organic');
    assert.equal(await kpi(0), sum(snap.reports.organic, 'clicks'));
    assert.equal(
      await kpi(3),
      +(sum(snap.reports.organic, 'weightedPosition') / sum(snap.reports.organic, 'imps')).toFixed(2),
    );
    await nav('query');
    await screenshot('natural');
    await nav('page');
    await nav('pivot');
    await q('#mrow').selectOption('color');
    await screenshot('pivot');
    assert((await csv()).includes('横向对比'));
    await act('save');
    await q('#viewname').fill('回归');
    await act('store');
    await p.reload();
    await nav('saved');
    await act('openView');
    assert.equal(await q('#mrow').inputValue(), 'color');
    await nav('source');
    assert((await q('#content').innerText()).includes('未读取'));
    assert.match(await q('#freshness').innerText(), /离线快照/);
    assert((await q('#freshness').innerText()).includes(end));
    await q('#rawGrid tbody tr').first().waitFor();
    assert.equal(await q('#rawGrid tbody tr').count(), 25);
    assert.equal(await q('#rawFrom').inputValue(), start);
    await q('#rawPager [data-step=next]').click();
    assert.equal(await q('#rawPager input').inputValue(), '2');
    await q('#rawPager [data-step=prev]').click();
    await q('#rawAll').click();
    assert.equal(await q('#rawFrom').inputValue(), snap.dates[0]);
    await q('#rawTable').selectOption('site');
    await q('#rawSearch').fill('no-result-zzzzzz');
    assert(await q('#rawCSV').isDisabled());
    await q('#rawSearch').fill('');
    const download = p.waitForEvent('download');
    await q('#rawCSV').click();
    const text = fs.readFileSync(await (await download).path(), 'utf8');
    assert.equal(text.split('\r\n').length, snap.site.filter((r) => r.date >= start).length + 1);
    assert(text.includes('商品收入'));
    await q('#rawTable').selectOption('hour');
    await screenshot('sources');
    await nav('home');
    for (const w of [1024, 1280, 1512]) {
      await p.setViewportSize({ width: w, height: 880 });
      await p.waitForTimeout(160);
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'PASS internal reports, CSV, PT, filters, charts, offline');
  } finally {
    await browser.close();
  }
}
