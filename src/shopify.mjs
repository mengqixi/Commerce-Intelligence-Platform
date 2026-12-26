import { cutoff, shift, days, ranges, digest } from './google.mjs';
import { shopView } from './shop-view.mjs';
import { thumbnailURL } from './product-images.mjs';

const zone = 'America/Los_Angeles',
  pt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
export function midnight(date) {
  // 08:00 UTC is always 00:00 or 01:00 PT, before the DST switch.
  const anchor = Date.parse(date + 'T08:00Z'),
    hour = Number(pt.format(anchor).slice(11, 13));
  return new Date(anchor - hour * 3600000).toISOString();
}
const number = (v) => {
  if (v === null || v === '' || !Number.isFinite(Number(v))) throw Error('数值缺失，已暂停写入');
  return Number(v);
};
export async function sales(api, from, to, sku) {
  const fields = sku
    ? 'net_items_sold, net_sales, gross_sales, discounts, returns GROUP BY day, product_variant_sku, product_title, product_variant_title'
    : 'orders, net_sales, total_sales, net_items_sold GROUP BY day';
  const q = `FROM sales SHOW ${fields} SINCE ${from} UNTIL ${to} LIMIT 1000`;
  const result = (await api('sales', { q })).shopifyqlQuery;
  if (result?.parseErrors?.length || !Array.isArray(result?.tableData?.rows))
    throw Error('销售报表不可用，请检查 read_reports 及客户数据访问权限');
  const rows = result.tableData.rows;
  if (rows.length >= 1000) {
    if (from === to) throw Error('单日商品行达到查询上限，已保留缺口');
    const list = days(from, to),
      mid = list[Math.floor(list.length / 2)];
    return [...(await sales(api, from, shift(mid, -1), sku)), ...(await sales(api, mid, to, sku))];
  }
  return rows.map((r) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(r.day) || r.day < from || r.day > to) throw Error('销售报表日期异常');
    const common = { date: r.day, net: number(r.net_sales), units: number(r.net_items_sold) };
    return sku
      ? {
          ...common,
          sku: r.product_variant_sku || '未标注',
          title: r.product_title || '未标注',
          variant: r.product_variant_title || '未标注',
          gross: number(r.gross_sales),
          discount: number(r.discounts),
          returns: number(r.returns),
        }
      : { ...common, orders: number(r.orders), total: number(r.total_sales) };
  });
}
export async function pages(api, action, params = {}) {
  const result = [],
    seen = new Set();
  let after = null;
  do {
    const page = (await api(action, { ...params, after }))[
      action === 'inventory' ? 'productVariants' : 'orders'
    ];
    if (!page?.pageInfo || !Array.isArray(page.nodes)) throw Error('分页结果不完整');
    result.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) break;
    after = page.pageInfo.endCursor;
    if (!after || seen.has(after)) throw Error('分页中断');
    seen.add(after);
  } while (true);
  return result;
}
async function orderRows(api, from, to) {
  const q = `created_at:>='${midnight(from)}' created_at:<'${midnight(shift(to, 1))}'`;
  const orders = await pages(api, 'orders', { q });
  return orders
    .filter((o) => !o.test)
    .map((o) => {
      const time = pt.format(new Date(o.createdAt)),
        date = time.slice(0, 10),
        money = o.currentTotalPriceSet.shopMoney;
      if (date < from || date > to || money.currencyCode !== 'USD') throw Error('订单日期或币种异常');
      return {
        date,
        time,
        name: o.name,
        amount: number(money.amount),
        quantity: number(o.currentSubtotalLineItemsQuantity),
        payment: o.displayFinancialStatus || '—',
        fulfillment: o.displayFulfillmentStatus || '—',
        cancelled: o.cancelledAt ? '是' : '否',
      };
    });
}
function inventoryRow(r) {
  return {
    title: r.product.title,
    variant: r.title,
    sku: r.sku || '未标注',
    vendor: r.product.vendor,
    price: number(r.price),
    stock: r.inventoryItem.tracked && r.inventoryQuantity != null ? number(r.inventoryQuantity) : '未跟踪',
    status: r.product.status,
    productId: r.product.id.split('/').pop(),
    variantId: r.id.split('/').pop(),
  };
}
const pending = new Map();
function reply({ id, body, error }) {
  pending.get(id)?.(body, error);
}
function native(action, variables = {}, auth = {}) {
  return new Promise((resolve, reject) => {
    const shop = crypto.randomUUID(),
      msg = { shop, action, variables: JSON.stringify(variables), ...auth };
    const timeout = setTimeout(() => {
      pending.delete(shop);
      reject(Error('连接超时'));
    }, 65000);
    pending.set(shop, (body, error) => {
      clearTimeout(timeout);
      pending.delete(shop);
      if (error) return reject(Error(error));
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Error('返回内容异常'));
      }
    });
    if (window.webkit?.messageHandlers?.shopify) window.webkit.messageHandlers.shopify.postMessage(msg);
    else window.chrome.webview.postMessage(JSON.stringify(msg));
  });
}
async function api(action, variables) {
  for (let i = 0; i < 3; i++) {
    const r = await native(action, variables);
    if (!r.errors?.length && r.data) return r.data;
    if (r.errors?.some((e) => e.extensions?.code === 'THROTTLED')) {
      await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
      continue;
    }
    throw Error(
      `${{ sales: '销售报表', inventory: '库存', orders: '订单', profile: '店铺' }[action]}查询失败，请检查应用授权`,
    );
  }
  throw Error('Shopify 限流，请稍后重试');
}
async function seal(data) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]),
    iv = crypto.getRandomValues(new Uint8Array(12));
  return {
    key,
    iv,
    box: await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(JSON.stringify(data)),
    ),
  };
}
async function unseal({ key, iv, box }) {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, box)));
}
const keyFor = (type, d) => `shop:${type}:${d}`;
const periodKey = 'mqx-local-v1-shop-period';
export function shopDay(instant) {
  if (!instant || !Number.isFinite(Date.parse(instant))) throw Error('无法确定店铺创建时间');
  return pt.format(new Date(instant)).slice(0, 10);
}
export async function shopify(storage, legacyStart, notify, teamAuth, onHome) {
  const enabled = !!(window.webkit?.messageHandlers?.shopify || (window.__desktop && window.chrome?.webview));
  if (!enabled) return;
  window.mqxShopReply = reply;
  if (window.__desktop) window.chrome.webview.addEventListener('message', (e) => reply(e.data));
  let [meta, saved, inv] = await storage(['shop', 'shopAuth', 'shopInventory']),
    auth = saved === undefined ? teamAuth : undefined;
  const shop = {
    meta,
    inv,
    async trackingApi() {
      if (!shop.connected || !shop.meta) throw Error('请连接 Shopify');
      const c = auth || (await unseal(saved));
      await native('login', {}, c);
      const { shop: store } = await api('profile');
      if (store.id !== shop.meta.id || store.currencyCode !== 'USD' || store.ianaTimezone !== zone)
        throw Error('店铺或时区已变更');
      return api;
    },
    view: shopView,
    read,
    forget,
    sync,
    settings,
    calendar,
    periodKey,
    enabled,
    connected: !!(auth || saved),
  };
  let cachedDates, bounds;
  function calendar(selection) {
    const start = shop.meta?.opened || legacyStart,
      end = shift(cutoff(), 3);
    if (bounds !== start + end) {
      cachedDates = days(start, end);
      bounds = start + end;
    }
    const dates = cachedDates;
    const period =
      selection ||
      JSON.parse(localStorage.getItem(periodKey) || localStorage.getItem('mqx-local-v1-period') || 'null');
    const first = dates.indexOf(period?.from),
      last = dates.indexOf(period?.to);
    if (first >= 0 && last >= first) return { dates, from: first, to: last };
    return {
      dates,
      from: Math.max(0, dates.length - (period?.all ? dates.length : period?.last || 28)),
      to: dates.length - 1,
    };
  }
  function coverage(keys) {
    const { dates } = calendar();
    shop.coverage = ['home', 'sales', 'orders'].map((type, i) => {
      const missing = dates.filter((d) => !keys.has(keyFor(type, d)));
      return {
        label: ['销售日报', 'SKU 销售', '订单明细'][i],
        first: missing[0],
        last: dates.findLast((d) => keys.has(keyFor(type, d))),
        through: missing.length ? dates[dates.indexOf(missing[0]) - 1] : dates.at(-1),
        saved: dates.length - missing.length,
        total: dates.length,
      };
    });
  }
  if (meta) coverage(new Set((await storage(['*']))[0]));
  function update(text, busy = false) {
    shop.busy = busy;
    shop.status = text;
    notify();
  }
  async function read(type, dates) {
    if (type === 'catalog') return { rows: shop.inv?.rows || [], missing: [] };
    const chunks = await storage(dates.map((d) => keyFor(type, d))),
      rows = [],
      missing = [];
    const hashes = await Promise.all(
      chunks.map((chunk) => (Array.isArray(chunk?.rows) ? digest(JSON.stringify(chunk.rows)) : null)),
    );
    for (const [i, chunk] of chunks.entries()) {
      if (!chunk || chunk.date !== dates[i] || !Array.isArray(chunk.rows) || hashes[i] !== chunk.hash) {
        missing.push(dates[i]);
        if (chunk) await storage([], [[keyFor(type, dates[i]), undefined]]);
        continue;
      }
      rows.push(...chunk.rows);
    }
    if (missing.length) {
      coverage(new Set((await storage(['*']))[0]));
      window.__local?.fresh?.();
    }
    return { rows, missing };
  }
  async function forget() {
    if (shop.busy || !confirm('忘记 Shopify 授权？已保存的报表会保留。')) return;
    await storage([], [['shopAuth', null]]);
    saved = auth = null;
    shop.connected = false;
    shop.failed = false;
    await native('logout');
    update('已忘记 Shopify 授权，保留本机报表');
  }
  function settings(mode) {
    const el = document.querySelector('#shopSettings');
    if (!el) return;
    const $ = (s) => el.querySelector(s);
    if (mode === 'sync') {
      el.innerHTML = `<div class="providerLine"><h3>Shopify</h3>${shop.connected ? '<button id="shopCalibrate">校准 Shopify</button>' : '<small>未配置</small>'}</div><small class="shopStatus"></small>`;
      if (shop.connected)
        $('#shopCalibrate').onclick = () => {
          if (confirm('重新查询 Shopify 全部可访问日期，更新金额和订单状态？'))
            sync({ manual: true, force: true });
        };
      return;
    }
    const form = `<div class="keyForm"><small class="shopStatus"></small><input id="shopDomain" aria-label="原始店铺域名" placeholder="原始域名，如 store.myshopify.com" autocomplete="off"><input id="shopClient" type="password" placeholder="Client ID" autocomplete="new-password"><input id="shopSecret" type="password" placeholder="Client secret" autocomplete="new-password"><label><input type="checkbox" id="shopRemember" checked> 在本机记住 Shopify 授权</label><div class="picker"><button class="primary" id="shopLink">${shop.connected ? '更换 Shopify 密钥' : '连接并同步'}</button>${shop.connected ? '<button id="shopForget">忘记 Shopify 授权</button>' : ''}</div></div>`;
    el.innerHTML =
      mode === 'shop'
        ? form
        : `<details class="keyGroup" id="shopKeys" ${shop.connected ? '' : 'open'}><summary>Shopify <span>${shop.connected ? '已配置' : '未配置'}</span></summary>${form}</details>`;
    $('#shopDomain').value = shop.meta?.domain || '';
    $('#shopLink').onclick = async () => {
      const data = {
        domain: $('#shopDomain').value.trim().toLowerCase(),
        client: $('#shopClient').value.trim(),
        secret: $('#shopSecret').value.trim(),
      };
      if (!/^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/.test(data.domain) || !data.client || !data.secret)
        return update('请填写原始店铺域名、Client ID 和 Client secret');
      $('#shopSecret').value = $('#shopClient').value = '';
      const remember = $('#shopRemember').checked;
      await sync({ data, remember, manual: true });
      if (el.isConnected && shop.connected && !shop.failed) settings(mode);
    };
    if ($('#shopForget'))
      $('#shopForget').onclick = async () => {
        await forget();
        if (el.isConnected) settings(mode);
      };
    $('.shopStatus').textContent = shop.status;
  }
  async function sync({ data, remember, manual = false, force = false } = {}) {
    if (shop.busy) return;
    if (!data && !auth && !saved) {
      if (manual) update('请先填写 Shopify 授权');
      return;
    }
    const today = shift(cutoff(), 4),
      end = shift(today, -1);
    shop.failed = false;
    update('正在检查 Shopify…', true);
    let stage = '连接',
      success = false;
    try {
      const keys = new Set((await storage(['*']))[0]);
      const plan = (type, first = shop.meta.opened) =>
        ranges(
          first,
          end,
          new Set(force ? [] : days(first, end).filter((d) => keys.has(keyFor(type, d)))),
          type === 'home',
        );
      const eligible = () =>
        shop.meta.all ? shop.meta.opened : [shop.meta.opened, shift(today, -59)].sort().at(-1);
      if (
        !data &&
        !manual &&
        !force &&
        shop.meta?.opened &&
        shop.inv?.date === today && shop.inv.images &&
        shop.meta?.checked === today &&
        (shop.meta.all || !plan('orders').length) &&
        !plan('home').length &&
        !plan('sales').length &&
        !plan('orders', eligible()).length
      ) {
        coverage(keys);
        success = true;
        return;
      }
      const c = data || auth || (await unseal(saved));
      if (shop.meta && shop.meta.domain !== c.domain) throw Error('店铺不同，请先切换店铺');
      await native('login', {}, c);
      const { shop: store, currentAppInstallation } = await api('profile');
      if (store.currencyCode !== 'USD' || store.ianaTimezone !== zone)
        throw Error('仅支持美元、美西时区的店铺');
      if (shop.meta && shop.meta.id !== store.id) throw Error('店铺编号不同');
      const opened = shopDay(store.createdAt);
      if (opened > end) throw Error('店铺尚无完整的美西自然日，请明天再试');
      const next = {
        id: store.id,
        opened,
        domain: c.domain,
        checked: today,
        syncedAt: shop.meta?.syncedAt,
        all: currentAppInstallation.accessScopes.some((s) => s.handle === 'read_all_orders'),
      };
      const credential = data ? (remember ? await seal(data) : null) : saved;
      const writes = [['shop', next]];
      if (data) writes.push(['shopAuth', credential]);
      await storage([], writes);
      shop.meta = next;
      saved = credential;
      auth = c;
      shop.connected = true;
      const problems = [];
      const jobs = ['home', 'sales', 'catalog', 'orders'].flatMap((type) => {
        if (type === 'catalog') return manual || force || shop.inv?.date !== today || !shop.inv?.images ? [{ type }] : [];
        return plan(type, type === 'orders' ? eligible() : opened).map(([a, b]) => ({ type, a, b }));
      });
      for (const [index, { type, a, b }] of jobs.entries()) {
        stage = { home: '销售日报', sales: 'SKU 销售', catalog: '商品库存', orders: '订单明细' }[type];
        const progress = `Shopify ${index + 1}/${jobs.length} · ${stage}`;
        try {
          if (type === 'catalog') {
            update(progress, true);
            const variants = await pages(api, 'inventory');
            const rows = variants.map(inventoryRow);
            const images = {};
            variants.forEach((v, i) => {
              const url = thumbnailURL(v.media?.nodes?.[0]?.preview?.image?.url) ||
                thumbnailURL(v.product.featuredMedia?.preview?.image?.url);
              if (url) images[rows[i].variantId] = url;
            });
            const fresh = { date: today, rows, images };
            await storage([], [['shopInventory', fresh]]);
            shop.inv = fresh;
            continue;
          }
          update(`${progress} · ${a} 至 ${b}`, true);
          const rows =
            type === 'orders' ? await orderRows(api, a, b) : await sales(api, a, b, type === 'sales');
          const writes = await Promise.all(
            days(a, b).map(async (date) => {
              const items = rows.filter((r) => r.date === date);
              return [keyFor(type, date), { date, rows: items, hash: await digest(JSON.stringify(items)) }];
            }),
          );
          await storage([], writes);
          for (const [k] of writes) keys.add(k);
          if (index === 0 && type === 'home' && onHome) {
            coverage(keys);
            await onHome();
          }
        } catch (e) {
          if (!problems.some((p) => p.startsWith(stage)))
            problems.push(stage + ' · ' + (a ? a + ' · ' : '') + e.message);
        }
      }
      coverage(keys);
      if (problems.length) throw Error(problems.join(' / '));
      if (jobs.length) {
        const completed = { ...next, syncedAt: new Date().toISOString() };
        await storage([], [['shop', completed]]);
        shop.meta = completed;
      }
      success = true;
    } catch (e) {
      shop.failed = true;
      const message = String(e.message || e);
      update(
        /连接超时|Failed to fetch|NetworkError|网络|timed out|timeout/i.test(message)
          ? 'Shopify 连接失败，请先打开 VPN，确认可以访问店铺，再点「立即更新」重试。'
          : 'Shopify 同步未完成 · ' + message,
      );
    } finally {
      if (success)
        update(`Shopify 已同步至 ${end} · ${shop.meta.all ? '已获全量订单权限' : '订单限近 60 天'}`);
      if (shop.busy) update('Shopify 同步中断');
    }
  }
  shop.status = meta ? 'Shopify 本机缓存' + (shop.connected ? '' : ' · 未记住授权') : '尚未连接 Shopify';
  return shop;
}
