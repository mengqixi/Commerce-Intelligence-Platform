import { bindSearch, selections, selectionFilter, objectColumns } from './search-filter.mjs';
import { pagination } from './pagination.mjs';
import { uiSettings, pageLength, savedRange, dateRange } from './preferences.mjs';
import { thumbnail } from './product-images.mjs';
import { dailyAds } from './live.mjs';
import { icon as I } from './art.mjs';
import { adsRange, endDate, shift, west } from './pacific.mjs';
const stamp = (v) => v ? west.format(new Date(v)) : '暂无时间';
export function googleGaps(local) {
  // Coverage spans the whole cache, even when the user is viewing a shorter period.
  const days = local.missing.filter(date => !local.repairs?.has(date));
  const details = local.missing.length - days.length;
  const notes = [];
  if (days.length === 1) notes.push(`${days[0]} 日报待补`);
  else if (days.length) notes.push(`历史日报待补 ${days.length} 天（最早 ${days[0]}）`);
  if (details) notes.push(`广告明细待补 ${details} 天`);
  return { days, note: notes.join(' · ') };
}
export function freshness(el, db, local, state, usingShop, selectedEnd) {
  el.replaceChildren();
  function label(text, warning = false) {
    const part = document.createElement('span');
    part.textContent = text;
    if (warning) part.className = 'stale';
    el.append(part);
  }
  if (!local) {
    label('离线快照 · 不自动更新', true);
    label(`数据截至 ${db.dates.at(-1)} · 生成于 ${stamp(db.generated)} PT`);
    return;
  }
  const target = local.cutoff(),
    today = shift(target, 4),
    yesterday = shift(target, 3);
  const shop = local.shop,
    { page } = state;
  if (local.reports?.[page] && !state.apiFields && !local.shopOnly) {
    const panel = document.querySelector(`.insights[data-report="${page}"]`);
    return label(
      panel?.dataset.cutoff ||
        (local.reports[page].snapshot ? '' : `查询至 ${endDate(selectedEnd)}`),
    );
  }
  const combined = ['source', 'custom'].includes(page);
  const end = endDate;
  if (page === 'source') {
    const coverage = shop?.coverage || [];
    const latest =
      coverage.length && coverage.every((c) => c.last) ? coverage.map((c) => c.last).sort()[0] : null;
    const google = local.shopOnly ? null : local.dates.at(-1);
    const gaps = googleGaps(local);
    const googleStatus = local.googleBusy
      ? '同步中'
      : !local.googleConnected
        ? google
          ? '仅缓存'
          : '未连接'
        : local.googleFailed
          ? '同步失败'
          : !google
            ? '未同步'
            : gaps.days.length || google !== target
              ? '待补齐'
              : '已齐全';
    const tracking = local.tracking?.rawTables || [];
    const rows = [
      [
        'Shopify',
        latest && end(latest),
        shop?.busy
          ? '同步中'
          : shop?.failed
            ? '同步失败'
            : !shop?.connected
              ? latest
                ? '仅缓存'
                : '未连接'
              : !latest
                ? '未同步'
                : coverage.some((c) => c.saved < c.total) || latest !== yesterday
                  ? '待补齐'
                  : '已齐全',
        !!shop?.meta,
      ],
      ['Google Ads', google && end(google), googleStatus === '已齐全' && gaps.note ? '明细待补齐' : googleStatus, google],
      ['GA4', google && end(google), local.gaReportsFailed && googleStatus === '已齐全' ? '部分未更新' : googleStatus, google],
      ['GSC', google && end(google), googleStatus, google],
      [
        'GMC',
        local.gmc?.date && local.gmc.date + ' 快照',
        local.googleBusy
          ? '同步中'
          : !local.googleConnected
            ? local.gmc ? '仅缓存' : '未连接'
            : local.merchantError
              ? '同步失败'
              : local.gmcReportsFailed
                ? '部分未更新'
                : local.gmc?.date === today ? '已齐全' : '待更新',
        local.gmc,
      ],
    ];
    if (tracking.some((t) => t.dates.length)) {
      const last = tracking.every((t) => t.dates.length)
        ? tracking.map((t) => t.dates.at(-1)).sort()[0]
        : null;
      rows.push([
        '原表格',
        last && end(last),
        local.tracking.busy ? '同步中' : local.tracking.failed ? '部分未更新' : local.tracking.hasGaps ? '待补齐' : '已齐全',
        true,
      ]);
    }
    const raw = document.querySelector('#content .raw');
    if (raw?.dataset.provider)
      return label(
        raw.dataset.provider +
          ' · ' +
          (raw.dataset.through || rows.find((r) => r[0] === raw.dataset.provider)?.[1] || '暂无数据'),
      );
    el.innerHTML = `<div class="sourceList"><div class="sourceRow"><span>数据来源</span><span>状态</span><span>数据截至（美西）</span><span></span></div>${rows.map(([name, date, status, enabled]) => `<div class="sourceRow"><strong>${name}</strong><span class="${status === '已齐全' ? 'ok' : status === '同步中' ? '' : 'stale'}">${status}</span><span>${date || '—'}</span>${enabled ? `<button data-provider="${name}">原始数据 ›</button>` : ''}</div>`).join('')}</div>`;
    return;
  }
  const through = (date) => (!combined && selectedEnd && selectedEnd < date ? selectedEnd : date);
  if (local.tracking?.handles(page)) {
    const info = local.tracking?.cutoffInfo;
    if (!info) return label(local.tracking?.failed ? '原表格读取失败' : '尚未导入原表格', local.tracking?.failed);
    if (local.tracking.failed) label('原表格部分未更新', true);
    if (info?.date) {
      label((page === 'productTraffic' ? '产品流量截至 ' : '原表格截至 ') + end(info.date) + (info.gaps ? ' · 有缺口' : ''), info.gaps);
      if (info.link) label('链接广告截至 ' + end(info.date, true));
      return;
    }
    return label('原表格数据不完整', true);
  }
  if (page === 'catalog') {
    const date = usingShop ? shop?.inv?.date : local.gmc?.date;
    const cached = date && !(usingShop ? shop?.connected : local.googleConnected);
    const failed = usingShop ? shop?.failed : local.merchantError;
    return label(
      (usingShop ? 'Shopify 库存' : 'GMC 目录') + (date ? '快照 ' + date : '未同步') +
        (cached ? ' · 仅缓存' : failed ? ' · 同步失败' : ''),
      date !== today || cached || failed,
    );
  }
  if (state.apiFields && !usingShop && !combined) {
    const mode = document.querySelector('.fields')?.dataset.cutoff;
    return label(mode === 'ads' ? adsRange(db.dates[state.from], selectedEnd)
      : mode ? '查询截至美西 ' + end(selectedEnd) : '自选字段 · 暂无查询结果');
  }
  if (!local.shopOnly && (combined || !usingShop)) {
    const last = local.dates.at(-1);
    const date = through(last);
    const period = dailyAds(page) ? adsRange(db.dates[state.from], date) : 'Google 日报至美西 ' + end(date);
    // While a batch is running, the previous scan is stale. The shared progress
    // indicator already shows that the displayed data is being updated.
    const note = !local.googleConnected ? '仅缓存' : local.googleBusy ? ''
      : googleGaps(local).note || (last !== target ? '目标 ' + target : '');
    label(period + (note ? ' · ' + note : ''), !!note);
    const dimensions = [...state.dimensions, ...Object.keys(state.filters), state.pieDim];
    if (page === 'pivot') dimensions.push(state.mrow, state.mcol);
    if (
      ['site', 'sales', 'product', 'pivot'].includes(page) &&
      dimensions.some((d) => ['brand', 'gcolor', 'availability', 'shopping', 'category'].includes(d))
    )
      label(local.gmc ? `GMC 属性快照 ${local.gmc.date}` : 'GMC 目录未同步', local.gmc?.date !== today);
  } else if (!usingShop && !combined) label('Google 日报未同步', true);
  if (shop?.coverage?.length && (combined || usingShop)) {
    const index = ['home', 'sales', 'orders'].indexOf(page);
    const sets = !combined && usingShop && index >= 0 ? shop.coverage.slice(index, index + 1) : shop.coverage;
    const missing = sets.reduce((s, c) => s + c.total - c.saved, 0);
    const thru = sets.every((c) => c.last) ? sets.map((c) => c.last).sort()[0] : null;
    const date = thru && usingShop ? through(thru) : thru;
    label(
      `Shopify ${date ? '至美西 ' + end(date) : '未同步'}` +
        (missing ? ` · 缺 ${missing} 份日报` : thru !== yesterday ? ' · 目标 ' + yesterday : '') +
        (!shop.connected ? ' · 仅缓存' : shop.failed ? ' · 同步失败' : ''),
      !shop.connected || !!missing || thru !== yesterday || shop.failed,
    );
  } else if (usingShop || (combined && shop?.connected))
    label(shop?.busy ? 'Shopify 同步中' : 'Shopify 未同步', true);
  if (combined && (!local.shopOnly || local.gmc))
    label('GMC ' + (local.gmc?.date || '未读取'), local.gmc?.date !== today || !!local.merchantError);
}
const googleTables = [
  ['hour', 'Google Ads · 投放小时'],
  ['adGroup', 'Google Ads · 广告组'],
  ['ad', 'Google Ads · 单条广告'],
  ['ads', 'Google Ads · 商品广告'],
  ['region', 'Google Ads · 地区'],
  ['groupRegion', 'Google Ads · 广告组地区'],
  ['placement', 'Google Ads · 展示位置'],
  ['term', 'Google Ads · 搜索字词'],
  ['age', 'Google Ads · 年龄'],
  ['gender', 'Google Ads · 性别'],
  ['site', 'GA4 · 商品与设备'],
  ['organic', 'GSC · 网站整体'],
  ['query', 'GSC · 搜索词'],
  ['page', 'GSC · 落地页'],
];
const shopTables = [
  ['home', '销售日报'],
  ['sales', 'SKU 销售'],
  ['orders', '订单明细'],
  ['catalog', '库存'],
];
const names = {
  date: '日期',
  origin: '来源',
  time: '时间 PT',
  name: '订单号',
  amount: '订单金额',
  quantity: '件数',
  payment: '付款状态',
  fulfillment: '履约状态',
  cancelled: '已取消',
  net: '净销售额',
  units: '净销量',
  gross: '毛销售额',
  discount: '折扣',
  returns: '退货额',
  total: '总销售额',
  title: '商品名称',
  sku: 'SKU',
  variant: '规格',
  stock: '库存',
  vendor: '供应商',
  status: '状态',
  productId: '商品 ID',
  variantId: '规格 ID',
  handle: '商品链接标识',
  camp: '广告系列',
  adGroup: '广告组',
  ad: '广告',
  adType: '广告类型',
  imps: '曝光',
  clicks: '点击',
  cost: '广告花费',
  orders: '广告转化次数',
  value: '转化价值',
  device: '设备',
  hour: '时段 PT',
  weekday: '星期',
  network: '广告网络',
  placement: '展示位置',
  region: '地区',
  term: '搜索字词',
  age: '年龄',
  gender: '性别',
  query: '搜索词',
  page: '落地页',
  weightedPosition: '排名 × 曝光',
  spu: '款号',
  color: '规格',
  views: '浏览件数',
  carts: '加购件数',
  checkout: '结账件数',
  buys: '购买件数',
  sales: '商品收入',
  price: '价格',
  sale: '促销价',
  brand: '品牌',
  gcolor: '颜色',
  group: '商品组',
  category: '类目',
  availability: '供货',
  shopping: '广告审核',
  free: '免费展示',
  feed: 'Feed',
  language: '语言',
};
export function csvCell(v) {
  let text = String(v ?? '');
  if (typeof v === 'string' && (/^[\s\uFEFF]*[=+@\-]/.test(text) || /^\d{15,}$/.test(text)))
    text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function rawView(root, db, local, esc, sendCSV, provider) {
  if (local && !provider) {
    root.replaceChildren();
    local.refreshRaw = undefined;
    const summary = document.querySelector('#freshness');
    summary.onclick = (event) => {
      const name = event.target.closest('button')?.dataset.provider;
      if (name) rawView(root, db, local, esc, sendCSV, name);
    };
    local.fresh();
    const details = document.createElement('details');
    details.className = 'explain sourceDetails';
    details.innerHTML = `<summary>同步明细</summary><div></div><button data-act="connection">本机同步</button>`;
    local.refreshRaw = details.ontoggle = () => {
      if (!details.open) return;
      const { days, note } = googleGaps(local);
      const summary = local.googleBusy ? 'Google 日报同步中'
        : `Google 日报已保存 ${local.googleDays - days.length} / ${local.googleDays} 天${note ? ' · ' + note : ''}`;
      details.querySelector('div').innerHTML =
        (local.googleConnected || local.code ? `<p>${esc(summary)}</p>` : '') +
        `<p>${esc(local.shop?.status || '')}</p><div class="shopCoverage">${(local.shop?.coverage || []).map(({ label, first, saved, total }) => `<div><strong>${label}</strong><span>${saved} / ${total} 天</span><progress value="${saved}" max="${total}"></progress><small>${first ? '首个缺口 ' + first : '已齐全'}</small></div>`).join('')}</div><p>${local.code ? 'Google 校验码 ' + local.code : ''}</p>${local.gmc ? `<p>GMC 校验码 ${esc(local.gmc.hash.slice(0, 12))}</p>` : ''}${db.notes.map((n) => `<p>${esc(n)}</p>`).join('')}`;
    };
    root.append(details);
    return;
  }
  let tables = [];
  if (local?.shop?.meta) {
    for (const [type, title] of shopTables)
      tables.push({
        type,
        title: 'Shopify · ' + title,
        shop: true,
        dates: type === 'catalog' ? [] : local.shop.calendar().dates,
      });
  }
  if (!local?.shopOnly)
    for (const [type, title] of googleTables) tables.push({ type, title, dates: db.dates });
  if (local?.gmc) tables.push({ type: 'gmc', title: 'GMC · 商品目录', dates: [] });
  for (const t of local?.tracking?.rawTables || [])
    if (t.dates.length) tables.push({ ...t, title: '原表格 · ' + t.title });
  if (provider) tables = tables.filter((t) => t.title.startsWith(provider + ' · '));
  if (!tables.length) return;
  const panel = document.createElement('section');
  panel.className = 'special list raw';
  panel.innerHTML = `<div class="rawTools"><h2>原始数据</h2><select id="rawTable" aria-label="数据表">${tables.map((t) => `<option value="${t.type}">${esc(t.title)}</option>`).join('')}</select>
    <input type="search" id="rawSearch" aria-label="搜索明细" placeholder="搜索 SKU、订单号或关键词">
    <div class="grow"></div><button id="rawCSV" class="primary">${I('FileDown', 15)}导出 CSV</button></div>
    <div id="rawDates"><input type="date" aria-label="开始日期" id="rawFrom"> 至 <input type="date" aria-label="结束日期" id="rawTo"> <button id="rawAll">全部日期</button></div>
    <small id="rawNote"></small><div class="scroller"><table id="rawGrid"></table></div><div class="pager" id="rawPager"></div>`;
  if (local) {
    panel.dataset.provider = provider;
    const back = document.createElement('button');
    back.innerHTML = I('ArrowLeft', 15) + '返回';
    back.onclick = () => rawView(root, db, local, esc, sendCSV);
    panel.querySelector('h2').replaceWith(back);
    root.replaceChildren(panel);
    local.fresh();
  } else root.prepend(panel);
  const $ = (id) => panel.querySelector('#raw' + id);
  const providerView = local && uiSettings('raw-provider-' + provider);
  if (tables.some(t => t.type === providerView?.saved.type)) $('Table').value = providerView.saved.type;
  const tableView = () => uiSettings('raw-' + provider + '-' + table.type);
  function remember() {
    if (!local || !panel.isConnected) return;
    const { dates } = table;
    const period = savedRange(dates, dates.indexOf($('From').value), dates.indexOf($('To').value));
    if (dates.length && !period) return;
    tableView().save({ search: $('Search').value, picks, period, size });
  }
  let size = 25, picks = [];
  let rows = [],
    filtered = [],
    fields = [],
    page = 0,
    revision = 0,
    table,
    loading = false;
  const heading = (k) => (k === 'orders' && table.shop ? '订单数' : names[k] || k);
  function display(preserveScroll = false) {
    const range = pagination(filtered.length, page, size, preserveScroll && $('Grid').parentNode);
    page = range.page;
    const renderRows = (start, end) => filtered.slice(start, end)
      .map((r) => `<tr>${fields.map((k) => `<td>${k === 'title' ? thumbnail(r.sku, esc, r.variantId) : ''}${esc(r[k] ?? '')}</td>`).join('')}</tr>`)
      .join('');
    $('CSV').disabled = !filtered.length;
    $('Grid').innerHTML = filtered.length
      ? `<thead><tr>${fields.map((k) => `<th title="${esc(k)}">${esc(heading(k))}</th>`).join('')}</tr></thead><tbody>${renderRows(range.start, range.end)}</tbody>`
      : '';
    range.mount($('Pager'), (next, rowsPerPage) => {
      page = next;
      size = rowsPerPage;
      remember();
      display();
    }, renderRows, current => { page = current; });
    if (loading) $('Pager').replaceChildren();
  }
  const searchColumns = () => objectColumns(fields, heading);
  function filter(keepPage = false) {
    const q = $('Search').value.trim().toLowerCase();
    filtered = picks.length ? rows.filter(selectionFilter(picks, searchColumns())) : q
      ? rows.filter((r) =>
          fields.some((k) =>
            String(r[k] ?? '')
              .toLowerCase()
              .includes(q),
          ),
        )
      : rows;
    page = keepPage === true ? Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1)) : 0;
    display(keepPage === true);
  }
  async function load(background = false) {
    const ticket = ++revision,
      { type, dates } = table,
      from = $('From').value,
      to = $('To').value;
    const keep = background === true && rows.length > 0;
    loading = !keep;
    if (!keep) {
      rows = [];
      fields = [];
      filter();
      $('Note').textContent = '';
    }
    const timer = setTimeout(() => {
      if (ticket === revision && loading) $('Pager').textContent = '正在读取本机数据…';
    }, 200);
    try {
      if (dates.length && (!from || !to || from > to || from < dates[0] || to > dates.at(-1)))
        throw Error(`请选择 ${dates[0]} 至 ${dates.at(-1)} 之间的有效日期`);
      const list = dates.filter((d) => d >= from && d <= to);
      let result,
        note = '';
      if (table.read) {
        result = table.read(list);
        note = '按原表列字母展示，来源列区分原表和接口。';
      } else if (table.shop) {
        const data = await local.shop.read(type, list);
        result = data.rows;
        if (data.missing.length)
          note += ` 缺 ${data.missing.length} 天，首个缺口 ${data.missing[0]}，可点击立即更新。`;
      } else if (type === 'gmc') {
        result = local.gmc.products;
      } else {
        result = local
          ? await local.raw(type, from, to)
          : (db[type] || db.reports[type] || []).filter((r) => r.date >= from && r.date <= to);
        if (['ads', 'ad', 'region', 'groupRegion', 'placement', 'term', 'age', 'gender'].includes(type))
          note = adsRange(from, to);
      }
      if (ticket !== revision) return;
      if (local && panel.isConnected) {
        const ads = ['ads', 'ad', 'region', 'groupRegion', 'placement', 'term', 'age', 'gender', 'tracking8'].includes(type);
        const last = table.shop
          ? local.shop.coverage?.[shopTables.findIndex((t) => t[0] === type)]?.last
          : dates.at(-1);
        panel.dataset.through =
          type === 'catalog'
            ? '库存快照 ' + (local.shop.inv?.date || '未同步')
            : !dates.length
              ? '目录快照 ' + local.gmc.date
              : last
                ? endDate(to < last ? to : last, ads)
                : '暂无数据';
        local.fresh();
      }
      rows = result;
      const keys = new Set();
      for (const r of rows) for (const k of Object.keys(r)) keys.add(k);
      fields = [...keys];
      $('Note').textContent = note;
    } catch (e) {
      if (ticket === revision) {
        $('Note').textContent = e.message + (keep ? ' 已保留上次结果。' : '');
        if (local && panel.isConnected && !keep) {
          panel.dataset.through = '暂无有效结果';
          local.fresh();
        }
      }
    } finally {
      clearTimeout(timer);
      if (ticket === revision) {
        loading = false;
        filter(keep);
      }
    }
  }
  function choose() {
    table = tables.find((t) => t.type === $('Table').value);
    const { dates } = table;
    if (local) providerView.save({ type: table.type });
    const prefs = local ? tableView().saved : {};
    size = pageLength(prefs.size, 25);
    picks = selections(prefs.picks);
    $('Search').value = typeof prefs.search === 'string' ? prefs.search : '';
    if (updateSearch) updateSearch();
    $('Dates').hidden = !dates.length;
    if (dates.length) {
      for (const input of [$('From'), $('To')]) {
        input.min = dates[0];
        input.max = dates.at(-1);
      }
      const range = dateRange(dates, prefs.period);
      $('From').value = dates[range.from];
      $('To').value = dates[range.to];
    }
    load();
  }
  $('Table').onchange = choose;
  $('From').onchange = $('To').onchange = () => { remember(); load(); };
  $('All').onclick = () => {
    $('From').value = table.dates[0];
    $('To').value = table.dates.at(-1);
    remember();
    load();
  };
  const updateSearch = local && bindSearch($('Search'), {
    title: '筛选原始数据', rows: () => rows, columns: searchColumns, picks: () => picks,
    apply(keyword, next) { picks = next; remember(); filter(); },
  });
  $('Search').oninput = () => { picks = []; if (updateSearch) updateSearch(); remember(); filter(); };
  $('CSV').onclick = () => {
    const csv = [
      fields.map((k) => csvCell(heading(k))).join(','),
      ...filtered.map((r) => fields.map((k) => csvCell(r[k])).join(',')),
    ].join('\r\n');
    sendCSV(
      '原始数据_' +
        table.title.replaceAll(' · ', '_') +
        (table.dates.length ? '_' + $('From').value + '_' + $('To').value : '') +
        '.csv',
      '\uFEFF' + csv,
    );
  };
  if (local)
    local.refreshRaw = () => {
      if (!panel.isConnected) return;
      if (table.read) {
        const current = local.tracking.rawTables.find((t) => t.type === table.type);
        if (current) table.read = current.read;
      }
      const dates = table.shop
        ? local.shop.calendar().dates
        : table.read
          ? local.tracking.rawTables.find((t) => t.type === table.type)?.dates
          : db.dates;
      if (table.dates.length && dates?.length) {
        if ($('To').value === table.dates.at(-1)) $('To').value = dates.at(-1);
        table.dates = dates;
        for (const input of [$('From'), $('To')]) {
          input.min = dates[0];
          input.max = dates.at(-1);
        }
      }
      load(true);
    };
  choose();
}
