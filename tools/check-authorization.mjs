import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, createCipheriv } from 'node:crypto';

// The browser fixture already supplies the Shopify bridge. No platform traffic is allowed.
export async function checkMatchingEditions(p) {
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
    (boot) => {
      window.googleCalls = [];
      window.fetch = async (url, options) => {
        window.googleCalls.push(url);
        const result = (data) => ({ ok: true, json: async () => data });
        if (url.endsWith('/token')) return result({ access_token: 'test' });
        if (url.endsWith(':listAccessibleCustomers')) return result({ resourceNames: ['customers/1'] });
        if (url.includes('/accountSummaries'))
          return result({ accountSummaries: [{ propertySummaries: [{ property: 'properties/1' }] }] });
        if (url.endsWith('/sites')) return result({ siteEntry: [{ siteUrl: 'https://example.invalid/' }] });
        if (url.endsWith(':search')) {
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
        const bridge = new EventTarget();
        bridge.postMessage = () =>
          queueMicrotask(() => bridge.dispatchEvent(new MessageEvent('message', { data: boot })));
        window.chrome.webview = bridge;
      }
    },
    {
      teamPackage: JSON.stringify({ iv: iv.toString('base64'), box: box.toString('base64') }),
      unlock: key.toString('base64'),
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
    if (team) await p.evaluate(() => sessionStorage.setItem('teamTest', '1'));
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
    const view = await dashboard();
    assert(view.code);
    if (team) assert.deepEqual(view, baseline);
    else baseline = view;
    for (const page of [
      'home',
      'sales',
      'site',
      'product',
      'catalog',
      'orders',
      'camp',
      'hour',
      'region',
      'placement',
      'term',
      'age',
      'organic',
      'query',
      'page',
      'pivot',
      'tracking',
      'saved',
      'source',
    ]) {
      await p.click(`[data-act=nav][data-v="${page}"]`);
      await p.waitForSelector(`body[data-page="${page}"] #freshness`);
      assert.equal(await p.getByRole('button', { name: '立即更新', exact: true }).count(), 1, page);
      assert.equal(
        await p.getByRole('button', { name: '管理密钥', exact: true }).count(),
        page === 'source' ? 1 : 0,
        page,
      );
      assert((await p.getByRole('button', { name: '导出 CSV', exact: true }).count()) <= 1, page);
      const text = await p.innerText('#freshness');
      const daily = ['product', 'pivot', 'region', 'placement', 'term', 'age'].includes(page);
      assert.match(
        text,
        page === 'catalog' ? /快照 2027-01-13/ : daily ? /2027-01-09 20:59:59/ : /23:59:59/,
        page,
      );
      assert.doesNotMatch(await p.innerText('main'), /上次拉取|最近拉取/);
      if (page === 'organic') {
        await p.click('[data-act=apiFields]');
        await p.click('#getFields');
        await p.locator('#freshness').filter({ hasText: '2027-01-09 23:59:59' }).waitFor();
        assert.equal(await p.getByRole('button', { name: '导出 CSV', exact: true }).count(), 1);
      }
    }
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    await p.click('#googleKeys summary');
    await p.evaluate(() => {
      window.otherAccount = true;
    });
    await upload('wrongStore');
    await p.locator('#connection .problem').filter({ hasText: 'GMC 账号不同' }).waitFor();
    const savedId = () =>
      p.evaluate(
        () =>
          new Promise((resolve) => {
            const open = indexedDB.open('mqx-local-v1');
            open.onsuccess = () => {
              const req = open.result.transaction('cache').objectStore('cache').get('credential');
              req.onsuccess = () => {
                open.result.close();
                resolve(req.result?.kid);
              };
            };
          }),
      );
    assert.equal(await savedId(), team ? undefined : 'first');
    await p.evaluate(() => {
      window.otherAccount = false;
    });
    await upload('replacement');
    await p.waitForSelector('#connection[open]', { state: 'detached' });
    assert.equal(await savedId(), 'replacement');
    await p.click('[data-act=connection]');
    await confirmReload('#purge');
    assert.deepEqual(await dashboard(), baseline);
    assert.equal(await savedId(), 'replacement');
    await p.reload();
    assert.deepEqual(await dashboard(), baseline);
    assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
    await p.click('[data-v=source]');
    await p.click('[data-act=keys]');
    await confirmReload('#switchStore');
    await p.waitForSelector('#startSync');
    assert.equal(await savedId(), undefined);
    assert.equal(await p.evaluate(() => window.googleCalls.length + window.calls.length), 0);
    if (team) {
      await confirmReload('#restoreTeam');
      assert.deepEqual(await dashboard(), baseline);
    }
  }
  console.log(
    'PASS: same dashboard and coverage, key replacement, mismatch rejection, purge, restart, switch and restore',
  );
}
