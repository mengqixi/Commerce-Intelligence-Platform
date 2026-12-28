import { thumbnail, productImageButton, prepareProductImage } from './product-images.mjs';
import { analytics, consoleRows, digest, pacific, shift } from './google.mjs';
import { icon as I } from './art.mjs';
import { preference } from './preferences.mjs';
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
const labels = {
  date: '日期',
  itemId: '商品 ID',
  itemName: '商品名称',
  itemVariant: '规格',
  itemRevenue: '商品收入',
  itemsViewed: '商品浏览',
  itemsPurchased: '购买件数',
  itemsCheckedOut: '结账件数',
  itemsAddedToCart: '加购件数',
  deviceCategory: '设备类别',
  country: '国家',
  query: '搜索词',
  page: '落地页',
  device: '设备',
  searchAppearance: '搜索外观',
  impressions: '展示量',
  clicks: '点击量',
  ctr: '点击率',
  position: '平均排名',
  'campaign.name': '广告系列',
  'campaign.id': '系列 ID',
  'ad_group.name': '广告组',
  'ad_group.id': '广告组 ID',
  'ad_group_ad.ad.id': '广告 ID',
  'ad_group_ad.ad.name': '广告名称',
  'ad_group_ad.ad.type': '广告类型',
  'ad_group_ad.status': '广告状态',
  'segments.date': '日期',
  'segments.device': '设备',
  'segments.hour': '时段',
  'segments.product_item_id': '商品 ID',
  'segments.product_title': '商品名称',
  'metrics.clicks': '点击量',
  'metrics.cost_micros': '广告花费（美元）',
  'metrics.impressions': '展示量',
  'metrics.conversions': '转化次数',
  'metrics.conversions_value': '转化价值',
  'metrics.ctr': '点击率',
  'segments.ad_network_type': '广告网络',
  'segments.geo_target_region': '地区',
  'search_term_view.search_term': '付费搜索词',
  'performance_max_placement_view.placement': '展示位置',
  'ad_group_criterion.age_range.type': '年龄段',
  'ad_group_criterion.gender.type': '性别',
  activeUsers: '活跃用户数',
  totalUsers: '总用户数',
  newUsers: '新用户数',
  sessions: '会话数',
  engagedSessions: '互动会话数',
  engagementRate: '互动率',
  bounceRate: '跳出率',
  eventCount: '事件数',
  conversions: '转化次数',
  purchaseRevenue: '购买收入',
  ecommercePurchases: '电商购买次数',
  screenPageViews: '页面浏览量',
  pagePath: '页面路径',
  pageTitle: '页面标题',
  landingPage: '落地页',
  sessionDefaultChannelGroup: '会话默认渠道组',
  sessionSource: '会话来源',
  sessionMedium: '会话媒介',
  firstUserDefaultChannelGroup: '首位用户默认渠道组',
  firstUserSource: '首位用户来源',
  firstUserMedium: '首位用户媒介',
  averageSessionDuration: '平均会话时长',
  userEngagementDuration: '用户互动时长',
  costPerClick: '每次点击费用',
  averageCpc: '平均点击费用',
  averageCpm: '平均千次展示费用',
  transactionRevenue: '交易收入',
  transactions: '交易次数',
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
const tokenNames = {
  active: '活跃',
  average: '平均',
  bounce: '跳出',
  channel: '渠道',
  click: '点击',
  count: '数',
  default: '默认',
  device: '设备',
  duration: '时长',
  engaged: '互动',
  engagement: '互动',
  event: '事件',
  first: '首位',
  group: '组',
  impression: '展示',
  item: '商品',
  landing: '落地',
  medium: '媒介',
  new: '新',
  page: '页面',
  path: '路径',
  purchase: '购买',
  rate: '率',
  revenue: '收入',
  screen: '屏幕',
  session: '会话',
  source: '来源',
  total: '总',
  transaction: '交易',
  user: '用户',
  users: '用户数',
  view: '浏览',
  views: '浏览量',
};
const autoChinese = (k) => {
  const last = k.split('.').at(-1).replace(/([a-z])([A-Z])/g, '$1 $2');
  const parts = last.split(/[_\s]+/).filter(Boolean);
  const translated = parts.map((part) => tokenNames[part.toLowerCase()]);
  return translated.length && translated.every(Boolean) ? translated.join('') : '';
};
const fieldName = (k, meta) => {
  const metaName = meta.names?.[k];
  return labels[k] || autoChinese(k) || (/[\u4e00-\u9fff]/.test(metaName || '') ? metaName : '') || '自定义字段';
};
const fieldPair = (k, meta, catalog = false) => {
  const zh = catalog ? gmc[k] || '自定义字段' : fieldName(k, meta);
  return `<span class="field-pair" title="${escape(k)}"><b>${escape(zh)}</b><small>${escape(k)}</small></span>`;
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
  const related =
    ['ad_group', 'ad_group_ad', 'shopping_performance_view'].includes(resource)
      ? ['ad_group.name', 'ad_group.id']
      : [];
  const attributes = Array.isArray(data.attributes) ? data.attributes : [];
  return {
    dims: [
      ...new Set([
        'campaign.name',
        'campaign.id',
        ...related,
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
    note: regroup ? '按美西自然日汇总。' : hourly
      ? '小时已换算为美西时间。'
      : '按美西结束日选取，日汇总无法拆分到小时。花费已转换为美元，其他 micros 字段保留原单位。',
  };
}
export async function fields(root, s, dates, login, storage) {
  const insight = window.__local?.reports?.[s.page],
    gaInsight = insight?.dimension ? 'GA4' : '',
    gmcInsight = insight && !insight.dimension && s.page !== 'catalog' ? insight : null,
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
    ? ['', insight.dimension]
    : gmcInsight
      ? [s.page, '']
    : plans[s.page === 'age' ? s.aud : report] || plans[s.page === 'home' ? 'camp' : 'product'];
  const from = dates[s.from],
    to = dates[s.to];
  const id = (s.customOrigin ? 'custom-' : '') + [report, platform, resource].join('-');
  const saved = s.customFields || s.picks?.[id] || preference('mqx-fields-' + id);
  const prefs = Array.isArray(saved?.d) && Array.isArray(saved?.m) &&
    [...saved.d, ...saved.m].every((k) => typeof k === 'string')
    ? { d: [...saved.d], m: [...saved.m] } : null;
  const savedColumns = catalog ? [...new Set(prefs?.d.filter((k) => Object.hasOwn(gmc, k)))] : [];
  let d = catalog
    ? savedColumns.length ? savedColumns : ['sku', 'title', 'gcolor', 'price', 'sale', 'availability', 'shopping']
    : prefs?.d || (gaInsight
        ? [insight.dimension]
      : gmcInsight
        ? Object.keys(insight.fields).filter((k) => !gmcMetricKeys.has(k)).slice(0, 1)
      : platform === 'GA4'
        ? ['date', 'itemName']
        : platform === 'GSC'
          ? [s.page === 'organic' ? 'date' : s.page]
          : ['segments.date', base]);
  const m = catalog ? [] : prefs?.m || (gaInsight
        ? Object.keys(insight.fields).filter((k) => k !== insight.dimension)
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
  const searchBox = (id, text) =>
    `<label class="field-search">${I('Search', 15)}<input type="search" id="${id}" aria-label="${text}" placeholder="${text}"></label>`;
  const sourceBadge = s.page === 'home'
    ? `<span class="field-source">${I('Database', 15)}<select id="chooseSource" aria-label="数据来源">${['GA4', 'Google Ads'].map((k) => `<option ${platform === k ? 'selected' : ''}>${k}</option>`).join('')}</select></span>`
    : `<span class="field-source">${I(platformIcons[platform], 15)}${platform}</span>`;
  root.innerHTML = `<section class="special fields">
    <div class="boxhead">
      ${merged ? `<select id="adLevel" aria-label="广告数据层级"><option value="camp">广告系列</option><option value="adGroup">广告组</option></select>` : `<h2>${catalog ? '商品目录' : escape(s.customReportTitle || 'API 字段')}</h2>`}${sourceBadge}
      <div class="grow"></div>
      <div id="resultSearch" hidden>${searchBox('searchRows', catalog ? '搜索商品' : '搜索结果')}</div>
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
  let meta = {},
    api, columnDraft,
    raw = [],
    idx = 0,
    chartKeys = new Set(),
    query = '',
    sort = -1,
    asc = false;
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
  const info = (t) => ($('fieldInfo').textContent = t);
  function paint() {
    const headers = [...d, ...m];
    const active = raw.filter((r) => !query || r.join(' ').toLowerCase().includes(query));
    idx = Math.min(idx, Math.max(0, Math.ceil(active.length / 20) - 1));
    if (sort >= 0)
      active.sort((a, b) => (a[sort] < b[sort] ? -1 : a[sort] > b[sort] ? 1 : 0) * (asc ? 1 : -1));
    const chunk = active.slice(idx * 20, idx * 20 + 20);
    const peaks = new Map();
    m.forEach((k, i) => {
      if (!chartKeys.has(k)) return;
      const col = d.length + i;
      peaks.set(col, Math.max(0, ...chunk.map((r) => Math.abs(Number(r[col])) || 0)));
    });
    $('lines').innerHTML =
      `<div class="scroller"><table><thead><tr>${catalog ? '<th>图片</th>' : ''}${headers.map((k, i) => `<th><button data-sortcol="${i}">${fieldPair(k, meta, catalog)}<span class="sort-mark">${i === sort ? (asc ? '↑' : '↓') : I('ArrowUpDown', 12)}</span></button></th>`).join('')}</tr></thead><tbody>${chunk.map((r) => {
        const image = catalog ? `<td class="product-image-cell">${productImageButton(r.product, escape)}</td>` : '';
        return '<tr>' + image + r.map((v, i) => `<td ${peaks.get(i) && v != null && Number.isFinite(Number(v)) ? `style="background:linear-gradient(90deg,#cceee3 ${(100 * Math.abs(Number(v))) / peaks.get(i)}%,transparent 0)"` : ''}>${!catalog && i === headers.indexOf('title') ? thumbnail(r[headers.indexOf('offerId')], escape) : ''}${escape(v)}</td>`).join('') + '</tr>';
      }).join('')}</tbody></table></div><div class="pager">${active.length} 条${active.length > 20 ? ` · 第 ${idx + 1} 页<div class="grow"></div><button id="left" ${idx === 0 ? 'disabled' : ''}>上一页</button><button id="right" ${(idx + 1) * 20 >= active.length ? 'disabled' : ''}>下一页</button>` : ''}</div>`;
    if ($('left')) $('left').onclick = () => {
      idx--;
      paint();
    };
    if ($('right')) $('right').onclick = () => {
      idx++;
      paint();
    };
    for (const b of panel.querySelectorAll('[data-sortcol]'))
      b.onclick = () => {
        const k = +b.dataset.sortcol;
        asc = k === sort ? !asc : false;
        sort = k;
        idx = 0;
        paint();
      };
  }
  function display(result, where) {
    if (!catalog && panel.isConnected) {
      panel.dataset.cutoff = panel.dataset.period;
      window.__local.fresh();
    }
    raw = result.rows;
    idx = 0;
    const barsKey = 'mqx-fields-bars-' + id;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(barsKey)); } catch {}
    chartKeys = new Set(Array.isArray(saved) ? m.filter((k) => saved.includes(k)) : m.slice(0, 1));
    query = '';
    sort = -1;
    info(catalog ? '' : [where, result.note].filter(Boolean).join(' · '));
    $('searchRows').value = '';
    $('fieldResults').innerHTML =
      `${m.length ? `<div class="picker field-bars">${I('ChartBar', 15)}本页条形图 ${m.map((k) =>
        `<label title="${escape(k)}"><input type="checkbox" data-bar="${escape(k)}" ${chartKeys.has(k) ? 'checked' : ''}>${escape(fieldName(k, meta))}</label>`).join('')}</div>` : ''}<div id="lines"></div>`;
    $('searchRows').oninput = (e) => {
      query = e.target.value.toLowerCase();
      idx = 0;
      paint();
    };
    for (const input of panel.querySelectorAll('[data-bar]')) input.onchange = () => {
      chartKeys[input.checked ? 'add' : 'delete'](input.dataset.bar);
      try { localStorage.setItem(barsKey, JSON.stringify([...chartKeys])); } catch { info('条形图选择未能保存'); }
      paint();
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
    $('fieldEditor').hidden = !open;
    $('fieldResults').hidden = open;
    $('resultSearch').hidden = open || !results;
    $('selectFields').hidden = !results;
    $('selectFields').setAttribute('aria-expanded', String(open));
    $('selectFields').querySelector('span').textContent = open ? '返回结果' : '选择字段';
  }
  function updateCount() {
    if (!catalog) {
      $('pickedCount').textContent = d.length + m.length;
      return;
    }
    $('getFields').disabled = !columnDraft.length;
    $('pickedCount').textContent = columnDraft.length ? `已选 ${columnDraft.length} / ${meta.dims.length} 列` : '请至少选择一列';
  }
  function show() {
    panel.dataset.period = platform === 'Google Ads' && !d.includes('segments.hour') && !regroup() ? 'ads' : 'day';
    const q = $('findField').value.trim().toLowerCase();
    const only = $('onlyPicked').checked;
    updateCount();
    $('fieldList').innerHTML = [
      ['维度', meta.dims, catalog ? columnDraft : d],
      ['指标', meta.metrics, m],
    ].map(([title, keys, selected]) => {
      const visible = keys.filter((k) => (!only || selected.includes(k)) &&
        (k + ' ' + (catalog ? gmc[k] : fieldName(k, meta))).toLowerCase().includes(q));
      if (!visible.length) return '';
      return `${catalog ? '' : `<h3>${I(title === '指标' ? 'ChartBar' : 'Grid2X2', 15)}${title}<small>${selected.length} / ${keys.length}</small></h3>`}
        <div class="choices">${visible.map((k) =>
          `<label title="${escape(k)}"><input type="checkbox" data-pick="${escape(k)}" ${selected.includes(k) ? 'checked' : ''}>${fieldPair(k, meta, catalog)}</label>`,
        ).join('')}</div>`;
    }).join('') || `<p>${only && !(catalog ? columnDraft.length : d.length + m.length) ? '还没有选中字段' : '没有匹配的字段'}</p>`;
  }
  const remember = () => {
    s.picks ??= {};
    const args = { d: [...d], m: [...m] };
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
      fields: { d: [...d], m: [...m] },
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
  $('fieldList').onchange = (e) => {
    const k = e.target.dataset.pick,
      list = catalog ? columnDraft : meta.dims.includes(k) ? d : m;
    if (e.target.checked) list.push(k);
    else list.splice(list.indexOf(k), 1);
    if (catalog) {
      if ($('onlyPicked').checked) show();
      else updateCount();
      return;
    }
    remember();
    $('fieldResults').innerHTML = '';
    delete panel.dataset.cutoff;
    window.__local.fresh();
    info('');
    edit(true);
    show();
  };
  $('selectFields').onclick = () => edit(catalog || $('fieldEditor').hidden);
  $('findField').oninput = $('onlyPicked').onchange = () => {
    $('fieldList').scrollTop = 0;
    show();
  };
  async function load(explicit) {
    $('getFields').disabled = true;
    $('fieldList').inert = true;
    try {
      if (!d.length || (platform !== 'GMC' && !m.length))
        throw Error(platform === 'GMC' ? '请至少选择一个维度。' : '至少选择一个维度和一个指标。');
      if (!d.every((k) => meta.dims.includes(k)) || !m.every((k) => meta.metrics.includes(k)))
        throw Error('当前数据源不支持部分字段，请重新选择。');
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
      paint();
    }
    panel.addEventListener('catalogrefresh', refreshCatalog);
    $('getFields').onclick = () => {
      if (!columnDraft?.length) return;
      sort = columnDraft.indexOf(d[sort]);
      d = columnDraft;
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
        paint();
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
          paint();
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
