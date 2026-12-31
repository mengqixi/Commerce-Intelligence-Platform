import { checkMatchingEditions, checkNumberedChoices, checkSearchPopup } from './check-authorization.mjs';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
import { midnight, pages, sales, shopDay } from '../src/shopify.mjs';
import { days, ranges } from '../src/google.mjs';
import { readFileSync } from 'node:fs';
assert.equal(midnight('2026-11-01'), '2026-11-01T07:00:00.000Z');
assert.equal(midnight('2026-11-02'), '2026-11-02T08:00:00.000Z');
assert.equal(midnight('2027-03-15'), '2027-03-15T07:00:00.000Z');
assert.equal(shopDay('2026-06-04T04:00:00Z'), '2026-06-03');
assert.throws(() => shopDay(null), /创建时间/);
await assert.rejects(
  pages(
    async () => ({ orders: { nodes: [], pageInfo: { hasNextPage: true, endCursor: 'loop' } } }),
    'orders',
  ),
  /分页/,
);
await assert.rejects(
  sales(async () => ({ shopifyqlQuery: { parseErrors: ['bad query'] } }), '2026-12-01', '2026-12-01', true),
  /销售/,
);
const file = pathToFileURL('build/client/梦柒兮工作台.html').href;
const query = readFileSync('src/shopify-queries.json', 'utf8');
assert(!/mutation|customer\s*\{|shippingAddress|billingAddress|email|phone/i.test(query));
assert.match(JSON.parse(query).inventory, /product\s*\{\s*id\s+handle\s+title\b/);
async function checkScrolling(p) {
  const dates = days('2026-06-03', '2027-01-11').reverse();
  const grid = p.locator('#shopRows .report-grid');
  const pager = p.locator('#shopRows .report-pager');
  const input = pager.locator('input');
  const visible = () => grid.locator('tbody td:first-child').allTextContents();
  const jump = async value => {
    await input.fill(value);
    await input.press('Enter');
  };
  await pager.locator('select').selectOption('10');
  assert.deepEqual(await visible(), dates.slice(0, 10));
  // Cross both ends of the five-page window. The existing row must stay in place.
  for (const offset of [10, 20, 30, 40, 50, 60, 70, 80]) {
    await grid.evaluate(el => {
      el.scrollTop = el.scrollHeight - el.clientHeight - 30;
      window.anchorRow = el.querySelector('tbody tr:last-child');
      window.anchorTop = window.anchorRow.getBoundingClientRect().top;
    });
    await p.waitForFunction(date =>
      document.querySelector('#shopRows tbody tr:last-child td').textContent === date, dates[offset + 9]);
    assert(await p.evaluate(() => Math.abs(window.anchorRow.getBoundingClientRect().top - window.anchorTop) < 2));
    assert.deepEqual(await visible(), dates.slice(Math.max(0, offset - 40), offset + 10));
  }
  for (const offset of [30, 20, 10, 0]) {
    await grid.evaluate(el => { el.scrollTop = 25; });
    await p.waitForFunction(date => document.querySelector('#shopRows tbody td').textContent === date, dates[offset]);
    assert.deepEqual(await visible(), dates.slice(offset, offset + 50));
  }
  await grid.evaluate(el => { el.scrollTop = 0; });
  await p.waitForFunction(() => document.querySelector('#shopRows .report-pager input').value === '1');
  assert(await pager.locator('[data-step=prev]').isDisabled());
  await jump('9999');
  assert.deepEqual(await visible(), dates.slice(220));
  assert(await pager.locator('[data-step=next]').isDisabled());
  await jump('abc');
  assert.equal(await input.inputValue(), '23');
  await grid.hover();
  await p.mouse.wheel(0, -80);
  await p.waitForFunction(() => document.querySelector('#shopRows .report-pager input').value === '22');
  assert.deepEqual(await visible(), dates.slice(210));
  await jump('0');
  assert.deepEqual(await visible(), dates.slice(0, 10));
  await pager.locator('select').selectOption('50');
  await grid.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await p.waitForFunction(() => document.querySelectorAll('#shopRows tbody tr').length === 100);
  assert.deepEqual(await visible(), dates.slice(0, 100));
  await grid.evaluate(el => { el.scrollTop += el.clientHeight + 50; });
  await p.waitForFunction(() => document.querySelector('#shopRows .report-pager input').value === '2');
  if (process.env.MQX_PREVIEW && p.context().browser().browserType().name() === 'chromium')
    await p.locator('#shopRows .list').screenshot({ path: 'build/playwright/continuous-sales.png' });
  await jump('1');
}
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    const p = await browser.newPage({ viewport: { width: 1190, height: 880 } });
    const errors = [];
    p.setDefaultTimeout(20000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => {
      if (r.url().startsWith('http')) errors.push('unexpected network');
    });
    await p.clock.setFixedTime(new Date('2027-01-12T20:00:00Z'));
    await p.addInitScript(() => {
      window.calls = [];
      window.allOrders = !!sessionStorage.getItem('fullAccess');
      const mock = ({ shop: id, action, variables }) => {
        if (action === 'login' && window.loginIssue)
          return queueMicrotask(() => window.mqxShopReply({ id, error: window.loginIssue }));
        const { q, after } = JSON.parse(variables);
        window.calls.push([action, q]);
        if (action === 'inventory' && window.inventoryError)
          return queueMicrotask(() => window.mqxShopReply({ id, body: JSON.stringify({ errors: [window.inventoryError] }) }));
        let data = {};
        if (action === 'profile')
          data = {
            shop: {
              id: 'demo',
              createdAt: '2026-06-04T04:00:00Z',
              currencyCode: 'USD',
              ianaTimezone: 'America/Los_Angeles',
            },
            currentAppInstallation: { accessScopes: window.allOrders ? [{ handle: 'read_all_orders' }] : [] },
          };
        if (action === 'sales') {
          const [, since, until] = q.match(/SINCE ([\d-]+) UNTIL ([\d-]+)/),
            rows = [];
          for (let day = since; day <= until; ) {
            rows.push({
              day,
              orders: '2',
              total_sales: '32.10',
              net_sales: '30.20',
              net_items_sold: '3',
              product_title: 'Test <bag>',
              product_variant_sku: '=BAG',
              product_variant_title: 'Brown',
              gross_sales: '31.20',
              discounts: '-1',
              returns: '0',
            });
            day = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
          }
          data.shopifyqlQuery = { parseErrors: [], tableData: { rows } };
        }
        if (action === 'inventory')
          data.productVariants = {
            pageInfo: { hasNextPage: !after, endCursor: 'page2' },
            nodes: [
              {
                id: 'v/2',
                title: 'Brown',
                product: { id: 'p/1', title: 'Test', vendor: 'Demo', status: 'ACTIVE' },
                inventoryItem: { tracked: true },
                sku: after ? 'ABC' : 'XYZ',
                price: '20',
                inventoryQuantity: 5,
              },
            ],
          };
        if (action === 'orders')
          data.orders = {
            pageInfo: { hasNextPage: false },
            nodes: [
              {
                createdAt: q.match(/'([^']+)'/)[1],
                currentTotalPriceSet: { shopMoney: { amount: '20', currencyCode: 'USD' } },
                currentSubtotalLineItemsQuantity: 1,
                name: '#demo',
              },
            ],
          };
        queueMicrotask(() => window.mqxShopReply({ id, body: JSON.stringify({ data }) }));
      };
      Object.defineProperty(window, 'webkit', {
        value: {
          messageHandlers: {
            shopify: { postMessage: mock },
            saveCSV: { postMessage: ({ csv }) => (window.csv = csv) },
          },
        },
      });
    });
    await p.goto(file);
    await p.waitForSelector('#shopOpen');
    assert.equal(await p.locator('.connectChoice').count(), 2);
    await p.evaluate(() => {
      localStorage.setItem('mqx-local-v1-shop-period', '{');
      localStorage.setItem('mqx-local-v1-period', '{"last":-10}');
    });
    await p.click('#shopOpen');
    await p.click('#shopLink');
    assert.match(await p.innerText('#shopSettings .problem'), /myshopify/);
    await p.fill('#shopDomain', 'https://test-shop.myshopify.com/');
    await p.click('#shopLink');
    assert.match(await p.innerText('#shopSettings .problem'), /Client ID/);
    for (const [issue, hint] of [['HTTP 401', /应用已安装/], ['连接失败', /VPN/]]) {
      await p.evaluate((error) => { window.loginIssue = error; }, issue);
      await p.fill('#shopClient', 'client');
      await p.fill('#shopSecret', 'test-only');
      await p.click('#shopLink');
      await p.locator('#shopSettings .problem').filter({ hasText: hint }).waitFor();
    }
    await p.evaluate(() => { delete window.loginIssue; });
    await p.fill('#shopClient', 'client');
    await p.fill('#shopSecret', 'test-only');
    assert(await p.isChecked('#shopRemember'));
    await p.click('#shopLink');
    const startHome = async () => {
      await p.waitForSelector('#freshness .sourceList');
      assert.equal(await p.getAttribute('body', 'data-page'), 'source');
      await p.click('#side [data-v=home]');
      await p.waitForSelector('#shopLine svg');
    };
    await startHome();
    await p.waitForSelector('[data-act=sync]:enabled');
    await p.waitForFunction(() => !window.__local.shop.busy);
    assert.equal(await p.locator('#shopRows tbody td').first().innerText(), '2027-01-11');
    assert.equal(await p.locator('.shopTools details,.shopTools code').count(), 0);
    assert(await p.locator('#shopFind').isVisible());
    assert(await p.locator('#shopPick').isVisible());
    await checkSearchPopup(p, '#shopFind', 'date', 2,
      async () => assert.equal(await p.locator('#shopRows tbody tr').count(), 2));
    const period = (key) => p.locator(`.trend-period [data-period=${key}]`);
    assert.equal(await period('current').getAttribute('aria-pressed'), 'true');
    const totals = await p.innerText('.shopCards');
    await period('previous').click();
    assert.match(await p.innerText('#shopLine'), /11\/17/);
    assert.doesNotMatch(await p.innerText('#shopLine'), /01\/11/);
    await period('both').click();
    assert(await p.isVisible('#shopOverlap'));
    assert.match(await p.innerText('#shopLine'), /01\/11/);
    assert.equal(await p.innerText('.shopCards'), totals);
    assert.equal(await p.locator('#shopRows tbody td').first().innerText(), '2027-01-11');
    await p.evaluate(() => { window.originalChart = document.querySelector('#shopLine svg'); });
    await p.click('[data-order=date]');
    assert.equal(await p.locator('#shopRows tbody td').first().innerText(), '2026-12-15');
    assert(await p.evaluate(() => window.originalChart === document.querySelector('#shopLine svg')));
    await p.click('[data-order=date]');
    await p.click('[data-metric=orders]');
    assert.equal(await p.innerText('#shopTrend'), '订单数趋势');
    assert.equal(await p.locator('.shopCards [aria-pressed=true]').count(), 1);
    await p.fill('#shopFind', 'no result');
    assert.equal(await p.locator('#shopLine').count(), 0);
    await p.fill('#shopFind', '');
    await p.waitForSelector('#shopLine svg');
    await p.click('[data-act=sourceChoice][data-v=google]');
    await p.click('[data-act=connectGoogle]');
    assert(await p.locator('#connection #keyInput').count());
    assert.equal(await p.locator('#shopSettings').count(), 0);
    await p.click('#dismiss');
    await p.click('[data-act=sourceChoice][data-v=shop]');
    await p.waitForSelector('#shopLine svg');
    assert.equal(await period('both').getAttribute('aria-pressed'), 'true');
    const checkBrand = async () => {
      const size = await p.locator('.logo .brandIcon').evaluate(async (el) => {
        const image = new Image();
        image.src = getComputedStyle(el).backgroundImage.match(/data:image\/png;base64,[\w+/=]+/)[0];
        await image.decode();
        return [image.naturalWidth, image.naturalHeight, el.offsetWidth > 0];
      });
      assert.deepEqual(size, [96, 96, true]);
    };
    await checkBrand();
    const checkSourcePosition = async () => {
      const tabs = await p.locator('#heading .tabs').boundingBox();
      const choices = await p.locator('#heading .shopSource').boundingBox();
      const nextToTabs = Math.abs(choices.x - tabs.x - tabs.width - 24) < 2;
      const nextLine = choices.y >= tabs.y + tabs.height && Math.abs(choices.x - tabs.x) < 2;
      assert(nextToTabs || nextLine, 'Source switch must stay beside or below the tabs on the left');
      assert(choices.x + choices.width <= p.viewportSize().width);
    };
    await checkSourcePosition();
    assert.equal(await p.locator('#side .nav').count(), 10);
    assert.deepEqual(await p.locator('#side nav:first-of-type .nav').evaluateAll(
      links => links.slice(-3).map(link => link.dataset.v)), ['organic', 'productTraffic', 'custom']);
    assert.deepEqual(await p.locator('#side .tools .nav span').allTextContents(), ['原表格', '数据来源']);
    assert.equal(await p.locator('#shopCSV,#moreActions').count(), 0);
    assert.deepEqual(await p.locator('#top button').evaluateAll((buttons) => buttons.map(b => b.dataset.act)), [
      'toggle', 'dates', 'sync',
    ]);
    assert.equal(await p.locator('[data-act=sync]').innerText(), '立即更新');
    assert.match(await p.locator('[data-act=dates]').innerText(), /2026\/12\/15.*2027\/01\/11/);
    assert.equal(
      await p.evaluate(() => window.calls.filter(([k]) => k === 'sales').length),
      2 * ranges('2026-06-03', '2027-01-11', new Set()).length,
    );
    await p.click('[data-act=dates]');
    assert.equal(await p.inputValue('#from'), '2026-12-15');
    assert.equal(await p.locator('#from').getAttribute('min'), '2026-06-03');
    assert.equal(await p.locator('#to').getAttribute('max'), '2027-01-11');
    await p.fill('#from', '2026-10-01');
    await p.fill('#to', '2026-10-10');
    await p.click('.mfoot .primary');
    assert.match(await p.locator('[data-act=dates]').innerText(), /2026\/10\/01.*10\/10/);
    await p.click('[data-v=google]');
    await p.click('[data-act=dates]');
    assert.equal(await p.locator('#from').getAttribute('min'), '2026-10-26');
    assert.equal(await p.locator('#to').getAttribute('max'), '2027-01-08');
    await p.click('.mfoot .primary');
    await p.click('[data-v=shop]');
    assert.match(await p.locator('[data-act=dates]').innerText(), /2026\/10\/01.*10\/10/);
    await p.click('[data-act=dates]');
    await p.click('[data-act=period][data-v="28"]');
    await p.click('.mfoot .primary');
    await p.click('[data-metric=units]');
    await p.click('[data-v=sales]');
    await p.waitForSelector('#shopRows td');
    await checkSourcePosition();
    await p.click('#shopPick');
    const variant = p.locator('#shopFields input[value=variant]');
    const initialRect = await variant.boundingBox();
    await p.check('#shopFields input[value=variant]');
    assert.deepEqual(await variant.boundingBox(), initialRect);
    await checkNumberedChoices(p.locator('#shopFields label'));
    if (process.env.MQX_PREVIEW && engine === chromium)
      await p.locator('#shopFields').screenshot({ path: 'build/playwright/shop-order.png' });
    await p.waitForSelector('[data-order=variant]');
    await p.uncheck('#shopFields input[value=net]');
    await p.check('#shopFields input[value=net]');
    const fieldOrder = await p.locator('#shopFields input:checked').evaluateAll(nodes =>
      nodes.sort((a,b) => +a.parentElement.dataset.order - +b.parentElement.dataset.order).map(n => n.value));
    assert.equal(fieldOrder.at(-1), 'net');
    assert.deepEqual(await p.locator('#shopRows th button').evaluateAll(nodes => nodes.map(n => n.dataset.order)), fieldOrder);
    assert.deepEqual(await p.locator('.shopCards button').evaluateAll(nodes => nodes.map(n => n.dataset.metric)), ['units', 'net']);
    await p.fill('#shopFind', 'brown');
    assert.match(await p.innerText('#shopRows'), /=BAG/);
    assert.equal(await p.locator('#shopCSV,[data-act=export]').count(), 0);
    assert.equal(await p.locator('bag').count(), 0);
    await p.click('[data-v=catalog]');
    await p.waitForSelector('#shopRows td');
    await p.click('#shopPick');
    for (const field of ['price','stock']) {
      await p.uncheck(`#shopFields input[value=${field}]`);
      await p.check(`#shopFields input[value=${field}]`);
    }
    const catalogOrder = ['title','sku','spu','variant','status','price','stock'];
    const shopHeaders = () => p.locator('#shopRows th button').evaluateAll(nodes => nodes.map(n => n.dataset.order));
    assert.deepEqual(await shopHeaders(), catalogOrder);
    await p.click('[data-v=sales]');
    await p.waitForSelector('#shopRows [data-order=net]');
    assert.deepEqual(await shopHeaders(), fieldOrder);
    await p.click('[data-v=catalog]');
    await p.waitForSelector('#shopRows [data-order=stock]');
    assert.deepEqual(await shopHeaders(), catalogOrder);
    await p.setViewportSize({ width: 820, height: 740 });
    await checkBrand();
    await checkSourcePosition();
    await p.setViewportSize({ width: 1190, height: 880 });
    assert.equal(await p.locator('#shopRows tbody tr').count(), 2);
    for (const [error, message] of [
      [{ message: 'syntax error, unexpected end of file' }, '库存查询格式错误，请更新工作台'],
      [{ extensions: { code: 'ACCESS_DENIED' } }, '库存权限不足，请检查应用授权'],
    ]) {
      await p.evaluate(e => { window.inventoryError = e; }, error);
      await p.click('[data-act=sync]');
      await p.locator('#syncBar .shopStatus').filter({ hasText: message }).waitFor();
      assert.equal(await p.locator('#shopRows tbody tr').count(), 2);
    }
    await p.evaluate(() => {
      window.calls = [];
      window.dispatchEvent(new Event('online'));
    });
    await p.waitForFunction(() => !window.__local.auto);
    assert(await p.evaluate(() => !window.calls.length && window.__local.shop.failed),
      'Reconnecting must not trigger a second automatic update');
    assert(!await p.evaluate(() => window.calls.some(([kind]) => ['sales', 'orders'].includes(kind))));
    await p.evaluate(() => { window.inventoryError = null; });
    await p.click('[data-act=sync]');
    await p.waitForFunction(() => !window.__local.shop.busy && !window.__local.shop.failed);
    await p.waitForSelector('#shopRows td');
    await p.locator('#shopRows [data-product-image]').first().evaluate(el => el.click());
    await p.locator('#shopImageFile').setInputFiles({
      name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken'),
    });
    await p.locator('.shopNotice').filter({hasText: /图片/}).waitFor();
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.click('[data-v=home]');
    await p.click('[data-v=orders]');
    await p.click('[data-act=dates]');
    assert.equal(await p.getByRole('button', { name: '应用', exact: true }).count(), 1);
    await p.fill('#periodDays', '10');
    assert.equal(await p.inputValue('#from'), '2027-01-02');
    assert.equal(await p.inputValue('#to'), '2027-01-11');
    await p.fill('#to', '2027-01-10');
    assert.equal(await p.inputValue('#periodDays'), '');
    await p.click('[data-act=period]:last-child');
    await p.check('#defaultPeriod');
    await p.click('.mfoot .primary');
    await p.waitForSelector('.shopGap');
    await p.evaluate(() => {
      window.allOrders = true;
      sessionStorage.setItem('fullAccess', '1');
      window.calls = [];
    });
    await p.click('[data-act=sync]');
    await p.waitForFunction(() => window.__local.shop.status.includes('已获全量订单权限'));
    await p.locator('#toast').filter({hasText:'Shopify 已更新至可用日期'}).waitFor();
    await p.waitForSelector('.shopGap', { state: 'detached' });
    const oldQueries = await p.evaluate(() => window.calls.filter(([k]) => k === 'orders'));
    assert.equal(oldQueries.length, ranges('2026-06-03', '2026-11-13', new Set()).length);
    assert.match(oldQueries[0][1], /2026-06-03T07:00:00/);
    assert.match(oldQueries.at(-1)[1], /2026-11-14T08:00:00/);
    assert.equal(await p.evaluate(() => window.calls.filter(([k]) => k === 'sales').length), 0);
    await p.click('[data-v=source]');
    assert.match(await p.locator('#freshness').innerText(), /2027-01-11 23:59:59/);
    assert.equal(await p.locator('#rawGrid').count(), 0);
    await p.click('.sourceDetails summary');
    await p.waitForSelector('.shopCoverage progress');
    assert.equal(await p.locator('.shopCoverage progress').count(), 3);
    assert(
      await p.evaluate(() =>
        [...document.querySelectorAll('.shopCoverage progress')].every((el) => el.max === el.value),
      ),
    );
    assert.equal(
      Number(await p.locator('.shopCoverage progress').first().getAttribute('max')),
      days('2026-06-03', '2027-01-11').length,
    );
    await p.click('[data-provider=Shopify]');
    await p.selectOption('#rawTable', 'sales');
    await p.waitForSelector('#rawGrid tbody td');
    await p.click('#rawAll');
    await p.waitForSelector('#rawGrid tbody td');
    await p.locator('.raw .scroller').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await p.waitForFunction(() => document.querySelectorAll('#rawGrid tbody tr').length === 50);
    await p.click('#rawCSV');
    assert.equal(await p.evaluate(() => window.csv.trim().split('\n').length), 224);
    await checkSearchPopup(p, '#rawSearch', 'date', 2, async () => {
      assert.equal(await p.locator('#rawGrid tbody tr').count(), 2);
      await p.click('#rawCSV');
      assert.equal(await p.evaluate(() => window.csv.trim().split('\n').length), 3);
    });
    await p.fill('#rawSearch', '2026-06-05');
    assert.equal(await p.locator('#rawGrid tbody tr').count(), 1);
    assert.equal(await p.locator('#rawPager input').count(), 0);
    await p.fill('#rawSearch', 'brown');
    await p.click('#rawCSV');
    assert.match(await p.evaluate(() => window.csv), /'=BAG/);
    assert.equal(await p.locator('#rawGrid bag').count(), 0);
    await p.selectOption('#rawTable', 'catalog');
    await p.waitForSelector('#rawGrid tbody td');
    assert.equal(await p.locator('#rawGrid tbody tr').count(), 2);
    assert(await p.locator('#rawDates').isHidden());
    await p.click('[data-v=custom]');
    assert.equal(await p.locator('[data-act=openView]').count(), 0);
    await p.evaluate(() => localStorage.setItem('mqx-local-v1', JSON.stringify([{
      name: '旧日期',
      s: { page: 'home', shopSource: true, shopRange: {from: '2026-10-01', to: '2026-10-10'} },
    }])));
    await p.reload();
    await startHome();
    assert.equal(await p.innerText('#shopTrend'), '净销售件数趋势');
    await p.click('[data-v=custom]');
    await p.click('.saved-queries summary');
    await p.click('[data-act=openView]');
    assert.match(await p.locator('[data-act=dates]').innerText(), /2026\/10\/01.*10\/10/);
    await p.evaluate(() => localStorage.setItem('mqx-local-v1-custom-profiles', JSON.stringify([
      { name: '测试方案', source: 'GA4', report: 'site' },
    ])));
    await p.click('[data-v=custom]');
    assert.equal(await p.locator('.saved-queries').count(), 1);
    assert.equal(await p.locator('.saved-queries .saved').count(), 2);
    assert(await p.locator('[data-act=openCustomProfile]').isVisible());
    assert(await p.locator('[data-act=openView]').isVisible());
    await p.evaluate(() => localStorage.removeItem('mqx-local-v1-custom-profiles'));
    await p.reload();
    await startHome();
    assert.match(await p.innerText('[data-act=dates]'), /2026\/10\/01.*10\/10/);
    await p.click('[data-act=dates]');
    await p.click('[data-act=period]:last-child');
    await p.click('[data-act=dateApply]');
    await p.waitForSelector('#shopRows .report-pager select');
    assert.match(await p.locator('[data-act=dates]').innerText(), /2026\/06\/03.*2027\/01\/11/);
    assert(await p.evaluate(() => window.__local.shop.meta.all));
    await p.evaluate(() => { window.originalChart = document.querySelector('#shopLine svg'); });
    await checkScrolling(p);
    await p.click('#shopRows [data-step=next]');
    assert(await p.evaluate(() => window.originalChart === document.querySelector('#shopLine svg')));
    await p.click('#shopRows [data-step=prev]');
    assert.equal(await p.evaluate(() => window.calls.length), 0);
    await p.clock.setFixedTime(new Date('2027-01-12T23:05:00Z'));
    await p.evaluate(() => {
      for (const type of ['blur', 'focus', 'online', 'mqx-sync-tick']) window.dispatchEvent(new Event(type));
    });
    assert.equal(await p.evaluate(() => window.calls.length), 0);
    await p.evaluate(
      () =>
        new Promise((ok, fail) => {
          const r = indexedDB.open('mqx-local-v1');
          r.onsuccess = () => {
            const tx = r.result.transaction('cache', 'readwrite');
            tx.objectStore('cache').delete('shop:sales:2026-11-01');
            tx.objectStore('cache').put({date:'2026-07-28',rows:[],hash:'broken'},'shop:orders:2026-07-28');
            tx.oncomplete = () => ok();
            tx.onabort = fail;
          };
        }),
    );
    await p.reload();
    await startHome();
    assert.equal(await p.evaluate(() => window.calls.length), 0);
    await p.click('[data-act=sync]');
    await p.waitForFunction(() => window.__local.shop.status.includes('已同步至'));
    const qs = await p.evaluate(() => window.calls.filter(([k,q]) => k === 'sales' && !q.includes('2027-01-11')));
    assert.equal(qs.length, 1);
    assert.match(qs[0][1], /SINCE 2026-11-01 UNTIL 2026-11-01/);
    const repairedOrders = await p.evaluate(() => window.calls.filter(([k,q]) => k === 'orders' && !q.includes('2027-01-11')));
    assert.equal(repairedOrders.length, 1);
    assert.match(repairedOrders[0][1], /2026-07-28T07:00:00.*2026-07-29T07:00:00/);
    await p.waitForFunction(() => !window.__local.auto);
     await p.click('[data-v=sales]');
     await p.waitForSelector('#shopRows td');
     await p.click('[data-v=shop]');
     await p.waitForSelector('#shopRows td');
     assert(await p.locator('[data-order=variant]').isVisible());
     const shopSnapshot = () =>
       p.evaluate(() => ({
         date: document.querySelector('[data-act=dates]')?.innerText,
         kpi: [...document.querySelectorAll('.kpi strong')].map((el) => el.innerText),
         rows: [...document.querySelectorAll('#shopRows tbody tr')].map((el) => el.innerText),
       }));
     const beforeDecemberRecovery = await shopSnapshot();
     await p.evaluate(
       () =>
         new Promise((ok, fail) => {
           const r = indexedDB.open('mqx-local-v1');
           r.onerror = () => fail(r.error);
           r.onsuccess = () => {
             const tx = r.result.transaction('cache', 'readwrite'),
               store = tx.objectStore('cache');
             store.getAllKeys().onsuccess = ({ target }) => {
               for (const key of target.result)
                 if (/^shop:(home|sales|orders):2026-12-\d{2}$/.test(key)) store.delete(key);
             };
             tx.oncomplete = () => ok();
             tx.onabort = () => fail(tx.error);
           };
         }),
     );
     await p.evaluate(() => (window.calls = []));
     await p.click('[data-act=sync]');
     await p.waitForFunction(() => !window.__local.shop.busy && window.__local.shop.status.includes('已同步至'));
     await p.waitForFunction(() => document.querySelectorAll('#shopRows tbody tr').length > 0);
     const afterDecemberRecovery = await shopSnapshot();
     assert.deepEqual(afterDecemberRecovery, beforeDecemberRecovery);
     assert(
       await p.evaluate(() => window.calls.some(([action, query]) => action === 'sales' && query.includes('2026-12-01'))),
     );
    await p.clock.setFixedTime(new Date('2027-01-13T08:01:00Z'));
    await p.evaluate(() => {
      window.calls = [];
      window.dispatchEvent(new Event('focus'));
    });
    assert.equal(await p.evaluate(() => window.calls.length), 0);
    await p.reload();
    await p.waitForSelector('#freshness .sourceList');
    await p.waitForFunction(() => !window.__local.auto && window.__local.shop.meta.checked === '2027-01-13');
    const rollover = await p.evaluate(() => window.calls.filter(([k]) => k === 'sales' || k === 'orders'));
    assert.equal(rollover.length, 3);
    assert(
      rollover
        .filter(([k]) => k === 'sales')
        .every(([, q]) => q.includes('SINCE 2027-01-12 UNTIL 2027-01-12')),
    );
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    assert(await p.locator('#shopSecret').isHidden());
    await p.click('#shopKeys summary');
    assert.equal(await p.inputValue('#shopSecret'), '');
    assert.equal(await p.inputValue('#shopClient'), '');
    await p.fill('#shopDomain', 'different-shop.myshopify.com');
    await p.fill('#shopClient', 'other');
    await p.fill('#shopSecret', 'invalid');
    await p.click('#shopLink');
    await p.locator('#connection .shopStatus').filter({ hasText: '店铺不同' }).waitFor();
    assert(await p.evaluate(() => window.__local.shop.connected));
    await p.click('#dismiss');
    await p.click('.sourceDetails summary');
    await p.click('[data-act=connection]');
    assert.equal(await p.locator('#shopSecret,#keyInput').count(), 0);
    p.once('dialog', (d) => d.accept());
    await Promise.all([p.waitForEvent('load'), p.click('#purge')]);
    await startHome();
    await p.waitForFunction(() => !window.__local.auto);
    assert(await p.evaluate(() => window.calls.some(([k]) => k === 'sales')));
    assert.equal(await p.locator('#keyInput').count(), 0);
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    await p.click('#shopKeys summary');
    p.once('dialog', (d) => d.accept());
    await p.click('#shopForget');
    await p.waitForFunction(() => !window.__local.shop.connected);
    await p.click('#dismiss');
    await p.reload();
    await startHome();
    assert.equal(await p.evaluate(() => window.calls.length), 0);
    await p.click('[data-act=sync]');
    await p.waitForSelector('#connection[open] #shopDomain');
    assert.match(await p.innerText('#freshness'), /仅缓存/);
    await p.click('#dismiss');
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    p.once('dialog', (d) => d.accept());
    await Promise.all([p.waitForEvent('load'), p.click('#switchStore')]);
    await p.waitForSelector('#shopOpen');
    assert.equal(await p.evaluate(() => window.calls.length), 0);
    await checkMatchingEditions(p);
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      'PASS: Shopify sync, restart, daily startup only, permission upgrade, day gap, SKU filters, CSV, paging, forget',
    );
  } finally {
    await browser.close();
  }
}
