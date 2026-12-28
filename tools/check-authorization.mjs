import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, createCipheriv } from 'node:crypto';

// The browser fixture already supplies the Shopify bridge. No platform traffic is allowed.
export async function checkMatchingEditions(p) {
  const navigate = async (id) => {
    const link = p.locator(`[data-act=nav][data-v="${id}"]`).first();
    if (!await link.isVisible()) await link.locator('xpath=ancestor::details/summary').click();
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
            reportDate: { year: 2027, month: 1, day: 4 },
            brand: 'Example',
            title: window.marketTitle || 'Test <bag>',
            price: { amountMicros: '11000000', currencyCode: 'USD' },
          };
          return result({ results: query.includes('price_competitiveness') ? [] : [{ [view]: data }] });
        }
        if (url.includes('/googleAdsFields/')) return result({
          segments: ['segments.date', 'segments.device'], metrics: ['metrics.cost_micros', 'metrics.clicks'],
        });
        if (url.endsWith(':search')) {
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
    await p.waitForSelector('#shopLine svg');
    await p.waitForFunction(() => !window.__local.auto && !window.__local.shop.busy);
    await p.waitForFunction(() => !document.querySelector('main')?.innerText.includes('正在后台同步…'));
    assert.deepEqual(await p.locator('#keyInput,.stale,.problem').allTextContents(), []);
    return p.evaluate(() => ({
      code: window.__local.code,
      coverage: window.__local.shop.coverage,
      main: document.querySelector('main').innerText,
    }));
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
      'product',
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
      'suggested',
      'exposure',
      'diagnosis',
      'custom',
      'camp',
      'ad',
      'hour',
      'region',
      'placement',
      'term',
      'age',
      'pivot',
      'organic',
      'query',
      'page',
      'tracking',
      'source',
    ]) {
      await navigate(page);
      assert((await p.locator('#heading .tabs > *').count()) <= 4, page);
      assert.equal(await p.locator('#heading .tabs [data-v=adGroup]').count(), 0);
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
        if (page === 'benchmark') assert.match(await p.innerText('.insights'), /平台暂未返回数据/);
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
      if (page === 'custom') {
        assert.equal(await p.locator('.query-row').count(), 5);
        const group = p.locator('.report-group:has([data-report="ad"])');
        await group.locator('summary').click();
        assert(await group.locator('[data-report="ad"]').isVisible());
        await p.keyboard.press('Escape');
        assert(await group.locator('[data-report="ad"]').isHidden());
        await group.locator('summary').click();
        await group.locator('[data-report="camp"]').click();
        await p.waitForSelector('#adLevel');
        await p.selectOption('#adLevel', 'adGroup');
        await p.waitForSelector('[data-pick="ad_group.name"]');
        await p.click('[data-act=backCustom]');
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
        report.reports.adGroup = report.reports.hour.map((r, i) => ({ ...r, adGroup: 'Group ' + i }));
        report.reports.ad = report.reports.adGroup.slice(0, 2).map((r, i) => ({ ...r, ad: 'Ad ' + i, adType: 'Test' }));
        local.replaceReport(report);
        window.restoreFixture = () => local.replaceReport(snapshot);
      });
      await navigate('camp');
      await p.selectOption('#unit', 'year');
      const tick = (key) => p.click(`dialog [data-field="${key}"]`);
      await p.click('[data-act=cols]');
      await p.click('[data-act=metricTab][data-v=trends]');
      await tick('value');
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
      await tick('clicks');
      await p.click('[data-act=metricTab][data-v=trends]');
      await tick('roas');
      await tick('ctr');
      await p.click('[data-act=metricApply]');
      assert.equal(await p.locator('.kpi').count(), 5);
      assert.equal(await p.locator('.trend-panel svg').count(), 2);
      assert.equal(await p.locator('.trend-labels span').count(), 3);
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
      assert.deepEqual(panels[0].ticks, panels[1].ticks);
      assert.deepEqual(panels[0].left, panels[0].right);
      assert(panels[0].dots.every((x) => panels[0].ticks.some((tick) => Math.abs(tick - x) < 0.1)));
      assert.equal(await p.locator('.tabs [data-v=adGroup]').count(), 0);
      await p.selectOption('#camp', 'Sample 0');
      await p.selectOption('#adGroup', 'Group 0');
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
      assert.equal(await p.locator('#ad option').count(), 2);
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
      assert.equal(await p.locator('.trend-panel svg').count(), 2);
      await p.click('.kpi[data-v=cost]');
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      assert.match(await p.innerText('#line'), /×/);
      await p.selectOption('#unit', 'date');
      await p.click('[data-act=cols]');
      await p.click('[data-act=metricTab][data-v=dims]');
      await tick('adGroup');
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
