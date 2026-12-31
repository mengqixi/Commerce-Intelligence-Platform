import { bindSearch, selections, selectionFilter } from './search-filter.mjs';
import { pagination } from './pagination.mjs';
import { endDate } from './pacific.mjs';
import { adChartData, adOptions, breakdownRows, breakdowns, distributionMetrics, hourlyData, hourMetrics } from './ad-breakdowns.mjs';
import { thumbnail, thumbnailSource } from './product-images.mjs';
import { productCodes } from './product-codes.mjs';
import { trendOptions, trendPeriod, periodButtons, bindPeriods, periodsOverlap } from './trend.mjs';
import { shareColor, trendColor } from './chart-colors.mjs';
import { icon as I, bag } from './art.mjs';
import { freshness, rawView } from './raw-view.mjs';
import { preference, uiSettings, dateRange, savedRange, pageLength } from './preferences.mjs';
import {
  createDemoSource,
  total,
  groupBy,
  dates as demoDates,
  metrics as M,
  dims as D,
  adKeys,
  siteKeys,
  camps as demoCamps,
  devices as demoDevices,
  weekdays,
} from './data.mjs';
import { init, use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { LineChart, PieChart } from 'echarts/charts';
import { TooltipComponent, GridComponent } from 'echarts/components';
use([LineChart, PieChart, SVGRenderer, TooltipComponent, GridComponent]);
import { prepare, liveDefaults, sourceNote, sourcePanel, dailyAds, organic, span } from './live.mjs';
document.addEventListener('error', (e) => {
  if (e.target.matches?.('img.product-thumb')) e.target.remove();
}, true);
const local = window.__local;
const isTrackingPage = page => local?.tracking?.handles(page);
if (local) Object.assign(D, local.names);
const live = Boolean(window.__report);
const db = live ? prepare(window.__report) : createDemoSource(),
  camps = live ? [] : demoCamps,
  devices = live
    ? [...new Set([...db.site, ...db.ads, ...db.reports.hour].map((r) => r.device))]
    : demoDevices,
  cat = db.catalog,
  $ = (q) => document.querySelector(q),
  all = (q) => [...document.querySelectorAll(q)],
  uniq = (a) => [...new Set(a)],
  esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
    );
let dates = live ? db.dates : demoDates;
const viewKey = local?.keyName || (live ? 'mqx-internal-pt-v1' : 'harbor-views-v1');
if (live) {
  Object.assign(M, {
    orders: '广告转化次数',
    sales: '商品收入',
    position: '平均排名',
    carts: '加购件数',
    checkout: '结账件数',
    views: '浏览件数',
  });
  Object.assign(D, { color: '规格', query: '自然搜索词', page: '落地页' });
  Object.assign(M, { cartRate: '加购率（件数）', buyRate: '购买率（件数）' });
  document.body.classList.add('internal');
  document.title = '梦柒兮 · 内部经营报表';
}
const isAccount = (page) => live && page === 'home';
const isOrganic = (page) => live && organic(page);
const isBucket = (page) => live && dailyAds(page);
const insightTabs = (...ids) => ids.map((id) => [id, local.reports[id].title]);
const reportIcons = {
  sales: 'ShoppingCart', product: 'ShoppingBag', catalog: 'Package', home: 'LayoutDashboard', orders: 'BookOpen',
  camp: 'Megaphone', adGroup: 'Layers', ad: 'Monitor', hour: 'Clock3', region: 'MapPin', placement: 'Monitor',
  term: 'Search', age: 'UsersRound', gender: 'UsersRound', pivot: 'TableProperties', site: 'Filter', channels: 'ChartPie',
  origins: 'Globe2', arrivals: 'MousePointerClick', devices: 'Smartphone', best: 'TrendingUp',
  brands: 'Bookmark', rivals: 'UsersRound', benchmark: 'Coins', suggested: 'Wallet', exposure: 'Eye',
  diagnosis: 'ListFilter', organic: 'ChartSpline', query: 'Search', page: 'BookOpen',
};
// Keep the original report IDs for saved views, API fields and local preferences.
const adLevels = ['camp', 'adGroup', 'ad'];
const reportViews = [
  { title: '广告表现', ids: adLevels, switchAt: 'custom' },
  { title: '投放分布', ids: breakdowns.hour, switchAt: 'custom' },
  { title: '搜索与受众', ids: ['term', 'age'], switchAt: 'custom' },
  { title: '流量来源', ids: ['channels', 'origins'], switchAt: 'custom' },
  { title: '访问分析', ids: ['arrivals', 'devices'], switchAt: 'custom' },
  { title: '热销排行', ids: ['best', 'brands'] },
  { title: '价格分析', ids: ['benchmark', 'suggested'], switchAt: 'api' },
  { title: '展示与诊断', ids: ['exposure', 'diagnosis'] },
  { title: '搜索明细', ids: ['query', 'page'] },
];
const reportView = (id) => local && reportViews.find(({ ids }) => ids.includes(id));
const modules = [
  [
    local ? '经营分析' : '经营总览',
    'LayoutDashboard',
    [['home', '经营总览'], ...(local?.shop ? [['orders', '订单明细']] : [])],
  ],
  [
    '商品分析',
    'ShoppingBag',
    [
      ['sales', '商品销售'],
      ...(local ? [['catalog', '商品目录']] : [['site', '转化漏斗'], ['product', '商品广告']]),
    ],
  ],
  [
    local ? '广告分析' : '广告投放',
    'Megaphone',
    [
      ['camp', '广告系列'],
      ...(local ? [['adGroup', '广告组'], ['ad', '单条广告'], ['product', '商品广告']] : []),
      ['hour', '投放时段'],
      ['region', '投放地区'],
      ['placement', '展示位置'],
      ...(local
        ? [
            ['term', '付费搜索词'],
            ['age', '受众分析'],
          ]
        : []),
    ],
  ],
  ...(local
    ? [
        [
          '消费者行为分析',
          'UsersRound',
          [['site', '商品漏斗'], ...insightTabs('channels', 'origins', 'arrivals', 'devices')],
        ],
        [
          '市场需求与竞争分析',
          'ChartNoAxesCombined',
          insightTabs('best', 'brands', 'rivals', 'benchmark', 'suggested', 'exposure', 'diagnosis'),
        ],
      ]
    : [
        [
          '搜索与受众',
          'UsersRound',
          [['term', '搜索字词'], ...(live ? [] : [['keyword', '关键词分组']]), ['age', '受众分析']],
        ],
      ]),
  ...(live
    ? [
        [
          local ? 'SEO 自然搜索分析' : '自然搜索',
          'Search',
          [
            ['organic', '网站表现'],
            ['query', '自然搜索词'],
            ['page', '落地页'],
          ],
        ],
      ]
    : []),
  ...(local?.tracking
    ? [[local.tracking.trafficTitle, 'MousePointerClick', [['productTraffic', local.tracking.trafficTitle]]]]
    : []),
  local
    ? ['自定义数据查询', 'SlidersHorizontal', [['custom', '自定义数据查询']]]
    : ['多维对比', 'TableProperties', [['pivot', '多维对比']]],
  ...(local?.tracking ? [['原表格', 'TableProperties', [['tracking', '原表格']]]] : []),
  ...(local ? [] : [['我的视图', 'Bookmark', [['saved', '我的视图']]]]),
  ['数据来源', 'Database', [['source', '数据来源']]],
];
const toolsStart = modules.findIndex((m) => ['tracking', 'saved', 'source'].includes(m[2][0][0]));
const pages = Object.fromEntries(
  modules.flatMap(([header, icon, tabs]) => tabs.map(([id, title]) => [id, { title, header, icon, tabs }])),
);
// Old saved comparisons still open with their original settings.
if (local) pages.pivot = { ...pages.product, title: '多维对比' };
const mainDialog = $('body > dialog:not(#connection)');
const overviewColumns = ['sales', 'buys', 'cost', 'value', 'roas'];
const overviewRows = [...db.site, ...(live ? db.reports.hour : db.ads)]; // independent measures, no per-order allocation or join
const defaults = () => ({
  shopSource: !!local?.shop?.meta,
  page: 'home',
  from: local?.from ?? dates.length - 28,
  to: local?.to ?? dates.length - 1,
  skus: [],
  device: '',
  camp: '',
  adGroup: '',
  compare: true,
  dimensions: [live ? 'date' : 'spu'],
  cols: [...overviewColumns],
  trend: 'sales',
  share: 'sales',
  chartsOpen: false,
  aud: 'age',
  sort: live ? 'date' : 'sales',
  asc: false,
  filters: {},
  search: '',
  detailSearch: '',
  searchPicks: [],
  matrix: false,
  mrow: 'sku',
  mcol: 'device',
  mval: 'roas',
});
let state = { ...defaults(), ...(local ? { page: 'source' } : {}) },
  charts = [],
  ctx,
  rows = [],
  pageNo = 0,
  pageSize = 10,
  history = [],
  draft,
  toastTimer,
  store = [];
try {
  const saved = JSON.parse(localStorage.getItem(viewKey) || '[]');
  if (Array.isArray(saved)) store = saved.filter((item) => item?.s && Object.hasOwn(pages, item.s.page));
  // 0.5.0 stored both platforms as offsets from the original Google calendar.
  if (local?.shop)
    for (const { s } of store) {
      if (usingShop(s) && !s.shopRange && dates[s.from] && dates[s.to])
        s.shopRange = { from: dates[s.from], to: dates[s.to] };
    }
} catch {}
const money = ['value', 'cost', 'sales', 'cpc', 'cpa', 'cpm'],
  rates = ['ctr', 'cartRate', 'buyRate', 'cvr'];
function fmt(k, v, compact = false) {
  if (!Number.isFinite(v)) return '—';
  if (rates.includes(k)) return (v * 100).toFixed(2) + '%';
  if (k === 'roas') return v.toFixed(2) + '×';
  let n =
    ['cost', 'cpc', 'cpa', 'cpm'].includes(k) ||
    (live && ['value', 'sales', 'orders', 'position'].includes(k))
      ? 2
      : 0;
  return (
    (money.includes(k) ? '$' : '') +
    v.toLocaleString('en-US', { maximumFractionDigits: n, minimumFractionDigits: n })
  );
}
const buttonNames = { toggle: '切换侧栏', close: '关闭' };
const b = (act, txt, ic = '', cls = '', v = '', disabled = false) => {
  const name = act === 'nav' ? pages[v].title : act === 'close' && txt === '取消' ? '' : buttonNames[act];
  return `<button type="button" data-act="${act}" data-v="${esc(v)}" class="${cls}" ${name ? `title="${name}" aria-label="${name}"` : ''} ${disabled ? 'disabled' : ''}>${ic ? I(ic, 16) : ''}${txt}</button>`;
};
const sel = (id, options, v, tip = '') =>
  `<span class="select"><select id="${id}" aria-label="${tip || id}">${options
    .map((o) => {
      let [k, t] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(k)}" ${v === k ? 'selected' : ''}>${esc(t)}</option>`;
    })
    .join('')}</select>${I('ChevronDown', 14)}</span>`;
const metricSelect = (id, keys, v) =>
  keys.length <= 1 ? '' : sel(
    id,
    keys.map((k) => [k, M[k]]),
    v,
    '切换指标',
  );
const label = (k, v) => {
  if (!['spu', 'sku'].includes(k)) return v;
  const item = cat.find(x => x[k] === v);
  if (!item) return v;
  return item.name + ' ' + v;
};
function toast(msg) {
  const t = $('#toast');
  (mainDialog.open ? mainDialog : document.body).append(t);
  clearTimeout(toastTimer);
  $('#toast').textContent = msg;
  $('#toast').classList.add('show');
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 2900);
}
function modal(title, html, action = '', cta = '应用') {
  document.body.append($('#toast'));
  const el = mainDialog;
  el.innerHTML = `<div class="mtitle"><h2>${title}</h2>${b('close', I('X'), '', 'ghost')}</div><div class="mbody">${html}</div>${action ? `<div class="mfoot">${b('close', '取消')}${b(action, cta, 'Check', 'primary')}</div>` : ''}`;
  if (!el.open) el.showModal();
}
const reportOptions = s => uiSettings('report-' + (s.customOrigin ? 'custom-' : '') + s.page, viewKey);
const breakdownOptions = s => {
  const group = !s.customOrigin && Object.keys(breakdowns).find(k => breakdowns[k].includes(s.page));
  return group ? uiSettings('breakdown-' + group, viewKey) : null;
};
const viewFields = ['device', 'camp', 'adGroup', 'ad', 'search', 'detailSearch', 'sort', 'asc', 'unit', 'pieDim', 'share',
  'trend', 'adMetric', 'matrix', 'mrow', 'mcol', 'mval', 'chartsOpen', 'shopSource', 'apiSource'];
const reportPage = s => !isTrackingPage(s.page) && !['source', 'custom', 'saved'].includes(s.page);
function rememberReport() {
  const s = state;
  if (!local || !reportPage(s) || (history.length && !history.at(-1).adBack)) return;
  const values = Object.fromEntries(viewFields.map(k => [k, s[k]]));
  const ok = reportOptions(s).save({ ...values, filters: s.filters, skus: s.skus, searchPicks: s.searchPicks, pageSize,
    period: s.period, shopRange: s.shopRange, hourMetrics: s.page === 'hour' ? s.hourMetrics : undefined,
    groupList: s.page === 'camp' && s.dimensions.length === 1 && s.dimensions[0] === 'adGroup' && !s.autoGroup });
  if (!ok) toast('当前筛选未保存，请检查本机存储空间');
  breakdownOptions(s)?.save({ camp: s.camp, adGroup: s.adGroup });
  if (!s.customOrigin && adLevels.includes(s.page)) uiSettings('ad-level').save({ page: s.page });
}
function restoreReport(s, keepLevel) {
  const { saved } = reportOptions(s);
  const base = defaults();
  const inherited = keepLevel ? { camp: s.camp, adGroup: s.adGroup, ad: s.ad, device: s.device,
    filters: s.filters, from: s.from, to: s.to, period: s.period } : null;
  for (const k of ['device','camp','adGroup','ad','unit','adMetric','mrow','mcol','mval','apiSource'])
    s[k] = base[k] ?? '';
  for (const k of viewFields) {
    if (s.customOrigin && k === 'shopSource') continue;
    if (typeof saved[k] === (['asc','matrix','chartsOpen','shopSource'].includes(k) ? 'boolean' : 'string'))
      s[k] = saved[k];
  }
  // Old profiles could hide trends before the collapse action was removed.
  if (!breakdownOptions(s)) s.chartsOpen = true;
  if (!local.shop) s.shopSource = false;
  if (!['week','month','quarter','year','date'].includes(s.unit)) s.unit = 'date';
  if (!distributionMetrics.includes(s.adMetric)) s.adMetric = 'imps';
  if (s.page === 'hour') s.hourMetrics = hourMetrics(saved);
  if (!Object.hasOwn(M, s.share)) s.share = base.share;
  if (!Object.hasOwn(M, s.trend)) s.trend = base.trend;
  if (!adKeys.includes(s.mval)) s.mval = base.mval;
  if (!Object.hasOwn(D,s.mrow)) s.mrow = base.mrow;
  if (!Object.hasOwn(D,s.mcol)) s.mcol = base.mcol;
  if (!['GA4','Google Ads'].includes(s.apiSource)) s.apiSource = '';
  s.searchPicks = selections(saved.searchPicks);
  s.skus = Array.isArray(saved.skus) ? saved.skus.filter(k => typeof k === 'string') : [];
  s.filters = Object.fromEntries(Object.entries(saved.filters || {}).filter(([k,v]) =>
    Object.hasOwn(D,k) && typeof v === 'string'));
  pageSize = pageLength(saved.pageSize, 10);
  s.shopRange = saved.shopRange;
  s.period = saved.period;
  const range = s.period ? dateRange(dates, s.period) : base;
  s.from = range.from;
  s.to = range.to;
  if (inherited) Object.assign(s, inherited);
  else {
    const shared = breakdownOptions(s)?.saved;
    if (typeof shared?.camp === 'string' && typeof shared.adGroup === 'string') {
      s.camp = shared.camp;
      s.adGroup = shared.adGroup;
    }
  }
}
function go(page, configure = false, switchView = false, audience) {
  if (state.customOrigin && !configure) {
    state.shopSource = state.previousShopSource;
    delete state.previousShopSource;
  }
  const s = state;
  const keepPeriodFilters = switchView && ((adLevels.includes(s.page) && adLevels.includes(page)) ||
    Object.values(breakdowns).some(group => group.includes(s.page) && group.includes(page)));
  history = [];
  if (s.page !== page && !(switchView && page === 'ad')) s.ad = '';
  s.page = page;
  s.fieldLevel = page === 'adGroup' ? 'adGroup' : 'camp';
  s.apiFields = configure === 'api' || configure === 'customApi';
  s.customOrigin = configure === 'customApi' || configure === 'shop';
  if (s.customOrigin) s.previousShopSource ??= s.shopSource;
  else {
    delete s.customFields;
    delete s.customSource;
    delete s.customReportTitle;
  }
  s.openFields = ['api', 'catalog', 'customApi'].includes(configure);
  s.openShopFields = configure === 'shop';
  if (configure) {
    s.shopSource = configure === 'shop';
  }
  s.autoGroup = false;
  s.pieDim = '';
  s.search = '';
  s.detailSearch = '';
  s.searchPicks = [];
  s.matrix = page === 'pivot';
  s.filters = keepPeriodFilters
    ? Object.fromEntries(Object.entries(s.filters).filter(([k]) => ['date', 'week', 'month', 'quarter', 'year', 'weekday'].includes(k)))
    : {};
  s.aud = audience || 'age';
  const site = ['site', 'sales'].includes(page),
    overview = page === 'home';
  s.chartsOpen = !!local;
  s.dimensions = [{ home: 'spu', sales: 'spu', product: 'sku', pivot: 'spu', site: 'spu' }[page] || page];
  s.cols = overview
    ? [...overviewColumns]
    : page === 'sales'
      ? ['sales', 'buys', 'views', 'buyRate']
      : site
        ? ['views', 'carts', 'cartRate', 'checkout', 'buys', 'buyRate']
        : page === 'placement'
          ? ['imps']
          : ['cost', 'value', 'roas', 'clicks', 'ctr', 'orders'];
  s.trend = site || overview ? 'sales' : page === 'placement' ? 'imps' : 'value';
  s.share = overview || page === 'sales' ? 'sales' : site ? 'views' : page === 'placement' ? 'imps' : 'cost';
  s.sort = s.trend;
  s.asc = false;
  if (live) liveDefaults(s);
  if (local && breakdowns[reportView(page)?.ids[0]]) {
    s.chartsOpen = false;
    if (page !== 'placement') s.cols = ['imps', 'clicks', 'ctr', 'cost', 'orders', 'value', 'roas'];
    s.sort = page === 'hour' ? 'hour' : 'imps';
    s.asc = page === 'hour';
  }
  if (local) {
    if (reportPage(s)) restoreReport(s, keepPeriodFilters);
    const prefs = chartPrefs();
    if (page === 'age') {
      if (!audience && !configure && prefs?.aud === 'gender') s.aud = 'gender';
      s.dimensions = [s.aud];
    }
    // Explicitly choosing the series level overrides a saved group split for this visit only.
    s.restoreDims = switchView && page === 'camp' && prefs?.dims?.includes('adGroup') ? ['camp'] : prefs?.dims;
    if (page === 'camp' && !switchView && reportOptions(s).saved.groupList) s.restoreDims = ['adGroup'];
    if (page === 'age' && s.restoreDims?.some((k) => k === 'age' || k === 'gender'))
      s.restoreDims = s.restoreDims.map((k) => k === 'age' || k === 'gender' ? s.aud : k);
  }
  draw();
}
function query() {
  const s = state,
    p = s.page,
    site = p === 'site' || p === 'sales',
    home = p === 'home',
    key = p === 'age' ? s.aud : p === 'keyword' ? 'term' : p,
    merged = local && (p === 'camp' || p === 'adGroup'),
    seo = isOrganic(p),
    series = key in db.reports,
    only = p === 'placement',
    allMetrics = seo
      ? ['clicks', 'imps', 'ctr', 'position']
      : home
        ? [
            ...overviewColumns,
            ...adKeys.filter((k) => !overviewColumns.includes(k)),
            ...siteKeys.filter((k) => !overviewColumns.includes(k)),
          ]
        : site
          ? siteKeys
          : only
            ? ['imps']
            : adKeys;
  const dimensions = seo
    ? p === 'organic'
      ? ['date']
      : [p, 'date']
    : isAccount(p)
      ? ['date', 'device']
      : live && ['camp', 'adGroup', 'ad', 'hour'].includes(p)
        ? [
            ...(p === 'hour' ? ['hour', 'weekday'] : []),
            'camp',
            ...(merged ? ['adGroup'] : p === 'ad' ? ['adGroup', 'ad', 'adType'] : []),
            'device',
            'date',
          ]
        : site || home
          ? ['spu', 'sku', 'color', 'device', 'date']
          : series
            ? [
                key,
                ...(key === 'term' && !live ? ['keyword'] : key === 'hour' ? ['weekday'] : []),
                'camp',
                'date',
              ]
            : ['spu', 'sku', 'color', 'device', 'camp', 'adGroup', 'date', 'network', ...(live ? [] : ['group'])];
  if (local) {
    dimensions.push('week', 'month', 'quarter', 'year');
    if (!dimensions.includes('weekday')) dimensions.push('weekday');
    if (site || (!series && !home))
      dimensions.push('brand', 'gcolor', 'availability', 'shopping', 'category');
  }
  // Apply saved grouping once on entry, before choosing the campaign or group table.
  if (Array.isArray(s.restoreDims)) {
    const valid = uniq(s.restoreDims.filter((k) => dimensions.includes(k)));
    if (valid.length) {
      const { unit, pieDim } = s;
      setGrouping(s, valid);
      if (unit) s.unit = unit;
      if (dimensions.includes(pieDim)) s.pieDim = pieDim;
    }
    delete s.restoreDims;
  }
  const base = merged ? db.reports.camp : home ? overviewRows : site ? db.site : series ? db.reports[key] : db.ads;
  const groupRows = merged ? db.reports.adGroup || [] : base;
  const performance = local && adLevels.includes(p);
  const breakdown = local && (breakdowns.hour.includes(key) || breakdowns.term.includes(key));
  const groupFilter = performance || breakdown || (local && ['product', 'pivot'].includes(p));
  const adRows = performance ? db.reports.ad || [] : [];
  const sources = performance ? [db.reports.camp, db.reports.adGroup, adRows]
    : breakdown ? [db.reports.camp, db.reports.adGroup, ...(p === 'hour' ? [] : [base]), ...(p === 'region' ? [db.reports.groupRegion] : [])]
    : [base];
  const { campaigns: avail, availGroups } = adOptions(sources,
    groupFilter ? s.camp || s.filters.camp : '', groupFilter ? s.adGroup : '');
  const hasProduct = !series && !isAccount(p);
  const hasDevice = !series || (live && ['camp', 'adGroup', 'ad', 'hour'].includes(p));
  const activeCamp = !home && avail.includes(s.camp) ? s.camp : '';
  const activeGroup = !home && availGroups.includes(s.adGroup) ? s.adGroup : '';
  const ads = uniq(adRows.filter((r) => (!activeCamp || r.camp === activeCamp) &&
    (!activeGroup || r.adGroup === activeGroup)).map((r) => r.ad).filter(Boolean));
  // A campaign may have no ad_group rows. Never sum both levels together.
  const grouped = merged && !!(p === 'adGroup' || activeGroup || s.dimensions.includes('adGroup') || s.filters.adGroup);
  const data = grouped ? groupRows : breakdown ? breakdownRows(db.reports, key, activeGroup) : base;
  const rowColumns = searchable(p) ? [{ key, label: D[key], get: r => r[key] }] : [];
  const byChoice = selectionFilter(s.searchPicks, rowColumns);
  const matchesBase = (r) =>
    (!hasProduct || !s.skus.length || s.skus.includes(r.sku)) &&
    (!hasDevice || !s.device || s.device === r.device) &&
    (site || !activeCamp || r.camp === activeCamp);
  const matchesScope = r => matchesBase(r) && (!searchable(p) ||
    (byChoice(r) && (!s.search || String(r[key] ?? '').toLowerCase().includes(s.search.toLowerCase()))));
  const matches = (r) =>
    matchesScope(r) &&
    (!activeGroup || r.adGroup === activeGroup) &&
    (p !== 'ad' || !s.ad || s.ad === r.ad) &&
    Object.entries(s.filters).every(([k, v]) => r[k] === v);
  const valid = data.filter(matches);
  const inPeriod = r => r.date >= dates[s.from] && r.date <= dates[s.to];
  // Group rows only determine availability here. Campaign totals still use the campaign report.
  const groupCampaigns = new Set();
  if (merged && !grouped && s.dimensions.length === 1 && s.dimensions[0] === 'camp') {
    for (const r of groupRows)
      if (r.adGroup && r.adGroup !== '未提供广告组' && inPeriod(r) && matches(r)) groupCampaigns.add(r.camp);
  }
  const len = s.to - s.from + 1,
    prevStart = s.from - len,
    active = valid.filter(inPeriod),
    prev =
      (local || s.compare) && prevStart >= 0
        ? valid.filter((r) => r.date >= dates[prevStart] && r.date < dates[s.from])
        : [];
  return {
    rowColumns,
    searchOptions: () => data.filter(r => inPeriod(r) && matchesBase(r) &&
      (!activeGroup || r.adGroup === activeGroup) && Object.entries(s.filters).every(([k,v]) => r[k] === v)),
    site,
    home,
    series,
    seo,
    hasProduct,
    hasDevice,
    key,
    only,
    allMetrics,
    dimensions,
    avail,
    availGroups,
    ads,
    activeCamp,
    activeGroup,
    groupFilter,
    breakdown,
    merged,
    performance,
    grouped,
    groupCampaigns,
    active,
    prev,
    len,
    prevStart,
    a: total(active),
    z: total(prev),
    filterRows(group, dims, listingGroups = false) {
      // Exclude the comparison period. Use the draft level without changing the live report.
      const needGroups = listingGroups || !!group;
      const source = merged
        ? (p === 'adGroup' || needGroups || dims.includes('adGroup') ? groupRows : base)
        : breakdown ? breakdownRows(db.reports, key, needGroups) : base;
      return source.filter(r => inPeriod(r) && matchesScope(r) && (!group || group === r.adGroup) &&
        (!s.filters.camp || r.camp === s.filters.camp) &&
        (listingGroups || p !== 'ad' || group !== activeGroup || !s.ad || s.ad === r.ad));
    },
    data,
  };
}
function calendar(s = state) {
  if (usingShop(s) && local.shop.meta) return local.shop.calendar(s.shopRange);
  return { dates, from: s.from, to: s.to };
}
function selectedPeriod(s) {
  const { dates, from, to } = calendar(s);
  return { from: dates[from], to: dates[to] };
}
function dateCaption(s, short = false) {
  const { from, to } = selectedPeriod(s);
  if (!from || !to) return '日期不可用';
  if (!short) return `${from} 至 ${to}`;
  const end = from.slice(0, 4) === to.slice(0, 4) ? to.slice(5) : to;
  return `${from.replaceAll('-', '/')} – ${end.replaceAll('-', '/')}`;
}
function navigationTabs(p, current) {
  const active = reportView(current)?.ids[0] || current;
  return p.tabs.map(([id, title]) => {
    const view = reportView(id);
    if (view && view.ids[0] !== id) return '';
    return `<button class="tab" data-act="nav" data-v="${id}" aria-pressed="${active === id}">${local && reportIcons[id] ? I(reportIcons[id], 15) : ''}${view?.title || title}</button>`;
  }).join('');
}
function reportSwitch(s) {
  const view = reportView(s.page);
  if (!view) return '';
  const { switchAt } = view;
  if (!s.customOrigin) {
    if (switchAt === 'custom') return '';
    if (Boolean(s.apiFields) !== (switchAt === 'api')) return '';
  }
  const action = s.customOrigin ? 'customReport' : switchAt === 'api' ? 'insightFields' : 'reportView';
  const current = s.page === 'age' ? s.aud : s.page;
  const options = breakdowns[view.ids[0]] || view.ids;
  return `<div class="report-view" role="group" aria-label="${view.title}">${options.map((id) =>
    `<button data-act="${action}" data-v="${id}" aria-pressed="${id === current}">${reportLabel(id)}</button>`,
  ).join('')}</div>`;
}
const reportLabel = (id) => ({ age: '受众年龄', gender: '受众性别' }[id] || pages[id].title);
function shell() {
  const s = state,
    p = pages[s.customOrigin ? 'custom' : s.page],
    insight = local?.reports[s.page],
    extra = ['saved', 'source', 'catalog', 'custom'].includes(s.page) || insight?.snapshot;
  const link = ([title, ic, tabs]) => {
    const caption = local ? title.replace(/(行为分析|竞争分析|搜索分析|数据查询)$/, '<wbr>$1') : title;
    return `<button class="nav ${title === p.header ? 'current' : ''}" data-act="nav" data-v="${tabs[0][0]}" aria-label="${title}" ${title === p.header ? 'aria-current="page"' : ''} title="${title}">${I(ic, 18)}<span>${caption}</span></button>`;
  };
  $('#side').innerHTML =
    `<div class="logo" title="梦柒兮"><span class="brandIcon" aria-hidden="true"></span><div>梦柒兮</div></div><nav aria-label="业务模块">${modules.slice(0, toolsStart).map(link).join('')}</nav><nav class="tools" aria-label="工具">${modules
      .slice(toolsStart)
      .map(link)
      .join(
        '',
      )}</nav><div class="bottom">${I('Globe2', 16)}<span>美国站 · USD${live ? ' · 美西' : ''}</span></div>`;
  const dateButton = isTrackingPage(s.page)
    ? '<button type="button" id="trackRange" aria-haspopup="dialog" hidden></button>'
    : extra ? '' : b('dates', `${dateCaption(s, true)} ${I('ChevronDown', 14)}`, 'CalendarDays');
  const actions = local
    ? dateButton + (s.page === 'source' ? b('keys', '管理密钥') : '') + b('sync', '立即更新', 'RefreshCcw', 'primary')
    : b('help', '指标说明', 'BookOpen', 'ghost') + dateButton +
      (extra ? '' : b('save', '保存视图', 'Bookmark') + b('export', '导出 CSV', 'ArrowDownToLine', 'sm'));
  $('#top').innerHTML =
    `${b('toggle', I('PanelLeft', 18), '', 'ghost')}<h1>${p.header}</h1>${local ? '' : `<span class="badge ${live ? 'connected' : ''}"><i></i>${live ? '离线 · 美西' : '模拟数据'}</span>`}<div class="grow"></div>${actions}`;
  $('#heading').innerHTML =
    p.tabs.length > 1
      ? `<div class="tabs" role="group" aria-label="${p.header}">${navigationTabs(p, local && s.page === 'pivot' ? 'product' : s.page)}</div>${reportSwitch(s)}`
      : '';
  if (local) {
    if (s.customOrigin && (s.customSource === 'Shopify' || local.shopOnly)) {
      $('#heading').innerHTML = b('backCustom', '返回自定义', 'ArrowLeft', 'ghost');
    } else if (s.customOrigin) {
      $('#heading').innerHTML = reportSwitch(s);
    } else if (!s.customOrigin && local.shop && ['home', 'sales', 'catalog'].includes(s.page)) {
      $('#heading').insertAdjacentHTML(
        'beforeend',
        `<div class="shopSource" role="group" aria-label="报表来源"><button data-act="sourceChoice" data-v="google" aria-pressed="${!usingShop()}">${I(s.page === 'catalog' ? 'Package' : 'Database', 14)}${s.page === 'home' ? 'GA4 与广告' : s.page === 'catalog' ? 'Merchant Center' : 'GA4'}</button><button data-act="sourceChoice" data-v="shop" aria-pressed="${usingShop()}">${I('ShoppingBag', 14)}Shopify</button></div>`,
      );
    }
    let bar = $('#syncBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'syncBar';
      bar.className = 'syncBar';
      $('#heading').before(bar);
    }
    bar.innerHTML = `<div id="freshness" role="status"></div><span id="syncProgress" hidden>正在后台同步…</span><span class="syncStatus" role="status"></span><span class="shopStatus"></span>`;
    local.status(local.statusText || '正在检查日期…', local.error);
    if (local.shop) local.updateShopStatus();
  }
  if (live) {
    if (!$('#freshness')) $('#heading').insertAdjacentHTML('beforebegin', '<div id="freshness"></div>');
    const update = () => freshness($('#freshness'), db, local, s, usingShop(), selectedPeriod(s).to);
    if (local) local.fresh = update;
    update();
  }
  document.body.dataset.page = s.page;
}
const searchable = (p) => live && ['query', 'term', 'page', 'placement', 'region'].includes(p);
// The inactive prompt is distinct from "all". Selecting all enters that
// report even before a specific group or ad has been chosen.
function adPicker(id, items, selected, active, current) {
  const group = id === 'adGroup';
  const label = group ? '广告组' : '单条广告';
  const parent = group ? 'camp' : 'adGroup';
  return `<span class="select"><select id="${id}" aria-label="${label}" ${current ? 'class="current-level"' : ''}>
    ${active
      ? `<option data-parent="${parent}">返回${group ? '系列' : '广告组'}汇总</option>`
      : `<option disabled selected>选择${label}</option>`}
    <option value="" ${active && !selected ? 'selected' : ''}>${group ? '全部广告组' : '全部广告'}</option>
    ${items.map((key) => `<option value="${esc(key)}" ${key === selected ? 'selected' : ''}>${esc(key)}</option>`).join('')}
    </select>${I('ChevronDown', 14)}</span>`;
}
const groupSelect = (items, selected, id = 'adGroup') =>
  sel(id, [['', '全部广告组'], ...items], selected, '广告组');
const placementLimit = 'PMax 展示位置不支持广告组筛选';
function filterBar() {
  const s = state,
    x = ctx;
  const skuTitle = s.skus.length
    ? s.skus.length === 1
      ? (local && codes(s.skus[0]).sku) || s.skus[0]
      : `已选 ${s.skus.length} 个 SKU`
    : '全部商品';
  const chooser = x.hasProduct
    ? `<label>商品</label>${b('choose', `${esc(skuTitle)} ${I('ChevronDown', 14)}`, 'ShoppingBag', 'pick')}`
    : '';
  const devicePicker = x.hasDevice
    ? `<label>设备</label>${sel('device', [['', '全部设备'], ...devices], s.device, '设备')}`
    : '';
  const campaigns = live ? x.avail : camps.filter((t) => x.avail.includes(t));
  const searchLabel = s.page === 'term' ? '输入搜索词' : `搜索${D[x.key]}`;
  const notices = [
    !local && isBucket(s.page) && esc(sourceNote(db, s).split(' · ')[0]),
    x.prevStart < 0 && '无完整上期',
    s.camp && !x.activeCamp && !x.site && !x.home && !x.seo && '已显示全部适用系列',
  ].filter(Boolean);
  const groups = x.availGroups;
  const groupPicker = x.performance
    ? adPicker('adGroup', groups, x.activeGroup, x.grouped || s.page === 'ad', x.grouped) +
      adPicker('ad', uniq([...x.ads, ...(s.ad ? [s.ad] : [])]), s.ad, s.page === 'ad', s.page === 'ad')
    : x.groupFilter || groups.length ? groupSelect(groups, x.activeGroup) : '';
  return `<section class="filters${x.breakdown ? ' ad-filters' : ''}">${chooser}${devicePicker}${x.site || x.home || x.seo ? '' : `<label>广告系列</label>${sel('camp', [['', '全部系列'], ...campaigns], x.activeCamp, '广告系列')}${groupPicker}`}${
    !local && s.page === 'age'
      ? sel(
          'aud',
          (live ? ['age', 'gender'] : ['age', 'gender', 'interest', 'intent']).map((k) => [k, D[k]]),
          s.aud,
          '受众维度',
        )
      : ''
  }${searchable(s.page) ? `<input id="rowSearch" type="search" aria-label="${searchLabel}" placeholder="${searchLabel}" value="${esc(s.search)}">${local ? '' : b('rowSearch', '查找', 'Search', 'sm') + (s.search ? b('clearSearch', '清除', '', 'ghost') : '')}` : ''}<div class="grow"></div>${local ? '' : `<label class="compare"><input type="checkbox" id="compare" ${s.compare ? 'checked' : ''} ${x.prevStart < 0 ? 'disabled' : ''}>对比上期</label>`}${b('reset', '重置', 'RefreshCcw', 'ghost reset')}</section>
 ${live ? (notices.length ? `<div class="notice">${I('Info', 15)}<span>${notices.join(' · ')}</span></div>` : '') : x.series || x.prevStart < 0 ? `<div class="notice">${I('Info', 15)} ${x.series ? '系列全部商品和设备 · ' + { hour: '美西时间 PT', region: '按用户所在地统计', placement: 'PMax 仅提供展示量', term: '购物广告中用户实际输入的词', keyword: '示例词按主题分组，不代表实际出价词', age: '受众汇总，不代表购买者画像' }[s.page] + (s.camp && !x.activeCamp ? ' · 当前系列不适用，显示全部可用系列' : '') : ''} ${x.prevStart < 0 ? '没有完整上期，已隐藏对比。' : ''}</div>` : ''}${
   Object.keys(s.filters).length
     ? `<div class="chips">已筛选 ${Object.entries(s.filters)
         .map(([k, v]) => b('unfilter', `${D[k]} · ${esc(v)} ${I('X', 13)}`, '', 'sm', k))
         .join('')}${history.length && !history.at(-1).adBack ? b('back', '返回上层', 'ArrowLeft', 'ghost') : ''}</div>`
     : ''
 }`;
}
function dailyTotals() {
  return (ctx.daily ??= new Map(groupBy(ctx.active, ['date']).map((g) => [g.labels[0], g.a])));
}
function spark(array, col) {
  const a = array.filter(Number.isFinite);
  if (a.length < 2) return '';
  const min = Math.min(...a), span = Math.max(...a) - min || 1;
  const points = array.map((v, i) => {
    if (!Number.isFinite(v)) return '';
    const start = !Number.isFinite(array[i - 1]);
    const dot = start && !Number.isFinite(array[i + 1]);
    return `${start ? 'M' : 'L'}${(i * 84) / (array.length - 1)},${28 - (24 * (v - min)) / span}${dot ? 'h0' : ''}`;
  });
  return `<svg viewBox="-2 0 88 34" class="spark" aria-hidden="true"><path d="${points.join('')}" stroke="${col}" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
const palette = ['#15846c', '#537bdf', '#9071cf', '#e49845', '#298da6', '#cc7283', '#8b9889', '#526072', '#b7804a', '#65bba6', '#bac6ce'];
const chartKey = () => `${viewKey}-charts-${state.page}`;
function chartPrefs() {
  return local ? preference(chartKey()) : null;
}
function setGrouping(s, dims) {
  s.autoGroup = false;
  s.dimensions = dims;
  s.pieDim = dims[0];
  s.unit = dims.find((k) => ['date', 'week', 'month', 'quarter', 'year'].includes(k)) || 'date';
}
function loadMetrics(x) {
  const initial = x.seo
    ? ['clicks', 'imps', 'ctr', 'position']
    : x.home
      ? ['sales', 'buys', 'cost', 'roas']
      : x.site
        ? ['sales', 'buys', 'cartRate', 'buyRate']
        : x.only
          ? ['imps']
          : ['cost', 'value', 'roas', 'orders'];
  const saved = chartPrefs();
  const selection = (field, fallback) => {
    const valid = Array.isArray(saved?.[field]) ? uniq(saved[field].filter((k) => x.allMetrics.includes(k))) : [];
    return valid.length ? valid : fallback;
  };
  x.cards = selection('cards', initial);
  x.trends = selection('trends', local ? [...x.cards] : [state.trend]);
  x.periodMode = trendPeriod(saved?.periodMode, x.prev.length);
  x.cols = selection('cols', state.cols);
  state.cols = x.cols;
  if (![...state.cols, ...state.dimensions].includes(state.sort)) state.sort = state.cols[0];
}
function saveMetrics({ cards, trends, cols, dims }) {
  // A temporary drill-down or automatic ad-group filter must not replace the saved grouping.
  const saved = chartPrefs();
  const update = dims && dims.join() !== state.dimensions.join();
  const prefs = { cards, trends, cols, periodMode: saved?.periodMode, dims: update ? dims : saved?.dims,
    aud: state.page === 'age' ? (update ? state.aud : saved?.aud) : undefined };
  try { localStorage.setItem(chartKey(), JSON.stringify(prefs)); }
  catch { toast('无法保存指标，请检查本机存储空间'); return false; }
  return true;
}
function cards() {
  let x = ctx,
    s = state;
  const days = x.home ? dates.slice(s.from, s.to + 1).map((d) => dailyTotals().get(d)) : [];
  const keys = x.cards;
  const icons = {
    cpc: 'MousePointerClick', cpa: 'Target', cpm: 'Coins', cvr: 'TrendingUp',
    views: 'Eye', carts: 'ShoppingCart', checkout: 'Wallet',
    sales: 'Wallet',
    buys: 'ShoppingBag',
    cost: 'Coins',
    roas: 'TrendingUp',
    value: 'Wallet',
    orders: 'ShoppingCart',
    cartRate: 'ShoppingCart',
    buyRate: 'Target',
    imps: 'Eye',
    clicks: 'MousePointerClick',
    ctr: 'Target',
    position: 'TrendingUp',
  };
  const selectable = local && !x.only;
  const guide = selectable ? `<div class="trend-guide">${I('ChartSpline', 15)}点击指标卡对比趋势 · 可多选</div>` : '';
  return guide + `<div class="kpis ${x.only ? 'one' : ''} ${x.home ? 'overview' : 'compact'}">${keys
    .map((k, i) => {
      const n = x.a[k],
        o = x.z[k],
        pct = o && n != null ? ((n - o) / Math.abs(o)) * 100 : null;
      const pressed = x.trends.includes(k) && (selectable || x.home || s.chartsOpen);
      const col = trendColor(k);
      const delta = pct == null ? '<small>本期</small>' : Math.abs(pct) < 0.05
        ? '<span class="flat">持平</span>'
        : `<span class="${(k === 'position' ? pct > 0 : pct < 0) ? 'down' : 'up'}">${I(pct < 0 ? 'ArrowDownRight' : 'ArrowUpRight', 14)}${Math.abs(pct).toFixed(1)}%</span><small>较上期</small>`;
      const checked = selectable ? `<i class="trend-check" aria-hidden="true">${pressed ? I('Check', 13) : ''}</i>` : '';
      const hint = pressed && selectable && (x.home || s.chartsOpen) ? x.trends.length > 1 ? '移除' : '至少保留一项，已选' : '查看';
      const prior = local && x.prev.length ? `<small class="prior-value">上期 ${fmt(k, o)}</small>` : '';
      return `<button class="kpi" data-act="trend" data-v="${k}" aria-pressed="${pressed}" title="${hint}${M[k]}趋势"><div><span style="color:${col}">${I(icons[k], 16)}</span>${M[k]}${checked}</div><strong>${fmt(k, n)}</strong><div class="foot">${delta}${x.home ? spark(days.map((d) => d?.[k]), col) : ''}</div>${prior}</button>`;
    })
    .join('')}</div>`;
}
function chart(id, opts) {
  const el = $('#' + id);
  if (!el) return;
  const c = init(el, null, { renderer: 'svg' });
  c.setOption({
    animation: false,
    textStyle: { fontFamily: 'Segoe UI,Microsoft YaHei,sans-serif' },
    ...opts,
  });
  charts = charts.filter((x) => !x.isDisposed());
  charts.push(c);
  return c;
}
function lineChart() {
  const { active, prev, len, prevStart } = ctx;
  const unit = local ? state.unit || 'date' : 'date';
  const bucket = (rows, from, name) => {
    const range = dates.slice(from, from + len);
    const labels = unit === 'date' ? range : uniq(range.map((d) => local.period(d)[unit]));
    const groups = rows === active && unit === 'date'
      ? dailyTotals()
      : new Map(groupBy(rows, [unit]).map((g) => [g.labels[0], g.a]));
    return { name, labels, groups };
  };
  const periods = [];
  if (ctx.periodMode !== 'previous') periods.push(bucket(active, state.from, '本期'));
  if (ctx.periodMode !== 'current') periods.push(bucket(prev, prevStart, '上期'));
  const keys = ctx.trends;
  const root = $('#line');
  root.classList.toggle('many', keys.length > 1);
  const lines = keys.flatMap((k) => periods.map(({ name, labels, groups }, t) => ({
    name: keys.length === 1 ? name : `${M[k]} · ${name}`,
    labels, values: labels.map((d) => groups.get(d)?.[k] ?? null),
    metric: k, caption: local ? M[k] : '', previous: name === '上期', color: keys.length === 1 && t ? '#55738a' : trendColor(k),
  })));
  const units = keys.map((k) => money.includes(k) ? '$' : rates.includes(k) ? '%' : k === 'roas' ? '×' : k === 'position' ? '排名' : '数量');
  const scales = uniq(units);
  const relative = scales.length > 2;
  const axes = relative ? [{ axis: (v) => Math.round(v * 100) + '%' }] : scales.map((u) => ({
    color: scales.length > 1 ? lines[units.indexOf(u) * periods.length].color : undefined,
    integer: u === '数量' && !keys.includes('orders'),
    axis: (v) => u === '%' ? +(v * 100).toFixed(2) + '%' : u === '×' ? +v.toFixed(2) + '×'
      : (u === '$' ? '$' : '') + v.toLocaleString('en-US', { maximumFractionDigits: 2 }),
  }));
  const labels = keys.map((k, i) => {
    const series = lines.slice(i * periods.length, (i + 1) * periods.length);
    const hasData = series.some((l) => l.values.some(Number.isFinite));
    const side = scales.length === 2 ? (units[i] === scales[0] ? '左' : '右') : '';
    for (const line of series) line.axisIndex = relative ? 0 : scales.indexOf(units[i]);
    const overlap = periodsOverlap(series) ? '<span class="trend-overlap">两期重合</span>' : '';
    return `<button data-act="trend" data-v="${k}" style="color:${series[0].color}" title="悬停查看，点击移除${M[k]}">${M[k]}${side ? ' · ' + side : ''}${hasData ? '' : ' · 无数据'}${overlap}${I('X', 12)}</button>`;
  });
  if (local && keys.length === 1) root.previousElementSibling.querySelector('h2').textContent =
    M[keys[0]] + '趋势' + (periodsOverlap(lines) ? ' · 两期重合' : '');
  root.innerHTML = (keys.length > 1 ? `<div class="trend-labels">${labels.join('')}${relative ? '<small>各指标峰值为 100% · 悬停看原值</small>' : ''}</div>` : '') + '<div id="trendPanel0" class="trend-panel"></div>';
  if (!lines.some((line) => line.values.some(Number.isFinite))) {
    $('#trendPanel0').innerHTML = '<div class="chartEmpty">所选指标暂无数据</div>';
    return;
  }
  const options = trendOptions(lines, {
    axes, panel: $('#trendPanel0'), relative, format: (v, j, line) => fmt(line.metric, v),
  });
  const plot = chart('trendPanel0', options);
  // Keep both periods on their original axes while inspecting one metric.
  function focusMetric(key) {
    if (plot.isDisposed()) return;
    plot.setOption({ series: options.series.map((s, i) => {
      const muted = key && lines[i].metric !== key;
      return { lineStyle: { opacity: muted ? 0.09 : s.lineStyle.opacity }, itemStyle: { opacity: muted ? 0.09 : 1 } };
    }) });
  }
  for (const button of root.querySelectorAll('.trend-labels button')) {
    button.onpointerenter = () => focusMetric(button.dataset.v);
    button.onpointerleave = () => focusMetric(null);
  }
}
function chartArea() {
  const s = state,
    x = ctx;
  const metric = x.only ? 'imps' : s.share;
  const dim =
      local && s.pieDim && x.dimensions.includes(s.pieDim) && !(x.merged && !x.grouped && s.pieDim === 'adGroup')
        ? s.pieDim
        : x.seo
          ? 'date'
          : x.site || !x.series
            ? 'device'
            : s.page === 'ad' ? 'ad' : x.grouped
              ? 'adGroup'
              : 'camp',
    chartRows = x.seo || !local || !['sku', 'spu'].includes(dim)
      ? x.active
      : x.active.map((row) => ({ ...row, [dim]: chartDimensionValue(row, dim) })),
    list = x.seo ? [] : groupBy(chartRows, [dim])
      .filter((g) => Number.isFinite(g.a[metric]) && g.a[metric] !== 0)
      .sort((a, b) => b.a[metric] - a.a[metric]);
  const data = list
    .slice(0, local ? 10 : list.length)
    .map((g) => ({ name: g.labels[0], value: g.a[metric] }));
  if (local && list.length > 10)
    data.push({ name: '其他', value: list.slice(10).reduce((a, g) => a + (g.a[metric] || 0), 0) });
  const sum = x.a[metric];
  const invalid = list.some((g) => g.a[metric] < 0)
    ? '含负值，无法计算占比'
    : !data.length || !(sum > 0) ? '暂无可计算的占比' : '';
  const second = `<section class="pie"><div class="boxhead"><h2>${
    local
      ? sel(
          'pieDim',
          x.dimensions.filter((d) => !x.merged || x.grouped || d !== 'adGroup').map((d) => [d, D[d]]),
          dim,
          '占比维度',
        )
      : dim === 'device'
        ? '设备'
        : '系列'
  }占比</h2>${metricSelect('share', x.home ? ['sales', 'buys', 'cost', 'value', 'clicks', 'imps', 'orders'] : x.site ? ['views', 'buys', 'sales'] : x.only ? ['imps'] : ['cost', 'value', 'clicks', 'imps', 'orders'], metric)}</div><div class="donut">${invalid
    ? `<div class="chartEmpty">${invalid}</div>`
    : `<div class="ring"><div id="pie"></div><div class="center"><small>${M[metric]}</small><b title="${fmt(metric, sum)}">${fmt(metric, sum)}</b></div></div><div class="legend">${data.map((t) => `<div title="${esc(t.name)} · ${fmt(metric, t.value)}"><i style="background:${shareColor(t.name)}"></i><span>${esc(t.name)}</span><b>${((t.value / sum) * 100).toFixed(1)}%</b></div>`).join('')}</div>`}</div></section>`;
  const line = `<section><div class="boxhead"><h2>${local && x.trends.length === 1 ? M[x.trends[0]] + '趋势' : '表现趋势'}</h2>${
    local
      ? sel(
          'unit',
          ['date', 'week', 'month', 'quarter', 'year'].map((d) => [d, D[d]]),
          s.unit || 'date',
          '时间粒度',
        )
      : ''
  }${local ? periodButtons(x.periodMode, x.prev.length) : `<div class="linekey"><i></i>本期 ${x.prev.length ? '<i class="old"></i>上期' : ''}</div>${metricSelect('trend', x.allMetrics, s.trend)}`}</div><div id="line"></div></section>`;
  return {
    html: x.seo ? line : `<div class="charts">${line}${second}</div>`,
    paint() {
      if (local) bindPeriods($('.trend-period'), mode => {
        x.periodMode = mode;
        try { localStorage.setItem(chartKey(), JSON.stringify({ ...chartPrefs(), periodMode: mode })); }
        catch { toast('趋势时段未保存，请检查本机存储空间'); }
        for (const c of charts) if (!c.isDisposed() && c.getDom() === $('#trendPanel0')) c.dispose();
        lineChart();
      });
      lineChart();
      if (x.seo || invalid) return;
      chart('pie', {
        color: data.map((t) => shareColor(t.name)),
        tooltip: {
          trigger: 'item',
          confine: true,
          formatter: (x) => `${x.marker} ${esc(x.name)}　${fmt(metric, x.value)} · ${x.percent}%`,
          extraCssText: 'max-width:100%;white-space:normal;overflow-wrap:anywhere',
        },
        series: [
          {
            type: 'pie',
            radius: ['72%', '94%'],
            startAngle: 90,
            stillShowZeroSum: false,
            label: { show: false },
            data,
            emphasis: { scaleSize: 2 },
          },
        ],
      });
    },
  };
}
function special() {
  const x = ctx,
    s = state;
  if (s.page === 'hour') {
    const cells = new Map(groupBy(x.active, ['weekday', 'hour']).map((g) => [g.labels.join('|'), g.a[s.trend]]));
    const values = [...cells.values()].filter(Number.isFinite);
    const min = Math.min(0, ...values), max = Math.max(0, ...values);
    const key = max === min ? '' : `${fmt(s.trend, min)}<i></i>${fmt(s.trend, max)}`;
    return `<section class="special"><div class="boxhead"><h2>投放热力图</h2><small class="heatKey">美西时间 ${key}${values.length < 168 ? '<em></em>无数据' : ''}</small>${metricSelect('heat', x.allMetrics, s.trend)}</div><div class="scroller"><div class="heat"><small>PT</small>${Array.from({ length: 24 }, (_, i) => `<small>${i}</small>`).join('')}${weekdays
      .map(
        (w) =>
          `<small>${w}</small>` +
          Array.from({ length: 24 }, (_, i) => {
            const h = String(i).padStart(2, '0') + ':00',
              v = cells.get(`${w}|${h}`), valid = Number.isFinite(v);
            const text = `${w} ${h} PT · ${M[s.trend]} ${valid ? fmt(s.trend, v) : '无数据'}`;
            const color = valid ? `background:rgba(13,129,101,${0.12 + (0.88 * (v - min)) / (max - min || 1)})` : '';
            return `<button ${valid ? '' : 'disabled'} title="${text}" aria-label="${text}" style="${color}" data-act="cell" data-v="${w}|${h}"></button>`;
          }).join(''),
      )
      .join('')}</div></div></section>`;
  }
  if (s.page === 'site')
    return `<section class="special"><h2>商品转化漏斗</h2><div class="funnel">${['views', 'carts', 'checkout', 'buys'].map((k, i, a) => `<div><small>${M[k]}</small><b>${fmt(k, x.a[k])}</b><div class="track"><i style="width:${x.a.views && Number.isFinite(x.a[k]) ? Math.min(100, (x.a[k] / x.a.views) * 100) : 0}%"></i></div><small>${i ? '上一步转化 ' + fmt('ctr', x.a[a[i - 1]] && Number.isFinite(x.a[k]) ? x.a[k] / x.a[a[i - 1]] : null) : live ? '全部浏览件数' : '全部浏览会话'}</small></div>`).join(I('ChevronRight'))}</div></section>`;
  return '';
}
let inventoryRows, productHistory, productBase, lookupCode;
function codes(offer) {
  const rows = local?.shop?.inv?.rows, history = local?.tracking?.productHistory, base = local?.tracking?.productBase;
  if (!lookupCode || rows !== inventoryRows || history !== productHistory || base !== productBase) {
    inventoryRows = rows;
    productHistory = history;
    productBase = base;
    lookupCode = productCodes(rows, base, history ? [...history.values()].flat() : []);
  }
  return lookupCode(offer);
}
function productCaption(k, id, items) {
  if (!local) return '';
  if (k === 'spu') {
    const styles = uniq(uniq(items.map(r => r.sku)).map(offer => codes(offer).spu).filter(Boolean));
    return styles.length === 1 ? `SPU ${styles[0]}` : '';
  }
  const { sku, spu } = codes(id);
  return [sku && `SKU ${sku}`, ['product', 'pivot'].includes(state.page) && spu && `SPU ${spu}`]
    .filter(Boolean).join(' · ');
}
function chartDimensionValue(row, dimension) {
  if (!local || !['sku', 'spu'].includes(dimension)) return row[dimension];
  const code = codes(row.sku);
  return code[dimension] || row[dimension] || row.sku;
}
function cell(k, v, items) {
  if (['spu', 'sku'].includes(k)) {
    const p = cat.find((x) => x[k] === v);
    if (live) {
      const variants = k === 'sku' ? uniq(items.map((item) => item.color)) : [];
      const variant = variants.length === 1 ? variants[0] : variants.length ? '多种规格' : '';
      let image = thumbnail(k === 'sku' ? v : items[0]?.sku, esc);
      if (!image && k === 'spu') {
        for (const sku of uniq(items.map((r) => r.sku))) {
          image = thumbnail(sku, esc);
          if (image) break;
        }
      }
      const code = productCaption(k, v, items);
      return `<div class="item">${image}<div><b title="${esc(p.name)}">${esc(p.name)}</b><small class="product-code">${esc(code)}</small><small>${esc(v)}${variant ? ' · ' + esc(variant) : ''}</small></div></div>`;
    }
    const code = productCaption(k, v, items);
    const display = k === 'sku' ? (codes(v).sku || v) : (code.replace(/^SPU\s+/, '') || v);
    const title = p?.name || display;
    const icon = p ? bag(p, k === 'spu') : '';
    const count = k === 'spu' ? '　' + uniq(ctx.active.filter((x) => x.spu === v).map((x) => x.sku)).length + ' 个 SKU' : '';
    return `<div class="item">${icon}<div><b>${esc(title)}${k === 'sku' && p?.color ? ' · ' + esc(p.color) : ''}</b><small class="product-code">${esc(code || (k === 'sku' ? `SKU ${display}` : `SPU ${display}`))}</small><small>${esc(display)}${count}</small></div></div>`;
  }
  if (live && k === 'date' && isBucket(state.page)) return esc(endDate(v, true)) + ' PT';
  if (live && ['term', 'page', 'query', 'placement', 'camp', 'adGroup', 'ad', 'region'].includes(k))
    return `<span class="longtext" title="${esc(v)}">${esc(v)}</span>`;
  return esc(v);
}
function detailColumns() {
  const catalog = new Map(cat.map(p => [p.sku,p]));
  const name = row => catalog.get(row.sku)?.name || '';
  const style = row => codes(row.sku).spu || row.spu;
  const variant = row => row.color || row.gcolor;
  return [
    { key:'sku', label:'SKU', get:r => r.sku, display:v => codes(v).sku || v, image:r => thumbnailSource(r.sku),
      note:r => [name(r), style(r), variant(r)].filter(Boolean).join(' · ') },
    { key:'spu', label:'款号', get:style, note:name, image:r => thumbnailSource(r.sku) },
    { key:'name', label:'商品名称', get:name, image:r => thumbnailSource(r.sku) },
    { key:'variant', label:'规格', get:variant },
  ];
}
function bindDetailSearch() {
  const input = $('#detailSearch');
  if (!input) return;
  bindSearch(input, { title: '筛选商品明细', rows: () => ctx.active, columns: detailColumns,
    picks: () => state.searchPicks,
    apply(keyword, picks) {
      state.searchPicks = picks;
      state.detailSearch = keyword;
      pageNo = 0;
      rememberReport();
      refreshDetails(input);
    },
  });
}
function detailSearchBox() {
  if (!local || !['sales', 'product'].includes(state.page)) return '';
  return `<label class="detail-search">${I('Search', 16)}<input id="detailSearch" type="search" aria-label="搜索商品明细" placeholder="搜索商品、SKU、款号或规格" value="${esc(state.detailSearch || '')}"></label>`;
}
// Limit the detail rows before grouping so a matching variant never includes its siblings.
function detailItems() {
  const term = state.detailSearch?.trim().toLowerCase();
  if (!local || !['sales', 'product'].includes(state.page)) return ctx.active;
  if (state.searchPicks?.length) return ctx.active.filter(selectionFilter(state.searchPicks, detailColumns()));
  if (!term) return ctx.active;
  const words = term.split(/\s+/);
  const matches = new Map();
  for (const p of cat) {
    const code = codes(p.sku);
    const text = [p.name, p.sku, p.spu, code.sku, code.spu].join(' ').toLowerCase();
    matches.set(p.sku, words.filter(word => !text.includes(word)));
  }
  return ctx.active.filter(r => {
    const rest = matches.get(r.sku);
    if (!rest) return false;
    if (!rest.length) return true;
    const colors = [r.color, r.gcolor].join(' ').toLowerCase();
    return rest.every(word => colors.includes(word));
  });
}
function matrix() {
  const s = state;
  if (!s.matrix || !['product', 'pivot'].includes(s.page)) return '';
  const dims = ctx.dimensions.filter((d) => d !== 'date');
  const pick = (id, v, except) =>
    sel(
      id,
      dims.filter((k) => k !== except).map((k) => [k, D[k]]),
      v,
      '对比维度',
    );
  const items = detailItems();
  const columns = uniq(items.map((r) => r[s.mcol])).sort(),
    groups = groupBy(items, [s.mrow]);
  let max = 0;
  const cells = groups.map((g) => {
    const values = new Map();
    for (const item of groupBy(g.items, [s.mcol])) {
      const v = item.a[s.mval];
      if (v > max) max = v;
      values.set(item.labels[0], v);
    }
    return columns.map((v) => values.get(v));
  });
  return `<section class="list matrix"><div class="boxhead"><h2>横向对比</h2>${s.page === 'product' ? productLevels(true) : ''}${detailSearchBox()}<div class="grow"></div><small>行</small>${pick('mrow', s.mrow, s.mcol)}<small>列</small>${pick('mcol', s.mcol, s.mrow)}<small>指标</small>${metricSelect('mval', adKeys, s.mval)}</div><div class="scroller"><table><thead><tr><th>${D[s.mrow]} / ${D[s.mcol]}</th>${columns.map((v) => `<th>${esc(v)}</th>`).join('')}<th>整体</th></tr></thead><tbody>${groups.map((g, i) => `<tr><td>${esc(label(s.mrow, g.labels[0]))}</td>${cells[i].map((v) => `<td style="background:rgba(29,158,119,${v == null ? 0 : 0.02 + (0.23 * v) / (max || 1)})">${fmt(s.mval, v)}</td>`).join('')}<td><b>${fmt(s.mval, g.a[s.mval])}</b></td></tr>`).join('')}</tbody></table></div><div class="pager"><small>${groups.length ? '颜色越深数值越高 · “—” 表示无数据或分母为零' : '没有匹配的记录'}</small></div></section>`;
}
function reportValues(a) {
  return state.cols
      .map(
        (m) =>
          `<td class="${m === 'roas' ? 'roas' : ''}">${m === 'roas' ? '<span>' : ''}${fmt(m, a[m])}${m === 'roas' ? '</span>' : ''}</td>`,
      )
      .join('');
}
function adBackButton() {
  const title = history.at(-1)?.adBack;
  return title ? b('back', title, 'ArrowLeft', 'ghost sm ad-back') : '';
}
function reportCell(row, index, key, value) {
  const html = cell(key, value, row.items);
  if (!ctx.merged || state.dimensions.length !== 1) return html;
  let link;
  if (key === 'camp' && !ctx.grouped) {
    link = ctx.groupCampaigns.has(value)
      ? b('openGroups', '查看广告组', 'Layers', 'ad-link', index)
      : '<small class="no-groups">暂无广告组明细</small>';
  } else if (key === 'adGroup' && !ctx.activeGroup && value && value !== '未提供广告组') {
    link = `${b('openGroup', '查看该组', 'ChartSpline', 'ad-link', index)}${b('openAds', '查看单条广告', 'Monitor', 'ad-link', index)}`;
  } else return html;
  return `<div class="ad-entry">${html}${link}</div>`;
}
function reportRows(start, end) {
  const s = state;
  return rows.slice(start, end).map((r, i) =>
    `<tr tabindex="0" data-act="detail" data-v="${start + i}">${r.labels.map((v, j) => `<td>${reportCell(r, start + i, s.dimensions[j], v)}</td>`).join('')}${reportValues(r.a)}<td>${I('ChevronRight', 16)}</td></tr>`
  ).join('');
}
function bindReportPager() {
  bindDetailSearch();
  const footer = $('#reportPager');
  if (!footer) return;
  pagination(rows.length, pageNo, pageSize).mount(footer, (page, size) => {
    pageNo = page;
    pageSize = size;
    rememberReport();
    refreshTable(false);
  }, reportRows, page => { pageNo = page; });
}
function refreshTable(sort) {
  const list = $(':is(.ad-report, #content) > .list:not(.matrix)');
  if (!list) return draw(true);
  const left = list.querySelector('.scroller').scrollLeft;
  list.outerHTML = table(true, sort);
  bindReportPager();
  $(':is(.ad-report, #content) > .list:not(.matrix) .scroller').scrollLeft = left;
}
function refreshDetails(input) {
  // Keep the input and the charts mounted while the table changes.
  const list = input.closest('.list');
  const fragment = document.createElement('template');
  fragment.innerHTML = list.classList.contains('matrix') ? matrix() : table();
  for (const part of ['.scroller', '.pager'])
    list.querySelector(part).replaceWith(fragment.content.querySelector(part));
  bindReportPager();
}
function searchDetails(input) {
  if (input.value === state.detailSearch && !state.searchPicks?.length) return;
  state.searchPicks = [];
  state.detailSearch = input.value;
  pageNo = 0;
  rememberReport();
  refreshDetails(input);
}
function productLevels(compare) {
  const s = state, visible = !compare || !s.matrix;
  const simple = s.dimensions.length === 1 && ['spu', 'sku'].includes(s.dimensions[0]);
  const levels = [['spu', '按款式'], ['sku', '按 SKU']].map(([k, title]) =>
    `<button data-act="level" data-v="${k}" aria-pressed="${visible && simple && s.dimensions[0] === k}">${title}</button>`);
  if (compare) {
    if (!simple) levels.push(`<button data-act="matrixView" data-v="0" aria-pressed="${visible}">自定义明细</button>`);
    levels.push(`<button data-act="matrixView" data-v="1" aria-pressed="${s.matrix}">${I('TableProperties', 14)}多维对比</button>`);
  }
  return `<div class="levels" role="group" aria-label="${compare ? '商品广告视图' : '商品层级'}">${levels.join('')}</div>`;
}
function table(reuse = false, sort = true) {
  let s = state,
    x = ctx;
  if (!reuse) {
    const items = detailItems();
    rows = groupBy(items, s.dimensions);
    x.detailTotal = items === x.active ? x.a : total(items);
  }
  const k = s.sort;
  if (sort) rows.sort((a, b) => {
    const n = s.dimensions.indexOf(k);
    if (n < 0 && (a.a[k] == null || b.a[k] == null))
      return Number(a.a[k] == null) - Number(b.a[k] == null);
    return (
      (n < 0 ? a.a[k] - b.a[k] : String(a.labels[n]).localeCompare(String(b.labels[n]), 'zh-CN')) *
      (s.asc ? 1 : -1)
    );
  });
  const range = pagination(rows.length, pageNo, pageSize);
  pageNo = range.page;
  const header = [...s.dimensions, ...s.cols],
    isOverview = s.page === 'home';
  const quickLevels = !isAccount(s.page) && ['home', 'sales', 'product', 'site'].includes(s.page);
  const context = x.merged && x.grouped && x.activeCamp
    ? `<span class="ad-context" title="${esc(x.activeCamp)}">${esc(x.activeCamp)}</span>` : '';
  const heading = x.breakdown ? '' : `<div class="boxhead"><h2>${isOverview ? (live ? '经营明细' : '商品表现') : pagesTitle()}</h2>${context}${quickLevels ? productLevels(local && s.page === 'product') : ''}${detailSearchBox()}<div class="grow"></div>${local ? adBackButton() : b('filter', '筛选', 'ListFilter', 'sm') + b('dims', '维度', 'Grid2X2', 'sm') + b('cols', '指标', 'SlidersHorizontal', 'sm')}</div>`;
  const summary = rows.length ? `<tr class="total"><td colspan="${s.dimensions.length}">合计</td>${reportValues(x.detailTotal)}<td></td></tr>` : '';
  return `<section class="list${isOverview ? ' home-detail' : ''}">${heading}
 ${s.page === 'pivot' || s.dimensions.length > 1 ? `<div class="dimrow">分组顺序 ${s.dimensions.map((k) => `<span>${D[k]}</span>`).join(I('ChevronRight', 13))}</div>` : ''}
 <div class="scroller"><table><thead><tr>${header.map((k) => `<th aria-sort="${k !== s.sort ? 'none' : s.asc ? 'ascending' : 'descending'}"><button data-act="sort" data-v="${k}">${D[k] || M[k]} ${k === s.sort ? (s.asc ? '↑' : '↓') : I('ArrowUpDown', 12)}</button></th>`).join('')}<th>详情</th></tr></thead><tbody>${reportRows(range.start, range.end)}${summary}</tbody></table></div><div class="pager" id="reportPager"></div></section>`;
}
function pagesTitle() {
  if (ctx.merged) return ctx.grouped ? '广告组明细' : '系列明细';
  return {
    organic: '自然搜索趋势',
    query: '自然搜索词',
    page: '落地页表现',
    pivot: '多维明细',
    sales: '销售明细',
    keyword: '关键词表现',
    site: '站内行为明细',
    hour: '时段明细',
    term: '搜索表现',
    age: '受众表现',
    product: '商品明细',
    camp: '系列明细',
    adGroup: '广告组明细',
    ad: '广告明细',
    region: '地区明细',
    placement: '位置明细',
  }[state.page];
}
function viewRows() {
  return store.map(({ name, s }, i) => `<div class="saved"><strong>${esc(name)}</strong><small>${usingShop(s) ? 'Shopify · ' : ''}${pages[s.page].title} · ${dateCaption(s)}</small><div class="grow"></div>${b('openView', '打开', 'FolderOpen', '', i)}${b('delete', '删除', 'Trash2', 'ghost', i)}</div>`).join('');
}
function extra() {
  if (live && state.page === 'source') return sourcePanel(db, esc);
  if (state.page === 'saved')
    return `${
      live
        ? ''
        : `<section class="special"><h2>内置示例</h2><p>使用统一日期和商品范围，方便团队对照同一组模拟数据。</p>${[
            ['托特包 · 颜色与设备', 'B001 黑色与棕色的广告回报'],
            ['按星期查看投放时段', '美西时间的系列 ROAS 热力图'],
            ['月牙腋下包 · 转化漏斗', 'B002 三种颜色的站内行为'],
          ]
            .map(
              ([n, desc], i) =>
                `<div class="saved"><strong>${n}</strong><small>${desc}</small><div class="grow"></div>${b('preset', '打开示例', 'FolderOpen', '', i)}</div>`,
            )
            .join('')}</section>`
    }<section class="special"><h2>本机保存的分析视图</h2><p>保存筛选条件、时间范围和指标。只在当前设备及应用中生效。</p>${store.length ? viewRows() : b('nav', '去多维对比创建视图', 'Plus', 'primary', 'pivot')}</section>`;
  return `<section class="special"><h2>模拟数据集 · 美国女包店</h2><p>2026/09/26 – 2026/12/24 · 90 天 · 美西时间 PT · 美元 USD</p>${[
    ['Google Ads', '商品广告和系列明细', db.ads.length.toLocaleString() + ' 条商品广告记录 · 4 个广告系列'],
    [
      'Google Analytics 4',
      '全站商品行为',
      db.site.length.toLocaleString() + ' 条按商品、设备和日期汇总的记录',
    ],
    ['Google Merchant Center', '商品目录', '6 个款式 · 18 个 SKU'],
  ]
    .map(
      ([t, k, v]) =>
        `<div class="saved">${I('Database', 20)}<strong>${t}</strong><span>${k}</span><small>${v}</small><div class="grow"></div><span class="badge">未连接</span></div>`,
    )
    .join(
      '',
    )}<p>演示版在本地生成固定样本。没有登录、联网同步、真实广告账户或出价权限。各设备的模拟样本相同，保存的视图不会自动同步。</p>${b('help', '查看指标口径', 'BookOpen')}</section>`;
}
let renderVersion = 0;
function usingShop(s = state) {
  return (
    local?.shop && (s.page === 'orders' || (['home', 'sales', 'catalog'].includes(s.page) && s.shopSource))
  );
}
function applyReport(next) {
  dates = next.dates;
  Object.assign(db, prepare(next));
  cat.length = 0;
  for (const p of db.catalog) cat.push(p);
  db.catalog = cat;
  overviewRows.length = 0;
  for (const data of [db.site, db.reports.hour]) for (const row of data) overviewRows.push(row);
  devices.splice(
    0,
    devices.length,
    ...new Set([...db.site, ...db.ads, ...db.reports.hour].map((r) => r.device)),
  );
}
if (local) {
  function refreshPage() {
    const fields = $('.fields:has(.catalog-columns)');
    if (!fields) return draw(true);
    fields.dispatchEvent(new Event('catalogrefresh'));
    local.fresh();
  }
  local.refreshGoogle = () => {
    if (!usingShop() && !isTrackingPage(state.page) && !['source', 'saved'].includes(state.page)) refreshPage();
  };
  local.refreshShop = () => {
    if (usingShop()) draw(true);
    else if (state.page === 'source') local.fresh();
    else local.refreshCodes();
  };
  local.refreshCodes = () => {
    const search = $('#detailSearch');
    if (search && (search.value.trim() || state.searchPicks?.length)) return refreshDetails(search);
    for (const el of all('.list tr[data-act="detail"] .product-code')) {
      const row = rows[+el.closest('tr').dataset.v], i = el.closest('td').cellIndex;
      if (row) el.textContent = productCaption(state.dimensions[i], row.labels[i], row.items);
    }
  };
  local.refreshImages = () => {
    if (state.page === 'source' || isTrackingPage(state.page) || state.page === 'saved') local.fresh();
    else refreshPage();
  };
  local.replaceReport = (next, initial) => {
    if (!$('.fields') && (initial || state.to === dates.length - 1)) {
      const count = state.to - state.from + 1;
      state.to = initial ? local.to : next.dates.length - 1;
      state.from = initial ? local.from : Math.max(0, state.to - count + 1);
    }
    applyReport(next);
    if (
      ['source', 'custom'].includes(state.page) ||
      (local.reports[state.page] &&
        $('.insights') &&
        !initial &&
        $('.insights').dataset.range === dates[state.from] + '|' + dates[state.to])
    )
      local.fresh();
    else if (state.page === 'catalog' && !usingShop()) refreshPage();
    else if (!usingShop() && !isTrackingPage(state.page) && state.page !== 'saved' && !$('.fields')) draw(true);
    else local.fresh();
  };
}
const customKey = () => (local.keyName || 'mqx') + '-custom-query';
function openCustomReport(source, id) {
  const report = id === 'gender' ? 'age' : id;
  try {
    localStorage.setItem(customKey(), JSON.stringify({ source, report }));
  } catch {}
  state.customSource = source;
  state.customReportTitle = source === 'Shopify'
    ? ({ home: '销售日报', catalog: '商品库存' }[id] || pages[id].title)
    : reportLabel(id);
  state.customFields = null;
  go(report, source === 'Shopify' ? 'shop' : 'customApi', false, id === 'gender' ? 'gender' : undefined);
}
function customQuery(root) {
  const sources = {
    Shopify: ['sales', 'orders', 'home', 'catalog'],
    'Google Ads': ['camp', 'adGroup', 'ad', 'product', 'hour', 'region', 'placement', 'term', 'age'],
    GA4: ['site', 'sales', 'channels', 'origins', 'arrivals', 'devices'],
    GSC: ['organic', 'query', 'page'],
    GMC: ['catalog', ...Object.keys(local.reports || {}).filter((id) => !local.reports[id].dimensions)],
  };
  if (!local.shop) delete sources.Shopify;
  const savedCustom = preference(customKey()) || {};
  const active = reportView(savedCustom.report)?.ids[0] || savedCustom.report;
  const providers = { Shopify: 'ShoppingBag', 'Google Ads': 'Megaphone', GA4: 'ChartSpline', GSC: 'Search', GMC: 'Package' };
  const reportTitle = (source, id) => source === 'Shopify'
    ? ({ home: '销售日报', catalog: '商品库存' }[id] || pages[id].title)
    : reportView(id)?.title || pages[id].title;
  root.innerHTML = `<section class="query-menu" aria-label="按平台选择报表">
    ${Object.entries(sources).map(([source, ids]) =>
      `<div class="query-row"><h2>${I(providers[source], 18)}${source}</h2>
       <div>${ids.filter((id) => !reportView(id) || reportView(id).ids[0] === id).map((id) =>
          `<button data-source="${source}" data-report="${id}" ${source === savedCustom.source && id === active ? 'aria-current="true"' : ''}>${I(reportIcons[id], 16)}${reportTitle(source, id)}</button>`).join('')}</div></div>`
    ).join('')}
  </section>`;
  root.querySelector('.query-menu').onclick = (event) => {
    const button = event.target.closest('[data-report]');
    if (!button) return;
    openCustomReport(button.dataset.source, button.dataset.report);
  };
  // Legacy views and field selections share a list, but retain their original formats.
  const profiles = readCustomProfiles();
  if (store.length || profiles.length)
    root.insertAdjacentHTML(
      'beforeend',
      `<details class="special saved-queries" ${profiles.length ? 'open' : ''}><summary>${I('Bookmark', 17)}已保存的查询<small>${profiles.length + store.length}</small>${I('ChevronDown', 15)}</summary>${profiles
        .map(
          (p, i) =>
            `<div class="saved"><strong>${esc(p.name)}</strong><small>${esc(p.source)} · ${esc(p.reportTitle || pages[p.report]?.title || p.report)}</small><div class="grow"></div>${b('openCustomProfile', '打开', 'FolderOpen', '', i)}${b('deleteCustomProfile', '删除', 'Trash2', 'ghost', i)}</div>`,
        )
        .join('')}${viewRows()}</details>`,
    );
  root.querySelectorAll('[data-act="openCustomProfile"]').forEach((button) => {
    button.onclick = () => {
      const profile = readCustomProfiles()[Number(button.dataset.v)];
      if (!profile) return;
      state.customSource = profile.source;
      state.customReportTitle = profile.reportTitle || pages[profile.report]?.title || profile.report;
      state.customFields = profile.fields || null;
      go(profile.report, profile.source === 'Shopify' ? 'shop' : 'customApi', false, profile.aud);
    };
  });
  root.querySelectorAll('[data-act="deleteCustomProfile"]').forEach((button) => {
    button.onclick = () => {
      const list = readCustomProfiles();
      const profile = list[Number(button.dataset.v)];
      if (!profile || !confirm(`删除「${profile.name}」？`)) return;
      list.splice(Number(button.dataset.v), 1);
      writeCustomProfiles(list);
      customQuery(root);
    };
  });
}
function hourPicker() {
  modal('对比时段指标', `<div class="hour-options">${distributionMetrics.map(k =>
    `<label><input type="checkbox" value="${k}" ${state.hourMetrics.includes(k) ? 'checked' : ''}>
      <i style="background:${trendColor(k)}"></i>${M[k]}</label>`).join('')}</div>`, 'applyHours');
  const list = mainDialog.querySelector('.hour-options');
  const apply = mainDialog.querySelector('[data-act=applyHours]');
  apply.parentElement.insertAdjacentHTML('afterbegin', '<button type="button" class="ghost" data-bulk></button><small></small><div class="grow"></div>');
  const toggle = apply.parentElement.querySelector('[data-bulk]');
  function update() {
    const n = list.querySelectorAll(':checked').length;
    toggle.textContent = n === distributionMetrics.length ? '全不选' : '全选';
    apply.parentElement.querySelector('small').textContent = n ? `已选 ${n} 项` : '请至少选择一项';
    apply.disabled = !n;
  }
  toggle.onclick = () => {
    const check = !!list.querySelector('input:not(:checked)');
    list.querySelectorAll('input').forEach(el => el.checked = check);
    update();
  };
  list.onchange = update;
  update();
}
function hourChart(keys) {
  const hours = hourlyData(ctx.active);
  const series = keys.map(k => {
    const values = hours.map(h => h.values[k]).filter(Number.isFinite);
    return { k, color: trendColor(k), max: Math.max(...values), min: Math.min(...values) };
  });
  const first = series.find(s => Number.isFinite(s.max));
  if (!first) return '<p class="ad-none">所选指标暂无数据</p>';
  const peak = hours.findIndex(h => h.values[first.k] === first.max);
  const signed = series.some(s => s.min < 0);
  const base = signed ? 50 : 0;
  return `<div class="ad-bars hours" role="group" aria-label="投放时段对比">
    <div class="hour-values"><strong></strong>${series.map(({k, color}) =>
      `<span><i style="background:${color}"></i>${M[k]} <b></b></span>`).join('')}
      <small>${keys.length > 1 ? '各指标独立缩放 · ' : ''}悬停查看原值</small></div>
    <div class="hour-grid" style="--base:${base}%">
    ${hours.map(({label, values}, i) => {
      const amounts = keys.map(k => fmt(k, values[k]));
      const title = keys.map((k, j) => M[k] + ' ' + amounts[j]).join('，');
      return `<div class="ad-bar" role="img" tabindex="${i === peak ? 0 : -1}" data-hour="${label}"
          aria-label="${label}，${title}">
        <div class="hour-cluster">${series.map(({k, color, min, max}, j) => {
          const scale = Math.max(Math.abs(min), Math.abs(max)) || 1;
          const length = Number.isFinite(values[k]) ? values[k] / scale * (100 - base) : 0;
          return `<i data-amount="${amounts[j]}" style="--start:${base + Math.min(0,length)}%;--size:${Math.abs(length)}%;--ink:${color}"></i>`;
        }).join('')}</div><span>${label.slice(0,2)}</span></div>`;
    }).join('')}</div></div>`;
}
function bindHours() {
  const grid = $('.hour-grid');
  if (!grid) return;
  const readout = grid.previousElementSibling;
  const values = readout.querySelectorAll('b');
  let current;
  function show(bar) {
    if (!bar || bar === current) return;
    if (current) current.tabIndex = -1;
    current = bar;
    bar.tabIndex = 0;
    readout.querySelector('strong').textContent = bar.dataset.hour;
    bar.querySelectorAll('i').forEach((el,i) => values[i].textContent = el.dataset.amount);
  }
  grid.onpointerover = e => show(e.target.closest('.ad-bar'));
  grid.addEventListener('focusin', e => show(e.target.closest('.ad-bar')));
  grid.onkeydown = e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    (e.key === 'ArrowLeft' ? current.previousElementSibling : current.nextElementSibling)?.focus();
  };
  show(grid.querySelector('[tabindex="0"]'));
}
function distributionChart(metric, points) {
  const values = points.map(p => p.value).filter(Number.isFinite);
  if (!values.length) return `<p class="ad-none">暂无${M[metric]}数据</p>`;
  const max = Math.max(...values), min = Math.min(0, ...values);
  const span = Math.max(0, max) - min || 1;
  const zero = -min / span * 100;
  return `<div class="ad-bars ranked" role="group" aria-label="${reportLabel(ctx.key)} · ${M[metric]}">
    ${points.map(({ label, value }) => {
      const amount = value == null ? '无记录' : fmt(metric, value);
      const title = `${esc(label)} · ${amount}`;
      const length = (value ?? 0) / span * 100;
      return `<div class="ad-bar" title="${title}" aria-label="${title}">
        <span>${esc(label)}</span>
        <i><b class="${value === max ? 'peak' : ''}" style="--start:${zero + Math.min(0, length)}%;--size:${Math.abs(length)}%"></b></i>
        <strong>${amount}</strong></div>`;
    }).join('')}</div>`;
}
function adReport(area) {
  const view = reportView(state.page);
  const switches = breakdowns[view.ids[0]].map(id =>
    `<button data-act="adDimension" data-v="${id}" aria-pressed="${id === ctx.key}">${I(reportIcons[id], 15)}${reportLabel(id)}</button>`).join('');
  const hasRows = ctx.active.length > 0;
  const metric = ctx.only ? 'imps' : state.adMetric || 'imps';
  const hourly = ctx.key === 'hour';
  const chart = hasRows && !area && !hourly ? adChartData(ctx.active, ctx.key, metric) : null;
  const control = ctx.only ? '<small>展示量</small>' : hourly ?
    `<button id="hourMetrics" class="sm" data-act="hourMetrics" aria-haspopup="dialog">对比指标 · ${state.hourMetrics.length}${I('ChevronDown',14)}</button>` :
    metricSelect('adMetric', distributionMetrics, metric);
  const tools = hasRows ? (chart?.ranked ? '<small>前 5</small>' : '') + (area ? '' : control) +
    b('trendToggle', area ? '返回分布图' : '查看趋势', area ? 'ChartBar' : 'ChartSpline', 'ghost sm') : '';
  const body = hasRows
    ? (area ? `<div class="ad-trends">${cards()}${special()}${area.html}</div>` :
      hourly ? hourChart(state.hourMetrics) : distributionChart(metric, chart.points)) + table()
    : ctx.only ? placementSummary() : '<div class="ad-none">没有匹配的记录</div>';
  return `<section class="ad-report"><div class="boxhead">
    <div class="levels" role="group" aria-label="${view.title}">${switches}</div><div class="grow"></div>${tools}
    </div>${body}</section>`;
}
function placementSummary() {
  const s = state;
  if (s.adGroup) return `<section class="empty"><h2>${placementLimit}</h2></section>`;
  const inRange = (r) => r.date >= dates[s.from] && r.date <= dates[s.to];
  if (s.search || s.searchPicks?.length || s.camp || Object.keys(s.filters).length) {
    return `<section class="empty"><h2>没有匹配的展示位置</h2>${b('clearPlacement', '清除筛选', 'RefreshCcw', 'date-action')}</section>`;
  }
  const last = local.placementDays?.findLast((day) => day <= dates.at(-1) && day >= dates[0]);
  const historyButton = last
    ? b('lastPlacement', `查看最近有记录的日期 · ${last}`, 'CalendarDays', 'sm', last)
    : '';
  const note = `<section class="placement-note">${I('Info', 16)}<p>所选日期没有 PMax 展示位置明细</p>${historyButton}</section>`;
  const networks = groupBy(db.ads.filter(inRange), ['network']).sort((a, b) => b.a.imps - a.a.imps);
  if (!networks.length) return note;
  const names = { SEARCH: 'Google 搜索', SEARCH_PARTNERS: '搜索合作伙伴', CONTENT: '展示广告网络', MIXED: '混合网络', YOUTUBE_WATCH: 'YouTube 视频', YOUTUBE_SEARCH: 'YouTube 搜索' };
  const keys = ['imps', 'clicks', 'cost', 'value', 'roas'];
  return note + `<section class="list"><div class="boxhead"><h2>${I('Globe2', 16)} 同期商品广告网络</h2></div>
    <div class="scroller"><table><thead><tr><th>广告网络</th>${keys.map((k) => `<th>${M[k]}</th>`).join('')}</tr></thead>
    <tbody>${networks.map(({ labels: [network], a }) => `<tr><td>${esc(names[network] || network || '未提供')}</td>${keys.map((k) => `<td>${fmt(k, a[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}
function disposeCharts() {
  for (const c of charts) if (!c.isDisposed()) c.dispose();
  charts = [];
}
function draw(retain = false) {
  const revision = ++renderVersion;
  if (local) local.refreshRaw = local.activeInsight = undefined;
  if (
    local &&
    !usingShop() &&
    !local.reports[state.page] &&
    reportPage(state)
  ) {
    const from =
      (local || state.compare) && state.from >= state.to - state.from + 1
        ? state.from - (state.to - state.from + 1)
        : state.from;
    if (from < db.from || state.to > db.to) {
      $('#content').replaceChildren();
      local
        .report(from, state.to)
        .then((next) => {
          if (revision !== renderVersion) return;
          applyReport(next);
          draw();
        })
        .catch((e) => {
          if (revision === renderVersion) $('#content').textContent = e.message;
        });
      return;
    }
  }
  const retainShop = retain && usingShop() && local.shop.meta && $('#content > .shopPanel');
  if (!retainShop) disposeCharts();
  if (!retain) pageNo = 0;
  if (local && (usingShop() || state.apiFields || state.page === 'catalog' || local.reports[state.page]))
    rememberReport();
  const navScroll = $('#side').scrollTop;
  shell();
  $('#side').scrollTop = navScroll;
  if (isTrackingPage(state.page)) return local.tracking.view($('#content'), esc, $('#trackRange'));
  if (local && state.page === 'custom') return customQuery($('#content'));
  if (local?.reports[state.page] && !state.apiFields && !local.shopOnly)
    return local.insightView(
      $('#content'),
      state.page,
      dates[state.from],
      dates[state.to],
      local,
      esc,
    );
  const extraPage = ['saved', 'source'].includes(state.page);
  if (extraPage) {
    $('#content').innerHTML = local && state.page === 'source' ? '' : extra();
    if (live && state.page === 'source') rawView($('#content'), db, local, esc, sendCSV);
    return;
  }
  if (usingShop()) {
    const root = $('#content');
    if (!local.shop.meta) {
      root.innerHTML = local.shop.busy
        ? '<section class="empty">正在同步 Shopify 数据…</section>'
        : `<section class="empty connectEmpty"><h2>连接 Shopify 后查看${pages[state.page].title}</h2>${b('connectShop', '连接 Shopify', 'ShoppingBag', 'primary')}</section>`;
      return;
    }
    if (!retainShop) root.replaceChildren();
    local.shop.view(root, state, calendar(), {
      esc, chart, draw, period: local.period,
      isCurrent: () => revision === renderVersion,
      disposeCharts,
    });
    return;
  }
  if (local?.shopOnly) {
    $('#content').innerHTML = local.googleBusy
      ? '<section class="empty">正在同步 Google 数据…</section>'
      : local.googleConnected
        ? '<section class="empty">Google 日报尚未同步，请点右上角「立即更新」。</section>'
        : `<section class="empty connectEmpty"><h2>连接 Google 后查看${pages[state.page].title}</h2>${b('connectGoogle', '连接 Google', 'FolderOpen', 'primary')}</section>`;
    return;
  }
  if (local && (state.page === 'catalog' || state.apiFields)) {
    local.fields($('#content'), state, dates);
    return;
  }
  ctx = query();
  if (ctx.merged && !state.filters.camp && state.dimensions.length === 1 && state.dimensions[0] === 'camp' && ctx.activeGroup) {
    state.dimensions = ['adGroup'];
    state.autoGroup = true;
  } else if (state.autoGroup && !ctx.activeGroup) {
    state.dimensions = ['camp'];
    state.autoGroup = false;
    ctx = query();
  }
  loadMetrics(ctx);
  rememberReport();
  const expanded = ctx.home || state.chartsOpen;
  const area = expanded ? chartArea() : null;
  const product = local && ['product', 'pivot'].includes(state.page);
  const reveal = ctx.home || expanded
    ? ''
    : `<div class="reveal">${b('trendToggle', '查看趋势图', 'ChartSpline', 'ghost sm')}</div>`;

  $('#content').innerHTML =
    (local
      ? `<div id="localOptions">${b('cols', '筛选与显示', 'SlidersHorizontal', 'sm')}${state.page === 'home' ? '' : b('apiFields', 'API 字段', 'Database', 'sm')}</div>`
      : '') +
    filterBar() +
    (ctx.breakdown ? adReport(area) : ctx.active.length
      ? cards() + special() + (local ? '' : matrix()) + reveal + (area?.html || '') + (product && state.matrix ? matrix() : table())
      : local && ctx.only ? placementSummary()
      : `<section class="empty">${I('Search', 32)}<h2>没有匹配的记录</h2><p>${live ? state.page === 'ad' ? '可切换广告组或查看广告系列。' : ctx.only ? '所选范围没有 PMax 展示位置记录，此报表仅提供展示量。' : '请调整筛选条件或扩大日期范围。' : '当前样本不包含所选组合，试试其他商品、系列或日期。'}</p>${live && (state.from || state.to < dates.length - 1) ? b('allDates', '查看全部日期', 'CalendarDays', 'date-action') : ''}</section>`);
  bindReportPager();
  if (ctx.key === 'hour') bindHours();
  if (local && $('#rowSearch')) bindSearch($('#rowSearch'), {
    title: '筛选' + D[ctx.key], rows: ctx.searchOptions, columns: () => ctx.rowColumns,
    picks: () => state.searchPicks,
    apply(keyword, picks) {
      clearTimeout(searchTimer);
      state.search = keyword;
      state.searchPicks = picks;
      draw();
    },
  });
  if (!ctx.active.length && ctx.merged && history.at(-1)?.adBack)
    $('#content .empty').insertAdjacentHTML('beforeend', adBackButton());
  if (ctx.active.length) area?.paint();
  else rows = [];
}
function productPicker() {
  draft = new Set(state.skus.length ? state.skus : cat.map((p) => p.sku));
  modal(
    '选择商品',
    `<input id="q" type="search" placeholder="搜索款号、SKU、商品或规格"><div class="picker picker-actions">${b('all', '全选')}${b('none', '清空')}<small id="picked"></small></div><div id="products"></div>`,
    'pickApply',
  );
  updatePick();
}
function updatePick() {
  let q = $('#q').value.trim().toLowerCase();
  mainDialog.querySelector('[data-act=all]').textContent = q ? '全选结果' : '全选';
  $('#products').innerHTML =
    uniq(cat.map((p) => p.spu))
      .map((spu) => {
        const arr = cat.filter((p) => {
          if (p.spu !== spu) return false;
          const code = codes(p.sku);
          return [p.name, p.sku, p.color, code.sku, code.spu].join(' ').toLowerCase().includes(q);
        });
        if (!arr.length) return '';
        const summary = productCaption('spu', spu, arr);
        return `<div class="prow"><label><input type="checkbox" data-all="${esc(spu)}" ${arr.every((p) => draft.has(p.sku)) ? 'checked' : ''}>${live ? '' : bag(arr[0], true)} ${esc(arr[0].name)}<small>${esc(summary ? summary + ' · ' + spu : spu)}</small></label><div>${arr.map((p) => {
          const sku = codes(p.sku).sku;
          return `<label><input type="checkbox" data-sku="${esc(p.sku)}" ${draft.has(p.sku) ? 'checked' : ''}>${esc(p.color)}<small>${esc(sku && sku !== p.sku ? sku + ' · ' + p.sku : p.sku)}</small></label>`;
        }).join('')}</div></div>`;
      })
      .join('') || '<p>没有匹配商品</p>';
  $('#picked').textContent = `已选择 ${draft.size} 个 SKU`;
}
const metricTargets = { cards: '指标卡', trends: '趋势图', cols: '明细表' };
const metricNames = { roas: '广告回报率 ROAS', cpc: '每次点击费用 CPC', cpa: '每次转化费用 CPA', cpm: '千次展示费用 CPM' };
let metricDraft;
function filterList(filters) {
  const excluded = new Set(['device', 'camp', 'adGroup', 'ad']);
  if (local) {
    excluded.add('date');
    if (ctx.hasProduct) excluded.add('sku');
  }
  if (searchable(state.page)) excluded.add(state.page);
  const keys = ctx.dimensions.filter((k) => !excluded.has(k));
  const groupKey = local ? metricDraft.adGroup : '';
  const source = local ? ctx.filterRows(groupKey, metricDraft.dims) : ctx.data;
  let group = '';
  if (ctx.groupFilter && !ctx.only) {
    const candidates = ctx.filterRows('', metricDraft.dims, true);
    const { availGroups } = adOptions([candidates], ctx.activeCamp, groupKey);
    group = `<label class="filter-item"><span class="filter-label">广告组</span>${groupSelect(availGroups, groupKey, 'fl-adGroup')}</label>`;
  }
  const styles = new Map();
  if (local && keys.includes('spu')) {
    for (const p of cat) {
      const spu = codes(p.sku).spu;
      if (!styles.has(p.spu)) styles.set(p.spu, { code: spu, name: p.name });
      else if (styles.get(p.spu).code !== spu) styles.get(p.spu).code = '';
    }
  }
  return `<div class="picklist">${group}${keys.map((k) => {
    const choices = uniq(source.map(r => r[k]).filter(v => v != null && v !== ''));
    const options = choices.map(v => {
      const style = k === 'spu' && styles.get(v);
      return [v, style ? [style.code || v, style.name].filter(Boolean).join(' · ') : label(k, v)];
    });
    if (filters[k] && !choices.includes(filters[k])) options.unshift([filters[k], filters[k] + '（当前无数据）']);
    return `<label class="filter-item"><span class="filter-label">${D[k]}</span>${sel('fl-' + k, [['', '不限'], ...options], filters[k], D[k])}</label>`;
  }).join('')}</div>`;
}
function metricChoices(tab, selected) {
  const dims = tab === 'dims';
  const keys = dims ? ctx.dimensions : ctx.allMetrics;
  return `<div class="choices metric-choices">${keys.map((k) => {
    const name = dims ? D[k] : metricNames[k] || M[k];
    const label = name.replace(/ (ROAS|CPC|CPA|CPM)$/, ' <small>$1</small>');
    const order = selected.indexOf(k);
    return `<label data-order="${order < 0 ? '' : order + 1}"><input type="checkbox" data-target="${tab}" data-field="${k}" ${order >= 0 ? 'checked' : ''}><span>${label}</span></label>`;
  }).join('')}</div>`;
}
function metricDialog(tab, values = { cards: [...ctx.cards], trends: [...ctx.trends], cols: [...ctx.cols], dims: [...state.dimensions], filters: { ...state.filters }, adGroup: ctx.activeGroup }) {
  metricDraft = values;
  const tabs = [...(ctx.only ? [] : [['cards', '指标卡', 'LayoutDashboard'], ['trends', '趋势图', 'ChartSpline'], ['cols', '明细表', 'TableProperties']]), ['dims', '分组', 'Layers'], ['filters', '筛选', 'ListFilter']];
  const controls = `<div class="levels metric-tabs" role="group" aria-label="设置内容">${tabs.map(([key, title, icon]) =>
    `<button data-act="metricTab" data-v="${key}" aria-pressed="${key === tab}">${I(icon, 15)}${title}</button>`).join('')}</div>`;
  const body = tab === 'filters' ? filterList(values.filters) : metricChoices(tab, values[tab]);
  modal('筛选与显示', controls + body, 'metricApply');
  if (tab === 'filters') {
    for (const select of mainDialog.querySelectorAll('.picklist select'))
      select.title = select.selectedOptions[0]?.textContent || '';
  }
}
function showChoiceOrder(selected) {
  for (const input of mainDialog.querySelectorAll('[data-target]')) {
    const index = selected.indexOf(input.dataset.field);
    input.parentElement.dataset.order = index < 0 ? '' : index + 1;
  }
}
function options(kind) {
  const dims = kind === 'dims',
    keys = dims ? ctx.dimensions : ctx.allMetrics,
    active = dims ? state.dimensions : state.cols;
  draft = [...active];
  modal(
    dims ? '分析维度' : '表格指标',
    `<p class="modal-note">${dims ? '按勾选顺序排列' : '合计行会重新计算比率'}</p><div id="order" class="order-summary"></div><div class="choices">${keys.map((k) => `<label><input type="checkbox" data-field="${k}" ${active.includes(k) ? 'checked' : ''}>${dims ? D[k] : M[k]}</label>`).join('')}</div>`,
    dims ? 'dimApply' : 'colApply',
  );
  showOrder();
}
function showOrder() {
  $('#order').textContent = draft.map((k) => M[k] || D[k]).join(' → ') || '至少选择一项';
}
function detail(i) {
  const r = rows[i],
    s = state;
  draft = r;
  let keys = ctx.dimensions.filter(
    (k) =>
      !s.dimensions.includes(k) &&
      !(k in s.filters) &&
      !(s.dimensions.includes('sku') && (k === 'spu' || (k === 'color' && !ctx.site))),
  );
  const title = r.labels.map((v, i) => {
    const k = s.dimensions[i];
    const code = ['sku', 'spu'].includes(k) ? productCaption(k, v, r.items) : '';
    return [label(k, v), code].filter(Boolean).join(' · ');
  }).join(' / ');
  modal(
    '查看明细',
    `<h3>${esc(title)}</h3><p class="modal-meta">${dates[s.from]} 至 ${dates[s.to]} · ${pages[s.page].title}</p><div class="detail">${ctx.allMetrics.map((k) => `<div><small>${M[k]}</small><b>${fmt(k, r.a[k])}</b></div>`).join('')}</div>${keys.length ? `<h3 class="modal-section">继续查看</h3><div class="choices">${keys.map((k) => b('drill', D[k], 'ArrowRightLeft', '', k)).join('')}</div>` : ''}`,
  );
}
function datesModal() {
  const { dates, from, to } = calendar();
  const shop = usingShop() && local.shop.meta;
  const bucket = state.apiFields ? $('.fields')?.dataset.period === 'ads' : isBucket(state.page);
  const periodNote = bucket ? '美西前日 21:00 至当日 20:59:59，按结束日选取' : '按美西自然日统计';
  const options = live
    ? uniq([7, 14, 28, ...(shop ? [60, 90, 180] : []), dates.length].filter((n) => n <= dates.length))
    : [7, 14, 28, 60, 90];
  modal(
    '日期范围',
    `<p class="modal-note date-note">${shop ? 'Shopify 可选日期截至美西昨天' : live ? periodNote : '按美西时间统计'} · 可用 ${dates[0]} 至 ${dates.at(-1)}</p><div class="date-shortcuts">${options.map((n) => b('period', n === dates.length ? (shop ? '开店至今' : '全部') : '近 ' + n + ' 天', '', 'sm', n)).join('')}</div><div class="date-fields"><label>开始<input type="date" id="from" min="${dates[0]}" max="${dates.at(-1)}" value="${dates[from]}"></label><span>至</span><label>结束<input type="date" id="to" min="${dates[0]}" max="${dates.at(-1)}" value="${dates[to]}"></label></div><p class="modal-note date-footnote">${shop ? 'Google 与 Shopify 分别保留日期选择' : '对比上期使用所选区间前的等长日期'}</p>`,
    'dateApply',
  );
  if (local)
    mainDialog.querySelector('.mbody').insertAdjacentHTML(
      'beforeend',
      `<div class="date-extra"><label>最近 <input type="number" id="periodDays" min="1" max="${dates.length}" value="${to === dates.length - 1 ? to - from + 1 : ''}"> 天</label></div><label class="default-period"><input type="checkbox" id="defaultPeriod">设为默认范围</label>`,
    );
  const recent = $('#periodDays');
  if (recent) {
    recent.oninput = () => {
      if (recent.value && recent.validity.valid) act('period', recent.valueAsNumber);
    };
    $('#from').oninput = $('#to').oninput = () => {
      const start = dates.indexOf($('#from').value);
      recent.value = start >= 0 && $('#to').value === dates.at(-1) ? dates.length - start : '';
    };
  }
}
function download() {
  if (!rows.length) return toast('当前没有可导出的记录');
  const s = state;
  const raw = [
    [
      ...(live
        ? ['内部数据·报表', '开始时间 PT', '截止时间 PT（不含）']
        : ['模拟数据·报表', '开始日期 PT', '结束日期 PT']),
      '商品范围',
      '设备筛选',
      '系列筛选',
      '其他筛选',
      ...s.dimensions.map((k) => (k === 'date' && isBucket(s.page) ? '美西结束日（20:59:59）' : D[k])),
      ...s.cols.map((k) => M[k]),
    ],
    ...rows.map((r) => [
      pages[s.page].title,
      ...(live ? span(db, s) : [dates[s.from], dates[s.to]]),
      ctx.seo
        ? '不适用'
        : isAccount(s.page)
          ? '全部'
          : ctx.series
            ? '系列全部商品'
            : s.skus.join(' ') || '全部',
      !ctx.hasDevice ? '全部' : s.device || '全部',
      ctx.home ? '全部系列' : ctx.site || ctx.seo ? '不适用' : ctx.activeCamp || '全部适用系列',
      [...Object.entries(s.filters), ...(ctx.activeGroup ? [['adGroup', ctx.activeGroup]] : []), ...(s.search ? [[s.page, s.search]] : [])]
        .map(([k, v]) => `${D[k]}=${v}`)
        .join(' / '),
      ...r.labels,
      ...s.cols.map((k) => (r.a[k] == null ? '' : rates.includes(k) ? fmt(k, r.a[k]) : +r.a[k].toFixed(4))),
    ]),
  ];
  if (s.page === 'pivot' && s.matrix) {
    raw.push([], ['横向对比 · ' + M[s.mval]]);
    for (const line of all('.matrix tr'))
      raw.push([...line.cells].map((c) => c.textContent.replace(/[$,×]/g, '')));
  }
  const csvValue = (t) =>
    live && typeof t === 'string' && (/^[\s]*[=+@-]/.test(t) || /^\d{13,}$/.test(t)) ? "'" + t : String(t);
  const csv =
    '\ufeff' +
    raw.map((row) => row.map((t) => '"' + csvValue(t).replaceAll('"', '""') + '"').join(',')).join('\r\n');
  const name = `梦柒兮-${live ? '内部-PT' : '模拟'}-${pages[s.page].title}-${dates[s.to]}.csv`;
  sendCSV(name, csv);
}
function sendCSV(name, csv) {
  if (window.webkit?.messageHandlers?.saveCSV) {
    window.webkit.messageHandlers.saveCSV.postMessage({ name, csv });
    return;
  }
  if (window.chrome?.webview?.hostObjects && window.__desktop) {
    window.chrome.webview.postMessage(JSON.stringify({ name, csv }));
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 15000);
}
function save(list) {
  try {
    localStorage.setItem(viewKey, JSON.stringify(list));
    store = list;
    return true;
  } catch {
    toast('当前环境限制本地存储，请改用 Chrome 常规窗口');
    return false;
  }
}
const customProfilesKey = () => (local?.keyName || 'mqx') + '-custom-profiles';
function readCustomProfiles() {
  try {
    const value = JSON.parse(localStorage.getItem(customProfilesKey()) || '[]');
    return Array.isArray(value) ? value.filter((x) => x?.name && x?.report) : [];
  } catch {
    return [];
  }
}
function writeCustomProfiles(list) {
  try {
    localStorage.setItem(customProfilesKey(), JSON.stringify(list));
    return true;
  } catch {
    toast('当前环境限制本地存储，请改用 Chrome 常规窗口');
    return false;
  }
}
const close = () => {
  document.body.append($('#toast'));
  mainDialog.close();
};
function act(a, v) {
  let s = state;
  switch (a) {
    case 'sync':
      return local.sync().then(() => {
        if (local.error || local.shop?.failed || $('#connection').open) return;
        if (local.tracking?.failed) return toast('原表格未更新，请在原表格查看原因');
        const gaps = (local.googleConnected && local.missing?.length) ||
          (local.shop?.connected && local.shop.coverage?.some((c) => c.saved < c.total)) ||
          local.tracking?.hasGaps;
        if (gaps) return toast('仍有缺口，请到「数据来源」查看');
        if (!local.googleConnected && !local.shop?.connected) return;
        if (s.apiFields && s.page !== 'catalog') return toast('常规报表已更新，自选字段请点「查询所选字段」');
        toast(local.googleConnected && local.shop?.connected ? '已更新至可用日期' :
          `${local.googleConnected ? 'Google' : 'Shopify'} 已更新至可用日期`);
      });
    case 'connectShop':
      return local.settings('shop');
    case 'connectGoogle':
      return local.settings('google');
    case 'connection':
      return local.settings();
    case 'keys':
      return local.settings('keys');
    case 'sourceChoice':
      s.shopSource = v === 'shop';
      s.apiFields = false;
      break;
    case 'apiFields':
      if (!s.apiFields && s.page === 'camp') s.fieldLevel = ctx.grouped ? 'adGroup' : 'camp';
      s.apiFields = !s.apiFields;
      break;
    case 'insightFields':
      if (v === 'benchmark' || v === 'suggested') s.page = v;
      s.apiFields = true;
      s.openFields = true;
      s.customReportTitle = pages[s.page]?.title || s.page;
      s.customFields = null;
      break;
    case 'backCustom':
      return go('custom');
    case 'customReport':
      if (v === (s.page === 'age' ? s.aud : s.page)) return;
      return openCustomReport(s.customSource, v);
    case 'close':
      return close();
    case 'adDimension':
      if (ctx.key === v) return;
      return go(v === 'gender' ? 'age' : v, false, true, v === 'gender' ? 'gender' : 'age');
    case 'reportView':
      if (v === 'gender' || v === 'age') return go('age', false, false, v);
      return go(v);
    case 'nav':
      document.body.classList.remove('expanded');
      window.scrollTo(0, 0);
      if (local && v === 'camp' && !adLevels.includes(s.page)) {
        const level = uiSettings('ad-level').saved.page;
        if (adLevels.includes(level)) return go(level);
      }
      return go(v);
    case 'toggle':
      document.body.classList.toggle(window.innerWidth <= 1120 ? 'expanded' : 'slim');
      return resize();
    case 'allDates':
      s.from = 0;
      s.to = dates.length - 1;
      break;
    case 'lastPlacement': {
      const day = dates.indexOf(v);
      if (day < 0) return;
      s.from = s.to = day;
      break;
    }
    case 'clearPlacement':
      s.searchPicks = [];
      s.camp = '';
      s.adGroup = '';
      s.search = '';
      s.filters = {};
      history = [];
      break;
    case 'rowSearch':
      s.search = $('#rowSearch').value.trim();
      break;
    case 'clearSearch':
      s.search = '';
      break;
    case 'choose':
      return productPicker();
    case 'dates':
      return datesModal();
    case 'export':
      return download();
    case 'metricTab':
      return metricDialog(v, metricDraft);
    case 'metricApply': {
      for (const [key, title] of Object.entries({ ...metricTargets, dims: '分组维度' })) {
        if (!metricDraft[key].length) {
          metricDialog(key, metricDraft);
          return toast(`${title}请至少选择一项`);
        }
      }
      const changed = Object.keys(metricTargets).filter((key) => metricDraft[key].join() !== ctx[key].join());
      const regroup = metricDraft.dims.join() !== s.dimensions.join();
      if ((regroup || changed.length) && !saveMetrics(metricDraft)) return;
      if (regroup) setGrouping(s, metricDraft.dims);
      if (regroup || changed.includes('cols')) s.matrix = false;
      if (changed.includes('trends')) s.chartsOpen = true;
      s.filters = metricDraft.filters;
      if (ctx.groupFilter && metricDraft.adGroup !== ctx.activeGroup) {
        s.adGroup = metricDraft.adGroup;
        s.ad = '';
        delete s.filters.adGroup;
        delete s.filters.ad;
        history = [];
      }
      if (mainDialog.contains($('#toast'))) $('#toast').classList.remove('show');
      break;
    }
    case 'dims':
    case 'cols':
      if (local) return metricDialog(ctx.only || a === 'dims' ? 'dims' : 'cards');
      return options(a);
    case 'openGroups':
    case 'openGroup': {
      const campaign = a === 'openGroups';
      const row = rows[+v];
      if (!ctx.merged || !row) return;
      const [value] = row.labels;
      history.push({
        adBack: campaign ? '返回系列' : '返回广告组', row: +v,
        state: JSON.stringify(s),
      });
      if (campaign) s.camp = value;
      s.adGroup = campaign ? '' : value;
      s.ad = '';
      s.autoGroup = false;
      s.dimensions = ['adGroup'];
      s.pieDim = 'adGroup';
      if (!campaign) s.chartsOpen = true;
      draw();
      if (campaign) $('#content .list')?.scrollIntoView({ block: 'start' });
      else window.scrollTo(0, 0);
      return;
    }
    case 'openAds': {
      const row = rows[+v];
      if (!ctx.merged || !row) return;
      const [value] = row.labels;
      history.push({
        adBack: '返回广告组',
        row: +v,
        state: JSON.stringify(s),
      });
      s.adGroup = value;
      s.ad = '';
      s.autoGroup = false;
      s.dimensions = ['ad'];
      s.pieDim = 'ad';
      s.chartsOpen = true;
      draw();
      window.scrollTo(0, 0);
      return;
    }
    case 'detail':
      return detail(+v);
    case 'help':
      if (live)
        return modal(
          '指标与时间口径',
          `<h3>美西时间 PT</h3><p>${esc(sourceNote(db, s))}</p><p>页面按美西时间展示。只有日汇总的广告报表统计至美西 20:59:59，无法精确拆成自然日。详见「数据来源」。</p><h3>销售和广告</h3><p>GA4 商品收入与 Google Ads 转化价值分别统计，不可相加。ROAS = 广告转化价值 ÷ 广告花费。广告转化可能包含多种目标和小数归因，不能当作订单数。CPA = 花费 ÷ 转化次数。加购率和购买率按件数除以浏览件数。</p><h3>自然搜索</h3><p>点击率 = 点击量 ÷ 展示量。平均排名按展示量加权，越低越好。搜索词与页面的统计范围不同，分别参考网站整体报告。</p>`,
        );
      return modal(
        '指标与数据口径',
        `<h3>商品广告</h3><p>站内销售额包含全部渠道。广告转化价值仅统计广告归因成交，两项不能相加。ROAS = 广告转化价值 ÷ 花费。CTR = 点击量 ÷ 展示量。CPC = 花费 ÷ 点击量。CPA = 花费 ÷ 广告购买转化。点击转化率 = 广告购买转化 ÷ 点击量。</p><h3>转化漏斗</h3><p>模拟每次商品浏览至多加购、结账和购买一次。加购率和购买率分别用加购次数和购买件数除以浏览次数。多款合计以商品浏览计，未按用户去重。</p><h3>时间和归因</h3><p>美元 USD · 美西时间 PT。上期为前一个等长周期。无分母时显示 — 。各类时段、地区、位置和受众是独立的系列汇总，不能反推到某个 SKU。所有演示数字均为合成数据。</p>`,
      );
    case 'all':
      all('[data-sku]').forEach((x) => draft.add(x.dataset.sku));
      return updatePick();
    case 'none':
      draft.clear();
      return updatePick();
    case 'pickApply':
      if (!draft.size) return toast('请至少选择一个 SKU');
      s.skus = draft.size === cat.length ? [] : [...draft];
      s.filters = {};
      history = [];
      break;
    case 'period': {
      const { dates } = calendar();
      $('#from').value = dates[dates.length - Number(v)];
      $('#to').value = dates.at(-1);
      if ($('#periodDays')) $('#periodDays').value = v;
      return;
    }
    case 'dateApply': {
      if (local && !$('#periodDays').validity.valid) return toast('请输入范围内的天数');
      const { dates } = calendar();
      const f = dates.indexOf($('#from').value),
        t = dates.indexOf($('#to').value);
      if (f < 0 || t < f) return toast('请选择数据范围内有效的起止日期');
      if (usingShop()) {
        s.shopRange = savedRange(dates, f, t);
        if ($('#defaultPeriod').checked) {
          const period =
            t === dates.length - 1 ? (f === 0 ? { all: true } : { last: t - f + 1 }) : s.shopRange;
          try { localStorage.setItem(local.shop.periodKey, JSON.stringify(period)); }
          catch { return toast('默认日期保存失败，请检查本机存储空间'); }
        }
        break;
      }
      if (local && $('#defaultPeriod').checked) {
        const period = t === dates.length - 1 ? (f === 0 ? { all: true } : { last: t - f + 1 }) : { from: dates[f], to: dates[t] };
        try { localStorage.setItem(viewKey + '-period', JSON.stringify(period)); }
        catch { return toast('默认日期保存失败，请检查本机存储空间'); }
        local.from = f;
        local.to = t;
      }
      s.from = f;
      s.to = t;
      if (local) s.period = savedRange(dates, f, t);
      break;
    }
    case 'reset': {
      if (local) {
        try { localStorage.removeItem(chartKey()); } catch {}
        reportOptions(s).clear();
        breakdownOptions(s)?.clear();
      }
      const p = s.page;
      state = defaults();
      if (local) Object.assign(state, { shopSource: s.shopSource, shopRange: s.shopRange, from: s.from, to: s.to });
      if (ctx?.breakdown) return go(p, false, false, s.aud);
      return go(p);
    }
    case 'save':
      return modal(
        '保存当前视图',
        `<input id="viewname" maxlength="38" placeholder="输入方案名称" value="${pages[s.page].title} · ${dateCaption(s, true)}">`,
        'store',
        '保存',
      );
    case 'store': {
      const name = $('#viewname').value.trim();
      if (!name) return toast('请输入视图名称');
      const saved = JSON.parse(JSON.stringify(s));
      if (!save([{ name, s: saved }, ...store])) return;
      close();
      return toast('已保存，可在「我的视图」中打开');
    }
    case 'preset':
      state = defaults();
      window.scrollTo(0, 0);
      if (v === '0') {
        state.skus = ['B001-BK', 'B001-BR'];
        state.mrow = 'color';
        go('pivot');
        state.dimensions = ['color', 'device'];
        return draw();
      }
      if (v === '1') {
        go('hour');
        state.trend = 'roas';
        return draw();
      }
      state.skus = cat.filter((p) => p.spu === 'B002').map((p) => p.sku);
      go('site');
      state.dimensions = ['sku'];
      return draw();
    case 'openView':
      state = { ...defaults(), ...JSON.parse(JSON.stringify(store[+v].s)) };
      if (!state.apiFields && local?.reports[state.page]?.customOnly)
        state.page = reportView(state.page).ids[0];
      if (
        !live &&
        state.page === 'home' &&
        (state.camp ||
          [...state.dimensions, ...Object.keys(state.filters)].some((k) =>
            ['camp', 'adGroup', 'network', 'group'].includes(k),
          ))
      )
        state.page = 'product';
      if (!live && state.page === 'home' && !siteKeys.includes(state.share)) state.share = 'sales';
      history = [];
      break;
    case 'delete':
      return modal(
        '删除本机视图',
        `<p class="modal-confirm">确定删除「${esc(store[+v].name)}」？</p>${b('confirmDelete', '确认删除', 'Trash2', '', v)}`,
      );
    case 'confirmDelete':
      if (!save(store.filter((_, i) => i !== +v))) return;
      break;
    case 'matrixView':
      s.matrix = v === '1';
      break;
    case 'hourMetrics':
      return hourPicker();
    case 'applyHours': {
      const keys = all('.hour-options input:checked').map(el => el.value);
      if (!keys.length) return;
      s.hourMetrics = keys;
      close();
      return draw(true);
    }
    case 'trendToggle':
      s.chartsOpen = !s.chartsOpen;
      break;
    case 'trend':
      if (local) {
        const open = s.chartsOpen || ctx.home;
        if (open && ctx.trends.length === 1 && ctx.trends[0] === v) return toast('至少保留一个趋势指标');
        const trends = !open
          ? uniq([...ctx.trends, v])
          : ctx.trends.includes(v) ? ctx.trends.filter((k) => k !== v) : [...ctx.trends, v];
        if (!saveMetrics({ ...ctx, trends })) return;
      }
      s.chartsOpen = true;
      s.trend = v;
      break;
    case 'level':
      if (local) {
        if (!saveMetrics({ ...ctx, dims: [v] })) return;
        s.matrix = false;
        setGrouping(s, [v]);
      } else {
        s.autoGroup = false;
        s.dimensions = [v];
      }
      if (s.sort in D) {
        s.sort = s.cols[0];
        s.asc = false;
      }
      break;
    case 'filter':
      return modal('筛选明细', filterList(s.filters), 'filterApply');
    case 'filterApply':
      all('select[id^="fl-"]').forEach((el) => {
        let k = el.id.slice(3);
        if (el.value) s.filters[k] = el.value;
        else delete s.filters[k];
      });
      break;
    case 'unfilter':
      delete s.filters[v];
      history = [];
      break;
    case 'cell':
      history.push({ state: JSON.stringify(s) });
      [s.filters.weekday, s.filters.hour] = v.split('|');
      s.dimensions = ['camp'];
      break;
    case 'drill':
      history.push({ state: JSON.stringify(s) });
      s.dimensions.forEach((k, i) => (s.filters[k] = draft.labels[i]));
      s.autoGroup = false;
      s.dimensions = [v];
      s.sort = s.cols[0];
      s.asc = false;
      break;
    case 'back': {
      const previous = history.pop();
      if (!previous) return;
      state = JSON.parse(previous.state);
      if (previous.adBack) {
        state.from = s.from;
        state.to = s.to;
        pageNo = Math.floor(previous.row / pageSize);
        draw(true);
        $('#content .list')?.scrollIntoView({ block: 'start' });
        const link = $('#content .ad-link[data-v="' + previous.row + '"]');
        link?.focus({ preventScroll: true });
        link?.scrollIntoView({ block: 'nearest' });
        return;
      }
      break;
    }
    case 'dimApply':
    case 'colApply':
      if (!draft.length) return toast('至少选择一项');
      if (a === 'dimApply') {
        s.autoGroup = false;
        s.dimensions = draft;
        if (local) {
          s.pieDim = draft[0];
          s.unit = draft.find((k) => ['date', 'week', 'month', 'quarter', 'year'].includes(k)) || 'date';
          s.chartsOpen = true;
        }
      } else {
        s.cols = draft;
        if (local) {
          s.trend = draft[0];
          s.chartsOpen = true;
        }
      }
      if (![...s.cols, ...s.dimensions].includes(s.sort)) s.sort = s.cols[0];
      break;
    case 'sort':
      s.asc = s.sort === v ? !s.asc : v in D;
      s.sort = v;
      pageNo = 0;
      rememberReport();
      return refreshTable(true);
    default:
      return;
  }
  close();
  draw();
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) act(el.dataset.act, el.dataset.v);
});
let searchTimer;
function searchRows(input) {
  clearTimeout(searchTimer);
  if (!input.isConnected || (input.value.trim() === state.search && !state.searchPicks?.length) || mainDialog.open) return;
  const focused = document.activeElement === input, cursor = input.selectionStart;
  state.searchPicks = [];
  state.search = input.value.trim();
  draw();
  const next = $('#rowSearch');
  if (focused && next) {
    next.focus({ preventScroll: true });
    next.setSelectionRange(cursor, cursor);
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'rowSearch' && !e.isComposing)
    local ? searchRows(e.target) : act('rowSearch');
  if (e.key === 'Enter' && e.target.matches('tr[data-act]')) e.target.click();
});
document.addEventListener('compositionend', (e) => {
  if (e.target.id === 'detailSearch') return searchDetails(e.target);
  if (local && e.target.id === 'rowSearch') {
    clearTimeout(searchTimer);
    if (!e.isComposing && !history.length) {
      const options = reportOptions(state);
      options.save({ ...options.saved, search: e.target.value.trim() });
    }
    searchTimer = setTimeout(() => searchRows(e.target), 180);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'detailSearch' && !e.isComposing) return searchDetails(e.target);
  if (e.target.id === 'q') updatePick();
  if (local && e.target.id === 'rowSearch') {
    clearTimeout(searchTimer);
    if (!e.isComposing) searchTimer = setTimeout(() => searchRows(e.target), e.target.value ? 180 : 0);
  }
});
document.addEventListener('change', (e) => {
  const el = e.target,
    { id, value, checked, dataset } = el;
  if (id.startsWith('fl-') && local) {
    const key = id.slice(3);
    if (key === 'adGroup') {
      metricDraft.adGroup = value;
      metricDialog('filters', metricDraft);
      $('#fl-adGroup').focus({ preventScroll: true });
      return;
    }
    el.title = el.selectedOptions[0]?.textContent || '';
    if (value) metricDraft.filters[key] = value;
    else delete metricDraft.filters[key];
    return;
  }
  if (dataset.field) {
    const key = dataset.target;
    const list = key ? metricDraft[key] : draft;
    const index = list.indexOf(dataset.field);
    if (checked && index < 0) list.push(dataset.field);
    if (!checked && index >= 0) list.splice(index, 1);
    if (key) return showChoiceOrder(list);
    return showOrder();
  }
  if (dataset.sku || dataset.all) {
    for (const cb of all('[data-sku]')) {
      const sku = cb.dataset.sku;
      if (sku === dataset.sku || (dataset.all && cat.some((p) => p.sku === sku && p.spu === dataset.all)))
        draft[checked ? 'add' : 'delete'](sku);
    }
    return updatePick();
  }
  if (local && adLevels.includes(state.page) && (id === 'adGroup' || id === 'ad')) {
    const parent = el.selectedOptions[0]?.dataset.parent;
    if (parent) {
      state.ad = '';
      if (parent === 'camp') state.adGroup = '';
      return go(parent, false, true);
    }
    if (id === 'ad' && state.page !== 'ad') {
      state.ad = value;
      return go('ad', false, true);
    }
    if (id === 'adGroup' && state.page === 'camp' && !ctx.grouped) {
      state.adGroup = value;
      return go('adGroup', false, true);
    }
  }
  if (id === 'aud') {
    state.aud = value;
    state.dimensions = [value];
    state.filters = {};
    history = [];
  } else if (id === 'compare') state.compare = checked;
  else if (
    ['adMetric', 'mrow', 'mcol', 'mval', 'unit', 'pieDim', 'device', 'camp', 'adGroup', 'ad', 'trend', 'share', 'heat'].includes(id)
  ) {
    state[id === 'heat' ? 'trend' : id] = value;
    if (id === 'device' || id === 'camp' || id === 'adGroup' || id === 'ad') {
      delete state.filters[id];
      history = [];
      if (id === 'camp' || id === 'adGroup') {
        state.ad = '';
        delete state.filters.ad;
      }
      if (id === 'camp') {
        state.adGroup = '';
        delete state.filters.adGroup;
      }
    }
  } else return;
  draw();
});
let resizeFrame;
function resize() {
  if (resizeFrame) return;
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = undefined;
    charts.forEach((c) => {
      if (!c.isDisposed()) c.resize();
    });
  });
}
window.addEventListener('resize', resize);
if (!local) state.restoreDims = chartPrefs()?.dims;
draw();
