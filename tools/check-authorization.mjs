import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, createCipheriv } from 'node:crypto';

async function checkCatalogColumns(p) {
  const dialog = p.locator('dialog.catalog-columns');
  const open = () => p.click('#selectFields');
  const selected = () => p.locator('#fieldResults th small').allTextContents();
  const before = await selected();
  assert.equal(before.length, 7);
  assert(await dialog.isHidden());
  await open();
  assert(await dialog.isVisible());
  assert(await p.locator('#fieldResults table').isVisible());
  assert.equal(await dialog.locator('[data-pick]').count(), 13);
  if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium') {
    await p.locator('#toast.show').waitFor({ state: 'hidden' });
    await p.screenshot({ path: 'build/playwright/catalog-columns.png' });
  }
  await p.fill('#findField', '品牌');
  assert.equal(await dialog.locator('[data-pick]').count(), 1);
  await p.check('[data-pick=brand]');
  await p.click('#cancelColumns');
  assert.deepEqual(await selected(), before);
  await open();
  assert.equal(await p.inputValue('#findField'), '');
  assert(!(await p.isChecked('[data-pick=brand]')));
  await p.fill('#findField', 'brand');
  await p.check('[data-pick=brand]');
  await p.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await open();
  await p.check('#onlyPicked');
  assert.equal(await dialog.locator('[data-pick]').count(), 7);
  for (const k of before) await p.click(`[data-pick="${k}"]`);
  assert(await p.isDisabled('#getFields'));
  await p.click('#closeColumns');
  await dialog.waitFor({ state: 'hidden' });
  await p.fill('#searchRows', 'BAG-');
  assert.equal(await p.inputValue('#searchRows'), 'BAG-');
  await p.click('#right');
  await open();
  await p.check('[data-pick=brand]');
  await p.evaluate(() => window.__local.refreshImages());
  assert(await dialog.isVisible());
  assert.deepEqual(await selected(), before);
  await p.click('#getFields');
  assert.deepEqual(await selected(), [...before, 'brand']);
  assert.equal(await p.inputValue('#searchRows'), 'BAG-');
  assert.equal(await p.locator('#fieldResults tbody tr').count(), 3);
  await p.click('[data-act=sourceChoice][data-v=google]');
  assert.deepEqual(await selected(), [...before, 'brand']);
  await open();
  await p.uncheck('[data-pick=brand]');
  await p.click('#getFields');
  assert.deepEqual(await selected(), before);
}

// The browser fixture already supplies the Shopify bridge. No platform traffic is allowed.
export async function checkMatchingEditions(p) {
  const navigate = async (id) => {
    if (id === 'adGroup' || id === 'ad') {
      if (!await p.locator('#ad').isVisible()) await navigate('camp');
      await p.selectOption('#' + id, '');
      return;
    }
    const parent = { region: 'hour', placement: 'hour', age: 'term', origins: 'channels', devices: 'arrivals', brands: 'best', diagnosis: 'exposure', page: 'query' }[id];
    if (parent) {
      const level = p.locator(`.report-view [data-v="${id}"]`);
      if (!await level.isVisible()) await navigate(parent);
      await level.click();
      return;
    }
    const link = p.locator(`[data-act=nav][data-v="${id}"]`).first();
    assert(await link.isVisible(), id);
    await link.click();
  };
  const google = {
    type: 'service_account',
    token_uri: 'https://oauth2.googleapis.com/token',
    client_email: ['test', 'example.iam.gserviceaccount.com'].join('@'),
    private_key_id: 'first',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'der' })
      .toString('base64'),
  };
  const shop = { domain: 'test-shop.myshopify.com', client: 'client', secret: 'test-only' };
  const key = randomBytes(32),
    iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  const box = Buffer.concat([
    cipher.update(JSON.stringify({ google, shop })),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  await p.addInitScript(
    ({ boot, mac }) => {
      window.googleCalls = [];
      window.fetch = async (url, options) => {
        window.googleCalls.push(url);
        if (url.endsWith('/query') && sessionStorage.getItem('holdGoogle'))
          await new Promise((resolve) => (window.resumeGoogle ??= []).push(resolve));
        const result = (data) => ({ ok: true, json: async () => data });
        if (url.endsWith('/token')) return result({ access_token: 'test' });
        if (url.endsWith(':listAccessibleCustomers')) return result({ resourceNames: ['customers/1'] });
        if (url.includes('/accountSummaries'))
          return result({ accountSummaries: [{ propertySummaries: [{ property: 'properties/1' }] }] });
        if (url.endsWith('/sites')) return result({ siteEntry: [{ siteUrl: 'https://example.invalid/' }] });
        if (url.endsWith('/reports:search')) {
          if (window.holdMarket) await new Promise((resolve) => { window.resumeMarket = resolve; });
          if (window.failMarket) throw Error('Failed to fetch');
          const { query } = JSON.parse(options.body);
          const view = query.match(/FROM (\w+)/)[1].replace(/_(.)/g, (_, c) => c.toUpperCase());
          const data = {
            rank: '1',
            reportDate: query.includes('best_sellers') ? { year: 2027, month: 1, day: 4 } : undefined,
            brand: 'Example',
            title: window.marketTitle || 'Test <bag>',
            price: { amountMicros: '11000000', currencyCode: 'USD' },
          };
          if (query.includes('price_')) {
            data.id = 'online:en:US:BAG-101';
            data.offerId = 'BAG-101';
            data.title = '通勤托特包';
            data.benchmarkPrice = { amountMicros: '12000000', currencyCode: 'USD' };
            data.suggestedPrice = { amountMicros: '10500000', currencyCode: 'USD' };
          }
          return result({ results: [{ [view]: data }] });
        }
        if (url.includes('/googleAdsFields/')) return result({
          segments: ['segments.date', 'segments.device'], metrics: ['metrics.cost_micros', 'metrics.clicks'],
        });
        if (url.endsWith(':search')) {
          if (window.holdCampaign && JSON.parse(options.body).query.includes('FROM campaign '))
            await new Promise((resolve) => { window.releaseCampaign = resolve; });
          if (window.repairQueries) window.repairQueries.push(JSON.parse(options.body).query);
          const customer = { currencyCode: 'USD', timeZone: 'America/New_York' };
          return result({
            results: JSON.parse(options.body).query.includes('FROM customer') ? [{ customer }] : [],
          });
        }
        if (url.includes('/accounts?'))
          return result({ accounts: [{ name: window.otherAccount ? 'accounts/2' : 'accounts/1' }] });
        if (url.includes('/products?')) return result({ products: [] });
        if (url.endsWith(':runReport'))
          return result({ metadata: { currencyCode: 'USD', timeZone: 'America/Los_Angeles' }, rows: [] });
        if (url.endsWith('/query')) return result({ rows: [] });
        throw Error('Unrecognized fixture request');
      };
      if (sessionStorage.getItem('teamTest')) {
        window.__team = true;
        if (mac) {
          window.webkit.messageHandlers.teamResource = {
            postMessage: async (key) => boot[key],
          };
          return;
        }
        const bridge = new EventTarget();
        bridge.postMessage = () =>
          queueMicrotask(() => bridge.dispatchEvent(new MessageEvent('message', { data: boot })));
        window.chrome.webview = bridge;
      }
    },
    {
      mac: p.context().browser().browserType().name() === 'webkit',
      boot: {
        teamPackage: { iv: iv.toString('base64'), box: box.toString('base64'), unlock: key.toString('base64') },
      },
    },
  );
  const upload = (kid) =>
    p.locator('#keyInput').setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...google, private_key_id: kid })),
    });
  const confirmReload = async (button) => {
    p.once('dialog', (d) => d.accept());
    await Promise.all([p.waitForEvent('load'), p.click(button)]);
  };
  const dashboard = async () => {
    const snapshot = await p.waitForFunction(() => {
      const main = document.querySelector('main');
      if (!window.__local?.shop || window.__local.auto || window.__local.googleBusy || window.__local.shop.busy ||
          !main?.querySelector('#shopLine svg') || !main.querySelector('#shopRows tbody tr') ||
          main.innerText.includes('正在后台同步…')) return false;
      return { code: window.__local.code, coverage: window.__local.shop.coverage, main: main.innerText };
    });
    assert.deepEqual(await p.locator('#keyInput,.stale,.problem').allTextContents(), []);
    const result = await snapshot.jsonValue();
    await snapshot.dispose();
    return result;
  };
  await p.evaluate(() => sessionStorage.setItem('fullAccess', '1'));
  let baseline;
  for (const team of [false, true]) {
    if (team)
      await p.evaluate(() => {
        sessionStorage.setItem('teamTest', '1');
        sessionStorage.setItem('holdGoogle', '1');
      });
    await p.reload();
    if (!team) {
      await p.waitForSelector('#startSync');
      assert(await p.isChecked('#rememberKey'));
      await upload('first');
      await p.click('[data-v=source]');
      await p.click('[data-act=keys]');
      await p.fill('#shopDomain', shop.domain);
      await p.fill('#shopClient', shop.client);
      await p.fill('#shopSecret', shop.secret);
      await p.click('#shopLink');
      await p.waitForSelector('#shopForget', { state: 'attached' });
      await p.reload();
    }
    if (team) {
      await p.waitForSelector('#shopLine svg');
      await p.waitForFunction(() => window.resumeGoogle?.length > 0);
      assert(await p.locator('[data-act=sync]').isDisabled());
      await p.click('[data-v=tracking]');
      assert.equal(await p.locator('[data-track]').count(), 4);
      await p.click('[data-track="3"]');
      assert.equal(await p.locator('.trackList thead tr:last-child th').count(), 34);
      await p.evaluate(() => {
        sessionStorage.removeItem('holdGoogle');
        window.resumeGoogle.forEach((resolve) => resolve());
      });
      await p.waitForFunction(() => !window.__local.auto);
      assert(await p.locator('[data-track="3"][aria-pressed=true]').isVisible());
      await p.click('[data-v=home]');
    }
    const view = await dashboard();
    assert(view.code);
    if (team) {
      await p.evaluate(() => {
        const local = window.__local, original = local.shop.read;
        window.oldChart = document.querySelector('#shopLine svg');
        local.shop.read = async () => { throw Error('test read failed'); };
        local.refreshShop();
        local.shop.read = original;
      });
      await p.waitForSelector('.shopPanel .shopNotice');
      assert(await p.evaluate(() => window.oldChart === document.querySelector('#shopLine svg')));
      await p.evaluate(() => window.__local.refreshShop());
      await p.waitForFunction(() => !window.oldChart.isConnected);
      assert.deepEqual(await dashboard(), view);
    }
    if (!team) {
      // Simulate a valid local day written before group dates were converted to PT.
      await p.evaluate(() => new Promise((ok, fail) => {
        const request = indexedDB.open('mqx-local-v1');
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction('cache', 'readwrite');
          const store = tx.objectStore('cache');
          store.get('manifest').onsuccess = ({ target }) => {
            const manifest = target.result;
            delete manifest.index['2026-12-11'].groupsPT;
            store.put(manifest, 'manifest');
          };
          tx.oncomplete = () => {
            request.result.close();
            window.repairQueries = [];
            ok();
          };
          tx.onabort = () => fail(tx.error);
        };
      }));
      await p.click('[data-act=sync]');
      await p.waitForFunction(() => !window.__local.googleBusy && window.repairQueries.length);
      assert.deepEqual(await dashboard(), view);
      const repaired = await p.evaluate(() => window.repairQueries.filter(q => !q.includes('FROM customer')));
      assert.equal(repaired.length, 1);
      assert.match(repaired[0], /FROM ad_group .*BETWEEN '2026-12-11' AND '2026-12-12'/);
      const beforeDecemberRecovery = view;
      await p.evaluate(
        () =>
          new Promise((ok, fail) => {
            const r = indexedDB.open('mqx-local-v1');
            r.onerror = () => fail(r.error);
            r.onsuccess = () => {
              const tx = r.result.transaction('cache', 'readwrite'),
                store = tx.objectStore('cache');
              store.getAllKeys().onsuccess = ({ target }) => {
                for (const key of target.result) if (/^\d{4}-12-\d{2}$/.test(key)) store.delete(key);
              };
              tx.oncomplete = () => ok();
              tx.onabort = () => fail(tx.error);
            };
          }),
      );
      await p.evaluate(() => (window.googleCalls = []));
      await p.click('[data-act=sync]');
      await p.waitForFunction(() => !window.__local.googleBusy && !window.__local.auto && window.googleCalls.length > 0);
      const afterDecemberRecovery = await dashboard();
      assert.deepEqual(afterDecemberRecovery, beforeDecemberRecovery);
      assert(await p.evaluate(() => window.googleCalls.some((url) => url.includes('runReport'))));
    }
    if (team) assert.deepEqual(view, baseline);
    else baseline = view;
    const beforeTabs = await p.evaluate(() => window.googleCalls.length);
    const nav = await p.locator('#side .nav').allTextContents();
    assert.equal(nav.length, 9);
    assert.equal(new Set(nav).size, nav.length);
    assert.deepEqual(nav.slice(-2), ['原表格', '数据来源']);
    for (const page of [
      'home',
      'orders',
      'sales',
      'catalog',
      'site',
      'channels',
      'origins',
      'arrivals',
      'devices',
      'best',
      'brands',
      'rivals',
      'benchmark',
      'exposure',
      'diagnosis',
      'custom',
      'camp',
      'adGroup',
      'ad',
      'product',
      'hour',
      'region',
      'placement',
      'term',
      'age',
      'organic',
      'query',
      'page',
      'tracking',
      'source',
    ]) {
      await navigate(page);
      assert.equal(await p.locator('#heading .tabs details, .query-row details').count(), 0, page);
      if (page === 'sales') {
        assert.deepEqual(await p.locator('#heading .tabs button').allTextContents(), ['商品销售', '商品目录']);
      }
      const tabs = {
        site: ['商品漏斗', '流量来源', '访问分析'],
        best: ['热销排行', '竞争商家', '价格分析', '展示与诊断'],
        organic: ['网站表现', '搜索明细'],
      }[page];
      if (tabs) assert.deepEqual(await p.locator('#heading .tabs button').allTextContents(), tabs);
      if (['origins', 'devices', 'brands', 'diagnosis', 'page'].includes(page))
        assert.equal(await p.locator('.report-view [aria-pressed=true]').getAttribute('data-v'), page);
      if (['camp', 'adGroup', 'ad', 'product', 'hour', 'region', 'placement', 'term', 'age'].includes(page)) {
        assert.equal(await p.innerText('#top h1'), '广告分析');
        const menu = p.locator('#heading .tabs');
        assert.deepEqual(await menu.locator('button').allTextContents(), ['广告表现', '商品广告', '投放分布', '搜索与受众']);
        const parent = { adGroup: 'camp', ad: 'camp', region: 'hour', placement: 'hour', age: 'term' }[page] || page;
        assert.equal(await menu.locator('[aria-pressed=true]').getAttribute('data-v'), parent);
        const levels = p.locator('.report-view button');
        assert.deepEqual(await levels.allTextContents(), parent === 'hour' ? ['投放时段', '投放地区', '展示位置'] : parent === 'term' ? ['付费搜索词', '受众年龄', '受众性别'] : []);
        if (parent === 'camp') {
          assert.deepEqual(await p.locator('.filters select').evaluateAll((nodes) => nodes.map((el) => el.id)), ['device', 'camp', 'adGroup', 'ad']);
          assert.equal(await p.locator('[data-act=reportView]').count(), 0);
        }
        if (await levels.count()) assert.equal(await p.locator('.report-view [aria-pressed=true]').getAttribute('data-v'), page);
        if (page === 'age') {
          assert.equal(await p.locator('#aud').count(), 0);
          await p.click('.report-view [data-v=gender]');
          await p.click('[data-act=apiFields]');
          await p.waitForSelector('[data-pick="ad_group_criterion.gender.type"]');
          await p.click('[data-act=apiFields]');
          assert.equal(await p.locator('.report-view [aria-pressed=true]').getAttribute('data-v'), 'gender');
          await navigate('age');
        }
      }
      assert.equal(await p.locator('#localOptions [data-act=dims]').count(), 0);
      await p.waitForSelector(`body[data-page="${page}"] #freshness`);
      assert.equal(await p.getByRole('button', { name: '立即更新', exact: true }).count(), 1, page);
      assert.equal(
        await p.getByRole('button', { name: '管理密钥', exact: true }).count(),
        page === 'source' ? 1 : 0,
        page,
      );
      assert.equal(await p.locator('#moreActions,[data-act=save],[data-act=help],[data-v=saved],#top [data-act=connection]').count(), 0, page);
      assert.equal(await p.getByRole('button', { name: '导出 CSV', exact: true }).count(), 0, page);
      for (const action of ['dims', 'cols', 'reset', 'apiFields'])
        assert((await p.locator(`#content [data-act="${action}"]`).count()) <= 1, page + ':' + action);
      const snapshot = ['best', 'brands', 'benchmark', 'suggested', 'diagnosis'].includes(page);
      if (await p.locator('.insights').count()) {
        await p.waitForSelector('.insights[data-cutoff]');
        if (page === 'benchmark') {
          await p.waitForSelector('.insights[data-cutoff]:not([data-loading])');
          assert.equal(await p.locator('.insights tbody tr').count(), 1);
          assert.match(await p.innerText('.insights tbody'), /BAG-101.*11\.00.*12\.00.*10\.50/s);
          if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
            await p.screenshot({ path: 'build/playwright/market-prices.png' });
          await p.click('.insights [data-act=insightFields]');
          await p.waitForSelector('[data-pick=benchmarkPrice]');
          await p.click('[data-act=insightFields][data-v=suggested]');
          await p.waitForSelector('[data-pick=suggestedPrice]');
          await p.click('[data-act=apiFields]');
          await p.waitForSelector('.insights[data-cutoff]:not([data-loading])');
          assert.equal(await p.locator('.insights tbody tr').count(), 1);
        }
        if (page === 'best') assert.equal(await p.locator('.insights tbody tr').count(), 1);
      }
      if (page === 'diagnosis') assert.equal(await p.evaluate(() => window.googleCalls.length), beforeTabs);
      const text = await p.innerText('#freshness');
      const daily = ['product', 'ad', 'pivot', 'region', 'placement', 'term', 'age'].includes(page);
      assert.match(
        text,
        page === 'tracking' ? /尚未导入原表格/ : snapshot
          ? /快照|周榜日期/
          : page === 'catalog'
            ? /快照 2027-01-13/
            : daily
              ? /2027-01-09 20:59:59/
              : /23:59:59/,
        page,
      );
      assert.doesNotMatch(await p.innerText('main'), /上次拉取|最近拉取/);
      if (daily) assert.match(text, /美西 .* 21:00 至 .* 20:59:59/);
      if (page === 'catalog') {
        await p.evaluate(() => {
          window.__local.gmc.products = Array.from({ length: 23 }, (_, i) => ({
            sku: `BAG-${101 + i}`, title: ['通勤托特包', '半月斜挎包', '经典手提包'][i % 3],
            brand: 'Demo', gcolor: ['黑色', '棕色', '米白色'][i % 3], price: '$129.00',
            sale: '$99.00', availability: '有货', shopping: '已批准',
          }));
        });
        await p.click('[data-act=sourceChoice][data-v=google]');
        await checkCatalogColumns(p);
        await p.click('[data-act=sourceChoice][data-v=shop]');
      }
      if (page === 'custom') {
        assert.equal(await p.locator('.query-row').count(), 5);
        const customButtons = (source) => p.locator(`.query-row [data-source="${source}"]`);
        assert.deepEqual(await customButtons('Google Ads').allTextContents(), ['广告表现', '商品广告', '投放分布', '搜索与受众']);
        assert.equal(await customButtons('GA4').count(), 4);
        assert.equal(await customButtons('GSC').count(), 2);
        assert.equal(await customButtons('GMC').count(), 5);
        if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
          await p.screenshot({ path: 'build/playwright/custom-options.png' });
        await p.click('[data-report="camp"]');
        assert.equal(await p.locator('#adLevel').count(), 0);
        await p.evaluate(() => { window.holdCampaign = true; });
        await p.click('#getFields');
        await p.waitForFunction(() => window.releaseCampaign);
        const pendingPanel = await p.locator('.fields').elementHandle();
        await p.click('[data-act=customReport][data-v=adGroup]');
        await p.waitForSelector('[data-pick="ad_group.name"]');
        await p.evaluate(() => { window.holdCampaign = false; window.releaseCampaign(); });
        await p.waitForFunction((panel) => panel.querySelector('#lines') !== null, pendingPanel);
        await pendingPanel.dispose();
        await p.click('[data-act=dates]');
        await p.click('[data-act=dateApply]');
        assert(await p.isChecked('[data-pick="ad_group.name"]'));
        await p.click('[data-act=customReport][data-v=ad]');
        await p.waitForSelector('[data-pick="ad_group_ad.ad.id"]');
        await p.click('[data-act=backCustom]');
        assert.equal(await p.locator('.query-row [aria-current]').getAttribute('data-report'), 'camp');
        await p.click('[data-report="term"]');
        await p.click('[data-act=customReport][data-v=gender]');
        await p.waitForSelector('[data-pick="ad_group_criterion.gender.type"]');
        p.once('dialog', (dialog) => dialog.accept('测试受众方案'));
        await p.click('#saveCustomProfile');
        await p.click('[data-act=backCustom]');
        await p.click('[data-act=openCustomProfile][data-v="0"]');
        await p.waitForSelector('[data-pick="ad_group_criterion.gender.type"]');
        assert.equal(await p.locator('.report-view [aria-pressed=true]').getAttribute('data-v'), 'gender');
        await p.click('[data-act=backCustom]');
        p.once('dialog', (dialog) => dialog.accept());
        await p.click('[data-act=deleteCustomProfile][data-v="0"]');
        await p.click('[data-source="Shopify"][data-report="sales"]');
        await p.waitForSelector('#shopFields:not([hidden])');
      }
      if (page === 'organic') {
        await p.click('[data-act=apiFields]');
        await p.click('#getFields');
        await p.locator('#freshness').filter({ hasText: '2027-01-09 23:59:59' }).waitFor();
        assert.equal(await p.getByRole('button', { name: '导出 CSV', exact: true }).count(), 0);
      }
    }
    if (team) {
      // Exercise the desktop-only chart controls without changing the persisted fixture.
      await p.evaluate(() => {
        const local = window.__local;
        const snapshot = structuredClone(window.__report);
        const report = structuredClone(snapshot);
        report.reports.hour = report.dates.slice(-12).map((date, i) => ({
          date, camp: 'Sample ' + i, device: '电脑', cost: i + 1, value: 0,
          clicks: 0, imps: 3, orders: 0,
        }));
        report.reports.adGroup = report.reports.hour.map((r, i) => ({
          ...r, adGroup: 'Group ' + i, orders: [1, 2, 1, 3, 2, 4, 2, 3, 4, 5, 3, 4][i],
          value: [7, 11, 12, 22, 16, 24, 19, 28, 26, 45, 35, 42][i],
        }));
        report.reports.ad = report.reports.adGroup.slice(0, 2).map((r, i) => ({ ...r, ad: 'Ad ' + i, adType: 'Test' }));
        report.catalog = [{ sku: 'TEST', spu: 'TEST', name: '测试手提包' }];
        report.ads = report.reports.hour.map((r) => ({ ...r, sku: 'TEST', network: 'SEARCH_PARTNERS' }));
        report.reports.placement = [{ date: report.dates.at(-32), camp: 'Sample 0', placement: 'example.invalid', imps: 10 }];
        local.placementDays = [report.reports.placement[0].date];
        local.replaceReport(report);
        window.restoreFixture = () => local.replaceReport(snapshot);
      });
      await navigate('camp');
      await p.selectOption('#unit', 'year');
      const tab = async (target) => {
        const button = p.locator(`[data-act=metricTab][data-v="${target}"]`);
        if (await button.getAttribute('aria-pressed') !== 'true') await button.click();
      };
      const tick = async (key, target = 'trends') => {
        await tab(target);
        await p.click(`dialog [data-field="${key}"][data-target="${target}"]`);
      };
      await p.click('[data-act=cols]');
      assert.equal(await p.locator('.metric-choices input').count(), 11);
      assert.equal(await p.locator('.metric-choices [data-target=cards]').count(), 11);
      if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
        await p.screenshot({path:'build/playwright/display-options.png'});
      await tick('clicks', 'cards');
      await tab('filters');
      assert.equal(await p.locator('#fl-device,#fl-adGroup,#fl-date,#fl-camp').count(), 0);
      await p.selectOption('#fl-month', { index: 1 });
      await tab('cards');
      assert(await p.isChecked('[data-field=clicks]'));
      await p.keyboard.press('Escape');
      await p.click('[data-act=cols]');
      assert(!await p.isChecked('[data-field=clicks]'));
      await tab('filters');
      assert.equal(await p.inputValue('#fl-month'), '');
      await tick('value');
      await tab('cols');
      await p.click('[data-act=metricApply]');
      assert.equal(await p.locator('.metric-tabs [aria-pressed=true]').getAttribute('data-v'), 'trends');
      await tick('cost');
      await p.click('[data-act=metricApply]');
      assert(await p.locator('#line svg path[fill="#107962"]').count() > 0, 'isolated annual point');
      assert.equal(await p.locator('.legend > div').count(), 11);
      assert(await p.locator('.legend').evaluate((el) =>
        el.firstElementChild.getBoundingClientRect().top >= el.getBoundingClientRect().top));
      await p.selectOption('#share', 'value');
      assert.equal(await p.locator('#pie svg').count(), 0);
      assert.match(await p.innerText('.donut'), /暂无可计算的占比/);
      await p.click('[data-act=cols]');
      await tab('trends');
      assert(await p.isChecked('[data-field=cost]'));
      assert(!await p.isChecked('[data-field=value]'));
      await tick('clicks', 'cards');
      await tick('roas');
      await tick('ctr');
      await p.click('[data-act=metricApply]');
      assert.equal(await p.locator('.kpi').count(), 5);
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      assert.equal(await p.locator('.trend-labels button').count(), 3);
      assert.equal(await p.locator('.kpi[aria-pressed=true]').count(), 2);
      await p.selectOption('#unit', 'date');
      const panels = await p.locator('.trend-panel svg').evaluateAll((svgs) => svgs.map((svg) => {
        const texts = [...svg.querySelectorAll('text')];
        const ticks = texts.filter((t) => t.textContent.includes('/')).map((t) => t.getCTM().e);
        const rows = (suffix) => texts.filter((t) => t.textContent.includes(suffix)).map((t) => t.getCTM().f);
        const dots = [...svg.querySelectorAll('path[fill="#107962"]')]
          .filter((dot) => dot.getCTM().a > 0).map((dot) => dot.getCTM().e);
        return { ticks, left: rows('$'), right: rows('×'), dots };
      }));
      assert(panels[0].ticks.length >= 2 && panels[0].dots.length > 0);
      assert.match(await p.innerText('.trend-labels'), /峰值/);
      assert(panels[0].dots.every((x) => panels[0].ticks.some((tick) => Math.abs(tick - x) < 0.1)));
      await navigate('adGroup');
      assert.match(await p.innerText('.list h2'), /广告组明细/);
      assert.match(await p.innerText('.list tbody'), /Group 9/);
      await p.click('.kpi[data-v=cost]');
      await p.click('.kpi[data-v=roas]');
      await p.click('.kpi[data-v=orders]');
      assert.equal(await p.locator('.kpi[aria-pressed=true]').count(), 4);
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      await p.click('[data-act=trendToggle]');
      await p.click('.kpi[data-v=value]');
      assert.equal(await p.locator('.trend-labels button').count(), 4);
      await p.click('[data-act=dates]');
      await p.fill('#periodDays', '12');
      await p.click('[data-act=dateApply]');
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      assert.equal(await p.locator('.trend-labels button').count(), 4);
      if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium') {
        await p.screenshot({ path: 'build/playwright/ads-tabs.png' });
        await p.locator('#heading .tabs').screenshot({ path: 'build/playwright/ads-menu.png' });
      }
      const originalSize = p.viewportSize();
      for (const width of [1024, 1366, 1920]) {
        await p.setViewportSize({ width, height: 768 });
        assert(await p.evaluate(() => {
          const tabs = [...document.querySelectorAll('#heading .tab')];
          const visible = [...document.querySelectorAll('.filters select, #localOptions button, #heading .tab')];
          return new Set(tabs.map((el) => el.offsetTop)).size === 1 && visible.every((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.left >= 0 && rect.right <= window.innerWidth;
          });
        }), `广告入口和筛选栏 ${width}px`);
      }
      await p.setViewportSize(originalSize);
      await p.click('.trend-labels [data-v=orders]');
      assert.equal(await p.locator('.kpi[aria-pressed=true]').count(), 3);
      await p.selectOption('#adGroup', { label: '返回系列汇总' });
      assert.match(await p.innerText('.list h2'), /系列明细/);
      await navigate('product');
      await p.click('[data-act=matrixView][data-v="1"]');
      assert.equal(await p.locator('.matrix').count(), 1);
      assert.equal(await p.locator('#content > .list').count(), 1);
      await p.click('[data-act=level][data-v=spu]');
      assert.equal(await p.locator('[data-act=level]').count(), 2);
      assert.equal(await p.locator('[data-act=filter]').count(), 0);
      assert.equal(await p.locator('[data-act=level][data-v=spu]').getAttribute('aria-pressed'), 'true');
      assert.equal(await p.locator('.matrix').count(), 0);
      await navigate('product');
      assert.equal(await p.locator('[data-act=level][data-v=spu]').getAttribute('aria-pressed'), 'true');
      await navigate('placement');
      await p.click('[data-act=cols]');
      assert.deepEqual(await p.locator('.metric-tabs button').allTextContents(), ['分组', '筛选']);
      await p.click('.mfoot [data-act=close]');
      assert.match(await p.innerText('#content'), /同期商品广告网络.*搜索合作伙伴/s);
      assert(await p.locator('[data-act=apiFields]').isVisible());
      if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
        await p.screenshot({ path: 'build/playwright/placement-summary.png' });
      await p.selectOption('#camp', 'Sample 1');
      assert.doesNotMatch(await p.innerText('#content'), /同期商品广告网络/);
      await p.click('[data-act=clearPlacement]');
      await p.click('[data-act=lastPlacement]');
      assert.match(await p.innerText('.list tbody'), /example.invalid/);
      assert.equal(await p.locator('[data-act=rowSearch]').count(), 0);
      await p.fill('#rowSearch', 'missing');
      await p.waitForSelector('[data-act=clearPlacement]');
      assert(await p.locator('#rowSearch').evaluate(e => e === document.activeElement));
      await p.fill('#rowSearch', 'example');
      await p.press('#rowSearch', 'Enter');
      assert.match(await p.innerText('.list tbody'), /example.invalid/);
      await p.fill('#rowSearch', '');
      await p.waitForSelector('.list tbody');
      await p.click('[data-act=dates]');
      await p.click('[data-act=period][data-v="28"]');
      await p.click('[data-act=dateApply]');
      await navigate('camp');
      await p.selectOption('#camp', 'Sample 0');
      await p.click('[data-act=cols]');
      await tab('filters');
      await p.selectOption('#fl-month', '2026-12');
      await p.click('[data-act=metricApply]');
      await p.selectOption('#adGroup', 'Group 0');
      assert.match(await p.innerText('.chips'), /2026-12/);
      await p.click('[data-act=unfilter][data-v=month]');
      assert.equal(await p.locator('.filters .current-level').getAttribute('id'), 'adGroup');
      assert.match(await p.innerText('.list h2'), /广告组明细/);
      assert.match(await p.innerText('.list tbody'), /Group 0/);
      await p.click('[data-act=apiFields]');
      await p.waitForSelector('[data-pick="ad_group.name"]');
      assert.equal(await p.inputValue('#adLevel'), 'adGroup');
      await p.selectOption('#adLevel', 'camp');
      await p.waitForSelector('[data-pick="campaign.name"]');
      assert.equal(await p.locator('[data-pick="ad_group.name"]').count(), 0);
      await p.click('[data-act=apiFields]');
      await navigate('ad');
      assert.equal(await p.locator('#ad option[value]').count(), 2);
      await p.click('[data-act=apiFields]');
      await p.waitForSelector('[data-pick="ad_group_ad.ad.id"]');
      await p.click('#getFields');
      await p.waitForSelector('[data-bar]');
      await p.check('[data-bar="metrics.clicks"]');
      assert.equal(await p.locator('[data-bar]:checked').count(), 2);
      await p.click('[data-act=apiFields]');
      await p.selectOption('#ad', 'Ad 0');
      assert.equal(await p.innerText('.kpi[data-v=cost] strong'), '$1.00');
      await p.selectOption('#camp', 'Sample 1');
      assert.equal(await p.inputValue('#adGroup'), '');
      assert.equal(await p.inputValue('#ad'), '');
      assert.equal(await p.innerText('.kpi[data-v=cost] strong'), '$2.00');
      await p.selectOption('#camp', 'Sample 2');
      assert.equal(await p.locator('.kpi').count(), 0);
      await p.selectOption('#camp', '');
      await navigate('camp');
      assert.equal(await p.locator('.kpi').count(), 5);
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      await p.click('.kpi[data-v=cost]');
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      assert.match(await p.innerText('#line'), /×/);
      assert.equal(await p.locator('.trend-labels button').count(), 2);
      await p.selectOption('#unit', 'date');
      await p.click('[data-act=cols]');
      await p.click('[data-act=metricTab][data-v=dims]');
      await tick('adGroup', 'dims');
      await p.click('[data-act=metricApply]');
      await p.click('.kpi[data-v=cost]');
      await navigate('hour');
      await navigate('camp');
      assert.match(await p.innerText('.dimrow'), /广告系列.*广告组/s);
      await p.click('[data-act=reset]');
      assert.equal(await p.locator('.dimrow').count(), 0);
      await p.click('[data-act=nav][data-v=source]');
      await p.evaluate(() => window.restoreFixture());
    }
    // While a refresh is pending, switching away and back must keep the old rows
    // and join the original request. A failed retry must not erase the last good data.
    if (!team) {
      await navigate('best');
      await p.waitForSelector('.insights tbody tr');
      const requests = () => p.evaluate(() => window.googleCalls.filter((url) => url.endsWith('/reports:search')).length);
      const before = await requests();
      await p.evaluate(() => { window.holdMarket = true; window.marketTitle = 'Updated bag'; });
      await p.click('[data-act=sync]');
      await p.waitForFunction(() => window.resumeMarket);
      assert(await p.locator('.insights[data-loading]').count());
      await navigate('brands');
      await navigate('best');
      await p.waitForSelector('.insights tbody tr');
      assert.match(await p.innerText('.insights'), /Test <bag>/);
      assert.doesNotMatch(await p.innerText('.insights'), /首次同步|正在读取/);
      await p.fill('#insightSearch', 'bag');
      await p.evaluate(() => { window.holdMarket = false; window.resumeMarket(); });
      await p.waitForFunction(() => !window.__local.googleBusy);
      await p.getByText('Updated bag', { exact: true }).waitFor();
      assert.equal(await p.inputValue('#insightSearch'), 'bag');
      assert.equal(await p.locator('.insights[data-loading]').count(), 0);
      assert.equal(await requests(), before + 1);
      await p.evaluate(() => { window.failMarket = true; });
      await p.click('[data-act=sync]');
      await p.locator('.insights').filter({ hasText: '更新失败' }).waitFor();
      assert.match(await p.innerText('.insights'), /Updated bag/);
      await p.evaluate(() => { window.failMarket = false; });
      await p.click('[data-act=sync]');
      await p.waitForFunction(() => !window.__local.googleBusy && !window.__local.error);
    }
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    await p.click('#googleKeys summary');
    await p.evaluate(() => {
      window.otherAccount = true;
    });
    await upload('wrongStore');
    await p.locator('#connection .problem').filter({ hasText: 'GMC 账号不同' }).waitFor();
    const savedId = (key = 'credential') =>
      p.evaluate(
        (key) =>
          new Promise((resolve) => {
            const open = indexedDB.open('mqx-local-v1');
            open.onsuccess = () => {
              const req = open.result.transaction('cache').objectStore('cache').get(key);
              req.onsuccess = () => {
                open.result.close();
                resolve(key === 'credential' ? req.result?.kid : req.result);
              };
            };
          }),
        key,
      );
    assert.equal(await savedId(), team ? undefined : 'first');
    await p.evaluate(() => {
      window.otherAccount = false;
    });
    await upload('replacement');
    await p.waitForSelector('#connection[open]', { state: 'detached' });
    assert.equal(await savedId(), 'replacement');
    await p.click('[data-v=source]');
    await p.click('.sourceDetails summary');
    await p.click('[data-act=connection]');
    await confirmReload('#purge');
    assert.deepEqual(await dashboard(), baseline);
    assert.equal(await savedId(), 'replacement');
    await p.reload();
    assert.deepEqual(await dashboard(), baseline);
    assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    // A network reconnect during a dialog must repair the gap once the dialog closes.
    await p.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('mqx-local-v1');
        open.onsuccess = () => {
          const tx = open.result.transaction('cache','readwrite');
          tx.objectStore('cache').delete('shop:sales:2026-12-18');
          tx.oncomplete = () => { open.result.close(); resolve(); };
          tx.onabort = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      });
      window.dispatchEvent(new Event('online'));
    });
    assert.equal(await p.evaluate(() => window.calls.length), 0);
    await p.click('#dismiss');
    await p.waitForFunction(() => window.calls.some(([action]) => action === 'sales') && !window.__local.auto);
    assert.equal(await p.evaluate(() => window.calls.filter(([action]) => action === 'sales').length), 1);
    await p.click('[data-act=keys]');
    await confirmReload('#switchStore');
    await p.waitForSelector('#startSync');
    assert.equal(await savedId(), undefined);
    assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
    if (team) {
      assert.equal(await savedId('skipImport'), true);
      await confirmReload('#restoreTeam');
      assert.deepEqual(await dashboard(), baseline);
      assert.equal(await savedId('skipImport'), undefined);
    }
  }
  console.log(
    'PASS: same dashboard and coverage, key replacement, mismatch rejection, purge, restart, switch and restore',
  );
}
