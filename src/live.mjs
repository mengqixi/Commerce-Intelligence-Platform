import { PT, adsRange } from './pacific.mjs';
// Daily Ads views do not support segments.hour. A bucket is identified by
// its Pacific closing date, never merged into a Pacific calendar-day total.
export const dailyAds = (page) => ['product', 'ad', 'pivot', 'region', 'placement', 'term', 'age'].includes(page);
export const organic = (page) => ['organic', 'query', 'page'].includes(page);
export const span = (db, s) =>
  dailyAds(s.page)
    ? [db.boundaries[s.from], db.boundaries[s.to + 1]]
    : [
        db.dates[s.from] + ' 00:00',
        new Date(Date.parse(db.dates[s.to]) + 86400000).toISOString().slice(0, 10) + ' 00:00',
      ];

export function prepare(db) {
  if (window.__local) {
    const local = window.__local,
      meta = new Map();
    for (const p of local.gmc?.products || []) meta.set(p.sku, meta.has(p.sku) ? null : p);
    const cache = new Map(db.dates.map((d) => [d, local.period(d)]));
    for (const list of [db.ads, db.site, ...Object.values(db.reports)])
      for (const r of list) {
        Object.assign(r, cache.get(r.date));
        if (r.sku) {
          const p = meta.get(r.sku);
          for (const key of ['brand', 'gcolor', 'availability', 'shopping', 'category'])
            r[key] = p?.[key] || '未唯一匹配';
        }
      }
  }
  const index = new Map(db.catalog.map((p) => [p.sku, p]));
  const variants = new Map();
  for (const r of db.site) {
    r.spu = index.get(r.sku).spu;
    r.color ||= '未标注';
    if (!variants.has(r.sku)) variants.set(r.sku, new Set());
    variants.get(r.sku).add(r.color);
  }
  for (const p of db.catalog) {
    const values = variants.get(p.sku);
    p.color = values?.size === 1 ? [...values][0] : values ? '多种规格' : '未标注';
  }
  for (const r of db.ads) {
    const p = index.get(r.sku);
    r.spu = p.spu;
    // Ads has no variant field. Never infer one from an arbitrary GA4 row.
    r.color = variants.get(r.sku)?.size === 1 ? p.color : '未标注';
  }
  db.reports.camp = db.reports.hour;
  return db;
}

export function liveDefaults(s) {
  const p = s.page;
  if (['camp', 'adGroup', 'ad', 'product'].includes(p)) s.chartsOpen = true;
  if (p === 'home') {
    s.dimensions = ['date'];
    s.sort = 'date';
  }
  if (organic(p)) {
    s.dimensions = [p === 'organic' ? 'date' : p];
    s.cols = ['clicks', 'imps', 'ctr', 'position'];
    s.trend = s.sort = 'clicks';
    s.chartsOpen = true;
  }
  if (p === 'hour') s.trend = 'cost';
}

export function sourceNote(db, s) {
  const p = s.page;
  const hints = {
    home: 'GA4 商品收入与 Google Ads 全账户花费分列统计，广告转化价值不重复计入收入。',
    sales: 'GA4 商品收入与购买件数。商品规格来自 GA4，未用商品名称推断。',
    site: 'GA4 商品件数漏斗，同一用户可多次操作，比例可能超过 100%。',
    camp: 'Google Ads 全账户广告系列，按美西日期和设备汇总。',
    ad: '仅统计 Google Ads 提供单条广告明细的记录。',
    adGroup: 'Google Ads 广告组，按美西日期和设备汇总。广告组名称与 ID 一起展示。',
    hour: '广告系列按实际小时换算。点击方格查看对应星期与小时的系列明细。',
    product: '仅含商品广告，可归到商品的花费与全账户花费有差异。',
    pivot: '仅对比商品广告，未标注的规格保留原始商品 ID。',
    region: '按用户实际所在地区汇总，仅限可报告的流量。',
    placement: 'PMax 展示位置仅提供曝光量。没有记录时可扩大日期范围。',
    term: 'Google Ads 披露的付费搜索字词，不含未披露流量。',
    age: '广告受众报告，仅覆盖可用的广告系列。',
    organic: 'Search Console 网站整体表现。点击搜索词或落地页查看各自明细。',
    query: 'Search Console 可披露的自然搜索词，合计可能低于网站整体。',
    page: 'Search Console 按落地页统计，同次搜索可展示多个页面。',
  };
  const range = dailyAds(p)
    ? adsRange(db.dates[s.from], db.dates[s.to])
    : '美西自然日 PT';
  return `${range} · ${hints[p] || ''}`;
}

export function sourcePanel(db, esc) {
  const count = (n) => n.toLocaleString('en-US');
  const lists = [
    [
      'Google Ads',
      `${count(db.reports.hour.length)} 条小时记录 · ${count(db.reports.adGroup?.length || 0)} 条广告组记录 · ${count(db.ads.length)} 条商品广告记录`,
    ],
    ['Google Analytics 4', `${count(db.site.length)} 条商品与设备记录`],
    [
      'Search Console',
      `${count(db.reports.query.length)} 条搜索词记录 · ${count(db.reports.page.length)} 条页面记录`,
    ],
    [
      'Merchant Center',
      window.__local?.gmc
        ? `${window.__local.gmc.products.length} 条商品 · ${window.__local.gmc.date} PT · 目录校验码 ${window.__local.gmc.hash.slice(0, 12)}`
        : window.__local
          ? '商品目录未同步'
          : '此快照不含商品目录',
    ],
  ];
  const stamp = new Date(db.generated).toLocaleString('zh-CN', {
    timeZone: PT,
    hour12: false,
  });
  const counts = ['双方', 'GA4', 'Ads'].map((source) => db.catalog.filter((p) => p.source === source).length);
  return `<section class="special"><h2>Google</h2>
    <p>${db.dates[0]} 至 ${db.dates.at(-1)} · ${db.dates.length} 天 · 美元 USD${window.__local ? '' : ` · 生成于 ${stamp} PT`}</p>
    ${window.__local ? '<p>下列条数为图表当前载入量。</p>' : ''}
    ${lists.map(([name, info], i) => `<div class="saved"><strong>${name}</strong><small>${info}</small><div class="grow"></div><span class="badge ${i === 3 && !window.__local?.gmc ? '' : 'connected'}">${i === 3 && !window.__local?.gmc ? '未读取' : '已读取'}</span></div>`).join('')}
    <details class="explain"><summary>统计口径与更新方式</summary><h3>商品编号匹配</h3><p>两端相同 ${counts[0]} 个 · 仅 GA4 ${counts[1]} 个 · 仅 Ads ${counts[2]} 个（含未识别项）。Shopify 商品及规格 ID 按原始数字匹配，仅规范平台与国家前缀大小写。款式使用商品 ID，SKU 使用来源商品编号。</p>
    <h3>统计时间</h3><p>总览、广告系列、广告组与热力图按美西自然日统计。GA4 和自然搜索使用美西原始日期。单条广告、商品广告、地区、位置、广告搜索词与受众只有日汇总，按美西结束日展示，每日区间为美西前日 21:00 至当日 20:59:59，不参加自然日合计。</p>
    ${db.notes.map((note) => `<p>${esc(note)}</p>`).join('')}
    <h3>更新方式</h3><p>${window.__local ? '打开时按美西日期补缺，商品目录每日读取一次。GMC 维度是当前资料，不代表历史库存。' : '此文件为离线快照，由采集电脑运行 tools/refresh.ps1 后重新分发。'}文件含内部经营数据，请仅在团队内使用。</p></details></section>`;
}
