import { analytics, consoleRows, digest, pacific, shift } from './google.mjs';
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
};
const plans = {
  camp: ['campaign', 'campaign.name'],
  hour: ['campaign', 'segments.hour'],
  adGroup: ['ad_group', 'ad_group.name'],
  region: ['geographic_view', 'segments.geo_target_region'],
  term: ['search_term_view', 'search_term_view.search_term'],
  placement: ['performance_max_placement_view', 'performance_max_placement_view.placement'],
  age: ['age_range_view', 'ad_group_criterion.age_range.type'],
  gender: ['gender_view', 'ad_group_criterion.gender.type'],
  product: ['shopping_performance_view', 'segments.product_item_id'],
};
const fieldName = (k, meta) => labels[k] || meta.names?.[k] || k;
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
  const data = await api.ads('https://googleads.googleapis.com/v24/googleAdsFields/' + resource);
  const related =
    resource === 'ad_group' || resource === 'shopping_performance_view'
      ? ['ad_group.name', 'ad_group.id']
      : [];
  return {
    dims: [
      ...new Set([
        'campaign.name',
        'campaign.id',
        ...related,
        ...Object.values(plans)
          .filter(([v]) => v === resource)
          .map(([, d]) => d),
        ...data.segments.filter((k) => k.startsWith('segments.')),
      ]),
    ],
    metrics: data.metrics,
  };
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
  const hourly = d.includes('segments.hour');
  const cols = [...new Set([...d, ...m, ...(hourly ? ['segments.date'] : [])])];
  if (!cols.every((x) => /^[a-z][a-z_0-9.]+$/.test(x))) throw Error('无效的 Ads 字段');
  if (hourly && !d.includes('segments.date')) throw Error('按美西小时分析时，请同时勾选日期。');
  if (hourly && d.some((x) => /^segments\.(week|day_of_week|month|quarter|year)$/.test(x)))
    throw Error('美西小时与美东日历分组不能混用。');
  const raw = await api.search(
    `SELECT ${cols.join(', ')} FROM ${resource} WHERE segments.date BETWEEN '${from}' AND '${hourly ? shift(to, 1) : to}'${resource === 'geographic_view' ? " AND geographic_view.location_type = 'LOCATION_OF_PRESENCE'" : ''}`,
  );
  const rows = [];
  for (const r of raw) {
    const pt = hourly ? pacific(r.segments.date, Number(r.segments.hour)) : null;
    if (pt && (pt.slice(0, 10) < from || pt.slice(0, 10) > to)) continue;
    rows.push([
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
    ]);
  }
  return {
    rows,
    note: hourly
      ? '小时已换算为美西时间。'
      : 'Google Ads 原始日历字段按账号美东时间统计，按美西结束日选取。花费已转换为美元，其他 micros 字段保留原单位。',
  };
}
export async function fields(root, s, dates, login, storage) {
  const catalog = s.page === 'catalog',
    source = ['sales', 'site'].includes(s.page)
      ? 'GA4'
      : ['organic', 'query', 'page'].includes(s.page)
        ? 'GSC'
        : 'Google Ads';
  const platform = catalog ? 'GMC' : s.page === 'home' ? s.apiSource || 'GA4' : source;
  const [resource, base] =
    plans[s.page === 'age' ? s.aud : s.page] || plans[s.page === 'home' ? 'camp' : 'product'];
  const from = dates[s.from],
    to = dates[s.to];
  const id = [s.page, platform, resource].join('-');
  const prefs = JSON.parse(
    JSON.stringify(s.picks?.[id] || JSON.parse(localStorage.getItem('mqx-fields-' + id) || 'null')),
  );
  let d =
    prefs?.d ||
    (catalog
      ? ['sku', 'title', 'gcolor', 'price', 'sale', 'availability', 'shopping']
      : platform === 'GA4'
        ? ['date', 'itemName']
        : platform === 'GSC'
          ? [s.page === 'organic' ? 'date' : s.page]
          : ['segments.date', base]);
  let m =
    prefs?.m ||
    (catalog
      ? []
      : platform === 'GA4'
        ? ['itemsPurchased', 'itemRevenue']
        : platform === 'GSC'
          ? ['clicks', 'impressions']
          : s.page === 'placement'
            ? ['metrics.impressions']
            : ['metrics.cost_micros', 'metrics.clicks']);
  root.innerHTML = `<section class="special fields"><div class="boxhead"><h2>${catalog ? 'Merchant Center · 商品目录' : '选择 API 字段'}</h2>${s.page === 'home' ? `<select id="chooseSource">${['GA4', 'Google Ads'].map((k) => `<option ${platform === k ? 'selected' : ''}>${k}</option>`).join('')}</select>` : platform}<div class="grow"></div>${catalog ? '' : '<button data-act="apiFields">返回常规报表</button>'}</div><p>${catalog ? '美国商品目录 · 当前状态' : `${from} 至 ${to} · 自选字段按需查询，与自动补缺的基础表分开保存。`}</p><div class="picker"><input type="search" id="findField" placeholder="搜索字段或 API 名称"><button id="selectFields">展开字段</button><button id="getFields" class="primary">${catalog ? '应用列' : '查询所选字段'}</button></div><div id="pickedFields"></div><div id="fieldList" hidden></div><p id="fieldInfo" role="status"></p><div id="fieldResults"></div></section>`;
  const panel = root.firstElementChild,
    $ = (k) => panel.querySelector('#' + k);
  window.__local.fresh();
  let meta = {},
    api,
    raw = [],
    idx = 0,
    chartKey = 0,
    query = '',
    sort = -1,
    asc = false;
  if ($('chooseSource'))
    $('chooseSource').onchange = (e) => {
      s.apiSource = e.target.value;
      fields(root, s, dates, login, storage);
    };
  const info = (t) => ($('fieldInfo').textContent = t);
  function paint() {
    const headers = [...d, ...m].map((k) => (catalog ? gmc[k] : fieldName(k, meta)));
    const active = raw.filter((r) => !query || r.join(' ').toLowerCase().includes(query));
    if (sort >= 0)
      active.sort((a, b) => (a[sort] < b[sort] ? -1 : a[sort] > b[sort] ? 1 : 0) * (asc ? 1 : -1));
    const chunk = active.slice(idx * 20, idx * 20 + 20);
    const metric = d.length + chartKey;
    const peak = Math.max(1, ...chunk.map((r) => Math.abs(Number(r[metric])) || 0));
    $('lines').innerHTML =
      `<div class="scroller"><table><thead><tr>${headers.map((k, i) => `<th><button data-sortcol="${i}">${escape(k)} ${i === sort ? (asc ? '↑' : '↓') : '↕'}</button></th>`).join('')}</tr></thead><tbody>${chunk.map((r) => '<tr>' + r.map((v, i) => `<td ${i === metric && Number.isFinite(Number(v)) ? `style="background:linear-gradient(90deg,#cceee3 ${(100 * Math.abs(Number(v))) / peak}%,transparent 0)"` : ''}>${escape(v)}</td>`).join('') + '</tr>').join('')}</tbody></table></div><div class="pager">${active.length} 条 · 第 ${idx + 1} 页<div class="grow"></div><button id="left" ${idx === 0 ? 'disabled' : ''}>上一页</button><button id="right" ${(idx + 1) * 20 >= active.length ? 'disabled' : ''}>下一页</button></div>`;
    $('left').onclick = () => {
      idx--;
      paint();
    };
    $('right').onclick = () => {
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
      panel.dataset.cutoff = platform === 'Google Ads' && !d.includes('segments.hour') ? 'ads' : 'day';
      window.__local.fresh();
    }
    raw = result.rows;
    idx = 0;
    chartKey = 0;
    query = '';
    sort = -1;
    info(where + ' ' + (result.note || ''));
    $('fieldResults').innerHTML =
      `<div class="picker"><input id="searchRows" type="search" placeholder="搜索结果">${m.length ? `本页条形图 <select id="chartMetric">${m.map((k, i) => `<option value="${i}">${escape(fieldName(k, meta))}</option>`).join('')}</select>` : ''}</div><div id="lines"></div>`;
    $('searchRows').oninput = (e) => {
      query = e.target.value.toLowerCase();
      idx = 0;
      paint();
    };
    if ($('chartMetric'))
      $('chartMetric').onchange = (e) => {
        chartKey = +e.target.value;
        paint();
      };
    paint();
  }
  const key = async () => 'fields-' + (await digest(JSON.stringify([id, from, to, d, m])));
  function show() {
    const q = $('findField').value.toLowerCase();
    $('pickedFields').textContent = [...d, ...m]
      .map((k) => (catalog ? gmc[k] : fieldName(k, meta)))
      .join(' · ');
    $('fieldList').innerHTML = [
      ['维度', meta.dims, d],
      ['指标', meta.metrics, m],
    ]
      .filter(([, keys]) => keys.length)
      .map(
        ([title, keys, selected]) =>
          `<h3>${title} · ${selected.length} / ${keys.length}</h3><div class="choices">${keys
            .filter((k) => (k + ' ' + fieldName(k, meta)).toLowerCase().includes(q))
            .map(
              (k) =>
                `<label><input type="checkbox" data-pick="${escape(k)}" ${selected.includes(k) ? 'checked' : ''}><span>${escape(fieldName(k, meta))}<small>${escape(k)}</small></span></label>`,
            )
            .join('')}</div>`,
      )
      .join('');
  }
  $('fieldList').onchange = (e) => {
    const k = e.target.dataset.pick,
      list = meta.dims.includes(k) ? d : m;
    if (e.target.checked) list.push(k);
    else list.splice(list.indexOf(k), 1);
    $('fieldResults').innerHTML = '';
    delete panel.dataset.cutoff;
    window.__local.fresh();
    info('已调整字段，请应用选择。');
    show();
  };
  $('selectFields').onclick = () => {
    $('fieldList').hidden = !$('fieldList').hidden;
    $('selectFields').textContent = $('fieldList').hidden ? '展开字段' : '收起字段';
  };
  $('findField').oninput = () => {
    if ($('fieldList').hidden) $('selectFields').click();
    show();
  };
  async function load(explicit) {
    $('getFields').disabled = true;
    $('fieldList').inert = true;
    try {
      if (!d.length || (!catalog && !m.length)) throw Error('至少选择一个维度和一个指标。');
      if (!d.every((k) => meta.dims.includes(k)) || !m.every((k) => meta.metrics.includes(k)))
        throw Error('当前数据源不支持部分字段，请重新选择。');
      const args = { d: [...d], m: [...m] };
      const remember = () => {
        s.picks ??= {};
        s.picks[id] = args;
        localStorage.setItem('mqx-fields-' + id, JSON.stringify(args));
      };
      if (catalog) {
        const items = window.__local.gmc?.products;
        if (!items) throw Error('目录未同步，请点击「立即更新」。');
        remember();
        return display({ rows: items.map((p) => d.map((k) => p[k])) }, '本机商品目录');
      }
      const k = await key();
      if (!explicit) {
        const [saved] = await storage([k]);
        if (saved) display(saved, '本机缓存');
        else info('勾选字段后点击查询。只有主动查询才会读取这些额外字段。');
        return;
      }
      info('正在查询 ' + platform + '…');
      api ??= await login();
      const result = await run(api, platform, resource, from, to, args.d, args.m);
      await storage([], [[k, result]]);
      remember();
      display(result, '已更新');
    } catch (e) {
      const message = /HTTP 400/.test(e.message)
        ? `${platform} 不支持当前查询，请调整维度、指标或日期范围。`
        : e.message;
      info(message + (raw.length && $('lines') ? ' 仍显示上次结果。' : ''));
    } finally {
      $('getFields').disabled = false;
      $('fieldList').inert = false;
    }
  }
  $('getFields').onclick = () => load(true);
  $('getFields').disabled = true;
  try {
    const name = 'meta-' + platform + '-' + resource;
    [meta] = await storage([name]);
    if (catalog) meta = { dims: Object.keys(gmc), metrics: [], names: gmc };
    if (!meta) {
      info('正在读取可用字段…');
      if (platform !== 'GSC') api = await login();
      meta = await metadata(platform, resource, api);
      await storage([], [[name, meta]]);
    }
    show();
    if (s.openFields && panel.isConnected) {
      s.openFields = false;
      if ($('fieldList').hidden) $('selectFields').click();
    }
    await load(false);
  } catch (e) {
    info(e.message);
  }
}
