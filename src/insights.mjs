import { bindSearch, selections, selectionFilter } from './search-filter.mjs';
import { pagination } from './pagination.mjs';
import { uiSettings, pageLength } from './preferences.mjs';
import { thumbnail, thumbnailSource } from './product-images.mjs';
import { analytics, deviceLabel, merchantAccount, digest, shift, cutoff } from './google.mjs';
import { icon as I } from './art.mjs';

// US Google product taxonomy 3032 = Handbags. Only these fixed read-only views are allowed.
const category = "report_country_code = 'US' AND report_category_id = 3032";
const weekly = (brand) => ({
  title: brand ? '热销品牌' : '热销商品',
  view: brand ? 'best_sellers_brand_view' : 'best_sellers_product_cluster_view',
  scope: '美国 · 手提包 · 周榜前 100',
  snapshot: true,
  select: 'report_date, report_granularity, report_country_code, report_category_id',
  where: `report_granularity = 'WEEKLY' AND ${category} ORDER BY rank LIMIT 100`,
  fields: {
    rank: '排名',
    ...(!brand && { title: '商品' }),
    brand: '品牌',
    previousRank: '上周排名',
    relativeDemand: '相对需求',
    relativeDemandChange: '需求变化',
  },
});
const traffic = (title, dimensions, customOnly = false) => ({
  title,
  dimensions: Object.keys(dimensions),
  customOnly,
  scope: 'GA4',
  fields: {
    ...dimensions,
    activeUsers: '活跃用户',
    newUsers: '新用户',
    sessions: '会话',
    engagedSessions: '互动会话',
    engagementRate: '互动率',
    bounceRate: '跳出率',
    screenPageViews: '浏览量',
    ecommercePurchases: '购买次数',
    purchaseRevenue: '购买收入（美元）',
  },
});
export const reports = {
  channels: traffic('流量来源', { sessionDefaultChannelGroup: '流量渠道', sessionSourceMedium: '来源与媒介' }),
  arrivals: traffic('访问分析', { landingPage: '着陆页', deviceCategory: '设备' }),
  // Keep the original IDs for existing custom queries, outside the regular sync queue.
  origins: traffic('来源与媒介', { sessionSourceMedium: '来源与媒介' }, true),
  devices: traffic('设备', { deviceCategory: '设备' }, true),
  best: weekly(false),
  brands: weekly(true),
  rivals: {
    title: '竞争商家',
    view: 'competitive_visibility_competitor_view',
    scope: '美国 · 手提包',
    select: 'report_country_code, report_category_id',
    where: `date BETWEEN '{from}' AND '{to}' AND ${category}`,
    fields: {
      rank: '排名',
      domain: '商家域名',
      isYourDomain: '本店',
      trafficSource: '流量',
      pageOverlapRate: '页面重叠率',
      higherPositionRate: '对方排名更高',
      relativeVisibility: '相对可见度',
    },
  },
  benchmark: {
    title: '市场基准价',
    view: 'price_competitiveness_product_view',
    scope: '美国 · 当前基准',
    snapshot: true,
    select: 'id, report_country_code',
    where: "report_country_code = 'US'",
    fields: { offerId: '商品 ID', title: '商品', price: '当前价', benchmarkPrice: '市场基准价' },
  },
  suggested: {
    title: '建议售价',
    view: 'price_insights_product_view',
    scope: 'GMC · 定价建议',
    snapshot: true,
    select: 'id',
    fields: {
      offerId: '商品 ID',
      title: '商品',
      price: '当前价',
      suggestedPrice: '建议价',
      effectiveness: '预期效果',
    },
  },
  exposure: {
    title: '免费与付费展示',
    view: 'product_performance_view',
    scope: '美国 · GMC',
    where: "date BETWEEN '{from}' AND '{to}' AND customer_country_code='US'",
    fields: {
      offerId: '商品 ID',
      title: '商品',
      marketingMethod: '展示方式',
      impressions: '曝光',
      clicks: '点击',
      clickThroughRate: '点击率',
    },
  },
  diagnosis: {
    title: '商品诊断',
    view: 'product_view',
    scope: 'GMC · 商品状态',
    select: 'id',
    snapshot: true,
    fields: { offerId: '商品 ID', title: '商品', clickPotential: '点击潜力', itemIssues: '商品问题' },
  },
};
const words = {
  VERY_LOW: '很低',
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
  VERY_HIGH: '很高',
  SINKER: '下降',
  FLAT: '持平',
  RISER: '上升',
  ADS: '广告',
  ORGANIC: '自然',
  ALL: '全部',
  FREE: '免费',
  FREE_LISTINGS: '免费展示',
  SHOPPING_ADS: '购物广告',
};
const percent = new Set([
  'engagementRate',
  'bounceRate',
  'clickThroughRate',
  'higherPositionRate',
  'pageOverlapRate',
  'relativeVisibility',
]);
const numeric = new Set(['rank', 'previousRank', 'impressions', 'clicks']);
function value(key, v) {
  if (key === 'itemIssues')
    return (
      v
        ?.map((x) => x.code || x.description)
        .filter(Boolean)
        .join('、') || '—'
    );
  if (v == null) return null;
  if (key === 'isYourDomain') return v ? '是' : '否';
  if (key.toLowerCase().endsWith('price'))
    return v.amountMicros == null ? null : `${v.currencyCode} ${(Number(v.amountMicros) / 1e6).toFixed(2)}`;
  if (numeric.has(key)) return Number(v);
  if (
    [
      'trafficSource',
      'marketingMethod',
      'relativeDemand',
      'relativeDemandChange',
      'clickPotential',
      'effectiveness',
    ].includes(key)
  )
    return words[v] || v;
  return v;
}
export async function marketRows(spec, from, to, { get, base, account }) {
  const fields = Object.keys(spec.fields);
  const cols = fields.map((k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()));
  if (spec.select) cols.unshift(spec.select);
  const where = spec.where?.replace('{from}', from).replace('{to}', to);
  const query = `SELECT ${cols.join(', ')} FROM ${spec.view}${where ? ' WHERE ' + where : ''}`;
  const name = spec.view.replace(/_(.)/g, (_, c) => c.toUpperCase());
  let pageToken, week;
  const rows = [], ids = [],
    seen = new Set();
  do {
    if (seen.has(pageToken)) throw Error('GMC 分页重复');
    seen.add(pageToken);
    const page = await get(base + 'reports/v1/' + account + '/reports:search', {
      query,
      pageSize: 1000,
      pageToken,
    });
    for (const entry of page.results || []) {
      const r = entry[name];
      if (!r) throw Error('GMC 返回格式异常');
      if (r.reportDate) {
        const { year, month, day } = r.reportDate;
        week = [year, month, day].map((x) => String(x).padStart(2, '0')).join('-');
      }
      rows.push(fields.map((k) => value(k, r[k])));
      if (spec.fields.benchmarkPrice || spec.fields.suggestedPrice)
        ids.push(r.id || null);
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return { rows, week, ...(ids.length ? { ids } : {}) };
}
const pricing = ['benchmark', 'suggested'];
// An offer ID can be reused in different feeds. Join only unique full IDs from
// the same snapshot date. Older cache entries have no IDs and remain separate.
export function priceRows(benchmark, suggested) {
  const rows = (benchmark?.rows || []).map((row) => [...row, null, null]);
  const unique = (ids = []) => {
    const index = new Map();
    ids.forEach((id, i) => { if (id) index.set(id, index.has(id) ? null : i); });
    return index;
  };
  const left = unique(benchmark?.ids), right = unique(suggested?.ids);
  for (const [i, [offer, title, price, suggestion, effect]] of (suggested?.rows || []).entries()) {
    const id = suggested.ids?.[i], match = rows[left.get(id)];
    if (match && right.get(id) === i && benchmark.day && benchmark.day === suggested.day &&
        match[0] === offer && (!match[2] || !price || match[2] === price)) {
      match[1] ||= title;
      match[2] ||= price;
      match[4] = suggestion;
      match[5] = effect;
    } else rows.push([offer, title, price, null, suggestion, effect]);
  }
  return rows;
}
export async function readInsight(page, from, to, credential, account, login, storage, refresh, options = {}) {
  const spec = reports[page];
  if (!spec || !/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to) || from > to)
    throw Error('日期无效');
  const day = shift(cutoff(), 4);
  const chosen = Array.isArray(options.fields)
    ? options.fields.filter((k) => Object.hasOwn(spec.fields, k))
    : Object.keys(spec.fields);
  if (!chosen.length) throw Error('至少选择一个 API 字段');
  const selectedSpec = { ...spec, fields: Object.fromEntries(chosen.map((k) => [k, spec.fields[k]])) };
  const key =
    (options.fields ? 'insight:custom:2:' : 'insight:2:') +
    page +
    ':' +
    (spec.snapshot ? 'snapshot' : from + ':' + to) +
    ':' +
    chosen.join(',');
  const [saved] = await storage([key]);
  if (saved) options.onCached?.(saved);
  const pending = options.pending;
  if (pending?.has(key)) return pending.get(key);
  if (options.cacheOnly) return saved || { rows: [], uncached: true };
  if (!refresh && saved && (!spec.snapshot || saved.day === day)) return saved;
  async function request() {
    let result;
    if (spec.dimensions) {
      const api = await login();
      const dimensions = chosen.filter((k) => spec.dimensions.includes(k));
      const metrics = chosen.filter((k) => !spec.dimensions.includes(k));
      result = await analytics(api, from, to, dimensions, metrics);
      const revenue = metrics.indexOf('purchaseRevenue');
      if (revenue >= 0) {
        const index = dimensions.length + revenue;
        result.rows.sort((a, b) => b[index] - a[index]);
      }
    } else {
      if (!account || !credential) throw Error('请先连接 GMC 并同步商品目录');
      const service = await (options.merchant || merchantAccount)(credential);
      if ((await digest(service.account)) !== account) throw Error('GMC 账号已变更');
      result = await marketRows(selectedSpec, from, to, service);
    }
    const report = { ...result, day };
    await storage([], [[key, report]]);
    return report;
  }
  const task = request().catch((error) => {
    if (saved) return { ...saved, problem: error.message };
    throw error;
  });
  pending?.set(key, task);
  try {
    return await task;
  } finally {
    pending?.delete(key);
  }
}

// Each provider has one queue and one lazy sign-in per refresh. Custom selections
// are deliberately absent from this list.
export async function syncInsights(local, login, refreshAll, refreshCurrent) {
  const from = local.dates[local.from], to = local.dates[local.to];
  const failed = [];
  const manualPage = refreshCurrent && local.activeInsight;
  let ga, merchant;
  const shared = {
    login: () => (ga ??= login()),
    merchant: (credential) => (merchant ??= merchantAccount(credential)),
  };
  async function run(analytics) {
    const pages = Object.keys(reports).filter((key) =>
      !reports[key].customOnly && Boolean(reports[key].dimensions) === analytics);
    const current = local.activeInsight?.page;
    if (pages.includes(current)) pages.unshift(...pages.splice(pages.indexOf(current), 1));
    for (const page of pages) {
      const active = local.activeInsight;
      const refresh = refreshAll || !!local.failedInsights?.includes(page);
      try {
        const result = active?.pages.includes(page)
          ? await active.load(page, refresh || active === manualPage, shared)
          : await local.insight(page, from, to, refresh, shared);
        if (result?.problem) failed.push(page);
      } catch {
        failed.push(page);
      }
    }
  }
  await Promise.all([run(true), local.gmc?.account && run(false)]);
  local.failedInsights = failed;
  return failed;
}
export function insightView(root, page, from, to, local, esc) {
  const spec = reports[page], prices = pricing.includes(page), pages = prices ? pricing : [page];
  const fields = prices ? { ...reports.benchmark.fields, ...reports.suggested.fields } : spec.fields;
  const keys = Object.keys(fields), headers = Object.values(fields);
  const hint = {
    channels: '搜索渠道、来源或媒介', arrivals: '搜索着陆页或设备',
    best: '搜索商品或品牌', brands: '搜索品牌', rivals: '搜索商家域名',
  }[page] || '搜索商品名称或 ID';
  root.innerHTML = `<section class="special list insights"><div class="rawTools"><strong>${prices ? '商品价格对比' : spec.scope}</strong><div class="grow"></div><input id="insightSearch" type="search" placeholder="${hint}" aria-label="${hint}"><button data-act="insightFields">${I('Database', 15)}API 字段</button></div><small role="status"></small><div class="scroller"></div><div class="pager"></div></section>`;
  const panel = root.firstElementChild,
    search = panel.querySelector('input'),
    note = panel.querySelector('small'),
    grid = panel.querySelector('.scroller'),
    pager = panel.lastElementChild;
  panel.dataset.report = page;
  panel.dataset.range = from + '|' + to;
  local.fresh();
  const deviceColumn = keys.indexOf('deviceCategory');
  const view = uiSettings('insight-' + page);
  if (typeof view.saved.search === 'string') search.value = view.saved.search;
  const searchColumns = keys.map((key, i) => ({
    key, label: headers[i], get: r => r[i], display: value => i === deviceColumn ? deviceLabel(value, value) : value,
    note: key === 'offerId' ? r => r[keys.indexOf('title')] : undefined,
    image: key === 'offerId' ? r => thumbnailSource(r[i]) : undefined,
  }));
  if (keys.includes('rank')) searchColumns.push(searchColumns.shift());
  let picks = selections(view.saved.picks);
  let rows = [],
    index = 0,
    pageSize = pageLength(view.saved.pageSize, 25),
    sort = keys.indexOf(view.saved.sort),
    direction = view.saved.direction === -1 ? -1 : 1;
  function remember() {
    view.save({ search: search.value, picks, sort: keys[sort], direction, pageSize });
  }
  function format(v, i) {
    if (v == null) return '—';
    if (i === deviceColumn) return deviceLabel(v, v);
    if (percent.has(keys[i])) return (100 * v).toFixed(2) + '%';
    return typeof v === 'number' ? v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : v;
  }
  function paint(preserve = false) {
    grid.hidden = pager.hidden = search.hidden = !rows.length;
    if (!rows.length) {
      grid.onscroll = grid.onwheel = null;
      grid.replaceChildren();
      pager.replaceChildren();
      return;
    }
    const q = search.value.trim().toLowerCase();
    const active = picks.length ? rows.filter(selectionFilter(picks, searchColumns)) : rows.filter((r) => !q || r.join(' ').toLowerCase().includes(q) ||
      r.some((v, i) => String(format(v, i)).toLowerCase().includes(q)));
    const range = pagination(active.length, index, pageSize, preserve && grid);
    index = range.page;
    if (sort >= 0)
      active.sort((a, b) => {
        const x = a[sort], y = b[sort];
        if (typeof x === 'number' && typeof y === 'number') return (x - y) * direction;
        return String(format(x, sort)).localeCompare(String(format(y, sort)), 'zh-CN', { numeric: true }) * direction;
      });
    const renderRows = (start, end) => active.slice(start, end)
      .map((row) => `<tr>${row.map((v, i) => `<td>${keys[i] === 'title' ? thumbnail(row[keys.indexOf('offerId')], esc) : ''}${esc(format(v, i))}</td>`).join('')}</tr>`)
      .join('');
    grid.innerHTML = `<table><thead><tr>${headers.map((h, i) => `<th aria-sort="${sort !== i ? 'none' : direction === 1 ? 'ascending' : 'descending'}"><button data-column="${i}">${h}${sort === i ? (direction === 1 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead><tbody>${renderRows(range.start, range.end)}</tbody></table>`;
    range.mount(pager, (page, size) => {
      index = page;
      pageSize = size;
      remember();
      paint();
    }, renderRows, page => { index = page; });
  }
  grid.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const i = +b.dataset.column;
    direction = sort === i ? -direction : 1;
    sort = i;
    remember();
    index = 0;
    paint();
  };
  function applySearch(keyword, next) {
    picks = next;
    remember();
    index = 0;
    paint();
  }
  const updateSearch = bindSearch(search, { title: '筛选' + spec.title, rows: () => rows,
    columns: () => searchColumns, picks: () => picks, apply: applySearch });
  search.oninput = () => { applySearch(search.value, []); updateSearch(); };
  const pending = new Map(), results = new Map();
  function show(id, result) {
    if (!panel.isConnected) return;
    if (result.uncached) {
      if (!results.size) {
        search.hidden = true;
        note.textContent = '当前范围暂无缓存，请点「立即更新」。';
      }
      return;
    }
    results.set(id, result);
    if (prices) {
      rows = priceRows(...pricing.map((key) => results.get(key)));
      const days = [...new Set([...results.values()].map((r) => r.day).filter(Boolean))];
      panel.dataset.cutoff = days.length === 1 ? '快照 ' + days[0] : pricing.map((key) =>
        reports[key].title + ' ' + (results.get(key)?.day || '暂无快照')).join(' · ');
      note.textContent = pricing.map((key) => {
        const r = results.get(key);
        if (!r) return '';
        if (r.problem) return reports[key].title + (r.day ? '更新失败，已保留缓存 · ' : '未能获取 · ') + r.problem;
        return r.rows.length ? '' : reports[key].title + '暂无数据';
      }).filter(Boolean).join(' · ');
      paint(true);
      local.fresh();
      return;
    }
    rows = result.rows;
    panel.dataset.date = spec.snapshot ? result.week || result.day : to;
    panel.dataset.cutoff = spec.snapshot
      ? (result.week ? '周榜日期 ' : '快照 ') + panel.dataset.date
      : `数据截至美西 ${to} 23:59:59`;
    note.textContent = result.problem
      ? '更新失败，已保留缓存 · ' + result.problem
      : !rows.length
        ? '平台暂未返回数据'
        : result.warning ? 'GA4 提示阈值、采样或合并。' : '';
    paint(true);
    local.fresh();
  }
  function load(id, refresh, shared = {}) {
    if (pending.has(id)) {
      const existing = pending.get(id);
      if (existing.cacheOnly && !shared.cacheOnly) return existing.then(() => load(id, refresh, shared));
      return existing;
    }
    panel.dataset.loading = 'true';
    const timer = setTimeout(() => {
      if (!panel.dataset.cutoff && panel.isConnected) note.textContent = '首次同步中…';
    }, 200);
    let cached;
    const loading = local.insight(id, from, to, refresh, {
      ...shared,
      onCached(result) {
        if (!results.has(id)) {
          cached = result;
          show(id, result);
        }
      },
    }).then((result) => {
      if (result !== cached) show(id, result);
      return result;
    }).catch((error) => {
      if (prices) show(id, { rows: [], ...results.get(id), problem: error.message });
      else if (panel.isConnected) {
        search.hidden = !rows.length;
        note.textContent = '未能获取报表 · ' + error.message;
      }
      return { problem: error.message };
    }).finally(() => {
      clearTimeout(timer);
      pending.delete(id);
      if (!pending.size) delete panel.dataset.loading;
    });
    loading.cacheOnly = shared.cacheOnly;
    pending.set(id, loading);
    return loading;
  }
  local.activeInsight = { page, pages, load };
  for (const id of pages) load(id, false, { cacheOnly: true });
}
