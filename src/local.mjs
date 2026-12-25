import { tracking } from './tracking.mjs';
import { fields } from './fields.mjs';
import { shopify } from './shopify.mjs';
import { dims } from './data.mjs';
import {
  merchant,
  collect,
  connect,
  credentials,
  cutoff,
  days,
  digest,
  pacific,
  ranges,
  shift,
  tables,
} from './google.mjs';
import { icon } from './art.mjs';
Object.assign(dims, {
  week: '周（周一）',
  month: '月份',
  quarter: '季度',
  year: '年份',
  brand: '品牌',
  gcolor: 'GMC 颜色',
  availability: '当前供货',
  shopping: '购物广告审核',
  category: '商品类目',
});
function periodForDay(date) {
  const d = new Date(date).getUTCDay(),
    year = date.slice(0, 4);
  return {
    week: shift(date, -((d + 6) % 7)),
    month: date.slice(0, 7),
    year,
    quarter: year + ' Q' + Math.ceil(Number(date.slice(5, 7)) / 3),
    weekday: '周' + '日一二三四五六'[d],
  };
}
const start = '2026-10-26',
  $ = (s) => document.querySelector(s);
const keyName = 'mqx-local-v1',
  memory = {};
let db,
  identity,
  manifest = {},
  working = false,
  ready = false;
function openDB() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(keyName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('cache');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
function storage(read = [], writes = [], clear = false) {
  return new Promise((ok, fail) => {
    const tx = db.transaction('cache', writes.length || clear ? 'readwrite' : 'readonly'),
      s = tx.objectStore('cache');
    tx.onabort = () => fail(Error('本地存储失败，请检查可用空间和浏览器权限。'));
    try {
      if (clear) s.clear();
      for (const [k, v] of writes) {
        if (v === undefined) s.delete(k);
        else s.put(v, k);
      }
      const got = read.map((k) => (k === '*' ? s.getAllKeys() : s.get(k)));
      tx.oncomplete = () => ok(got.map((r) => r.result));
    } catch (e) {
      tx.abort();
      fail(e);
    }
  });
}
async function packed(day) {
  if (!window.CompressionStream) return day;
  return new Response(
    new Blob([JSON.stringify(day)]).stream().pipeThrough(new CompressionStream('gzip')),
  ).arrayBuffer();
}
async function unpack(v) {
  return v instanceof ArrayBuffer
    ? new Response(new Blob([v]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
    : v;
}
function status(t, error = false) {
  for (const el of document.querySelectorAll('.syncStatus')) {
    el.textContent = t;
    if (el.closest('#syncBar')) el.hidden = !error && (!working || !/正在|同步 \d/.test(t));
    el.classList.toggle('problem', error);
  }
  memory.statusText = t;
  memory.error = error;
  memory.fresh?.();
  if ($('#retryTeam')) $('#retryTeam').hidden = !error || working;
  for (const el of document.querySelectorAll('[data-act=sync],#startSync,#purge,#calibrate'))
    el.disabled = working || !!memory.tracking?.busy;
}
async function teamCredentials() {
  const bridge = window.chrome.webview;
  const { teamPackage, unlock, owner } = await new Promise((resolve, reject) => {
    const receive = ({ data }) => {
      if (!data?.teamPackage) return;
      clearTimeout(timer);
      bridge.removeEventListener('message', receive);
      resolve(data);
    };
    const timer = setTimeout(() => {
      bridge.removeEventListener('message', receive);
      reject(Error('团队授权读取超时'));
    }, 10000);
    bridge.addEventListener('message', receive);
    bridge.postMessage(JSON.stringify({ team: 'boot' }));
  });
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const { iv, box } = JSON.parse(teamPackage);
  const key = await crypto.subtle.importKey('raw', bytes(unlock), 'AES-GCM', false, ['decrypt']);
  const buffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, key, bytes(box));
  try {
    const { google, shop } = JSON.parse(new TextDecoder().decode(buffer));
    identity = await credentials(new Blob([JSON.stringify(google)]));
    memory.team = { owner: !!owner };
    return shop;
  } finally {
    new Uint8Array(buffer).fill(0);
  }
}
function firstScreen() {
  if (window.__team)
    return `<div id="welcome"><section><div class="mark">${icon('ShoppingBag', 29)}</div><small>梦柒兮　/　美国站 · 团队版</small><h1>正在同步本机数据</h1><p class="shopStatus"></p><p class="syncStatus" role="status"></p><small>首次同步较久，下次只补缺失日期。</small><button id="retryTeam" hidden>重新连接</button></section></div>`;
  return `<div id="welcome"><section><div class="mark">${icon('ShoppingBag', 29)}</div><small>梦柒兮　/　美国站</small><h1>连接经营数据</h1><p>选择 Google 服务账号文件。</p><div class="providers"><span>Google Ads</span><span>GA4</span><span>Search Console</span><span>GMC</span></div>${fileBox()}<p class="syncStatus" role="status"></p><small>Google 日报从 ${start} 起，更新至美西当天前 4 天。</small></section></div>`;
}
function fileBox() {
  return `<input id="keyInput" type="file" accept=".json,application/json" hidden><button id="startSync" class="primary">${icon('RefreshCcw', 16)} 选择 JSON 并同步</button><label><input id="rememberKey" type="checkbox" checked> 在这台私人电脑记住授权，打开时自动补缺</label><small>密钥文件不上传。任何能使用此电脑账户的人都可能调用授权或查看报表。</small>`;
}
function bindFile() {
  const input = $('#keyInput');
  if (!input) return;
  $('#startSync').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file || working || memory.shop?.busy || memory.tracking?.busy) return;
    try {
      const c = await credentials(file);
      if (manifest.email && manifest.email !== c.email)
        throw Error('服务账号不同。请先清除本机缓存再切换店铺。');
      await sync(false, c, $('#rememberKey').checked);
    } catch (e) {
      status(e.message, true);
    }
  };
}
function shopStatus() {
  if (!memory.shop) return;
  memory.fresh?.();
  for (const el of document.querySelectorAll('.shopStatus')) {
    el.textContent = memory.shop.status;
    if (el.closest('#syncBar')) el.hidden = !memory.shop.busy && !memory.shop.failed;
  }
  for (const el of document.querySelectorAll(
    '#shopSettings button,#purge,#calibrate,#startSync,[data-act=sync]',
  ))
    el.disabled = memory.shop.busy || working || !!memory.tracking?.busy;
}
function settings(onlyShop = false) {
  const dlg = $('#connection');
  dlg.innerHTML = `<div class="mtitle"><h2>本机同步</h2><button id="dismiss">关闭</button></div><div class="mbody"><p>起点 ${start} · 截止 ${cutoff()} · 美西时间</p><p class="syncStatus" role="status"></p>${fileBox()}<div class="picker"><button id="forget">忘记 Google 授权</button><button id="calibrate">校准 Google</button><button id="purge">清除本机数据</button></div><small>忘记授权后仍可查看历史。校准会重新查询全部日期，仅在核对历史修订时使用。</small></div>`;
  if (memory.team) {
    dlg.querySelector('.mbody').innerHTML =
      `<h3>Google · 团队授权</h3><p class="syncStatus"></p><div class="picker"><button id="calibrate">校准 Google</button><button id="purge">清除本机数据</button>${memory.team.owner ? '<button id="reveal">查看团队激活码</button>' : ''}</div><small>历史数据保存在程序旁的「历史记录」中。清除会删除本机报表、视图和导入的原表副本，保留团队激活状态。</small>`;
    if ($('#reveal'))
      $('#reveal').onclick = () => window.chrome.webview.postMessage(JSON.stringify({ team: 'reveal' }));
  } else if (onlyShop) dlg.querySelector('.mbody').innerHTML = '';
  else if (memory.shop)
    dlg.querySelector('.mbody').insertAdjacentHTML('afterbegin', '<h3>Google · 广告与分析</h3>');
  if (memory.shop) {
    dlg.querySelector('.mbody').insertAdjacentHTML('afterbegin', '<div id="shopSettings"></div>');
    memory.shop.settings();
  }
  $('#dismiss').onclick = () => dlg.close();
  dlg.onclose = () => {
    dlg.innerHTML = '';
  };
  if (onlyShop) {
    dlg.showModal();
    return;
  }
  bindFile();
  if ($('#forget'))
    $('#forget').onclick = async () => {
      if (working) return;
      await storage([], [['credential', undefined]]);
      identity = null;
      status('已忘记 Google 授权。下次补缺需要重新选择 JSON。');
    };
  $('#calibrate').onclick = () => {
    if (!identity) return status('请先选择 JSON。', true);
    if (confirm('重新读取全部历史日期？这会增加 API 请求量。')) sync(true);
  };
  $('#purge').onclick = async () => {
    if (
      !working &&
      !memory.shop?.busy &&
      confirm(
        memory.team
          ? '清除本机报表、原表副本和视图，保留团队激活并重新同步？'
          : '清除本机所有报表、授权和本地视图？',
      )
    ) {
      await storage([], [], true);
      localStorage.removeItem(keyName);
      localStorage.removeItem(keyName + '-period');
      if (memory.shop) localStorage.removeItem(memory.shop.periodKey);
      for (const name of Object.keys(localStorage))
        if (name.startsWith('mqx-fields-')) localStorage.removeItem(name);
      location.reload();
    }
  };
  status(memory.statusText, memory.error);
  shopStatus();
  dlg.showModal();
}
async function coverage() {
  const [m, keys] = await storage(['manifest', '*']);
  manifest = m || {};
  const set = new Set(keys);
  const have = new Set(Object.keys(manifest.index || {}).filter((d) => set.has(d)));
  memory.missing = days(start, cutoff()).filter((d) => !have.has(d));
  return have;
}
async function sync(force = false, c = identity, remember) {
  if (working || memory.shop?.busy || memory.tracking?.busy) return;
  working = true;
  shopStatus();
  let changed = false;
  try {
    if (!force && remember === undefined && memory.shop?.connected)
      await memory.shop.sync({ force, manual: ready && !memory.auto });
    if (memory.shopOnly && !c) return status('仅 Shopify · 可在本机设置连接 Google');
    const have = await coverage(),
      end = cutoff(),
      plan = ranges(start, end, force ? new Set() : have);
    if (!c && plan.length) {
      if (ready && !$('#connection').open) settings();
      return status('有缺失日期，请选择服务账号文件补齐。', true);
    }
    let api;
    if (plan.length || remember !== undefined) {
      status('正在连接 Google…');
      api = await connect(c);
      if (manifest.id && manifest.id !== api.id) throw Error('授权资源发生变化，已停止同步以免混用数据。');
      if (remember !== undefined) {
        identity = c;
        await storage([], [['credential', remember ? c : undefined]]);
        if (remember) navigator.storage?.persist?.().catch(() => {});
      }
    }
    let merchantError = '';
    if (c && (force || memory.gmc?.date !== shift(end, 4))) {
      try {
        status('正在读取 Merchant Center 商品目录…');
        const latest = await merchant(c);
        if (memory.gmc && memory.gmc.account !== latest.account)
          throw Error('GMC 账号已更改，请先确认店铺。');
        await storage([], [['gmc', latest]]);
        memory.gmc = latest;
        memory.merchantError = '';
        if (ready && !plan.length) {
          location.reload();
          return;
        }
      } catch (e) {
        merchantError = e.message;
        memory.merchantError = merchantError;
      }
    }
    if (!plan.length) {
      if (merchantError) return status('历史已齐全 · ' + merchantError, true);
      if (remember !== undefined && ready) $('#connection').close();
      return status(`Google 日报已齐全 · 截至 ${end} PT`);
    }
    for (const [from, to] of plan) {
      let n = 0;
      const report = () =>
        status(`同步 ${from}${from !== to ? ' 至 ' + to : ''} · ${n}/${tables.length} 张表`);
      report();
      const chunks = await collect(api, from, to, () => {
        n++;
        report();
      });
      const m = { ...manifest, id: api.id, email: c.email, index: { ...manifest.index } };
      const writes = [];
      for (const day of chunks) {
        const { date, hash, generated, warning } = day;
        m.index[date] = { hash, generated, warning };
        writes.push([date, await packed(day)]);
      }
      await storage([], [...writes, ['manifest', m]]);
      manifest = m;
      changed = true;
    }
    if (ready) {
      location.reload();
      return;
    }
    await show();
    if (merchantError) return status(merchantError, true);
    status(`Google 日报已齐全 · 截至 ${end} PT`);
  } catch (e) {
    if (changed && ready) return location.reload();
    if ((changed || memory.shop?.meta) && !ready) await show();
    status('同步未完成 · ' + e.message + ' 已保存的日期仍可用。', true);
  } finally {
    working = false;
    if (ready) await memory.tracking?.refresh();
    status(memory.statusText, memory.error);
    shopStatus();
  }
}
async function report(from, to, rawTable) {
  const dates = memory.dates,
    slice = dates.slice(from, to + 1),
    data = Object.fromEntries(tables.map((k) => [k, []])),
    names = new Map(),
    items = new Map();
  for (let i = 0; !memory.shopOnly && i < slice.length; i += 10) {
    const list = slice.slice(i, i + 10),
      entries = await storage(list);
    for (const [idx, v] of entries.entries()) {
      const date = list[idx];
      let day;
      try {
        day = await unpack(v);
        if (
          !day ||
          day.date !== date ||
          tables.some((k) => !Array.isArray(day.rows[k])) ||
          (await digest(JSON.stringify(day.rows))) !== manifest.index[date].hash
        )
          throw Error();
      } catch {
        await storage([], [[date, undefined]]);
        await coverage();
        memory.fresh?.();
        throw Error(date + ' 缓存缺失或损坏，请重新打开补齐。');
      }
      if (rawTable) {
        for (const r of day.rows[rawTable]) data[rawTable].push(r);
        continue;
      }
      for (const k of tables)
        for (const r of day.rows[k]) {
          data[k].push(r);
          if (k === 'site') items.set(r.sku, r);
          if (k === 'ads') names.set(r.sku, r.title);
        }
    }
  }
  if (rawTable) return data[rawTable];
  const catalog = [...new Set([...items.keys(), ...names.keys()])].sort().map((sku) => ({
    sku,
    spu: sku.match(/^shopify_[A-Z]{2}_(\d+)_\d+$/)?.[1] || sku,
    name: items.get(sku)?.title || names.get(sku) || sku,
    color: items.get(sku)?.color || '未标注',
    source: items.has(sku) ? (names.has(sku) ? '双方' : 'GA4') : 'Ads',
  }));
  const { site, ads, ...reports } = data;
  const notes = [`当前载入 ${slice[0]} 至 ${slice.at(-1)} 的明细。历史按日期保存在本机。`];
  if (!memory.shopOnly && slice.some((d) => manifest.index[d].warning))
    notes.push('GA4 提示阈值、采样或高基数合并，明细可能不完整。');
  return {
    dates,
    boundaries: [...dates, shift(dates.at(-1), 1)].map((d) => pacific(d, 0)),
    catalog,
    site,
    ads,
    reports,
    generated: memory.generated,
    notes,
    from,
    to,
  };
}
async function show() {
  const have = await coverage(),
    dates = [];
  for (const d of days(start, cutoff())) {
    if (!have.has(d)) break;
    dates.push(d);
  }
  memory.shopOnly = !dates.length && !!memory.shop?.meta;
  if (memory.shopOnly) dates.push(...days(start, cutoff()));
  if (!dates.length) return;
  memory.dates = dates;
  memory.generated = memory.shopOnly
    ? new Date().toISOString()
    : dates
        .map((d) => manifest.index[d].generated)
        .sort()
        .at(-1);
  memory.code = memory.shopOnly
    ? ''
    : (await digest(manifest.id + dates.map((d) => d + manifest.index[d].hash).join('')))
        .slice(0, 12)
        .toUpperCase();
  const period = JSON.parse(localStorage.getItem(keyName + '-period') || 'null');
  const n = Math.min(dates.length, period?.last || 28);
  const f = dates.indexOf(period?.from),
    t = dates.indexOf(period?.to);
  const from = f >= 0 && t >= f ? f : dates.length - n,
    to = f >= 0 && t >= f ? t : dates.length - 1;
  window.__report = await report(Math.max(0, from - (to - from + 1)), to);
  Object.assign(memory, {
    from,
    to,
    report,
    raw: (type, a, b) => report(dates.indexOf(a), dates.indexOf(b), type),
    cutoff,
    settings,
    updateShopStatus: shopStatus,
    keyName,
    names: dims,
    period: periodForDay,
    fields: (...args) =>
      fields(
        ...args,
        async () => {
          if (!identity) throw Error('请在本机设置中选择服务账号文件。');
          const api = await connect(identity);
          if (api.id !== manifest.id) throw Error('授权资源已更改');
          return api;
        },
        storage,
      ),
    sync: () => sync(),
    status,
  });
  window.__local = memory;
  memory.launch();
  ready = true;
  $('#welcome')?.remove();
}
function watchDates() {
  let checked = cutoff();
  async function check(reconnected = false) {
    const target = cutoff();
    if (
      (!reconnected && checked === target) ||
      working ||
      memory.shop?.busy ||
      memory.tracking?.busy ||
      document.querySelector('dialog[open]') ||
      (!identity && !memory.shop?.connected)
    )
      return;
    checked = target;
    memory.auto = true;
    try {
      await sync();
    } finally {
      memory.auto = false;
    }
  }
  setInterval(() => check(), 60000);
  window.addEventListener('focus', () => check());
  window.addEventListener('online', () => check(true));
}
export async function boot(launch) {
  memory.launch = launch;
  document.body.insertAdjacentHTML('beforeend', firstScreen() + '<dialog id="connection"></dialog>');
  bindFile();
  if ($('#retryTeam')) $('#retryTeam').onclick = () => location.reload();
  status('正在检查本机缓存…');
  try {
    if (
      !window.isSecureContext ||
      !crypto.subtle ||
      !(location.protocol === 'file:' || location.origin === 'https://mqx-sync.localhost')
    )
      throw Error('请使用本机文件或桌面应用。');
    db = await openDB();
    let teamShop;
    if (window.__team) {
      [memory.gmc] = await storage(['gmc']);
      try {
        teamShop = await teamCredentials();
      } catch {
        return status('团队授权无法解锁，请核对程序和激活信息。', true);
      }
    } else [identity, memory.gmc] = await storage(['credential', 'gmc']);
    let syncingShop = false;
    memory.shop = await shopify(
      storage,
      start,
      () => {
        const finished = syncingShop && !memory.shop.busy;
        syncingShop = memory.shop.busy;
        shopStatus();
        if (ready && !memory.shop.busy) {
          memory.refreshShop?.();
          if (finished && !working && memory.shop.connected) memory.tracking?.refresh();
        }
        if (!ready && !memory.shop?.busy && memory.shop?.meta && !working) {
          $('#connection').close();
          show().then(() => status('仅 Shopify · 可在本机设置连接 Google'));
        }
      },
      teamShop,
    );
    if (memory.shop) {
      memory.tracking = tracking({
        storage,
        shop: memory.shop,
        lock: shopStatus,
        blocked: () => working || memory.shop.busy,
        google: async () => {
          if (!identity) throw Error('请在本机设置中连接 Google');
          const api = await connect(identity);
          if (api.id !== manifest.id) throw Error('授权资源已更改');
          return api;
        },
      });
      if (!memory.team) {
        $('#welcome section').insertAdjacentHTML('beforeend', '<button id="shopOpen">连接 Shopify</button>');
        $('#shopOpen').onclick = () => settings(true);
        $('#welcome p').textContent =
          '选择 Google 授权文件，或连接 Shopify。';
      }
    }
    watchDates();
    await show();
    if (identity || ready) {
      memory.auto = true;
      await sync();
      memory.auto = false;
    } else status('请选择本机 JSON 文件。');
  } catch (e) {
    status('无法读取本机缓存，请使用非隐私窗口重试。' + e.message, true);
    if (db && identity && e.message.includes('缓存缺失或损坏')) await sync();
  }
}
