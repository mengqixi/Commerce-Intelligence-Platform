import { reports, insightView, readInsight, syncInsights } from './insights.mjs';
import { tracking } from './tracking.mjs';
import { fields } from './fields.mjs';
import { shopify } from './shopify.mjs';
import { dims } from './data.mjs';
import {
  merchant,
  verifyMerchant,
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
  baseTables,
  missingAdTables,
} from './google.mjs';
import { icon } from './art.mjs';
import { productImageKeys } from './product-images.mjs';
import { dateRange, preference } from './preferences.mjs';
import { unlockTeam } from './team-login.mjs';
import { claimStartup, startupKey } from './auto-sync.mjs';
import { todayPT } from './pacific.mjs';
Object.assign(dims, {
  week: '周（周一）',
  month: '月份',
  quarter: '季度',
  year: '年份',
  brand: '品牌',
  gcolor: 'GMC 颜色',
  availability: '当前供货',
  shopping: '当前购物广告审核',
  category: '商品类目',
  adGroup: '广告组',
  ad: '广告',
  adType: '广告类型',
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
  productImagesKey = 'product-images-v1',
  pendingInsights = new Map(),
  retryGoogleDays = new Set(),
  memory = {};
let db,
  identity,
  retryDirectory = false,
  manifest = {},
  working = false,
  ready = false,
  storeGeneration = 0;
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
      if (clear === 'reports') {
        const keep = new Set(['credential', 'shopAuth', 'manualOnly', 'skipImport', productImagesKey]);
        const cursor = s.openKeyCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (!keep.has(row.key)) s.delete(row.key);
          row.continue();
        };
      } else if (clear === 'all') s.clear();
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
    if (el.closest('#syncBar')) el.hidden = !error;
    el.classList.toggle('problem', error);
  }
  memory.googleConnected = !!identity;
  memory.statusText = t;
  memory.error = error;
  memory.fresh?.();
  for (const el of document.querySelectorAll('#retryTeam,#startupKeys')) el.hidden = !error || working;
  updateButtons();
}
function networkFailure(message = '') {
  return /连接失败|连接超时|Failed to fetch|NetworkError|网络|timed out|timeout|AbortError/i.test(
    String(message),
  );
}
function guidedFailure(provider, message = '') {
  const text = String(message);
  if ($('#welcome .setup') || $('#connection[open] #keyInput')) {
    if (networkFailure(text)) return `${provider} 连接失败，请检查网络或 VPN，重新选择 JSON 文件。`;
    if (/账号不同|账号异常|资源发生变化|账号已更改/.test(text)) return text;
    return `${provider} 连接失败，请检查服务账号权限，重新选择 Google 服务账号 JSON 文件。`;
  }
  if (networkFailure(text))
    return `${provider} 连接失败，请先打开 VPN，确认可以访问 ${provider === 'Shopify' ? '店铺' : 'Google'}，再点「立即更新」重试。`;
  if (/账号不同|账号异常|店铺编号不同|店铺不同/.test(text)) return text;
  if (/HTTP (401|403)|权限|授权|未配置|未连接/i.test(text))
    return `${provider} 授权失败，请到「数据来源 → 管理密钥」检查授权后，再点「立即更新」重试。`;
  return `${provider} 更新失败，请点「立即更新」重试。`;
}
async function teamCredentials() {
  const mac = window.webkit?.messageHandlers?.teamResource;
  const teamPackage = mac ? await mac.postMessage('teamPackage') : await windowsTeamPackage();
  const buffer = await unlockTeam(teamPackage);
  try {
    const { google, shop } = JSON.parse(new TextDecoder().decode(buffer));
    identity = await credentials(new Blob([JSON.stringify(google)]));
    memory.team = true;
    return shop;
  } finally {
    new Uint8Array(buffer).fill(0);
  }
}
function windowsTeamPackage() {
  const bridge = window.chrome.webview;
  return new Promise((resolve, reject) => {
    const receive = ({ data }) => {
      if (!data?.teamPackage) return;
      clearTimeout(timer);
      bridge.removeEventListener('message', receive);
      resolve({ ...data.teamPackage, teamPasswords: data.teamPasswords });
    };
    const timer = setTimeout(() => {
      bridge.removeEventListener('message', receive);
      reject(Error('团队授权读取超时'));
    }, 10000);
    bridge.addEventListener('message', receive);
    bridge.postMessage(JSON.stringify({ team: 'boot' }));
  });
}
function welcome() {
  return `<div id="welcome"><section><span class="brandIcon" aria-hidden="true"></span><small>梦柒兮　/　美国站</small><h1>正在同步本机数据</h1><p class="shopStatus"></p><p class="syncStatus" role="status"></p><button id="retryTeam" hidden>重新连接</button><button id="startupKeys" hidden>管理密钥</button></section></div>`;
}
function firstSetup() {
  const choice = (id, image, title, detail) =>
    `<button class="connectChoice" id="${id}">${icon(image, 22)}<span><strong>${title}</strong><small>${detail}</small></span>${icon('ChevronRight', 16)}</button>`;
  const card = $('#welcome section');
  card.classList.add('setup');
  card.innerHTML = `<div class="setupBrand"><span class="brandIcon" aria-hidden="true"></span>梦柒兮 · 美国站</div>
    <h1>连接数据来源</h1>
    <p class="syncStatus" role="status"></p>
    ${memory.shop ? choice('shopOpen', 'ShoppingBag', '连接 Shopify', '销售额、订单和商品库存') : ''}
    <input id="keyInput" type="file" accept=".json,application/json" hidden>
    ${choice('startSync', 'ChartSpline', '导入 Google 服务账号 JSON', '广告投放、网站流量、自然搜索和商品目录')}
    <label><input id="rememberKey" type="checkbox" checked>在本机记住 Google 授权</label>
    ${memory.team ? '<button id="restoreTeam">恢复内置授权</button>' : ''}`;
  bindFile();
  if ($('#shopOpen')) $('#shopOpen').onclick = () => settings('shop');
  if ($('#restoreTeam')) $('#restoreTeam').onclick = () => reset('restore');
  status(memory.shop ? '请选择一个平台开始，另一个可稍后添加。' : '请选择 Google 服务账号的 JSON 文件。');
}
function fileBox() {
  return `<input id="keyInput" type="file" accept=".json,application/json" hidden><button id="startSync" class="primary">${icon('FolderOpen', 16)} ${identity ? '更换 Google JSON' : '导入 Google 服务账号 JSON'}</button><label><input id="rememberKey" type="checkbox" checked> 在本机记住 Google 授权</label><small>仅在可信电脑上保存。</small>`;
}
function bindFile() {
  const input = $('#keyInput');
  if (!input) return;
  $('#startSync').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file || busy()) return;
    const remember = $('#rememberKey').checked;
    try {
      const c = await credentials(file);
      await sync(false, c, remember, input);
    } catch (e) {
      status(e.message, true);
    }
  };
}
function busy() {
  return working || !!memory.shop?.busy || !!memory.tracking?.busy;
}
function shopStatus() {
  memory.fresh?.();
  if (memory.shop)
    for (const el of document.querySelectorAll('.shopStatus')) {
      el.textContent = memory.shop.status;
      el.classList.toggle('problem', !!memory.shop.failed);
      if (el.closest('#syncBar')) el.hidden = !memory.shop.failed;
    }
  updateButtons();
}
function updateButtons() {
  for (const el of document.querySelectorAll(
    '#connection .mbody button,#startSync,#shopOpen,#restoreTeam,[data-act=sync]',
  ))
    el.disabled = busy();
  const indicator = $('#syncProgress');
  if (indicator) indicator.hidden = !busy();
}
async function reset(mode) {
  const prompts = {
    purge: '清除本机报表、导入的原表副本和视图？保留已保存的授权并重新同步。',
    switch: '切换店铺会移除本机导入的授权、报表、原表副本和视图。请先导出需要保留的数据，确认继续？',
    restore: '恢复团队内置授权并重新同步？本机导入的授权、报表、原表副本和视图将被移除。' +
      (window.__trackingImport ? '将重新导入团队随包原表。' : ''),
  };
  if (busy() || !confirm(prompts[mode])) return;
  working = true;
  shopStatus();
  try {
    const writes = mode === 'switch' && memory.team ? [['manualOnly', true]] : [];
    if (mode !== 'restore') writes.push(['skipImport', true]);
    storeGeneration++;
    await storage([], writes, mode === 'purge' ? 'reports' : 'all');
    for (const name of Object.keys(localStorage))
      if (
        [keyName, keyName + '-period', memory.shop?.periodKey].includes(name) ||
        name.startsWith(keyName + '-charts-') ||
        name.startsWith(keyName + '-shop-view-') ||
        name.startsWith(keyName + '-ui-') ||
        name.startsWith('mqx-fields-') ||
        name === keyName + '-custom-query' ||
        name === keyName + '-custom-profiles'
      )
        localStorage.removeItem(name);
    location.reload();
  } catch (e) {
    working = false;
    status(e.message, true);
    shopStatus();
  }
}
function settings(mode = 'sync') {
  const dlg = $('#connection'),
    keys = mode === 'keys',
    onlyShop = mode === 'shop',
    onlyGoogle = mode === 'google';
  const title = onlyShop ? '连接 Shopify' : onlyGoogle ? '连接 Google' : keys ? '管理密钥' : '本机同步';
  dlg.innerHTML = `<div class="mtitle"><h2>${title}</h2><button class="ghost" id="dismiss" aria-label="关闭">${icon('X', 18)}</button></div><div class="mbody">${memory.shop && !onlyGoogle ? '<div id="shopSettings"></div>' : ''}</div>`;
  $('#dismiss').onclick = () => dlg.close();
  dlg.onclose = () => {
    if (!dlg.open) dlg.innerHTML = '';
  };
  if (!onlyShop) {
    const controls = onlyGoogle
      ? `<div class="keyForm"><p class="syncStatus" role="status"></p>${fileBox()}</div>`
      : keys
      ? `<details class="keyGroup" id="googleKeys" ${identity ? '' : 'open'}><summary>Google <span>${identity ? '已配置' : '未配置'}</span></summary><div class="keyForm"><p class="syncStatus" role="status"></p>${fileBox()}${identity ? '<button id="forget">忘记 Google 授权</button>' : ''}</div></details><div class="picker"><button id="switchStore">切换店铺</button>${memory.team ? '<button id="restoreTeam">恢复内置授权</button>' : ''}</div>`
      : `<div class="providerLine"><h3>Google</h3>${identity ? '<button id="calibrate">校准 Google</button>' : '<small>未配置</small>'}</div><p class="syncStatus" role="status"></p><div class="picker"><button id="purge">清除本机数据</button></div>`;
    dlg.querySelector('.mbody').insertAdjacentHTML('beforeend', controls);
    bindFile();
    if ($('#forget'))
      $('#forget').onclick = async () => {
        if (busy() || !confirm('忘记 Google 授权？已保存的报表会保留。')) return;
        await storage([], [['credential', null]]);
        identity = null;
        status('已忘记 Google 授权，保留本机报表。');
        settings('keys');
      };
    if ($('#calibrate'))
      $('#calibrate').onclick = () => {
        if (confirm('重新读取全部历史日期？这会增加 API 请求量。')) sync(true);
      };
    if ($('#purge')) $('#purge').onclick = () => reset('purge');
    if ($('#switchStore')) $('#switchStore').onclick = () => reset('switch');
    if ($('#restoreTeam')) $('#restoreTeam').onclick = () => reset('restore');
  }
  memory.shop?.settings(mode);
  status(memory.statusText || '', memory.error);
  shopStatus();
  if (!dlg.open) dlg.showModal();
}
async function coverage() {
  const [m, keys] = await storage(['manifest', '*']);
  manifest = m || {};
  const set = new Set(keys);
  const have = new Set();
  const repairs = new Map();
  const placementDays = [];
  for (const date of Object.keys(manifest.index || {})) {
    if (!set.has(date)) continue;
    const raw = await storage([date]);
    let day;
    try {
      day = await unpack(raw[0]);
    } catch {}
    if (!day?.date || day.date !== date || !day.rows) continue;
    const validRows = baseTables.every((k) => Array.isArray(day.rows[k]));
    if (!validRows || (await digest(JSON.stringify(day.rows))) !== manifest.index[date].hash) continue;
    have.add(date);
    if (day.rows.placement.length) placementDays.push(date);
    const missing = missingAdTables(day.rows, manifest.index[date]);
    if (missing.length) repairs.set(date, missing.join(','));
  }
  memory.repairs = repairs;
  memory.placementDays = placementDays.sort();
  const expected = days(start, cutoff());
  memory.googleDays = expected.length;
  memory.missing = expected.filter((d) => !have.has(d) || repairs.has(d));
  return have;
}
async function sync(force = false, c = identity, remember, keyInput, refreshLatest = false) {
  if (busy()) return;
  if (ready && !c && !memory.shop?.connected && remember === undefined) {
    if (!memory.auto) settings('keys');
    return;
  }
  const refreshCurrent = ready && !memory.auto && remember === undefined;
  working = true;
  memory.googleBusy = !!c;
  shopStatus();
  if (document.querySelector('.sourceDetails[open]')) memory.refreshRaw?.();
  const shopSync =
    !force && remember === undefined && memory.shop?.connected
      ? memory.shop.sync({ force, manual: ready && !memory.auto, refreshLatest })
      : null;
  let changed = false,
    api,
    failedReports = [],
    googleError = '',
    merchantError = '',
    directory;
  try {
    if (c) {
      const have = await coverage(), end = cutoff();
      // Keep the previous cache readable, but don't count it as a successful retry.
      if (refreshLatest) {
        retryGoogleDays.add(end);
        retryDirectory = true;
      }
      for (const day of retryGoogleDays) have.delete(day);
      const plan = ranges(start, end, force ? new Set() : have);
      if (!force) for (const key of new Set(memory.repairs.values())) {
        const skip = new Set(days(start, end).filter((date) => !have.has(date) || memory.repairs.get(date) !== key));
        for (const [from, to] of ranges(start, end, skip, true)) plan.push([from, to, key.split(',')]);
      }
      if (plan.length || remember !== undefined) {
        status('正在连接 Google…');
        api = await connect(c);
        if (manifest.id && manifest.id !== api.id) throw Error('授权资源发生变化，已停止同步以免混用数据。');
        if (remember !== undefined) {
          if (memory.gmc) await verifyMerchant(c, memory.gmc.account);
          await storage([], [['credential', remember ? c : null], [startupKey, todayPT()]]);
          identity = c;
          if (remember) navigator.storage?.persist?.().catch(() => {});
        }
      }
      if (force || retryDirectory || !memory.gmc?.images || memory.gmc.date !== shift(end, 4)) {
        directory = (async () => {
          try {
            status('正在读取商品目录…');
            const latest = await merchant(c);
            if (memory.gmc && memory.gmc.account !== latest.account)
              throw Error('GMC 账号已更改，请先确认店铺。');
            if (latest.date !== memory.gmc?.date || latest.hash !== memory.gmc.hash ||
              JSON.stringify(latest.images) !== JSON.stringify(memory.gmc.images)) {
              await storage([], [['gmc', latest]]);
              memory.gmc = latest;
              changed = true;
            }
          } catch (e) {
            merchantError = e.message;
          }
          retryDirectory = !!merchantError;
          memory.merchantError = merchantError;
        })();
      }
      for (const [from, to, repair] of plan) {
        let previous;
        if (repair) {
          status(`补齐广告明细 · ${from} 至 ${to}`);
          previous = new Map();
          const dates = days(from, to);
          const entries = await storage(dates);
          for (const [i, date] of dates.entries()) {
            const day = await unpack(entries[i]);
            if (day?.date !== date || (await digest(JSON.stringify(day.rows))) !== manifest.index[date].hash)
              throw Error(date + ' 缓存已变更，请重新更新。');
            previous.set(date, day);
          }
        }
        let n = 0;
        const report = () =>
          status(`同步 ${from}${from !== to ? ' 至 ' + to : ''} · ${n}/${tables.length} 张表`);
        if (!repair) report();
        const chunks = await collect(api, from, to, () => {
          n++;
          if (!repair) report();
        }, previous, repair);
        if (retryGoogleDays.has(from) && to === from && !repair && !memory.missing.includes(from) &&
            chunks[0].hash === manifest.index[from]?.hash && chunks[0].warning === manifest.index[from].warning) {
          retryGoogleDays.delete(from);
          continue;
        }
        const m = { ...manifest, id: api.id, email: c.email, index: { ...manifest.index } };
        const writes = [];
        for (let i = 0; i < chunks.length; i += 5) {
          const batch = chunks.slice(i, i + 5);
          writes.push(
            ...(await Promise.all(
              batch.map(async (day) => {
                const { date, hash, generated, warning } = day;
                m.index[date] = { hash, generated, warning, groupsPT: true };
                return [date, await packed(day)];
              }),
            )),
          );
        }
        await storage([], [...writes, ['manifest', m]]);
        if (!repair) for (const { date } of chunks) retryGoogleDays.delete(date);
        manifest = m;
        changed = true;
        if (!ready && !memory.shop?.busy && to !== end) await show();
      }
      // A first sync can finish after the user has opened a different form.
      if (keyInput && $('#connection').contains(keyInput)) $('#connection').close();
    }
  } catch (e) {
    googleError = e.message;
    memory.googleFailed = true;
  }
  try {
    if (c && !googleError) memory.googleFailed = false;
    await directory;
    if (changed) await show();
    else if (ready && memory.shopOnly) memory.refreshGoogle?.();
    if (ready && !memory.shopOnly && identity && !googleError) {
      failedReports = await syncInsights(memory, () => api || verifiedGoogle(), force || refreshLatest, refreshCurrent);
      memory.gaReportsFailed = failedReports.some((page) => reports[page].dimensions);
      memory.gmcReportsFailed = failedReports.some((page) => !reports[page].dimensions);
    }
  } catch (e) {
    googleError = e.message;
    memory.googleFailed = true;
  } finally {
    try {
      await shopSync;
      if (!ready && memory.shop?.meta) await show();
      if (!ready && !c) status(memory.shop?.status || '请连接数据来源。', true);
      else if (googleError || merchantError)
        status(
          '更新失败 · ' +
            [
              googleError && guidedFailure('Google', googleError),
              merchantError && guidedFailure('GMC', merchantError),
            ]
              .filter(Boolean)
              .join(' / '),
          true,
        );
      else if (failedReports.length) {
        const first = reports[failedReports[0]].title;
        const label = failedReports.length === 1 ? first : `${first}等 ${failedReports.length} 张报表`;
        status(`${label}未更新，请检查网络或权限后点「立即更新」。`, true);
      } else status(c ? `Google 日报已齐全 · 截至 ${cutoff()} PT` : 'Google 未连接');
    } finally {
      memory.googleBusy = false;
      working = false;
      if (ready) {
        await memory.preview;
        await memory.tracking?.refresh(null, false, refreshCurrent || refreshLatest);

        memory.refreshRaw?.();
      }
      status(memory.statusText, memory.error);
      shopStatus();
    }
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
      [index, ...entries] = await storage(['manifest', ...list]);
    for (const [idx, v] of entries.entries()) {
      const date = list[idx];
      let day;
      try {
        day = await unpack(v);
        if (
          !day ||
          day.date !== date ||
          baseTables.some((k) => !Array.isArray(day.rows[k])) ||
          (await digest(JSON.stringify(day.rows))) !== index.index[date].hash
        )
          throw Error();
      } catch {
        if (!working || !ready) await storage([], [[date, undefined]]);
        await coverage();
        memory.fresh?.();
        throw Error(date + ' 缓存缺失或损坏，请重新打开补齐。');
      }
      // 0.5.7 snapshots do not have the adGroup table. Their original hash
      // remains valid, so show the existing data while the next sync fills it.
      if (!index.index[date].groupsPT || !Array.isArray(day.rows.adGroup)) day.rows.adGroup = [];
      if (!Array.isArray(day.rows.ad)) day.rows.ad = [];
      if (!Array.isArray(day.rows.groupRegion)) day.rows.groupRegion = [];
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

function imageMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, item]) =>
        key &&
        ((typeof item === 'string' && item.startsWith('data:image/')) ||
          (item && typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image/'))),
    ),
  );
}
async function saveProductImages(next) {
  const images = imageMap(next);
  await storage([], [[productImagesKey, images]]);
  memory.productImages = images;
  memory.refreshImages?.();
  return memory.productImages;
}
function setupProductImages(saved) {
  memory.productImages = imageMap(saved);
  memory.saveProductImage = async (keys, dataUrl, name = '') => {
    const next = { ...memory.productImages };
    for (const key of keys || []) {
      const normalized = String(key || '').trim().toLowerCase();
      if (normalized) next[normalized] = { dataUrl, name, updatedAt: new Date().toISOString() };
    }
    return saveProductImages(next);
  };
  memory.removeProductImage = async (keys) => {
    const next = { ...memory.productImages };
    for (const key of keys || []) delete next[String(key || '').trim().toLowerCase()];
    return saveProductImages(next);
  };
  memory.storeTrackingBook = async (products, writes, replacing) => {
    // Only discard pictures owned by the previous workbook. User uploads take priority.
    const next = Object.fromEntries(Object.entries(memory.productImages)
      .filter(([, entry]) => !replacing || entry.source !== '原表格'));
    let changed = Object.keys(next).length !== Object.keys(memory.productImages).length;
    for (const product of products || []) {
      if (!product?.picture) continue;
      for (const key of productImageKeys(product)) {
        if (!Object.hasOwn(next, key) && key !== '__proto__') {
          next[key] = { dataUrl: product.picture, source: '原表格', updatedAt: new Date().toISOString() };
          changed = true;
        }
      }
    }
    if (changed) writes.push([productImagesKey, next]);
    if (writes.length) await storage([], writes);
    if (changed) memory.productImages = next;
    return changed;
  };
}
let rendering = Promise.resolve();
function show() {
  rendering = rendering.catch(() => {}).then(displayReport);
  return rendering;
}
async function displayReport() {
  const initial = memory.shopOnly;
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
  const { from, to } = dateRange(dates, preference(keyName + '-period'));
  window.__report = await report(Math.max(0, from - (to - from + 1)), to);
  if (ready) {
    Object.assign(memory, { from, to });
    memory.replaceReport(window.__report, initial);
    return;
  }
  Object.assign(memory, {
    from,
    to,
    report,
    raw: (type, a, b) => report(memory.dates.indexOf(a), memory.dates.indexOf(b), type),
    cutoff,
    settings,
    updateShopStatus: shopStatus,
    keyName,
    names: dims,
    period: periodForDay,
    reports,
    insightView,
    insight: (page, from, to, force, options) => {
      const generation = storeGeneration;
      const guardedStorage = (...args) => {
        if (generation !== storeGeneration) throw Error('店铺已切换');
        return storage(...args);
      };
      return readInsight(
        page,
        from,
        to,
        identity,
        memory.gmc?.account,
        options?.login || verifiedGoogle,
        guardedStorage,
        force,
        { ...options, pending: pendingInsights },
      );
    },
    fields: (...args) => fields(...args, verifiedGoogle, storage),
    sync: () => sync(),
    status,
  });
  window.__local = memory;
  memory.launch();
  ready = true;
  $('#welcome')?.remove();
  if (memory.tracking) memory.preview = memory.tracking.preview();
}
async function verifiedGoogle() {
  if (!identity) throw Error('请在「数据来源 → 管理密钥」连接 Google');
  const api = await connect(identity);
  if (api.id !== manifest.id) throw Error('授权资源已更改');
  return api;
}
async function startupSync() {
  memory.auto = true;
  try {
    if (await claimStartup(db, todayPT())) {
      await sync(false, identity, undefined, undefined, true);
    } else if (!ready) {
      status('今天已尝试同步，暂无本机数据。请检查网络或 VPN 后点「重新连接」。', true);
    } else {
      status('今天已尝试同步，正在使用本机缓存。');
    }
  } finally {
    memory.auto = false;
  }
}
export async function boot(launch) {
  memory.launch = launch;
  document.body.insertAdjacentHTML('beforeend', welcome() + '<dialog id="connection"></dialog>');
  $('#retryTeam').onclick = () => {
    if (!db || (!identity && !memory.shop?.connected)) return location.reload();
    sync(false, identity, undefined, undefined, true).catch(e => status(e.message, true));
  };
  $('#startupKeys').disabled = true;
  status('正在检查本机缓存…');
  try {
    if (
      !window.isSecureContext ||
      !crypto.subtle ||
      !(location.protocol === 'file:' || location.origin === 'https://mqx-sync.localhost')
    )
      throw Error('请使用本机文件或桌面应用。');
    let teamShop;
    if (window.__team) {
      try {
        teamShop = await teamCredentials();
      } catch {
        return status('无法读取内置授权，请检查团队版程序。', true);
      }
    }
    db = await openDB();
    const [userKey, gmc, manualOnly, productImages] = await storage([
      'credential',
      'gmc',
      'manualOnly',
      productImagesKey,
    ]);
    memory.gmc = gmc;
    setupProductImages(productImages);
    // Absent records inherit bundled credentials. Explicit null means the user opted out.
    if (manualOnly) teamShop = identity = undefined;
    if (userKey !== undefined) identity = userKey;
    let syncingShop = false;
    memory.shop = await shopify(
      storage,
      start,
      (cached) => {
        const finished = syncingShop && !memory.shop.busy;
        syncingShop = memory.shop.busy;
        shopStatus();

        if (ready && !memory.shop.busy) {
          if (!cached) memory.refreshShop?.();
          if (finished && !working && memory.shop.connected)
            memory.preview?.then(() => memory.tracking.refresh());
        }
        if (!ready && !memory.shop?.busy && memory.shop?.meta && !working) {
          $('#connection').close();
          show().then(() => status('仅 Shopify · 可在「管理密钥」连接 Google'));
        }
      },
      teamShop,
      async () => {
        if (ready) return;
        $('#connection').close();
        await show();
      },
    );
    if (memory.shop) {
      memory.tracking = tracking({
        storage,
        shop: memory.shop,
        lock: shopStatus,
        importEnabled:
          window.__trackingImport &&
          !manualOnly &&
          userKey === undefined &&
          (await storage(['shopAuth']))[0] === undefined,
        blocked: () => working || memory.shop.busy,
        google: verifiedGoogle,
        storeTrackingBook: memory.storeTrackingBook,
      });
    }
    $('#startupKeys').disabled = false;
    $('#startupKeys').onclick = () => settings('keys');
    await show();
    if (identity || memory.shop?.connected) await startupSync();
    else if (!ready) firstSetup();
    else status('仅本机缓存');
  } catch (e) {
    status('无法读取本机缓存，请使用非隐私窗口重试。' + e.message, true);
    if (db && identity && e.message.includes('缓存缺失或损坏')) await startupSync();
  }
}
