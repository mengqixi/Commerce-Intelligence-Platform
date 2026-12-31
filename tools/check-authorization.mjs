import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, createCipheriv, pbkdf2Sync } from 'node:crypto';
import { trendColor } from '../src/chart-colors.mjs';
const fixedCostColor = trendColor('cost');

export async function checkSearchPopup(p, input, field, count, verify) {
  const dialog = p.locator('.search-dialog[open]');
  const open = async () => {
    await p.click(input);
    await dialog.waitFor();
    if (field) await dialog.locator('select').selectOption(field);
  };
  await open();
  const boxes = dialog.locator('.search-values input');
  for (let i = 0; i < count; i++) await boxes.nth(i).check();
  await dialog.locator('[data-review]').click();
  assert.equal(await boxes.count(), count);
  if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
    await p.screenshot({path: 'build/playwright/multi-' + input.slice(1) + '.png'});
  await dialog.locator('[data-apply-results]').click();
  assert.equal(await p.getAttribute(input, 'placeholder'), '已选 ' + count + ' 项');
  await verify();
  await open();
  await dialog.locator('[data-clear-results]').click();
  await p.keyboard.press('Escape');
  await verify();
  await open();
  await dialog.locator('[data-clear-results]').click();
  await dialog.locator('[data-apply-results]').click();
  assert(!(await p.getAttribute(input, 'placeholder')).startsWith('已选'));
}

export async function checkNumberedChoices(labels) {
  const badges = await labels.evaluateAll(items => items.map(label => {
    const input = label.querySelector('input');
    const before = getComputedStyle(label, '::before');
    return { checked: input.checked, number: Number(label.dataset.order),
      single: getComputedStyle(input).opacity === '0' && getComputedStyle(label, '::after').content === 'none',
      visible: before.content === JSON.stringify(label.dataset.order) && parseFloat(before.height) >= 18 &&
        before.display !== 'none' && label.offsetWidth > 0 };
  }));
  assert(badges.length && badges.every(b => b.single && b.visible && b.checked === !!b.number));
  const numbers = badges.filter(b => b.checked).map(b => b.number).sort((a,b) => a-b);
  assert.deepEqual(numbers, numbers.map((_,i) => i+1));
}

async function checkCatalogColumns(p) {
  const dialog = p.locator('dialog.catalog-columns');
  const open = () => p.click('#selectFields');
  const selected = () => p.locator('#fieldResults th small').allTextContents();
  const before = await selected();
  assert.equal(before.length, 7);
  assert(await dialog.isHidden());
  await checkSearchPopup(p, '#searchRows', 'sku', 2, async () => {
    assert.equal(await p.locator('#lines tbody tr').count(), 2);
  });
  // Across searches, retain both IDs. A second field must narrow them, not add rows.
  await p.click('#searchRows');
  const picker = p.locator('.search-dialog[open]');
  for (const id of ['BAG-101', 'BAG-102']) {
    await picker.locator('input[type=search]').fill(id);
    await picker.locator('[data-all-results]').click();
  }
  await picker.locator('select').selectOption('gcolor');
  await picker.locator('.search-values label').filter({hasText:'黑色'}).click();
  await picker.locator('[data-apply-results]').click();
  assert.equal(await p.locator('#lines tbody tr').count(), 1);
  assert.match(await p.innerText('#lines tbody'), /BAG-101/);
  await p.click('[data-act=sourceChoice][data-v=google]');
  await p.waitForSelector('#lines tbody tr');
  assert.equal(await p.locator('#lines tbody tr').count(), 1);
  await p.click('#searchRows');
  await picker.locator('[data-review]').click();
  assert.equal(await picker.locator('input:checked').count(), 3);
  await picker.locator('[data-clear-results]').click();
  await picker.locator('[data-apply-results]').click();
  await open();
  assert(await dialog.isVisible());
  assert(await p.locator('#fieldResults table').isVisible());
  assert.equal(await dialog.locator('[data-pick]').count(), 13);
  await checkNumberedChoices(dialog.locator('label[data-order]'));
  if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium') {
    await p.locator('#toast.show').waitFor({ state: 'hidden' });
    await p.screenshot({ path: 'build/playwright/catalog-columns.png' });
  }
  await p.fill('#findField', '品牌');
  assert.equal(await dialog.locator('[data-pick]').count(), 1);
  await p.check('[data-pick=brand]');
  assert.equal(await dialog.locator('label:has([data-pick=brand])').getAttribute('data-order'), '8');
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
  const grid = p.locator('#lines .report-grid');
  await grid.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await p.waitForFunction(() => document.querySelectorAll('#lines tbody tr').length === 23);
  assert.equal(new Set(await grid.locator('tbody tr').allTextContents()).size, 23);
  const top = await grid.evaluate(el => el.scrollTop);
  await p.evaluate(() => window.__local.refreshImages());
  assert.equal(await grid.evaluate(el => el.scrollTop), top);
  await grid.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await p.waitForFunction(() => document.querySelector('#lines .report-pager input').value === '2');
  if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
    await p.locator('.fields').screenshot({ path: 'build/playwright/continuous-catalog.png' });
  await grid.evaluate(el => { el.scrollTop = 0; });
  await p.waitForFunction(() => document.querySelector('#lines .report-pager input').value === '1');
  await p.click('#lines [data-step=next]');
  await open();
  await p.check('[data-pick=brand]');
  await p.evaluate(() => window.__local.refreshImages());
  await checkNumberedChoices(dialog.locator('label[data-order]'));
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
    const parent = { region: 'hour', placement: 'hour', age: 'term', gender: 'term', brands: 'best', diagnosis: 'exposure', page: 'query' }[id];
    if (parent) {
      const level = p.locator(`.report-view [data-v="${id}"], [data-act=adDimension][data-v="${id}"]`);
      if (!await level.isVisible()) await navigate(parent);
      await level.click();
      return;
    }
    const link = p.locator(`[data-act=nav][data-v="${id}"]`).first();
    assert(await link.isVisible(), id);
    await link.click();
    if (id === 'camp' && await p.locator('#adGroup option[data-parent=camp]').count() &&
        await p.getAttribute('body','data-page') !== 'camp')
      await p.selectOption('#adGroup', { label: '返回系列汇总' });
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
  const password = randomBytes(24).toString('hex'), salt = randomBytes(16),
    key = pbkdf2Sync(password, salt, 600000, 32, 'sha256'),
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
        if (sessionStorage.getItem('failCachedRefresh') && (url.endsWith('/query') || url.includes('/products?')))
          return { ok: false, status: 403, json: async () => ({ error: { status: 'PERMISSION_DENIED' } }) };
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
          segments: ['segments.date', 'segments.device', ...(url.endsWith('shopping_performance_view') ? [
            'segments.product_brand', 'segments.product_custom_attribute0', 'segments.product_category_level3',
            'segments.product_type_l5', 'segments.product_condition', 'segments.product_store_id', 'segments.day_of_week'] : [])],
          metrics: ['metrics.cost_micros', 'metrics.clicks', 'metrics.cost_of_goods_sold_micros'],
        });
        if (url.endsWith(':search')) {
          const { query } = JSON.parse(options.body);
          if (window.testAdBars && query.includes(' FROM ad_group_ad ')) return result({results: [1,2].map(i => ({
            segments: {date:'2027-01-08'}, adGroupAd:{ad:{id:String(i)}}, metrics:{costMicros:'1000000',clicks:i},
          }))});
          if (window.testProductFields && query.includes(' FROM shopping_performance_view ')) {
            window.productQuery = query;
            return result({ results: [{
              segments: { date: '2027-01-08', productItemId: 'BAG-101', productBrand: 'Example',
                productCategoryLevel3: 'productCategoryConstants/LEVEL3~123', productCondition: 'NEW' },
              metrics: {costMicros: '3500000', clicks: '0'},
            }] });
          }
          if (query.includes(' FROM product_category_constant ')) return result({results: [{productCategoryConstant: {
            resourceName: 'productCategoryConstants/LEVEL3~123', localizations: [{languageCode:'zh', regionCode:'CN', value:'手提包'}],
          }}]});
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
        if (url.endsWith('/metadata')) {
          const fields = (names) => names.map((apiName) => ({ apiName, uiName: apiName }));
          return result({
            dimensions: fields(['sessionDefaultChannelGroup', 'sessionSourceMedium', 'landingPage', 'deviceCategory']),
            metrics: fields(['activeUsers', 'newUsers', 'sessions', 'engagedSessions', 'engagementRate',
              'bounceRate', 'screenPageViews', 'ecommercePurchases', 'purchaseRevenue']),
          });
        }
        if (url.endsWith(':checkCompatibility')) return result({});
        if (url.endsWith(':runReport')) {
          const { dimensions, metrics } = JSON.parse(options.body);
          const combinations = {
            'landingPage,deviceCategory': [['/bags', 'mobile'], ['/bags', 'desktop']],
            'sessionDefaultChannelGroup,sessionSourceMedium': [['Organic Search', 'bing / organic'], ['Organic Search', 'google / organic']],
          }[dimensions.map((d) => d.name).join(',')] || [];
          return result({
            metadata: { currencyCode: 'USD', timeZone: 'America/Los_Angeles' },
            rows: combinations.map((pair, i) => ({
              dimensionValues: pair.map((value) => ({ value })),
              metricValues: metrics.map(({ name }) => ({ value: name.endsWith('Rate') ? ['0.11', '0.9'][i] : String(i + 1) })),
            })),
          });
        }
        if (url.endsWith('/query')) return result({ rows: [] });
        throw Error('Unrecognized fixture request');
      };
      if (sessionStorage.getItem('teamTest')) {
        window.__team = true;
        if (mac) {
          window.webkit.messageHandlers.teamResource = {
            postMessage: async (key) => key === 'teamPackage'
              ? { ...boot.teamPackage, teamPasswords: boot.teamPasswords } : boot[key],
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
        teamPasswords: JSON.stringify({ startMonth: '2027-01', admin: 'fixture-admin', fallback: password,
          passwords: [{month: '2027-01', password: 'fixture-month'}] }),
        teamPackage: { iv: iv.toString('base64'), box: box.toString('base64'),
          salt: salt.toString('base64'), deviceKey: randomBytes(32).toString('base64') },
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
    await p.waitForSelector('#side [data-v=home]');
    if (await p.getAttribute('body', 'data-page') === 'source') await p.click('#side [data-v=home]');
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
  let baseline, teamLoginPassword = password;
  const teamAdminPassword = 'fixture-admin';
  for (const team of [false, true]) {
    if (team)
      await p.evaluate(() => {
        sessionStorage.setItem('teamTest', '1');
        sessionStorage.setItem('holdGoogle', '1');
      });
    await p.reload();
    if (!team) {
      await p.waitForSelector('#startSync');
      assert.equal(await p.locator('#teamLogin').count(), 0);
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
      await p.waitForSelector('#teamPassword');
      await p.fill('#teamPassword', 'invalid');
      await p.press('#teamPassword', 'Enter');
      await p.waitForSelector('#teamLogin [role=alert]:not(:empty)');
      assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
      await p.fill('#teamPassword', password); // fallback cannot replace the current monthly password
      await p.press('#teamPassword', 'Enter');
      await p.waitForSelector('#teamLogin [role=alert]:not(:empty)');
      assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
      assert.equal(await p.locator('#shopLine,#keyInput,#shopOpen').count(), 0);
      await p.click('#changeTeamPassword');
      await p.fill('#teamMasterPassword', 'fixture-month'); // monthly login cannot change the password
      await p.fill('#teamNewPassword', 'team-change-1');
      await p.fill('#teamConfirmPassword', 'team-change-1');
      await p.click('#teamPasswordChange button.primary');
      await p.waitForSelector('#teamPasswordChange [role=alert]:not(:empty)');
      assert.equal(await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('mqx-team-password-v1-')).length), 0);
      await p.fill('#teamMasterPassword', teamAdminPassword);
      await p.fill('#teamNewPassword', 'team-change-1');
      await p.fill('#teamConfirmPassword', 'team-change-1');
      await p.click('#teamPasswordChange button.primary');
      await p.waitForSelector('#teamLogin [role=alert]:has-text("密码已修改")');
      assert.equal(await p.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('mqx-team-password-v1-')).length), 1);
      const passwordCheck = await p.evaluate(async ({ packageSalt, password, nextPassword }) => {
        const b64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
        const keyName = `mqx-team-password-v1-${btoa(String.fromCharCode(...b64(packageSalt)))}`;
        const record = JSON.parse(localStorage.getItem(keyName));
        const tryPassword = async value => {
          const source = await crypto.subtle.importKey('raw', new TextEncoder().encode(value), 'PBKDF2', false, ['deriveBits']);
          const raw = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(record.salt), iterations: 600000 }, source, 256);
          try {
            await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(record.iv) }, await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']), b64(record.data));
            return true;
          } catch { return false; }
        };
        return { old: await tryPassword(password), next: await tryPassword(nextPassword) };
      }, { packageSalt: salt.toString('base64'), password, nextPassword: 'team-change-1' });
      assert.deepEqual(passwordCheck, { old: false, next: true });
      await p.fill('#teamPassword', password);
      await p.click('#teamLogin button.primary');
      await p.waitForFunction(() => document.querySelector('#teamLogin [role=alert]')?.textContent.includes('密码不正确'));
      await p.click('#changeTeamPassword');
      await p.fill('#teamMasterPassword', teamAdminPassword);
      await p.fill('#teamNewPassword', 'team-change-2');
      await p.fill('#teamConfirmPassword', 'team-change-2');
      await p.click('#teamPasswordChange button.primary');
      await p.waitForSelector('#teamLogin [role=alert]:has-text("密码已修改")');
      teamLoginPassword = 'team-change-2';
      await p.fill('#teamPassword', teamLoginPassword);
      await p.click('#teamLogin button');
      await p.waitForSelector('#freshness .sourceList');
      await p.waitForFunction(() => window.resumeGoogle?.length > 0);
      assert(await p.locator('[data-act=sync]').isDisabled());
      await p.click('[data-v=tracking]');
      assert.deepEqual(await p.locator('[data-track]').allTextContents(), ['每日店铺数据', '每日链接单品数据', '漏斗分析']);
      await p.click('[data-v=productTraffic]');
      assert.equal(await p.locator('#top h1').innerText(), '产品流量数据');
      assert.equal(await p.locator('[data-track]').count(), 0);
      assert.equal(await p.locator('.trackList thead tr:last-child th').count(), 20);
      await p.evaluate(() => {
        sessionStorage.removeItem('holdGoogle');
        window.resumeGoogle.forEach((resolve) => resolve());
      });
      await p.waitForFunction(() => !window.__local.auto);
      assert(await p.locator('[data-v=productTraffic][aria-current=page]').isVisible());
      assert(await p.locator('#trackImport').isVisible());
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
      // Simulate two valid old days, one before PT conversion and one without group attributes.
      await p.evaluate(async () => {
        const date = '2026-11-05';
        const rows = Object.fromEntries(['site', 'hour', 'adGroup', 'ad', 'ads', 'region', 'placement',
          'term', 'age', 'gender', 'organic', 'query', 'page'].map((key) => [key, []]));
        for (const key of ['term', 'age', 'gender']) rows[key].push({ date, camp: 'Legacy', [key]: 'sample' });
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rows)));
        const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
        const request = indexedDB.open('mqx-local-v1');
        await new Promise((ok, fail) => {
          request.onerror = () => fail(request.error);
          request.onsuccess = () => {
            const tx = request.result.transaction('cache', 'readwrite');
            const store = tx.objectStore('cache');
            store.get('manifest').onsuccess = ({ target }) => {
              const manifest = target.result;
              delete manifest.index['2026-12-11'].groupsPT;
              manifest.index[date].hash = hash;
              store.put({ date, rows, hash }, date);
              store.put(manifest, 'manifest');
            };
            tx.oncomplete = () => {
              request.result.close();
              window.repairQueries = [];
              ok();
            };
            tx.onabort = () => fail(tx.error);
          };
        });
      });
      await p.click('[data-act=sync]');
      await p.waitForFunction(() => !window.__local.googleBusy && window.repairQueries.length);
      assert.deepEqual(await dashboard(), view);
      const repaired = await p.evaluate(() => window.repairQueries.filter(q => !q.includes('FROM customer')));
      assert.equal(repaired.length, 4);
      assert(repaired.some(q => /FROM ad_group .*BETWEEN '2026-12-11' AND '2026-12-12'/.test(q)));
      for (const name of ['search_term_view', 'age_range_view', 'gender_view'])
        assert(repaired.some(q => q.includes('ad_group.id, ad_group.name') &&
          q.includes(`FROM ${name} `) && q.includes("BETWEEN '2026-11-05' AND '2026-11-05'")));
      await p.evaluate(() => { window.repairQueries = []; });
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
      assert(!await p.evaluate(() => window.repairQueries.some(q => q.includes('2026-11-05'))));
      assert(await p.evaluate(() => window.googleCalls.some((url) => url.includes('runReport'))));
      // When a refresh fails, the old cache must not count as a successful retry.
      await p.evaluate(async () => {
        sessionStorage.setItem('failCachedRefresh', '1');
        // Simulate the first launch after a previous day's successful update.
        await new Promise((resolve,reject) => {
          const req = indexedDB.open('mqx-local-v1');
          req.onsuccess = () => {
            const tx = req.result.transaction('cache','readwrite');
            tx.objectStore('cache').delete('startup-sync-pt-v1');
            tx.oncomplete = () => { req.result.close(); resolve(); };
            tx.onabort = () => reject(tx.error);
          };
        });
      });
      await p.reload();
      await p.waitForFunction(() => window.__local?.googleFailed && window.__local.merchantError && !window.__local.auto);
      assert.equal(await p.evaluate(() => window.__local.code), view.code);
      await p.evaluate(() => { window.googleCalls = []; });
      await p.click('[data-act=sync]');
      await p.waitForSelector('[data-act=sync]:enabled');
      const retried = await p.evaluate(() => ({
        daily: window.googleCalls.some(url => url.endsWith('/query')),
        gmc: window.googleCalls.some(url => url.includes('/products?')),
        failed: !!window.__local.error,
      }));
      assert.deepEqual(retried, { daily: true, gmc: true, failed: true });
      await p.evaluate(() => {
        sessionStorage.removeItem('failCachedRefresh');
        window.googleCalls = [];
        window.dispatchEvent(new Event('online'));
      });
      assert.equal(await p.evaluate(() => window.googleCalls.length), 0);
      await p.click('[data-act=sync]');
      await p.waitForFunction(() => !window.__local.auto && !window.__local.googleBusy && !window.__local.error);
      assert(await p.evaluate(() => !window.__local.merchantError && !window.__local.googleFailed &&
        window.googleCalls.some(url => url.endsWith('/query')) && window.googleCalls.some(url => url.includes('/products?'))));
      assert.deepEqual(await dashboard(), view);
    }
    if (team) assert.deepEqual(view, baseline);
    else baseline = view;
    const beforeTabs = await p.evaluate(() => window.googleCalls.length);
    const nav = await p.locator('#side .nav').allTextContents();
    assert.equal(nav.length, 10);
    assert.deepEqual(nav.slice(-5, -2), ['SEO 自然搜索分析', '产品流量数据', '自定义数据查询']);
    assert.equal(new Set(nav).size, nav.length);
    assert.deepEqual(nav.slice(-2), ['原表格', '数据来源']);
    for (const page of [
      'home',
      'orders',
      'sales',
      'catalog',
      'site',
      'channels',
      'arrivals',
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
      'productTraffic',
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
      if (['brands', 'diagnosis', 'page'].includes(page))
        assert.equal(await p.locator('.report-view [aria-pressed=true]').getAttribute('data-v'), page);
      if (['camp', 'adGroup', 'ad', 'product', 'hour', 'region', 'placement', 'term', 'age'].includes(page)) {
        assert.equal(await p.innerText('#top h1'), '广告分析');
        assert.equal(await p.locator('.filters #adGroup').count(), 1);
        assert(await p.locator('.filters #adGroup').isVisible());
        const menu = p.locator('#heading .tabs');
        assert.deepEqual(await menu.locator('button').allTextContents(), ['广告表现', '商品广告', '投放分布', '搜索与受众']);
        const parent = { adGroup: 'camp', ad: 'camp', region: 'hour', placement: 'hour', age: 'term' }[page] || page;
        assert.equal(await menu.locator('[aria-pressed=true]').getAttribute('data-v'), parent);
        assert.equal(await p.locator('.report-view').count(), 0);
        if (['hour', 'term'].includes(page)) {
          assert.equal(await p.locator('.ad-report').count(), 1);
          assert.deepEqual(await p.locator('.ad-report [data-act=adDimension]').allTextContents(),
            page === 'hour' ? ['投放时段', '投放地区', '展示位置'] : ['付费搜索词', '受众年龄', '受众性别']);
          assert.equal(await p.locator('.ad-report [aria-pressed=true]').getAttribute('data-v'), page);
          const original = p.viewportSize();
          for (const width of [1100, 1280, 1440]) {
            await p.setViewportSize({ width, height: 820 });
            const aligned = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
              [...document.querySelectorAll('.filters > *, .ad-report .boxhead button')].every((el) =>
                el.getBoundingClientRect().right <= innerWidth));
            assert(aligned, `${page} filters at ${width}`);
          }
          await p.setViewportSize(original);
        }
        if (parent === 'camp') {
          assert.deepEqual(await p.locator('.filters select').evaluateAll((nodes) => nodes.map((el) => el.id)), ['device', 'camp', 'adGroup', 'ad']);
          assert.equal(await p.locator('[data-act=reportView]').count(), 0);
        }
        if (page === 'age') {
          assert.equal(await p.locator('#aud').count(), 0);
          await navigate('gender');
          await p.click('[data-act=apiFields]');
          await p.waitForSelector('[data-pick="ad_group_criterion.gender.type"]');
          assert.equal(await p.locator('[data-pick="ad_group.name"],[data-pick="ad_group.id"]').count(), 2);
          await p.click('[data-act=apiFields]');
          assert(await p.locator('[data-act=adDimension][data-v=gender][aria-pressed=true]').isVisible());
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
      if (page === 'home') {
        if (await p.locator('#localOptions').count()) {
          assert.deepEqual(await p.locator('#localOptions button').allTextContents(), ['筛选与显示']);
          assert.equal(await p.locator('#localOptions [data-act=apiFields]').count(), 0);
        }
        if (await p.locator('.home-detail').count()) assert.equal(await p.locator('.home-detail').count(), 1);
      }
      for (const action of ['dims', 'cols', 'reset', 'apiFields'])
        assert((await p.locator(`#content [data-act="${action}"]`).count()) <= 1, page + ':' + action);
      const snapshot = ['best', 'brands', 'benchmark', 'suggested', 'diagnosis'].includes(page);
      if (await p.locator('.insights').count()) {
        await p.waitForSelector('.insights[data-cutoff]');
        if (page === 'arrivals' || page === 'channels') {
          const visits = page === 'arrivals';
          assert.equal(await p.locator('.report-view').count(), 0);
          assert.equal(await p.locator('.insights table').count(), 1);
          const headers = await p.locator('.insights th').allTextContents();
          assert.equal(headers.length, 11);
          assert.deepEqual(headers.slice(0, 2), visits ? ['着陆页', '设备'] : ['流量渠道', '来源与媒介']);
          const rows = p.locator('.insights tbody tr');
          assert.equal(await rows.count(), 2);
          await checkSearchPopup(p, '#insightSearch', visits ? 'deviceCategory' : 'sessionSourceMedium', 1,
            async () => assert.equal(await rows.count(), 1));
          assert.deepEqual((await rows.first().locator('td').allTextContents()).slice(0, 3),
            visits ? ['/bags', '电脑', '2'] : ['Organic Search', 'google / organic', '2']);
          await p.fill('#insightSearch', visits ? '手机' : 'bing');
          assert.equal(await rows.count(), 1);
          assert.equal(await rows.locator('td').nth(2).innerText(), '1');
          await p.fill('#insightSearch', '');
          assert.equal(await rows.count(), 2);
          await p.click('.insights [data-column="6"]');
          assert.equal(await rows.first().locator('td').nth(6).innerText(), '11.00%');
          await p.click('.insights [data-column="6"]');
          assert.equal(await rows.first().locator('td').nth(6).innerText(), '90.00%');
        }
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
        ['tracking', 'productTraffic'].includes(page) ? /尚未导入原表格/ : snapshot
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
        for (const [id, legacy, primary, secondary] of [
          ['channels', 'origins', 'sessionDefaultChannelGroup', 'sessionSourceMedium'],
          ['arrivals', 'devices', 'landingPage', 'deviceCategory'],
        ]) {
          await p.click(`[data-report="${id}"]`);
          await p.waitForSelector(`[data-pick="${secondary}"]:checked`);
          assert(await p.isChecked(`[data-pick="${primary}"]`));
          assert.equal(await p.locator('#fieldList input:checked').count(), 11);
          await p.click('#getFields');
          await p.waitForSelector('#lines tbody tr');
          assert.equal(await p.locator('#lines tbody tr').count(), 2);
          await p.click(`[data-act=customReport][data-v="${legacy}"]`);
          await p.waitForSelector(`[data-pick="${secondary}"]:checked`);
          assert(!await p.isChecked(`[data-pick="${primary}"]`));
          await p.click('[data-act=backCustom]');
        }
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
          date, camp: 'Sample ' + i, device: '电脑', hour: String(i + 10) + ':00', cost: i + 1, value: 0,
          clicks: 0, imps: 3, orders: 0,
        }));
        report.reports.adGroup = report.reports.hour.map((r, i) => ({
          ...r, adGroup: 'Group ' + i, orders: [1, 2, 1, 3, 2, 4, 2, 3, 4, 5, 3, 4][i],
          value: [7, 11, 12, 22, 16, 24, 19, 28, 26, 45, 35, 42][i],
        }));
        report.reports.ad = report.reports.adGroup.slice(0, 2).map((r, i) => ({ ...r, ad: 'Ad ' + i, adType: 'Test' }));
        report.catalog = [{ sku: 'TEST', spu: 'TEST', name: '测试手提包' }];
        report.ads = report.reports.adGroup.map((r) => ({ ...r, sku: 'TEST', network: 'SEARCH_PARTNERS' }));
        report.ads.push({ ...report.ads.at(-1), adGroup: '未提供广告组', cost: 5 });
        report.reports.placement = [{ date: report.dates.at(-32), camp: 'Sample 0', placement: 'example.invalid', imps: 10 }];
        const sample = report.reports.adGroup.at(-1);
        report.reports.adGroup.push({ ...sample, adGroup: 'Other', cost: 5 });
        report.reports.region = [{ ...sample, region: 'California' }];
        report.reports.groupRegion = [{ ...sample, region: 'Texas' }];
        report.reports.term = [{ ...sample, term: 'tote <bag>' }];
        report.reports.age = [{ ...sample, age: '25–34' }];
        report.reports.gender = [{ ...sample, gender: '女性' }];
        local.placementDays = [report.reports.placement[0].date];
        local.replaceReport(report);
        window.restoreFixture = () => local.replaceReport(snapshot);
      });
      await navigate('camp');
      assert.equal(await p.locator('[data-act=trendToggle]').count(), 0);
      assert(await p.locator('.trend-panel svg').isVisible());
      await p.selectOption('#camp', 'Sample 11');
      await p.click('[data-act=openGroups]');
      assert.equal(await p.locator('[data-act=openGroup]').count(), 2);
      assert.equal(await p.innerText('.kpi[data-v=cost] strong'), '$17.00');
      await p.locator('tr[data-act=detail]').filter({ hasText: 'Other' }).locator('[data-act=openGroup]').click();
      assert.equal(await p.inputValue('#adGroup'), 'Other');
      assert.equal(await p.innerText('.kpi[data-v=cost] strong'), '$5.00');
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      await p.click('.ad-back');
      assert.equal(await p.locator('[data-act=openGroup]').count(), 2);
      await p.click('.ad-back');
      assert.equal(await p.inputValue('#camp'), 'Sample 11');
      assert.equal(await p.innerText('.kpi[data-v=cost] strong'), '$12.00');
      await p.selectOption('#camp', '');
      await navigate('hour');
      const body = p.locator('.ad-report .list tbody');
      const dimension = (key) => p.click('[data-act=adDimension][data-v='+key+']');
      assert.match(await p.innerText('#freshness'), /23:59:59/);
      assert.equal(await p.locator('.ad-report table').count(), 1);
      assert.equal(await p.locator('.ad-bars.hours .ad-bar').count(), 24);
      const hourBars = p.locator('.ad-bars.hours .ad-bar');
      const amounts = () => p.locator('.hour-values b').allTextContents();
      await hourBars.nth(0).hover();
      assert.deepEqual(await amounts(), ['—','—']);
      await hourBars.nth(10).hover();
      assert.deepEqual(await amounts(), ['3','0']);
      await p.click('#hourMetrics');
      await p.click('dialog[open] [data-bulk]');
      assert.equal(await p.locator('.hour-options :checked').count(), 7);
      await p.click('dialog[open] [data-bulk]');
      assert(await p.isDisabled('[data-act=applyHours]'));
      await p.keyboard.press('Escape');
      assert.equal(await hourBars.first().locator('i').count(),2);
      await p.click('#hourMetrics');
      await p.check('.hour-options input[value=cost]');
      await p.click('[data-act=applyHours]');
      await hourBars.nth(21).focus();
      assert.deepEqual(await amounts(), ['3','0','$12.00']);
      await p.keyboard.press('ArrowLeft');
      assert.deepEqual(await amounts(), ['3','0','$11.00']);
      assert.match(await body.innerText(), /10:00/);
      await p.click('.ad-report [data-step=next]');
      assert.match(await body.innerText(), /21:00/);
      await p.click('[data-act=sort][data-v=cost]');
      assert.match(await body.locator('tr').first().innerText(), /21:00/);
      await dimension('region');
      assert.match(await body.innerText(), /California/);
      assert.match(await p.innerText('#freshness'), /20:59:59/);
      assert.equal(await p.locator('.ad-report .pager').count(), 1);
      await dimension('hour');
      await p.selectOption('#camp', 'Sample 11');
      assert.equal(await body.locator('tr[data-act=detail]').count(), 1);
      assert.deepEqual(await p.locator('#adGroup option').allTextContents(), ['全部广告组', 'Group 11', 'Other']);
      await p.selectOption('#adGroup', 'Other');
      assert.equal(await hourBars.first().locator('i').count(),3);
      await p.click('#hourMetrics');
      await p.uncheck('.hour-options input[value=imps]');
      await p.uncheck('.hour-options input[value=clicks]');
      await p.click('[data-act=applyHours]');
      assert.equal(await hourBars.first().locator('i').count(),1);
      assert.match(await p.innerText('.ad-bars'), /\$5\.00/);
      assert.match(await body.innerText(), /\$5\.00/);
      await dimension('region');
      assert.match(await p.innerText('.ad-report'), /没有匹配/);
      await dimension('placement');
      assert.match(await p.innerText('.ad-report'), /不支持广告组/);
      await dimension('hour');
      await p.click('[data-act=trendToggle]');
      assert(await p.locator('.heat').isVisible());
      assert.match(await p.locator('.heat button:enabled').getAttribute('title'), /\$5\.00/);
      const beforeResize = p.viewportSize();
      for (const width of [1100, 1280, 1440]) {
        await p.setViewportSize({ width, height: 820 });
        assert(await p.evaluate(() => {
          const { top, right } = document.querySelector('.filters .reset').getBoundingClientRect();
          return Math.abs(top - document.querySelector('#adGroup').getBoundingClientRect().top) < 10 && right <= innerWidth;
        }), `hour controls at ${width}`);
      }
      await p.setViewportSize(beforeResize);
      await p.selectOption('#adGroup', 'Group 11');
      await dimension('region');
      assert.equal(await p.inputValue('#camp'), 'Sample 11');
      assert.equal(await p.inputValue('#adGroup'), 'Group 11');
      assert.match(await body.innerText(), /Texas/);
      assert.match(await p.innerText('.ad-bars.ranked'), /Texas/);
      await dimension('placement');
      assert.doesNotMatch(await p.innerText('#content'), /同期商品广告网络/);
      await p.selectOption('#camp', 'Sample 0');
      assert.equal(await p.inputValue('#adGroup'), '');
      await p.click('[data-act=reset]');
      await navigate('term');
      await p.selectOption('#camp', 'Sample 11');
      await p.selectOption('#adGroup', 'Other');
      assert.equal(await p.locator('.ad-none').count(), 1);
      await p.selectOption('#adGroup', 'Group 11');
      assert.match(await body.innerText(), /tote <bag>/);
      await p.fill('#rowSearch', '女性');
      await p.waitForSelector('.ad-none');
      for (const [key, label] of [['gender','女性'], ['age','25–34'], ['term','tote <bag>']]) {
        await dimension(key);
        assert.equal(await p.inputValue('#adGroup'), 'Group 11');
        if (key === 'term') {
          assert.equal(await p.inputValue('#rowSearch'), '女性');
          await p.fill('#rowSearch', '');
          await p.waitForSelector('.ad-report tbody');
        }
        else assert.equal(await p.locator('#rowSearch').count(), 0);
        assert.match(await body.innerText(), /\$12\.00/);
        assert((await p.innerText('.ad-bars')).includes(label));
        assert.equal(await p.locator('.ad-report table').count(), 1);
      }
      await p.click('[data-act=reset]');
      await navigate('product');
      assert(await p.isDisabled('.trend-period [data-period=previous]'));
      assert.equal(await p.locator('#compare').count(), 0);
      await p.click('[data-act=apiFields]');
      await p.waitForSelector('[data-pick="segments.product_brand"]');
      await p.click('#findField');
      await p.check('.api-choices [data-pick="segments.product_brand"]');
      await p.click('.api-choices [data-cancel]');
      assert(!await p.isChecked('[data-pick="segments.product_brand"]'));
      await p.click('#findField');
      assert.doesNotMatch(await p.innerText('#fieldList'), /自定义字段/);
      await p.fill('#findField','商品品牌');
      assert.deepEqual(await p.locator('#fieldList .field-pair small').allTextContents(), ['segments.product_brand']);
      await p.check('[data-pick="segments.product_brand"]');
      await p.fill('#findField','product_type_l5');
      assert.equal(await p.innerText('#fieldList .field-pair b'), '商品五级类型');
      await p.fill('#findField','商品类目');
      await p.check('[data-pick="segments.product_category_level3"]');
      await p.click('.api-choices [data-confirm]');
      await p.fill('#findField','');
      await p.check('[data-pick="segments.product_condition"]');
      await p.check('[data-pick="segments.product_custom_attribute0"]');
      await p.evaluate(() => { window.testProductFields = true; });
      await p.click('#getFields');
      await p.waitForSelector('#lines');
      const added = ['segments.product_brand', 'segments.product_category_level3',
        'segments.product_condition', 'segments.product_custom_attribute0'];
      const dims = ['segments.date','segments.product_item_id'], metrics = ['metrics.cost_micros','metrics.clicks'];
      const expected = [...dims, ...metrics, ...added];
      const queryColumns = [...dims, ...added, ...metrics];
      assert.deepEqual(await p.locator('#lines th small').allTextContents(), expected);
      assert((await p.evaluate(() => window.productQuery)).startsWith(`SELECT ${queryColumns.join(', ')} FROM shopping_performance_view `));
      assert.deepEqual(await p.locator('#lines tbody td').allTextContents(),
        ['2027-01-08','BAG-101','3.5','0','Example','手提包','全新','—']);
      assert.match(await p.innerText('#fieldInfo'), /1 列无返回值/);
      await p.fill('#searchRows','手提包');
      assert.equal(await p.locator('#lines tbody tr').count(), 1);
      await p.click('#selectFields');
      await p.check('[data-pick="segments.product_store_id"]');
      await p.check('[data-pick="metrics.cost_of_goods_sold_micros"]');
      await p.click('#getFields');
      assert.match(await p.innerText('#fieldInfo'), /门店 ID/);
      await p.uncheck('[data-pick="metrics.cost_of_goods_sold_micros"]');
      await p.uncheck('[data-pick="segments.product_store_id"]');
      await p.evaluate(() => { window.testProductFields = false; });
      await p.click('[data-act=apiFields]');
      await p.click('[data-act=apiFields]');
      await p.waitForSelector('#lines');
      assert.match(await p.innerText('#fieldInfo'), /本机缓存/);
      await p.click('#selectFields');
      await p.check('#onlyPicked');
      assert.equal(await p.locator('[data-pick]:checked').count(), expected.length);
      await checkNumberedChoices(p.locator('#fieldList label[data-order]'));
      assert.deepEqual(await p.locator('#fieldList [data-pick]').evaluateAll(nodes =>
        nodes.map(n => [n.dataset.pick, Number(n.parentElement.dataset.order)])), expected.map((k,i) => [k,i+1]));
      await p.click('#selectFields');
      assert.deepEqual(await p.locator('#lines th small').allTextContents(), expected);
      await p.click('[data-act=apiFields]');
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
      await checkNumberedChoices(p.locator('.metric-choices label'));
      assert.equal(await p.locator('.metric-choices [data-target=cards]').count(), 11);
      if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
        await p.screenshot({path:'build/playwright/display-options.png'});
      await tick('clicks', 'cards');
      await tab('filters');
      assert.equal(await p.locator('#fl-device,#fl-date,#fl-camp').count(), 0);
      assert(await p.locator('.picklist select').evaluateAll(nodes => new Set(nodes.map(n => n.offsetWidth)).size === 1));
      await p.selectOption('#fl-adGroup', 'Group 0');
      await p.selectOption('#fl-month', { index: 1 });
      await tab('cards');
      assert(await p.isChecked('[data-field=clicks]'));
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('#adGroup option:checked').textContent(), '选择广告组');
      await p.click('[data-act=cols]');
      assert(!await p.isChecked('[data-field=clicks]'));
      await tab('filters');
      assert.equal(await p.inputValue('#fl-month'), '');
      await tab('trends');
      assert.equal(await p.locator('[data-target=trends]:checked').count(), 4);
      for (const key of ['cost', 'value', 'roas', 'orders']) await tick(key);
      await tab('cols');
      await p.click('[data-act=metricApply]');
      assert.equal(await p.locator('.metric-tabs [aria-pressed=true]').getAttribute('data-v'), 'trends');
      await tick('cost');
      await p.click('[data-act=metricApply]');
       assert(await p.locator(`#line svg path[fill="${fixedCostColor}"]`).count() > 0, 'isolated annual point');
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
       const panels = await p.locator('.trend-panel svg').evaluateAll((svgs, color) => svgs.map((svg) => {
        const texts = [...svg.querySelectorAll('text')];
        const ticks = texts.filter((t) => t.textContent.includes('/')).map((t) => t.getCTM().e);
        const rows = (suffix) => texts.filter((t) => t.textContent.includes(suffix)).map((t) => t.getCTM().f);
         const dots = [...svg.querySelectorAll(`path[fill="${color}"]`)]
          .filter((dot) => dot.getCTM().a > 0).map((dot) => dot.getCTM().e);
        return { ticks, left: rows('$'), right: rows('×'), dots };
       }), fixedCostColor);
      assert(panels[0].ticks.length >= 2 && panels[0].dots.length > 0);
      assert.match(await p.innerText('.trend-labels'), /峰值/);
      assert(panels[0].dots.every((x) => panels[0].ticks.some((tick) => Math.abs(tick - x) < 0.1)));
      await navigate('adGroup');
      assert.match(await p.innerText('.list h2'), /广告组明细/);
      assert.match(await p.innerText('.list tbody'), /Group 9/);
      assert.equal(await p.locator('.kpi[aria-pressed=true]').count(), 4);
      await p.click('.kpi[data-v=cost]');
      assert.equal(await p.locator('.kpi[aria-pressed=true]').count(), 3);
      await p.click('.kpi[data-v=cost]');
      assert.equal(await p.locator('.kpi[aria-pressed=true]').count(), 4);
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      assert.equal(await p.locator('[data-act=trendToggle]').count(), 0);
      await p.click('.kpi[data-v=value]');
      assert.equal(await p.locator('.trend-labels button').count(), 3);
      await p.click('[data-act=dates]');
      await p.fill('#periodDays', '12');
      await p.click('[data-act=dateApply]');
      assert.equal(await p.locator('.trend-panel svg').count(), 1);
      assert.equal(await p.locator('.trend-labels button').count(), 3);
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
      assert.equal(await p.locator('.kpi[aria-pressed=true]').count(), 2);
      await p.selectOption('#adGroup', { label: '返回系列汇总' });
      assert.match(await p.innerText('.list h2'), /系列明细/);
      await navigate('product');
      await p.selectOption('#camp', 'Sample 11');
      assert.deepEqual(await p.locator('#adGroup option').allTextContents(), ['全部广告组', 'Group 11']);
      await p.click('[data-act=cols]');
      await tab('filters');
      await p.selectOption('#fl-adGroup', 'Group 11');
      await p.click('[data-act=metricApply]');
      assert.equal(await p.inputValue('#adGroup'), 'Group 11');
      assert.equal(await p.innerText('.kpi[data-v=cost] strong'), '$12.00');
      await p.selectOption('#adGroup', '');
      assert.equal(await p.innerText('.kpi[data-v=cost] strong'), '$17.00');
      await p.selectOption('#camp', '');
      await p.click('[data-act=matrixView][data-v="1"]');
      assert.equal(await p.locator('.matrix').count(), 1);
      assert.equal(await p.locator('#content > .list').count(), 1);
      await p.fill('#detailSearch', 'missing');
      assert.equal(await p.locator('.matrix tbody tr').count(), 0);
      await p.fill('#detailSearch', '手提包');
      assert(await p.locator('.matrix tbody tr').count());
      await p.click('[data-act=level][data-v=spu]');
      assert.equal(await p.inputValue('#detailSearch'), '手提包');
      await p.fill('#detailSearch', '');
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
      await checkSearchPopup(p, '#rowSearch', null, 1,
        async () => assert.match(await p.innerText('.list tbody'), /example.invalid/));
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
      await p.evaluate(() => { window.testAdBars = true; });
      await p.click('#getFields');
      await p.waitForSelector('[data-bar]');
      await p.check('[data-bar="metrics.clicks"]');
      assert.equal(await p.locator('[data-bar]:checked').count(), 2);
      assert.equal(await p.locator('#lines .value-bar').count(), 4);
      await p.evaluate(() => { window.testAdBars = false; });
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
    const openSales = async () => {
      await p.evaluate(() => {
        const report = structuredClone(window.__report);
        const sku = 'shopify_ZZ_100_101';
        report.catalog = [{ sku, spu: '100', name: '测试商品' }];
        report.site = report.dates.slice(-56).map((date, i) => ({
          date, sku, device: '电脑', color: 'Black', views: 10 + i, carts: 3, checkout: 2, buys: 1, sales: 42 + i % 5,
        }));
        report.ads = report.site.map(({date, sku, device}, i) => ({
          date, sku, device, camp: 'Test', adGroup: 'Group', value: 10 + i, cost: i % 7 + 2, clicks: 1, imps: 3, orders: 1,
        }));
        window.__local.shop.inv = { rows: [{ productId: '100', variantId: '101', sku: 'A12B3412345BK', handle: 'test-bag' }] };
        Object.defineProperty(window.__local.tracking, 'productBase', { configurable: true, value: [{ slug: 'test-bag', spu: '12345' }] });
        window.__local.replaceReport(report);
      });
      await navigate('sales');
      await p.click('[data-act=sourceChoice][data-v=google]');
      await p.waitForSelector('.trend-panel svg');
    };
    const checkedCards = () => p.locator('.kpi[aria-pressed=true]').evaluateAll(
      (nodes) => nodes.map((node) => node.dataset.v),
    );
    const allSales = ['sales', 'buys', 'cartRate', 'buyRate'];
    await openSales();
    const searchDetails = async () => {
      const before = await p.innerText('.kpis');
      await checkSearchPopup(p, '#detailSearch', 'sku', 1, async () => {
        assert.equal(await p.locator('.list tbody [data-act=detail]').count(), 1);
        assert.equal(await p.innerText('.kpis'), before);
      });
      await p.fill('#detailSearch', 'not-found');
      assert.equal(await p.locator('.list tbody tr').count(), 0);
      assert.match(await p.innerText('#reportPager'), /没有匹配/);
      for (const q of ['测试商品', 'a12b3412345bk', '12345', 'shopify_ZZ_100_101']) {
        await p.fill('#detailSearch', q);
        assert.equal(await p.locator('.list tbody [data-act=detail]').count(), 1);
        assert.equal(await p.innerText('.kpis'), before);
      }
      await p.fill('#detailSearch', '');
    };
    await searchDetails();
    assert.deepEqual(await checkedCards(), allSales);
    assert.equal(await p.locator('.trend-labels button').count(), 4);
    const selectedPeriod = () => p.getAttribute('.trend-period [aria-pressed=true]', 'data-period');
    assert.equal(await selectedPeriod(), 'both');
    const tableText = await p.innerText('.list');
    await p.click('[data-period=current]');
    const currentDates = await p.locator('.trend-panel svg text').allTextContents();
    await p.click('[data-period=previous]');
    assert.notDeepEqual(await p.locator('.trend-panel svg text').allTextContents(), currentDates);
    assert.equal(await p.innerText('.list'), tableText);
    assert.equal(await p.locator('.trend-panel svg').count(), 1);
    await p.click('.kpi[data-v=buys]');
    await p.click('.trend-labels [data-v=cartRate]');
    await navigate('site');
    assert.equal(await selectedPeriod(), 'both');
    assert.equal(await p.innerText('.product-code'), 'SPU 12345');
    await p.click('[data-act=level][data-v=sku]');
    assert.equal(await p.innerText('.product-code'), 'SKU A12B3412345BK');
    assert.match(await p.innerText('.list .item'), /shopify_ZZ_100_101 · Black/);
    assert.deepEqual(await checkedCards(), allSales);
    await navigate('camp');
    await navigate('product');
    await p.click('[data-act=level][data-v=sku]');
    assert.equal(await p.innerText('.product-code'), 'SKU A12B3412345BK · SPU 12345');
    await searchDetails();
    assert.deepEqual(await p.locator('.trend-labels button:has(.trend-overlap)').evaluateAll(
      buttons => buttons.map(b => b.dataset.v)), ['cost', 'orders']);
    assert.equal(await p.innerText('.kpi[data-v=cost] .prior-value'), '上期 $140.00');
    assert.equal(await p.innerText('.kpi[data-v=value] .prior-value'), '上期 $658.00');
    await p.hover('.trend-labels [data-v=value]');
    const graph = p.locator('#trendPanel0 svg');
    const opacity = color => graph.locator(`path[stroke="${color}"][stroke-dasharray]`).first()
      .evaluate(el => Number(getComputedStyle(el).strokeOpacity) * Number(getComputedStyle(el).opacity));
    assert(await opacity(trendColor('cost')) < 0.2);
    assert(await opacity(trendColor('value')) > 0.8);
    await p.hover('#line .trend-labels small');
    assert(await opacity(trendColor('cost')) > 0.8);
    await graph.hover();
    await p.waitForSelector('#trendPanel0 .trend-comparison');
    assert.equal(await p.locator('#trendPanel0 .trend-comparison b').count(), 8);
    await p.click('[data-period=current]');
    assert.equal(await p.locator('.trend-overlap').count(), 0);
    await p.click('[data-period=both]');
    await p.click('[data-act=choose]');
    for (const q of ['12345', 'a12b3412345bk']) {
      await p.fill('#q', q);
      assert.equal(await p.locator('#products [data-sku]').count(), 1);
      assert.match(await p.innerText('#products'), /SPU 12345.*A12B3412345BK/s);
    }
    await p.click('dialog[open] .mfoot [data-act=close]');
    await p.evaluate(() => {
      window.__local.shop.inv = { rows: [] };
      window.__local.refreshCodes();
    });
    assert.equal(await p.locator('.product-code').textContent(), '');
    await p.evaluate(() => {
      window.__local.shop.inv = { rows: [{ productId: '100', variantId: '101', sku: 'NEW', handle: 'test-bag' }] };
      window.__local.refreshCodes();
    });
    assert.equal(await p.innerText('.product-code'), 'SKU NEW · SPU 12345');
    await p.click('[data-act=level][data-v=spu]');
    assert.equal(await p.innerText('.product-code'), 'SPU 12345');
    await navigate('sales');
    assert.deepEqual(await checkedCards(), ['sales', 'buyRate']);
    await p.reload();
    assert.deepEqual(await dashboard(), baseline);
    assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
    await p.evaluate(() => { window.calls = []; window.googleCalls = []; });
    await openSales();
    assert.equal(await selectedPeriod(), 'previous');
    assert.deepEqual(await checkedCards(), ['sales', 'buyRate']);
    assert.equal(await p.locator('.trend-labels button').count(), 2);
    await p.click('[data-act=reset]');
    assert.equal(await selectedPeriod(), 'both');
    assert.deepEqual(await checkedCards(), allSales);
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    // A network reconnect and closing the dialog must not repair the gap before a manual update.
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
    assert.equal(await p.evaluate(() => window.calls.length + window.googleCalls.length), 0);
    await p.click('[data-act=sync]');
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
      assert(!(await p.evaluate(() => localStorage.getItem('mqx-team-session-v1'))).includes(password));
      const before = await p.evaluate(() => Date.now());
      await p.clock.setFixedTime(new Date(before + 8 * 86400000));
      await p.evaluate(() => window.dispatchEvent(new Event('mqx-sync-tick')));
      await p.waitForSelector('#teamPassword');
      await p.fill('#teamPassword', teamLoginPassword);
      assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
    }
  }
  console.log(
    'PASS: same dashboard and coverage, key replacement, mismatch rejection, purge, restart, switch and restore',
  );
}
