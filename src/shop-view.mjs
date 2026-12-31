import { bindSearch, selections, selectionFilter, objectColumns } from './search-filter.mjs';
import { pagination } from './pagination.mjs';
import { trendOptions, trendPeriod, periodButtons, bindPeriods, periodsOverlap } from './trend.mjs';
import { trendColor } from './chart-colors.mjs';
import { icon } from './art.mjs';
import { thumbnail, thumbnailSource, productImageData, productImageButton, prepareProductImage } from './product-images.mjs';
import { preference, pageLength } from './preferences.mjs';
import { productCodes } from './product-codes.mjs';
const labels = {
  date: '日期',
  week: '周（周一）',
  month: '月份',
  sku: 'SKU',
  spu: 'SPU（款号）',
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
    ['sku', 'spu', 'title', 'variant', 'date', 'week', 'month'],
    ['net', 'units', 'gross', 'discount', 'returns'],
  ],
  catalog: [['title', 'sku', 'spu', 'variant', 'stock', 'price', 'status', 'vendor', 'productId', 'variantId'], []],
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
export async function shopView(root, s, { dates, from, to }, { esc, chart, period, isCurrent, disposeCharts }) {
  const page = s.page,
    shop = this,
    range = dates.slice(from, to + 1),
    [dims, metrics] = fields[page];
  const panel = document.createElement('div');
  panel.className = 'shopPanel';
  const previousRange = metrics.length && from >= range.length ? dates.slice(from - range.length, from) : [];
  let result, previous;
  try {
    [result, previous] = await Promise.all([
      shop.read(page, range),
      previousRange.length ? shop.read(page, previousRange).catch(() => null) : null,
    ]);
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
  const codeRows = window.__local?.shop?.inv?.rows || [],
    codeBase = window.__local?.tracking?.productBase || [],
    codeHistory = window.__local?.tracking?.productHistory
      ? [...window.__local.tracking.productHistory.values()].flat()
      : [],
    lookupCode = productCodes(codeRows, codeBase, codeHistory),
    decorate = (row) => {
      if (!row || page === 'home' || page === 'orders') return row;
      const code = lookupCode(row.sku || row.variantId || row.productId);
      return {
        ...row,
        sku: code.sku || (row.sku && row.sku !== '未标注' ? row.sku : '未标注'),
        spu: code.spu || row.spu || '未匹配',
      };
    },
    { missing } = result,
    stat = metrics.length > 0,
    rows = stat
      ? result.rows.map((r) => ({ ...decorate(r), ...period(r.date) }))
      : result.rows.map(decorate);
  const canCompare = previous?.missing.length === 0;
  const previousRows = canCompare ? previous.rows.map(r => ({ ...decorate(r), ...period(r.date) })) : [];
  const viewId = s.customOrigin ? 'custom-' + page : page;
  const prefKey = `${window.__local.keyName}-shop-view-${viewId}`;
  const saved = preference(prefKey);
  const validKeys = (keys) => Array.isArray(keys) && keys.some(k => dims.includes(k)) &&
    (!stat || keys.some(k => metrics.includes(k)));
  const options = ((s.shopOptions ??= {})[viewId] ??= {
    keys: validKeys(saved?.keys) ? saved.keys :
      page === 'sales'
        ? ['sku', 'spu', 'title', 'net', 'units']
        : page === 'home'
          ? ['date', ...metrics]
          : dims.slice(0, 7),
    sort: [...dims,...metrics].includes(saved?.sort) ? saved.sort :
      page === 'home' ? 'date' : stat ? 'net' : page === 'orders' ? 'time' : 'stock',
    asc: saved?.asc === true,
    picks: selections(saved?.picks),
    search: typeof saved?.search === 'string' ? saved.search : '',
    pageSize: pageLength(saved?.pageSize, 50),
    trend: saved?.trend,
    periodMode: saved?.periodMode,
  });
  function remember() {
    const { keys, trend, periodMode, sort, asc, search, pageSize } = options;
    try { localStorage.setItem(prefKey, JSON.stringify({ keys, trend, periodMode, sort, asc, search, pageSize, picks: options.picks })); }
    catch { notice('显示设置未保存，请检查本机存储空间。'); }
  }
  if (s.openShopFields) {
    options.open = true;
    delete s.openShopFields;
  }
  let keys, selected, measures;
  function setKeys(pick) {
    keys = options.keys = [...new Set(pick.filter(k => dims.includes(k) || metrics.includes(k)))];
    selected = keys.filter(k => dims.includes(k));
    measures = keys.filter(k => metrics.includes(k));
  }
  setKeys(options.keys);
  if (!stat) panel.classList.add('shop-detail');
  const searchHint = page === 'orders'
    ? '搜索订单号、时间或状态'
    : page === 'home'
      ? '搜索日期'
      : '搜索商品、SKU、SPU 或规格';
  // Keep the targets still while the user checks additional columns.
  const fieldOrder = [...new Set([...keys, ...dims, ...metrics])];
  panel.innerHTML = `<div class="shopTools">${stat ? '' : '<h2>' + names[page] + '</h2><div class="grow"></div>'}<input type="search" id="shopFind" placeholder="${searchHint}" aria-label="${searchHint}" value="${esc(options.search || '')}"><button id="shopPick" aria-controls="shopFields" aria-expanded="${!!options.open}">${icon('SlidersHorizontal', 15)}选择字段</button></div><div id="shopFields" data-page="${page}" hidden>${fieldOrder.map((k) => { const order = keys.indexOf(k); return `<label data-order="${order < 0 ? '' : order + 1}"><input type="checkbox" value="${k}" ${order >= 0 ? 'checked' : ''}>${labels[k]}</label>`; }).join('')}</div>${missing.length ? `<p class="shopGap">${missing.length} 天未同步（首个缺口 ${missing[0]}），仅展示已读取的日期。${page === 'orders' && !shop.meta.all ? '店铺尚未授予全部历史订单权限。' : ''}</p>` : ''}${page === 'catalog' ? '<input id="shopImageFile" type="file" accept="image/jpeg,image/png,image/webp" hidden>' : ''}<div id="shopRows"></div>`;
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
  $('#shopPick').onclick = () => {
    options.open = $('#shopFields').hidden;
    $('#shopFields').hidden = !options.open;
    $('#shopPick').setAttribute('aria-expanded', String(options.open));
  };
  $('#shopFields').onchange = (e) => {
    const pick = options.keys.filter(k => k !== e.target.value);
    if (e.target.checked) pick.push(e.target.value);
    if (!validKeys(pick)) {
      e.target.checked = true;
      notice(stat ? '请至少保留一个分组维度和一个指标。' : '请至少保留一列。');
      return;
    }
    options.index = 0;
    setKeys(pick);
    for (const input of panel.querySelectorAll('#shopFields input'))
      input.parentElement.dataset.order = keys.indexOf(input.value) + 1 || '';
    options.open = true;
    $('.shopNotice')?.remove();
    remember();
    render();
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
    for (const [list, days] of [[rows, range], [previousRows, canCompare ? previousRange : []]]) {
      const present = new Set(list.map((r) => r.date));
      for (const date of days)
        if (!gap.has(date) && !present.has(date))
          list.push({ date, ...period(date), net: 0, total: 0, orders: 0, units: 0 });
    }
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
  let line, output, filtered;
  const periodKey = range[0] + '|' + range.at(-1);
  const mode = () => trendPeriod(options.periodMode, canCompare, 'current');
  const searchFields = page === 'orders'
    ? ['name', 'time', 'payment', 'fulfillment', 'cancelled']
    : page === 'home'
      ? ['date', 'week', 'month']
      : ['sku', 'spu', 'title', 'variant', 'color', 'productId', 'variantId'];
  function searchColumns() {
    const cols = objectColumns(searchFields.filter(k => labels[k]), k => labels[k]);
    for (const c of cols) {
      if (c.key === 'name') c.note = r => [r.time, r.payment, r.fulfillment].filter(Boolean).join(' · ');
      if (c.key === 'sku') c.note = r => [r.title, r.spu, r.variant].filter(Boolean).join(' · ');
      if (['sku','title','spu'].includes(c.key)) c.image = r =>
        thumbnailSource(r.sku, r.variantId) || productImageData(r.handle);
    }
    return cols;
  }
  function matches(list) {
    if (options.picks?.length) return list.filter(selectionFilter(options.picks, searchColumns()));
    const filter = (options.search || '').trim().toLowerCase();
    return filter
      ? list.filter(r => searchFields.some(k => String(r[k] ?? '').toLowerCase().includes(filter)))
      : list;
  }
  if (options.periodKey !== periodKey) options.index = 0;
  options.periodKey = periodKey;
  function renderTrend() {
    const metric = measures.includes(options.trend) ? options.trend : measures[0];
    for (const b of panel.querySelectorAll('[data-metric]'))
      b.setAttribute('aria-pressed', String(b.dataset.metric === metric));
    const lines = [];
    function add(list, dates, previous) {
      const daily = new Map(group(list, ['date'], [metric]).map((r) => [r.date, r[metric]]));
      const values = dates.map(d => gap.has(d) ? null : (daily.get(d) ?? 0));
      lines.push({ name: `${labels[metric]} · ${previous ? '上期' : '本期'}`, metric, caption: labels[metric],
        labels: dates, values, previous, color: previous && mode() === 'both' ? '#55738a' : trendColor(metric) });
    }
    if (mode() !== 'previous') add(filtered, range, false);
    if (mode() !== 'current') add(matches(previousRows), previousRange, true);
    $('#shopTrend').textContent = labels[metric] + '趋势';
    $('#shopOverlap').hidden = !periodsOverlap(lines);
    const opts = trendOptions(lines, {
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
    const part = pagination(output.length, options.index || 0, options.pageSize || 50);
    options.index = part.page;
    const renderRows = (start, end) => output.slice(start, end)
      .map(
        (r) =>
          `<tr>${keys
            .map(
              (k) =>
                `<td class="${align(k)}">${k === 'title' ? (page === 'catalog' ? productImageButton(r, esc) : thumbnail(r.sku, esc, r.variantId)) : ''}${esc(fmt(k, r[k]))}</td>`,
            )
            .join('')}</tr>`,
      ).join('');
    const list = $('#shopRows .list');
    const left = list.querySelector('.scroller')?.scrollLeft || 0;
    const title = stat ? `<div class="boxhead"><h2>${names[page]}</h2></div>` : '';
    list.innerHTML = `${title}<div class="scroller"><table><thead><tr>${heads.join('')}</tr></thead><tbody>${renderRows(part.start, part.end)}</tbody></table></div><div class="pager"></div>`;
    part.mount(list.querySelector('.pager'), (page, size) => {
      options.index = page;
      options.pageSize = size;
      remember();
      renderTable(sort);
    }, renderRows, page => { options.index = page; });
    list.querySelector('.scroller').scrollLeft = left;
    for (const b of list.querySelectorAll('[data-order]'))
      b.onclick = () => {
        options.asc = b.dataset.order === sort ? !options.asc : false;
        options.index = 0;
        options.sort = b.dataset.order;
        remember();
        sortTable();
      };
  }
  function sortTable() {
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
    const filter = options.search?.trim() || options.picks?.length;
    filtered = matches(rows);
    output = stat ? group(filtered, selected, measures) : [...filtered];
    if (!output.length) {
      if (line && !line.isDisposed()) line.dispose();
      box.innerHTML = `<section class="empty">${filter ? '没有匹配的记录' : '没有可显示的记录'}</section>`;
      return;
    }
    if (!$('#shopRows .list'))
      box.innerHTML =
        (stat
          ? `<div class="shopCards"></div><section class="special"><div class="shop-trend-head"><h2 id="shopTrend"></h2><span class="trend-overlap" id="shopOverlap" hidden>两期重合</span>${periodButtons(mode(), canCompare)}</div><div id="shopLine"></div></section>`
          : '') + '<section class="list"></section>';
    if (stat) {
      bindPeriods($('.trend-period'), value => {
        options.periodMode = value;
        remember();
        renderTrend();
      });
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
  function applySearch(keyword, picks) {
    options.index = 0;
    options.search = keyword;
    options.picks = picks;
    remember();
    render();
  }
  const updateSearch = bindSearch($('#shopFind'), {
    title: '筛选' + names[page], rows: () => rows, columns: searchColumns,
    picks: () => options.picks, apply: applySearch,
  });
  $('#shopFind').oninput = e => { applySearch(e.target.value, []); updateSearch(); };
  render();
}
