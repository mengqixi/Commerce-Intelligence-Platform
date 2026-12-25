import { digest } from './google.mjs';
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
const csv = (v) =>
  '"' + (typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" : '') + String(v).replaceAll('"', '""') + '"';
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
export async function shopView(root, s, { dates, from, to }, { esc, sendCSV, chart, draw, period }) {
  const page = s.page,
    shop = this,
    range = dates.slice(from, to + 1),
    [dims, metrics] = fields[page];
  const panel = document.createElement('div');
  panel.className = 'shopPanel';
  root.append(panel);
  panel.textContent = '读取 Shopify 本机缓存…';
  let result;
  try {
    result = await shop.read(page, range);
  } catch {
    panel.textContent = '读取失败，请重新同步';
    return;
  }
  const code = (
    await digest(
      JSON.stringify([
        shop.meta.id,
        page,
        page === 'catalog' ? shop.inv?.date : range,
        result.missing,
        result.rows.map((r) => JSON.stringify(r)).sort(),
      ]),
    )
  )
    .slice(0, 12)
    .toUpperCase();
  if (!panel.isConnected) return;
  const { rows, missing } = result,
    stat = metrics.length > 0;
  const options = ((s.shopOptions ??= {})[page] ??= {
    keys:
      page === 'sales'
        ? ['sku', 'title', 'net', 'units']
        : page === 'home'
          ? ['date', ...metrics]
          : dims.slice(0, 7),
    sort: stat ? 'net' : page === 'orders' ? 'time' : 'stock',
    asc: false,
  });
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
  panel.innerHTML = `<div class="shopTools"><strong>${names[page]}</strong><input type="search" id="shopFind" placeholder="搜索当前报表" aria-label="搜索当前报表" value="${esc(options.search || '')}"><button id="shopPick">${stat ? '选择维度和指标' : '选择字段'}</button><button id="shopCSV">导出 CSV</button></div><div id="shopFields" hidden>${[...dims, ...metrics].map((k) => `<label><input type="checkbox" value="${k}" ${keys.includes(k) ? 'checked' : ''}>${labels[k]}</label>`).join('')}</div><details class="explain"><summary>统计口径与校验码</summary><small>${info[page]}　校验码 <code>${code}</code></small></details>${missing.length ? `<p class="shopGap">${missing.length} 天未同步（首个缺口 ${missing[0]}），仅展示已读取的日期。${page === 'orders' && !shop.meta.all ? '店铺尚未授予全部历史订单权限。' : ''}</p>` : ''}<div id="shopRows"></div>`;
  const $ = (q) => panel.querySelector(q);
  if (page !== 'catalog') $('#shopCSV').hidden = true;
  $('#shopPick').onclick = () => {
    options.open = $('#shopFields').hidden;
    $('#shopFields').hidden = !options.open;
  };
  $('#shopFields').onchange = (e) => {
    const pick = [...panel.querySelectorAll('#shopFields input:checked')].map((el) => el.value);
    if (!pick.some((k) => dims.includes(k)) || (stat && !pick.some((k) => metrics.includes(k)))) {
      e.target.checked = true;
      return;
    }
    options.keys = pick;
    options.open = true;
    draw();
  };
  $('#shopFields').hidden = !options.open;
  if (stat) for (const r of rows) Object.assign(r, period(r.date));
  let line,
    offset = 0,
    output = [];
  $('#shopCSV').onclick = () =>
    sendCSV(
      `Shopify-${names[page]}-${page === 'catalog' ? shop.inv.date : range.at(-1)}.csv`,
      '\uFEFF' +
        [keys.map((k) => labels[k]), ...output.map((r) => keys.map((k) => r[k]))]
          .map((row) => row.map(csv).join(','))
          .join('\r\n'),
    );
  const render = () => {
    const filter = (options.search || '').trim().toLowerCase(),
      filtered = filter
        ? rows.filter((r) => Object.values(r).some((v) => String(v).toLowerCase().includes(filter)))
        : rows;
    output = stat ? group(filtered, selected, measures) : [...filtered];
    const sort = keys.includes(options.sort) ? options.sort : measures[0] || keys[0];
    output.sort(
      (a, b) =>
        (typeof a[sort] === 'number' && typeof b[sort] === 'number'
          ? a[sort] - b[sort]
          : String(a[sort]).localeCompare(String(b[sort]), 'zh-CN', { numeric: true })) *
        (options.asc ? 1 : -1),
    );
    $('#shopCSV').disabled = !output.length;
    const box = $('#shopRows');
    if (!output.length) {
      box.innerHTML = '<section class="empty">没有可显示的记录</section>';
      return;
    }
    let header = '';
    const metric = measures.includes(options.trend) ? options.trend : measures[0];
    if (stat) {
      const total = group(filtered, [], measures)[0];
      header = `<div class="shopCards">${measures.map((k) => `<button data-metric="${k}" aria-pressed="${k === metric}">${labels[k]}<strong>${fmt(k, total[k])}</strong></button>`).join('')}</div><section class="special"><h2>${labels[metric]}趋势</h2><div id="shopLine"></div></section>`;
    }
    box.innerHTML =
      header +
      `<section class="list"><div class="boxhead"><h2>${names[page]} <small>${output.length} 行</small></h2><div class="grow"></div><button id="shopPrev" ${!offset ? 'disabled' : ''}>上一页</button><small>${1 + offset / 50} / ${Math.ceil(output.length / 50)}</small><button id="shopNext" ${offset + 50 >= output.length ? 'disabled' : ''}>下一页</button></div><div class="scroller"><table><thead><tr>${keys.map((k) => `<th><button data-order="${k}">${labels[k]}${sort === k ? (options.asc ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead><tbody>${output
        .slice(offset, offset + 50)
        .map((r) => `<tr>${keys.map((k) => `<td>${esc(fmt(k, r[k]))}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div></section>`;
    if (stat) {
      const daily = new Map(group(filtered, ['date'], [metric]).map((r) => [r.date, r[metric]])),
        gap = new Set(missing);
      const opts = {
        grid: { top: 18, bottom: 32, left: 12, right: 24, containLabel: true },
        tooltip: {
          trigger: 'axis',
          confine: true,
          valueFormatter: (v) => (v == null ? '未同步' : fmt(metric, v)),
        },
        xAxis: { type: 'category', data: range, boundaryGap: false },
        yAxis: { type: 'value', splitLine: { lineStyle: { color: '#edf2f0' } } },
        series: [
          {
            name: labels[metric],
            type: 'line',
            showSymbol: range.length < 15,
            color: '#107962',
            areaStyle: { opacity: 0.08 },
            data: range.map((d) => (gap.has(d) ? null : (daily.get(d) ?? 0))),
          },
        ],
      };
      line = chart('shopLine', opts);
    }
    $('#shopNext').onclick = () => {
      offset += 50;
      rerender();
    };
    $('#shopPrev').onclick = () => {
      offset -= 50;
      rerender();
    };
    for (const b of panel.querySelectorAll('[data-order]'))
      b.onclick = () => {
        options.asc = b.dataset.order === sort ? !options.asc : false;
        options.sort = b.dataset.order;
        offset = 0;
        rerender();
      };
    for (const b of panel.querySelectorAll('[data-metric]'))
      b.onclick = () => {
        options.trend = b.dataset.metric;
        rerender();
      };
  };
  function rerender() {
    if (line && !line.isDisposed()) line.dispose();
    render();
  }
  $('#shopFind').oninput = (e) => {
    options.search = e.target.value;
    offset = 0;
    rerender();
  };
  render();
}
