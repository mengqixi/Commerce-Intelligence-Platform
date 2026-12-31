import { bindSearch, selections, selectionFilter } from './search-filter.mjs';
import { pagination } from './pagination.mjs';
import { fieldLabels } from './field-labels.mjs';
import { productConflict, productNames, productValue } from './product-fields.mjs';
import { thumbnail, thumbnailSource, productImageButton, prepareProductImage } from './product-images.mjs';
import { analytics, consoleRows, digest, pacific, shift } from './google.mjs';
import { icon as I } from './art.mjs';
import { preference, pageLength, uiSettings } from './preferences.mjs';
const escape = (x) =>
  String(x ?? '—').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  );
const gmc = {
  sku: '商品 ID',
  title: '标题',
  brand: '品牌',
  gcolor: '颜色',
  group: '款号',
  category: '类目',
  price: '标价',
  sale: '促销价',
  availability: '供货状态',
  shopping: '购物广告 · 美国',
  free: '免费展示 · 美国',
  language: '语言',
  feed: 'Feed 标签',
};
const plans = {
  camp: ['campaign', 'campaign.name'],
  hour: ['campaign', 'segments.hour'],
  adGroup: ['ad_group', 'ad_group.name'],
  ad: ['ad_group_ad', 'ad_group_ad.ad.id'],
  region: ['geographic_view', 'segments.geo_target_region'],
  term: ['search_term_view', 'search_term_view.search_term'],
  placement: ['performance_max_placement_view', 'performance_max_placement_view.placement'],
  age: ['age_range_view', 'ad_group_criterion.age_range.type'],
  gender: ['gender_view', 'ad_group_criterion.gender.type'],
  product: ['shopping_performance_view', 'segments.product_item_id'],
};
// Account-defined fields can include a merchant's own property or event name.
const scopes = {
  customEvent: '事件', customUser: '用户属性', customItem: '商品属性',
  sessionKeyEventRate: '会话关键事件率', userKeyEventRate: '用户关键事件率', keyEvents: '关键事件次数',
  sessionConversionRate: '会话转化率', userConversionRate: '用户转化率', conversions: '转化次数',
};
export function fieldName(k, meta = {}) {
  if (Object.hasOwn(fieldLabels, k)) return fieldLabels[k];
  const name = meta.names?.[k];
  if (typeof name === 'string' && /[\u4e00-\u9fff]/.test(name)) return name;
  const [scope, ...parts] = k.split(':');
  const readable = (v) => v.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
  const custom = parts.join(':');
  if (custom && Object.hasOwn(scopes, scope)) {
    const title = Object.hasOwn(fieldLabels, custom) ? fieldLabels[custom] : name && name !== k ? name : readable(custom);
    return scopes[scope] + '·' + title;
  }
  if (name && name !== k) return name;
  const type = k.startsWith('metrics.') ? '指标' : k.startsWith('segments.') ? '维度' : '字段';
  return type + '·' + readable(k.split('.').at(-1));
}
const fieldPair = (k, meta, catalog = false) => {
  const zh = (catalog && gmc[k]) || fieldName(k, meta);
  return `<span class="field-pair" title="${escape(zh)} · ${escape(k)}"><b>${escape(zh)}</b><small>${escape(k)}</small></span>`;
};
const platformIcons = { GA4: 'ChartSpline', GSC: 'Search', 'Google Ads': 'Megaphone', GMC: 'Package' };
const gmcMetricKeys = new Set([
  'rank',
  'previousRank',
  'impressions',
  'clicks',
  'clickThroughRate',
  'pageOverlapRate',
  'higherPositionRate',
  'relativeVisibility',
]);
const adVal = (row, key) =>
  key.split('.').reduce((a, k) => a?.[k.replace(/_([a-z])/g, (_, x) => x.toUpperCase())], row);
async function metadata(platform, resource, api) {
  if (platform === 'GA4') {
    const m = await api.ga(api.gaURL + '/metadata');
    return {
      dims: m.dimensions.map((x) => x.apiName),
      metrics: m.metrics.map((x) => x.apiName),
      names: Object.fromEntries([...m.dimensions, ...m.metrics].map((x) => [x.apiName, x.uiName])),
    };
  }
  if (platform === 'GSC')
    return {
      dims: ['date', 'query', 'page', 'country', 'device', 'searchAppearance'],
      metrics: ['clicks', 'impressions', 'ctr', 'position'],
    };
  if (platform === 'GMC') {
    const spec = window.__local?.reports?.[resource];
    if (!spec) throw Error('当前 GMC 报表没有可用字段');
    const keys = Object.keys(spec.fields);
    return {
      dims: keys.filter((k) => !gmcMetricKeys.has(k)),
      metrics: keys.filter((k) => gmcMetricKeys.has(k)),
      names: spec.fields,
    };
  }
  const data = await api.ads('https://googleads.googleapis.com/v24/googleAdsFields/' + resource);
  const attributes = Array.isArray(data.attributes) ? data.attributes : [];
  return {
    dims: [
      ...new Set([
        'campaign.name',
        'campaign.id',
        ...(resource === 'ad_group_ad' ? ['ad_group_ad.ad.name', 'ad_group_ad.ad.type', 'ad_group_ad.status'] : []),
        ...attributes,
        ...Object.values(plans)
          .filter(([v]) => v === resource)
          .map(([, d]) => d),
        ...data.segments.filter((k) => k.startsWith('segments.')),
      ]),
    ],
    metrics: data.metrics,
  };
}
// Only additive metrics can be regrouped from hourly rows without changing their meaning.
function groupPacificDays(resource, d, m) {
  return ['campaign', 'ad_group'].includes(resource) && d.includes('segments.date') &&
    d.every((k) => /^(campaign|ad_group)\.(id|name)$|^segments\.(date|device|ad_network_type)$/.test(k)) &&
    m.every((k) => /^metrics\.(impressions|clicks|cost_micros|conversions|conversions_value)$/.test(k));
}
export async function run(api, platform, resource, from, to, d, m) {
  if (platform === 'GA4') {
    if (d.length > 9 || m.length > 10) throw Error('GA4 最多选择 9 个维度和 10 个指标。');
    const compatibility = await api.ga(api.gaURL + ':checkCompatibility', {
      dimensions: d.map((name) => ({ name })),
      metrics: m.map((name) => ({ name })),
    });
    const incompatible = [
      ...(compatibility.dimensionCompatibilities || [])
        .filter((x) => x.compatibility === 'INCOMPATIBLE' && d.includes(x.dimensionMetadata.apiName))
        .map((x) => x.dimensionMetadata.apiName),
      ...(compatibility.metricCompatibilities || [])
        .filter((x) => x.compatibility === 'INCOMPATIBLE' && m.includes(x.metricMetadata.apiName))
        .map((x) => x.metricMetadata.apiName),
    ];
    if (incompatible.length) throw Error('GA4 字段不兼容，请调整 ' + incompatible.join('、'));
    const { rows, warning } = await analytics(api, from, to, d, m);
    return { rows, note: warning ? 'GA4 提示阈值、采样或高基数合并。' : '' };
  }
  if (platform === 'GSC') {
    const data = await consoleRows(api, from, to, d);
    return { rows: data.map((r) => [...r.keys, ...m.map((k) => r[k])]) };
  }
  if (platform === 'GMC') {
    const selected = [...d, ...m];
    const result = await window.__local.insight(resource, from, to, true, { fields: selected });
    if (result.problem) throw Error('GMC 查询失败 · ' + result.problem);
    return { rows: result.rows };
  }
  const product = resource === 'shopping_performance_view';
  const conflict = product && productConflict(d, m);
  if (conflict) throw Error(conflict);
  const regroup = groupPacificDays(resource, d, m);
  const hourly = regroup || d.includes('segments.hour');
  const cols = [...new Set([...d, ...m, ...(hourly ? ['segments.date', 'segments.hour'] : [])])];
  if (!cols.every((x) => /^[a-z][a-z_0-9.]+$/.test(x))) throw Error('无效的 Ads 字段');
  if (hourly && !d.includes('segments.date')) throw Error('按美西小时分析时，请同时勾选日期。');
  if (hourly && d.some((x) => /^segments\.(week|day_of_week|month|quarter|year)$/.test(x)))
    throw Error('按美西小时查询时，请取消周、星期、月、季度和年份分组。');
  const raw = await api.search(
    `SELECT ${cols.join(', ')} FROM ${resource} WHERE segments.date BETWEEN '${from}' AND '${hourly ? shift(to, 1) : to}'${resource === 'geographic_view' ? " AND geographic_view.location_type = 'LOCATION_OF_PRESENCE'" : ''}`,
  );
  const rows = [], totals = new Map();
  for (const r of raw) {
    const pt = hourly ? pacific(r.segments.date, Number(r.segments.hour)) : null;
    if (pt && (pt.slice(0, 10) < from || pt.slice(0, 10) > to)) continue;
    const row = [
      ...d.map((k) =>
        pt && k === 'segments.hour'
          ? pt.slice(11)
          : pt && k === 'segments.date'
            ? pt.slice(0, 10)
            : (adVal(r, k) ?? '—'),
      ),
      ...m.map((k) => {
        const v = adVal(r, k);
        return v == null
          ? null
          : k === 'metrics.cost_micros'
            ? Number(v) / 1e6
            : Number.isFinite(Number(v))
              ? Number(v)
              : String(v);
      }),
    ];
    if (regroup) {
      const key = JSON.stringify(row.slice(0, d.length));
      const previous = totals.get(key);
      if (previous) {
        for (let i = d.length; i < row.length; i++) {
          if (row[i] != null) previous[i] = (previous[i] ?? 0) + row[i];
        }
        continue;
      }
      totals.set(key, row);
    }
    rows.push(row);
  }
  return {
    rows,
    ...(product ? { names: await productNames(api, d, rows) } : {}),
    note: regroup ? '按美西自然日汇总。' : hourly
      ? '小时已换算为美西时间。'
      : '按美西结束日选取，日汇总无法拆分到小时。花费已转换为美元，其他 micros 字段保留原单位。',
  };
}
export async function fields(root, s, dates, login, storage) {
  const insight = window.__local?.reports?.[s.page],
    gaInsight = insight?.dimensions,
    gmcInsight = insight && !gaInsight && s.page !== 'catalog' ? insight : null,
    catalog = s.page === 'catalog',
    source = gaInsight || ['sales', 'site'].includes(s.page)
      ? 'GA4'
      : ['organic', 'query', 'page'].includes(s.page)
        ? 'GSC'
        : 'Google Ads';
  const platform = catalog || gmcInsight ? 'GMC' : s.page === 'home' ? s.apiSource || 'GA4' : source;
  const merged = !s.customOrigin && ['camp', 'adGroup'].includes(s.page);
  const report = merged ? s.fieldLevel || s.page : s.page;
  const [resource, base] = gaInsight
    ? ['', gaInsight[0]]
    : gmcInsight
      ? [s.page, '']
    : plans[s.page === 'age' ? s.aud : report] || plans[s.page === 'home' ? 'camp' : 'product'];
  const from = dates[s.from],
    to = dates[s.to];
  const id = (s.customOrigin ? 'custom-' : '') + [report, platform, resource].join('-');
  const saved = s.customFields || s.picks?.[id] || preference('mqx-fields-' + id);
  const prefs = Array.isArray(saved?.d) && Array.isArray(saved?.m) &&
    [...saved.d, ...saved.m].every((k) => typeof k === 'string')
    ? { d: [...new Set(saved.d)], m: [...new Set(saved.m)] } : null;
  const savedColumns = catalog ? [...new Set(prefs?.d.filter((k) => Object.hasOwn(gmc, k)))] : [];
  let d = catalog
    ? savedColumns.length ? savedColumns : ['sku', 'title', 'gcolor', 'price', 'sale', 'availability', 'shopping']
    : prefs?.d || (gaInsight
        ? [...gaInsight]
      : gmcInsight
        ? Object.keys(insight.fields).filter((k) => !gmcMetricKeys.has(k)).slice(0, 1)
      : platform === 'GA4'
        ? ['date', 'itemName']
        : platform === 'GSC'
          ? [s.page === 'organic' ? 'date' : s.page]
          : ['segments.date', base]);
  const m = catalog ? [] : prefs?.m || (gaInsight
        ? Object.keys(insight.fields).filter((k) => !gaInsight.includes(k))
      : gmcInsight
        ? Object.keys(insight.fields).filter((k) => gmcMetricKeys.has(k))
      : platform === 'GA4'
        ? s.page === 'site'
          ? ['itemsViewed', 'itemsAddedToCart', 'itemsCheckedOut', 'itemsPurchased']
          : ['itemsPurchased', 'itemRevenue']
        : platform === 'GSC'
          ? ['clicks', 'impressions']
          : s.page === 'placement'
            ? ['metrics.impressions']
            : ['metrics.cost_micros', 'metrics.clicks']);
  // Queries and cached rows keep dimensions before metrics. Only the UI interleaves them.
  const selectedKeys = [...d, ...m];
  const previousOrder = Array.isArray(saved?.order) ? saved.order.filter(k => selectedKeys.includes(k)) : [];
  const order = [...new Set([...previousOrder, ...selectedKeys])];
  const selection = () => catalog ? { d: [...d], m: [] } : { d: [...d], m: [...m], order: [...order] };
  const searchBox = (id, text) =>
    `<label class="field-search">${I('Search', 15)}<input type="search" id="${id}" aria-label="${text}" placeholder="${text}"></label>`;
  const sourceBadge = s.page === 'home'
    ? `<span class="field-source">${I('Database', 15)}<select id="chooseSource" aria-label="数据来源">${['GA4', 'Google Ads'].map((k) => `<option ${platform === k ? 'selected' : ''}>${k}</option>`).join('')}</select></span>`
    : `<span class="field-source">${I(platformIcons[platform], 15)}${platform}</span>`;
  root.innerHTML = `<section class="special fields">
    <div class="boxhead">
      ${merged ? `<select id="adLevel" aria-label="广告数据层级"><option value="camp">广告系列</option><option value="adGroup">广告组</option></select>` : `<h2>${catalog ? '商品目录' : escape(s.customReportTitle || 'API 字段')}</h2>`}${sourceBadge}
      <div class="grow"></div>
       <div id="resultSearch" hidden>${searchBox('searchRows', catalog ? '搜索商品、SKU 或款号' : '搜索字段或返回值')}</div>
      <button id="selectFields" aria-controls="fieldEditor" hidden>${I('SlidersHorizontal', 15)}<span></span></button>
      ${s.customOrigin ? `<button id="saveCustomProfile">${I('Save', 15)}保存方案</button>` : ''}
      ${s.customOrigin || !catalog ? `<button class="ghost" data-act="${s.customOrigin ? 'backCustom' : 'apiFields'}">${I('ArrowLeft', 15)}${s.customOrigin ? '返回自定义' : '返回常规报表'}</button>` : ''}
    </div>
    ${catalog ? `<dialog id="fieldEditor" class="catalog-columns" aria-labelledby="columnsTitle">
      <div class="mtitle"><h2 id="columnsTitle">${I('TableProperties', 18)}选择商品列</h2>
        <button class="ghost" id="closeColumns" aria-label="关闭">${I('X', 18)}</button>
      </div>
      <div class="picker">
        ${searchBox('findField', '搜索列名或英文名')}
        <label class="selected-only"><input type="checkbox" id="onlyPicked">只看已选</label>
      </div>
      <div id="fieldList"></div>
      <div class="mfoot"><span id="pickedCount" aria-live="polite"></span><div class="grow"></div>
        <button id="cancelColumns">取消</button><button id="getFields" class="primary">${I('Check', 15)}应用</button>
      </div>
    </dialog>` : `<div id="fieldEditor" hidden>
      <div class="picker">
        ${searchBox('findField', '搜索字段或 API 名称')}
        <label class="selected-only"><input type="checkbox" id="onlyPicked">只看已选 <span id="pickedCount"></span></label>
        <div class="grow"></div>
        <button id="getFields" class="primary">${I('Search', 15)}查询所选字段</button>
      </div>
      <div id="fieldList"></div>
    </div>`}
    <p id="fieldInfo" role="status"></p>
      <div id="fieldResults"></div>
      ${catalog ? '<input id="productImageFile" type="file" accept="image/jpeg,image/png,image/webp" hidden>' : ''}
  </section>`;
  const panel = root.firstElementChild,
    $ = (k) => panel.querySelector('#' + k);
  window.__local.fresh();
  const view = uiSettings('fields-' + id);
  let sortKey = view.saved.sortKey;
  const rememberView = () => {
    sortKey = [...d, ...m][sort];
    view.save({ sortKey, asc, pageSize, picks, search: $('searchRows').value });
  };
  let meta = {},
    api, columnDraft,
    names = {},
    raw = [],
    idx = 0,
    pageSize = pageLength(view.saved.pageSize, 20),
    chartKeys = new Set(),
    picks = selections(view.saved.picks),
    query = typeof view.saved.search === 'string' ? view.saved.search.toLowerCase() : '',
    sort = -1,
    asc = view.saved.asc === true;
  if (typeof view.saved.search === 'string') $('searchRows').value = view.saved.search;
  if (merged) {
    $('adLevel').value = report;
    $('adLevel').onchange = (e) => {
      s.fieldLevel = e.target.value;
      s.customFields = null;
      s.customReportTitle = s.fieldLevel === 'adGroup' ? '广告组' : '广告系列';
      s.openFields = true;
      fields(root, s, dates, login, storage);
    };
  }
  if ($('chooseSource'))
    $('chooseSource').onchange = (e) => {
      s.apiSource = e.target.value;
      fields(root, s, dates, login, storage);
    };
  const statusLine = $('fieldInfo');
  const info = (text) => {
    statusLine.textContent = text;
    statusLine.title = '';
  };
  const product = platform === 'Google Ads' && resource === 'shopping_performance_view';
  const cell = (value, i) => product && i < d.length ? productValue(d[i], value, names) : value;
  const missing = v => v == null || v === '—' || v === '';
  function column(k, i) {
    const label = fieldName(k, meta);
    const toggle = i < d.length || raw.length < 2 ? '' : `<label class="bar-toggle" title="${escape(label)} · 显示数据条（按全部筛选结果比较）">
      <input type="checkbox" data-bar="${escape(k)}" aria-label="${escape(label)}数据条" ${chartKeys.has(k) ? 'checked' : ''}>${I('ChartBar', 14)}</label>`;
    const sortMark = i === sort ? (asc ? '↑' : '↓') : I('ArrowUpDown', 12);
    return `<th aria-sort="${i !== sort ? 'none' : asc ? 'ascending' : 'descending'}"><div class="field-heading">${toggle}<button data-sortcol="${i}">${fieldPair(k, meta, catalog)}<span class="sort-mark">${sortMark}</span></button></div></th>`;
  }
  const searchColumns = () => (catalog ? Object.keys(gmc) : [...d,...m]).map((key, i) => ({
    key, label: catalog ? gmc[key] : fieldName(key, meta),
    get: row => catalog ? row.product[key] : row[i],
    display: v => catalog ? v : cell(v, i),
    image: catalog && ['sku', 'title'].includes(key) ? row => thumbnailSource(row.product.sku) : undefined,
    note: catalog && key === 'sku' ? row => [row.product.title, row.product.group, row.product.gcolor].filter(Boolean).join(' · ') : undefined,
  }));
  function applySearch(keyword, next) {
    picks = next;
    query = keyword.toLowerCase();
    rememberView();
    idx = 0;
    paint();
  }
  const updateSearch = bindSearch($('searchRows'), { title: catalog ? '筛选商品目录' : '筛选查询结果',
    rows: () => raw, columns: searchColumns, picks: () => picks, apply: applySearch });
  function paint(preserve = false) {
    const headers = [...d, ...m];
    const columns = (catalog ? d : order).map(k => headers.indexOf(k));
    const active = picks.length ? raw.filter(selectionFilter(picks, searchColumns())) : raw.filter((r) => !query ||
      (catalog ? Object.values(r.product) : r).join(' ').toLowerCase().includes(query) ||
      (product && d.some((_, i) => String(cell(r[i], i)).toLowerCase().includes(query))));
    const range = pagination(active.length, idx, pageSize, preserve && $('lines').querySelector('.scroller'));
    idx = range.page;
    if (sort >= 0)
      active.sort((a, b) => {
        const x = cell(a[sort], sort), y = cell(b[sort], sort);
        if (missing(x) || missing(y)) return Number(missing(x)) - Number(missing(y));
        return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
      });
    const peaks = new Map();
    m.forEach((k, i) => {
      if (active.length < 2 || !chartKeys.has(k)) return;
      const col = d.length + i;
      peaks.set(col, active.reduce((max, r) => Math.max(max, Math.abs(Number(r[col])) || 0), 0));
    });
    const scrollLeft = $('lines').querySelector('.scroller')?.scrollLeft || 0;
    const idColumn = product ? d.indexOf('segments.product_item_id') : -1;
    const renderRows = (start, end) => active.slice(start, end).map((r) => {
        const image = catalog ? `<td class="product-image-cell">${productImageButton(r.product, escape)}</td>` : '';
        return '<tr>' + image + columns.map(i => {
          const v = r[i];
          const text = cell(v, i);
          const title = text !== v ? `title="${escape(v)}"` : '';
          const bar = peaks.get(i) && v != null && Number.isFinite(Number(v))
            ? `class="value-bar" style="--amount:${100 * Math.abs(Number(v)) / peaks.get(i)}%"` : '';
          const thumb = !catalog && i === headers.indexOf('title') ? thumbnail(r[headers.indexOf('offerId')], escape) : '';
          const pin = i === idColumn ? 'class="pinned-id"' : '';
          return `<td ${pin} ${title} ${bar}>${thumb}${escape(product && text === '' ? null : text)}</td>`;
        }).join('') + '</tr>';
      }).join('');
    $('lines').innerHTML =
      `<div class="scroller"><table><thead><tr>${catalog ? '<th>图片</th>' : ''}${columns.map(i => column(headers[i], i)).join('')}</tr></thead><tbody>${renderRows(range.start, range.end)}</tbody></table></div><div class="pager"></div>`;
    range.mount($('lines').querySelector('.pager'), (page, size) => {
      idx = page;
      pageSize = size;
      rememberView();
      paint();
    }, renderRows, page => { idx = page; });
    if (!catalog) $('lines').querySelector('.pager .grow').before(statusLine);
    const scroller = $('lines').querySelector('.scroller');
    if (product) {
      scroller.classList.add('product-fields');
      if (idColumn >= 0) scroller.querySelector('thead tr').cells[columns.indexOf(idColumn)].classList.add('pinned-id');
    }
    scroller.scrollLeft = scrollLeft;
    for (const b of panel.querySelectorAll('[data-sortcol]'))
      b.onclick = () => {
        const k = +b.dataset.sortcol;
        asc = k === sort ? !asc : false;
        sort = k;
        rememberView();
        idx = 0;
        paint();
      };
  }
  function display(result, where) {
    if (!catalog && panel.isConnected) {
      panel.dataset.cutoff = panel.dataset.period;
      window.__local.fresh();
    }
    if (catalog) panel.classList.add('show-results');
    raw = result.rows;
    names = result.names || {};
    idx = 0;
    const barsKey = 'mqx-fields-bars-' + id;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(barsKey)); } catch {}
    chartKeys = new Set(Array.isArray(saved) ? m.filter((k) => saved.includes(k)) : m.slice(0, 1));
    sort = [...d, ...m].indexOf(sortKey);
    const empty = product && raw.length ? [...d, ...m].filter((_, i) =>
      raw.every(r => missing(r[i]))) : [];
    const status = !raw.length ? '当前日期没有记录' : empty.length ? `${empty.length} 列无返回值` : '';
    info(catalog ? '' : [where, status, product ? '' : result.note].filter(Boolean).join(' · '));
    statusLine.title = [empty.map(k => fieldName(k, meta)).join('、'), product && result.note].filter(Boolean).join(' · ');
    $('fieldResults').innerHTML = '<div id="lines"></div>';
    if (!catalog) picks = picks.filter(([k]) => d.includes(k) || m.includes(k));
    updateSearch();
    $('searchRows').oninput = e => { applySearch(e.target.value, []); updateSearch(); };
    $('lines').onchange = ({ target: input }) => {
      if (!input.dataset.bar) return;
      chartKeys[input.checked ? 'add' : 'delete'](input.dataset.bar);
      try { localStorage.setItem(barsKey, JSON.stringify([...chartKeys])); } catch { info('条形图选择未能保存'); }
      paint(true);
    };
    paint();
    if (!catalog) edit(false);
  }
  const regroup = () => platform === 'Google Ads' && groupPacificDays(resource, d, m);
  const key = async () => 'fields-' + (await digest(JSON.stringify([regroup() ? id + '-pt' : id, from, to, d, m])));
  function edit(open) {
    if (catalog) {
      const dialog = $('fieldEditor');
      if (!open) return dialog.close();
      columnDraft = [...d];
      $('findField').value = '';
      $('onlyPicked').checked = false;
      show();
      dialog.showModal();
      $('fieldList').scrollTop = 0;
      $('findField').focus();
      return;
    }
    if (open && $('fieldEditor').hidden) {
      $('findField').value = '';
      $('onlyPicked').checked = false;
      show();
    }
    const results = !!$('lines');
    panel.classList.toggle('show-results', !open);

    const heading = panel.querySelector('.boxhead h2');
    if (heading && !s.customReportTitle) heading.textContent = open ? 'API 字段' : product ? '商品广告明细' : '查询结果';
    if (open) $('fieldResults').before(statusLine);
    else $('lines').querySelector('.pager .grow').before(statusLine);
    $('fieldEditor').hidden = !open;
    $('fieldResults').hidden = open;
    $('resultSearch').hidden = open || !results;
    $('selectFields').hidden = !results;
    $('selectFields').setAttribute('aria-expanded', String(open));
    $('selectFields').querySelector('span').textContent = open ? '返回结果' : '选择字段';
  }
  function updateCount() {
    if (!catalog) {
      panel.dataset.period = platform === 'Google Ads' && !d.includes('segments.hour') && !regroup() ? 'ads' : 'day';
      $('pickedCount').textContent = d.length + m.length;
      for (const el of $('fieldList').querySelectorAll('[data-total]')) {
        const dims = el.dataset.total === 'dims';
        el.textContent = dims ? `${d.length} / ${meta.dims.length}` : `${m.length} / ${meta.metrics.length}`;
      }
      return;
    }
    $('getFields').disabled = !columnDraft.length;
    $('pickedCount').textContent = columnDraft.length ? `已选 ${columnDraft.length} / ${meta.dims.length} 列` : '请至少选择一列';
  }
  function show() {
    const q = $('findField').value.trim().toLowerCase();
    const only = $('onlyPicked').checked;
    if (catalog && !columnDraft) columnDraft = [...d];
    const selectedOrder = catalog ? columnDraft : order;
    const groups = only ? [['', selectedOrder]] : [
      ['维度', meta.dims],
      ['指标', meta.metrics],
    ];
    $('fieldList').innerHTML = groups.map(([title, keys]) => {
      const visible = keys.filter((k) => {
        const label = catalog ? gmc[k] : fieldName(k, meta);
        return !q || k.toLowerCase().includes(q) || label.toLowerCase().includes(q) ||
          label.replace(/[一二三四五]级(?=类目|类型)/g, '').includes(q);
      });
      if (!visible.length) return '';
      return `${catalog || only ? '' : `<h3>${I(title === '指标' ? 'ChartBar' : 'Grid2X2', 15)}${title}<small data-total="${title === '指标' ? 'metrics' : 'dims'}"></small></h3>`}
        <div class="choices">${visible.map(k => {
          const number = selectedOrder.indexOf(k) + 1;
          return `<label title="${escape(k)}" data-order="${number || ''}"><input type="checkbox" data-pick="${escape(k)}" ${number ? 'checked' : ''}>${fieldPair(k, meta, catalog)}</label>`;
        }).join('')}</div>`;
    }).join('') || `<p>${only && !(catalog ? columnDraft.length : d.length + m.length) ? '还没有选中字段' : '没有匹配的字段'}</p>`;
    updateCount();
  }
  const remember = () => {
    s.picks ??= {};
    const args = selection();
    s.picks[id] = args;
    // A query may finish after switching to another report in the same group.
    if (s.customOrigin && panel.isConnected) s.customFields = args;
    try {
      localStorage.setItem('mqx-fields-' + id, JSON.stringify(args));
    } catch {}
  };
  const profileSource = s.customSource || platform;
  const profilesKey = () => (window.__local?.keyName || 'mqx') + '-custom-profiles';
  const readProfiles = () => {
    try {
      const value = JSON.parse(localStorage.getItem(profilesKey()) || '[]');
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  };
  $('saveCustomProfile')?.addEventListener('click', () => {
    const fallback = `${profileSource} · ${s.customReportTitle || resource}`;
    const name = window.prompt('方案名称', fallback)?.trim();
    if (!name) return;
    const list = readProfiles(),
      existing = list.findIndex((x) => x?.name === name);
    if (existing >= 0 && !window.confirm(`已存在「${name}」，覆盖原方案吗？`)) return;
    const profile = {
      id: list[existing]?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      source: profileSource,
      report,
      aud: report === 'age' ? s.aud : undefined,
      reportTitle: s.customReportTitle || resource,
      fields: selection(),
      updatedAt: new Date().toISOString(),
    };
    if (existing >= 0) list.splice(existing, 1);
    list.unshift(profile);
    try {
      localStorage.setItem(profilesKey(), JSON.stringify(list));
      s.customFields = profile.fields;
      info('方案已保存');
    } catch {
      info('当前环境限制本地存储，无法保存方案。');
    }
  });
  function saveFields() {
    remember();
    $('fieldResults').innerHTML = '';
    delete panel.dataset.cutoff;
    window.__local.fresh();
    info(product ? productConflict(d, m) : '');
    edit(true);
  }
  $('fieldList').onchange = (e) => {
    const k = e.target.dataset.pick,
      list = catalog ? columnDraft : d.includes(k) || meta.dims.includes(k) ? d : m;
    for (const keys of catalog ? [list] : [list, order]) {
      const index = keys.indexOf(k);
      if (e.target.checked && index < 0) keys.push(k);
      if (!e.target.checked && index >= 0) keys.splice(index, 1);
    }
    if ($('onlyPicked').checked) show();
    else {
      const selected = catalog ? columnDraft : order;
      for (const input of $('fieldList').querySelectorAll('[data-pick]'))
        input.parentElement.dataset.order = selected.indexOf(input.dataset.pick) + 1 || '';
      updateCount();
    }
    if (!catalog && !$('fieldList').closest('dialog')) saveFields();
  };
  $('selectFields').onclick = () => edit(catalog || $('fieldEditor').hidden);
  $('findField').oninput = $('onlyPicked').onchange = () => {
    $('fieldList').scrollTop = 0;
    show();
  };
  if (!catalog) {
    const find = $('findField');
    find.setAttribute('aria-haspopup', 'dialog');
    find.classList.add('multi-search');
    // Use the existing field list and numbering, with a draft while the dialog is open.
    function chooseFields() {
      if (find.closest('dialog') || !meta.dims || $('fieldList').inert) return;
      const editor = $('fieldEditor'), before = selection();
      const previous = { query: find.value, only: $('onlyPicked').checked };
      const dialog = document.createElement('dialog');
      dialog.className = 'api-choices';
      dialog.setAttribute('aria-label', '选择 API 字段');
      dialog.innerHTML = `<div class="mtitle"><h2>选择 API 字段</h2><button class="ghost" aria-label="关闭">${I('X',18)}</button></div>
        <div class="mfoot"><button data-cancel>取消</button><button class="primary" data-confirm>${I('Check',16)}应用</button></div>`;
      dialog.lastElementChild.before(...editor.children);
      editor.append(dialog);
      const close = accept => {
        dialog.close();
        editor.append(dialog.querySelector('.picker'), $('fieldList'));
        dialog.remove();
        if (!accept) {
          d = before.d;
          m.splice(0, m.length, ...before.m);
          order.splice(0, order.length, ...before.order);
        }
        find.value = accept ? '' : previous.query;
        $('onlyPicked').checked = !accept && previous.only;
        show();
        if (accept && JSON.stringify(selection()) !== JSON.stringify(before)) saveFields();
        find.focus({ preventScroll: true });
      };
      dialog.querySelector('.mtitle button').onclick = dialog.querySelector('[data-cancel]').onclick = () => close(false);
      dialog.querySelector('[data-confirm]').onclick = () => close(true);
      dialog.oncancel = e => { e.preventDefault(); close(false); };
      dialog.showModal();
      find.focus();
      find.select();
    }
    find.onclick = chooseFields;
    find.onkeydown = e => {
      if (e.key === 'ArrowDown' && !find.closest('dialog')) { e.preventDefault(); chooseFields(); }
    };
  }
  async function load(explicit) {
    $('getFields').disabled = true;
    $('fieldList').inert = true;
    try {
      if (!d.length || (platform !== 'GMC' && !m.length))
        throw Error(platform === 'GMC' ? '请至少选择一个维度。' : '至少选择一个维度和一个指标。');
      if (!d.every((k) => meta.dims.includes(k)) || !m.every((k) => meta.metrics.includes(k)))
        throw Error('当前数据源不支持部分字段，请重新选择。');
      const conflict = product && productConflict(d, m);
      if (conflict) throw Error(conflict);
      const args = { d: [...d], m: [...m] };
      const k = await key();
      if (!explicit) {
        const [saved] = await storage([k]);
        if (saved) display(saved, '本机缓存');
        else info('');
        return;
      }
      info('正在查询 ' + platform + '…');
      if (platform !== 'GMC') api ??= await login();
      const result = await run(api, platform, resource, from, to, args.d, args.m);
      await storage([], [[k, result]]);
      remember();
      display(result, '已更新');
    } catch (e) {
      const message = /HTTP 400/.test(e.message)
        ? `${platform} 不支持当前查询，请调整维度、指标或日期范围。`
        : e.message;
      info(message + ($('lines') ? ' 已保留上次结果。' : ''));
    } finally {
      $('getFields').disabled = false;
      $('fieldList').inert = false;
    }
  }
  $('getFields').onclick = () => load(true);
  $('getFields').disabled = true;
  let imageTarget = null;
  if (catalog) {
    meta = { dims: Object.keys(gmc), metrics: [], names: gmc };
    $('selectFields').hidden = false;
    $('selectFields').setAttribute('aria-haspopup', 'dialog');
    $('selectFields').querySelector('span').textContent = '选择列';
    $('closeColumns').onclick = $('cancelColumns').onclick = () => edit(false);
    $('fieldEditor').onclose = () => {
      if ($('fieldEditor').open) return;
      columnDraft = null;
      // WebKit can dispatch close after focus has already moved to the search box.
      if (panel.isConnected && document.activeElement === document.body)
        $('selectFields').focus({ preventScroll: true });
    };
    function refreshCatalog() {
      const items = window.__local.gmc?.products;
      $('resultSearch').hidden = !items;
      if (!items) {
        $('fieldResults').replaceChildren();
        return info('目录未同步，请点击「立即更新」。');
      }
      // Keep the product identity even if the ID and title columns are hidden.
      const rows = items.map((p) => Object.assign(d.map((k) => p[k]), { product: p }));
      if (!$('lines')) return display({ rows });
      raw = rows;
      paint(true);
    }
    panel.addEventListener('catalogrefresh', refreshCatalog);
    $('getFields').onclick = () => {
      if (!columnDraft?.length) return;
      sort = columnDraft.indexOf(d[sort]);
      d = columnDraft;
      rememberView();
      remember();
      refreshCatalog();
      edit(false);
    };
    $('productImageFile').onchange = async (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file || !imageTarget) return;
      try {
        const dataUrl = await prepareProductImage(file);
        await window.__local.saveProductImage(imageTarget.keys, dataUrl, file.name);
        info('图片已保存到本机，其他商品模块会自动使用。');
        paint(true);
      } catch (e) {
        info(e.message);
      } finally {
        imageTarget = null;
      }
    };
    $('fieldResults').addEventListener('click', (event) => {
      const button = event.target.closest('[data-product-image]');
      if (!button) return;
      try {
        imageTarget = JSON.parse(button.dataset.productImage);
        $('productImageFile').click();
      } catch {
        info('无法识别商品图片。');
      }
    });
    $('fieldResults').addEventListener('contextmenu', async (event) => {
      const button = event.target.closest('[data-product-image]');
      if (!button || !button.classList.contains('has-image')) return;
      event.preventDefault();
      try {
        const target = JSON.parse(button.dataset.productImage);
        if (confirm(`删除「${target.label || '该商品'}」的本机图片？`)) {
          await window.__local.removeProductImage(target.keys);
          info('商品图片已删除。');
          paint(true);
        }
      } catch {
        info('无法删除商品图片。');
      }
    });
    refreshCatalog();
    if (s.openFields && panel.isConnected) {
      s.openFields = false;
      edit(true);
    }
    return;
  }
  try {
    const name = 'meta-v2-' + platform + '-' + resource;
    [meta] = await storage([name]);
    if (!meta) {
      info('正在读取可用字段…');
      if (platform === 'GA4' || platform === 'Google Ads') api = await login();
      meta = await metadata(platform, resource, api);
      await storage([], [[name, meta]]);
    }
    // Add related attributes even when loading a field list cached before group filtering.
    if (platform === 'Google Ads' && [
      'ad_group', 'ad_group_ad', 'shopping_performance_view', 'geographic_view',
      'search_term_view', 'age_range_view', 'gender_view',
    ].includes(resource)) {
      meta.dims = [...new Set(['campaign.name', 'campaign.id', 'ad_group.name', 'ad_group.id', ...meta.dims])];
    }
    edit(true);
    await load(false);
    if (s.openFields && panel.isConnected) {
      s.openFields = false;
      edit(true);
    }
  } catch (e) {
    info(e.message);
  }
}
