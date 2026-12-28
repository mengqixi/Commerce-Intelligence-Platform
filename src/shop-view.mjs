import { trendOptions } from './trend.mjs';
import { icon } from './art.mjs';
import { thumbnail, productImageButton, prepareProductImage } from './product-images.mjs';
import { digest } from './google.mjs';
import { preference } from './preferences.mjs';
const labels = {
  date: '日期',
  week: '周（周一）',
  month: '月份',
  sku: 'SKU',
  title: '商品',
  variant: '规格',
  net: '净销售额',
  units: '净销售件数',
  orders: '订单数',
  total: '总销售额',
  gross: '毛销售额',
  discount: '折扣',
  returns: '退货金额',
  vendor: '品牌',
  price: '单价',
  stock: '当前库存',
  status: '状态',
  productId: '商品 ID',
  variantId: '规格 ID',
  time: '下单时间 PT',
  name: '订单号',
  amount: '当前金额',
  quantity: '当前件数',
  payment: '付款状态',
  fulfillment: '履约状态',
  cancelled: '已取消',
};
const fields = {
  home: [
    ['date', 'week', 'month'],
    ['net', 'total', 'orders', 'units'],
  ],
  sales: [
    ['sku', 'title', 'variant', 'date', 'week', 'month'],
    ['net', 'units', 'gross', 'discount', 'returns'],
  ],
  catalog: [['title', 'sku', 'variant', 'stock', 'price', 'status', 'vendor', 'productId', 'variantId'], []],
  orders: [['time', 'name', 'amount', 'quantity', 'payment', 'fulfillment', 'cancelled'], []],
};
const names = { home: '销售日报', sales: '商品销售', catalog: '商品库存', orders: '订单明细' };
const money = ['net', 'total', 'gross', 'discount', 'returns', 'price', 'amount'];
const fmt = (k, v) =>
  typeof v === 'number'
    ? v.toLocaleString('en-US', money.includes(k) ? { style: 'currency', currency: 'USD' } : {})
    : v;
function group(rows, dims, metrics) {
  const map = new Map();
  for (const row of rows) {
    const key = JSON.stringify(dims.map((d) => row[d]));
    if (!map.has(key))
      map.set(key, Object.fromEntries([...dims.map((d) => [d, row[d]]), ...metrics.map((m) => [m, 0])]));
    const out = map.get(key);
    for (const k of metrics) out[k] += Math.round(row[k] * 100);
  }
  for (const r of map.values()) for (const k of metrics) r[k] /= 100;
  return [...map.values()];
}
export async function shopView(root, s, { dates, from, to }, { esc, chart, draw, period, isCurrent, disposeCharts }) {
  const page = s.page,
    shop = this,
    range = dates.slice(from, to + 1),
    [dims, metrics] = fields[page];
  const panel = document.createElement('div');
  panel.className = 'shopPanel';
  let result;
  try {
    result = await shop.read(page, range);
  } catch {
    if (!isCurrent()) return;
    const previous = root.querySelector('.shopPanel');
    if (previous) {
      const warning = previous.querySelector('.shopNotice') || document.createElement('p');
      warning.className = 'shopGap shopNotice';
      warning.setAttribute('role', 'status');
      warning.textContent = '读取失败，已保留上次结果。请重新同步。';
      previous.prepend(warning);
    } else root.textContent = '读取失败，请重新同步';
    return;
  }
  // Keep the old table visible during a refresh and ignore late reads after navigation.
  if (!isCurrent()) return;
  disposeCharts();
  root.replaceChildren(panel);
  const { missing } = result,
    stat = metrics.length > 0,
    rows = stat ? result.rows.map((r) => ({ ...r, ...period(r.date) })) : result.rows;
  const viewId = s.customOrigin ? 'custom-' + page : page;
  const prefKey = `${window.__local.keyName}-shop-view-${viewId}`;
  const saved = preference(prefKey);
  const validKeys = (keys) => Array.isArray(keys) && keys.some(k => dims.includes(k)) &&
    (!stat || keys.some(k => metrics.includes(k)));
  const options = ((s.shopOptions ??= {})[viewId] ??= {
    keys: validKeys(saved?.keys) ? saved.keys :
      page === 'sales'
        ? ['sku', 'title', 'net', 'units']
        : page === 'home'
          ? ['date', ...metrics]
          : dims.slice(0, 7),
    sort: page === 'home' ? 'date' : stat ? 'net' : page === 'orders' ? 'time' : 'stock',
    asc: false,
    trend: saved?.trend,
  });
  function remember() {
    try { localStorage.setItem(prefKey, JSON.stringify({ keys: options.keys, trend: options.trend })); }
    catch { notice('显示设置未保存，请检查本机存储空间。'); }
  }
  if (s.openShopFields) {
    options.open = true;
    delete s.openShopFields;
  }
  const keys = options.keys.filter((k) => [...dims, ...metrics].includes(k)),
    selected = dims.filter((d) => keys.includes(d)),
    measures = metrics.filter((m) => keys.includes(m));
  const info = {
    home: '按 Shopify 销售发生日统计，含退货调整。总销售额包含税费、运费等，不能与 GA4 收入相加。',
    sales: '按销售发生日和成交时的商品资料统计，净销售额不含运费和税。',
    catalog: `${shop.inv?.date || '未同步'} PT · 当前各地点库存合计，不随报表日期变化。`,
    orders: '按下单时间列示，排除测试订单，保留取消标记。金额和状态为读取时快照，不等于销售日报。',
  };
  panel.innerHTML = `<div class="shopTools"><input type="search" id="shopFind" placeholder="搜索当前报表" aria-label="搜索当前报表" value="${esc(options.search || '')}"><button id="shopPick">${icon('SlidersHorizontal', 15)}${stat ? '选择维度和指标' : '选择字段'}</button><details class="explain"><summary>统计口径与校验码</summary><small>${info[page]}　校验码 <code>计算中…</code></small></details></div><div id="shopFields" hidden>${[...dims, ...metrics].map((k) => `<label><input type="checkbox" value="${k}" ${keys.includes(k) ? 'checked' : ''}>${labels[k]}</label>`).join('')}</div>${missing.length ? `<p class="shopGap">${missing.length} 天未同步（首个缺口 ${missing[0]}），仅展示已读取的日期。${page === 'orders' && !shop.meta.all ? '店铺尚未授予全部历史订单权限。' : ''}</p>` : ''}${page === 'catalog' ? '<input id="shopImageFile" type="file" accept="image/jpeg,image/png,image/webp" hidden>' : ''}<div id="shopRows"></div>`;
  const $ = (q) => panel.querySelector(q);
  function notice(text) {
    let el = $('.shopNotice');
    if (!el) {
      el = document.createElement('p');
      el.className = 'shopGap shopNotice';
      el.setAttribute('role', 'status');
      $('#shopRows').before(el);
    }
    el.textContent = text;
  }
  // Hash original provider rows only when the user expands the verification details.
  const shopId = shop.meta.id,
    coverage = page === 'catalog' ? shop.inv?.date : range;
  const details = $('.explain');
  details.ontoggle = async () => {
    if (!details.open) return;
    details.ontoggle = null;
    try {
      const original = result.rows.map((r) => JSON.stringify(r)).sort();
      const code = await digest(JSON.stringify([shopId, page, coverage, missing, original]));
      $('code').textContent = code.slice(0, 12).toUpperCase();
    } catch {
      $('code').textContent = '计算失败';
    }
  };
  $('#shopPick').onclick = () => {
    options.open = $('#shopFields').hidden;
    $('#shopFields').hidden = !options.open;
  };
  $('#shopFields').onchange = (e) => {
    const pick = [...panel.querySelectorAll('#shopFields input:checked')].map((el) => el.value);
    if (!validKeys(pick)) {
      e.target.checked = true;
      notice(stat ? '请至少保留一个分组维度和一个指标。' : '请至少保留一列。');
      return;
    }
    options.keys = pick;
    options.open = true;
    remember();
    draw();
  };
  $('#shopFields').hidden = !options.open;
  let imageTarget = null;
  if (page === 'catalog') {
    $('#shopImageFile').onchange = async (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file || !imageTarget) return;
      try {
        await window.__local.saveProductImage(imageTarget.keys, await prepareProductImage(file), file.name);
        $('.shopNotice')?.remove();
        render();
      } catch (e) {
        notice(e.message);
      } finally {
        imageTarget = null;
      }
    };
    panel.addEventListener('click', (event) => {
      const button = event.target.closest('[data-product-image]');
      if (!button) return;
      try {
        imageTarget = JSON.parse(button.dataset.productImage);
        $('#shopImageFile').click();
      } catch { notice('无法识别商品图片。'); }
    });
    panel.addEventListener('contextmenu', async (event) => {
      const button = event.target.closest('[data-product-image]');
      if (!button || !button.classList.contains('has-image')) return;
      event.preventDefault();
      try {
        const target = JSON.parse(button.dataset.productImage);
        if (confirm(`删除「${target.label || '该商品'}」的本机图片？`)) {
          await window.__local.removeProductImage(target.keys);
          $('.shopNotice')?.remove();
          render();
        }
      } catch { notice('图片删除失败，请检查本机存储空间。'); }
    });
  }
  const gap = new Set(missing);
  // A successfully synced sales day without transactions is zero. Never fill an unread day.
  if (page === 'home') {
    const present = new Set(rows.map((r) => r.date));
    for (const date of range)
      if (!gap.has(date) && !present.has(date))
        rows.push({ date, ...period(date), net: 0, total: 0, orders: 0, units: 0 });
  }

  const icons = {
    net: 'Wallet',
    total: 'Coins',
    orders: 'ShoppingCart',
    units: 'Package',
    gross: 'ShoppingBag',
    discount: 'ArrowDownToLine',
    returns: 'ArrowRightLeft',
  };
  const box = $('#shopRows');
  let line, offset, output, filtered;
  function renderTrend() {
    const metric = measures.includes(options.trend) ? options.trend : measures[0];
    for (const b of panel.querySelectorAll('[data-metric]'))
      b.setAttribute('aria-pressed', String(b.dataset.metric === metric));
    $('#shopTrend').textContent = labels[metric] + '趋势';
    const daily = new Map(group(filtered, ['date'], [metric]).map((r) => [r.date, r[metric]]));
    const values = range.map((d) => (gap.has(d) ? null : (daily.get(d) ?? 0)));
    const opts = trendOptions([{ name: labels[metric], labels: range, values }], {
      panel: $('#shopLine'),
      format: (v) => fmt(metric, v),
      axis: (v) =>
        (money.includes(metric) ? '$' : '') + v.toLocaleString('en-US', { maximumFractionDigits: 2 }),
      integer: !money.includes(metric),
      missing: '未同步',
    });
    if (line && !line.isDisposed()) line.setOption(opts, { notMerge: true });
    else line = chart('shopLine', opts);
  }
  function renderTable(sort) {
    const align = (k) =>
      money.includes(k) || ['orders', 'units', 'stock', 'quantity'].includes(k) ? 'num' : 'text';
    const heads = keys.map((k) => {
      const order = sort === k ? (options.asc ? 'ascending' : 'descending') : 'none';
      return `<th class="${align(k)}" aria-sort="${order}"><button data-order="${k}">${labels[k]}${sort === k ? (options.asc ? ' ↑' : ' ↓') : icon('ArrowUpDown', 12)}</button></th>`;
    });
    const body = output
      .slice(offset, offset + 50)
      .map(
        (r) =>
          `<tr>${keys
            .map(
              (k) =>
                `<td class="${align(k)}">${k === 'title' ? (page === 'catalog' ? productImageButton(r, esc) : thumbnail(r.sku, esc, r.variantId)) : ''}${esc(fmt(k, r[k]))}</td>`,
            )
            .join('')}</tr>`,
      );
    const pages =
      output.length > 50
        ? `<button id="shopPrev" ${!offset ? 'disabled' : ''}>上一页</button><small>${1 + offset / 50} / ${Math.ceil(output.length / 50)}</small><button id="shopNext" ${offset + 50 >= output.length ? 'disabled' : ''}>下一页</button>`
        : '';
    const list = $('#shopRows .list');
    list.innerHTML = `<div class="boxhead"><h2>${names[page]} <small>${output.length} 行</small></h2><div class="grow"></div>${pages}</div><div class="scroller"><table><thead><tr>${heads.join('')}</tr></thead><tbody>${body.join('')}</tbody></table></div>`;
    if ($('#shopNext'))
      $('#shopNext').onclick = () => {
        offset += 50;
        renderTable(sort);
      };
    if ($('#shopPrev'))
      $('#shopPrev').onclick = () => {
        offset -= 50;
        renderTable(sort);
      };
    for (const b of list.querySelectorAll('[data-order]'))
      b.onclick = () => {
        options.asc = b.dataset.order === sort ? !options.asc : false;
        options.sort = b.dataset.order;
        sortTable();
      };
  }
  function sortTable() {
    offset = 0;
    const sort = keys.includes(options.sort)
      ? options.sort
      : (page === 'home' ? selected[0] : measures[0]) || keys[0];
    output.sort(
      (a, b) =>
        (typeof a[sort] === 'number' && typeof b[sort] === 'number'
          ? a[sort] - b[sort]
          : String(a[sort]).localeCompare(String(b[sort]), 'zh-CN', { numeric: true })) *
        (options.asc ? 1 : -1),
    );
    renderTable(sort);
  }
  function render() {
    const filter = (options.search || '').trim().toLowerCase();
    filtered = filter
      ? rows.filter((r) => Object.values(r).some((v) => String(v).toLowerCase().includes(filter)))
      : rows;
    output = stat ? group(filtered, selected, measures) : [...filtered];
    if (!output.length) {
      if (line && !line.isDisposed()) line.dispose();
      box.innerHTML = `<section class="empty">${filter ? '没有匹配的记录' : '没有可显示的记录'}</section>`;
      return;
    }
    if (!$('#shopRows .list'))
      box.innerHTML =
        (stat
          ? '<div class="shopCards"></div><section class="special"><h2 id="shopTrend"></h2><div id="shopLine"></div></section>'
          : '') + '<section class="list"></section>';
    if (stat) {
      const total = group(filtered, [], measures)[0];
      $('.shopCards').innerHTML = measures
        .map(
          (k) =>
            `<button data-metric="${k}"><span>${icon(icons[k], 16)}${labels[k]}</span><strong>${fmt(k, total[k])}</strong></button>`,
        )
        .join('');
      for (const b of panel.querySelectorAll('[data-metric]'))
        b.onclick = () => {
          if (b.getAttribute('aria-pressed') === 'true') return;
          options.trend = b.dataset.metric;
          remember();
          renderTrend();
        };
      renderTrend();
    }
    sortTable();
  }
  $('#shopFind').oninput = (e) => {
    options.search = e.target.value;
    render();
  };
  render();
}
