// Data boundary: replace createDemoSource() with normalized, dated snapshots when authorized.
export const metrics = {
  cost: '广告花费',
  value: '广告转化价值',
  roas: 'ROAS',
  imps: '展示量',
  clicks: '点击量',
  ctr: '点击率',
  cpc: 'CPC',
  orders: '广告购买转化',
  cvr: '点击转化率',
  cpa: 'CPA',
  cpm: 'CPM',
  views: '商品浏览',
  carts: '加购次数',
  cartRate: '加购率',
  checkout: '发起结账',
  buys: '购买件数',
  sales: '站内销售额',
  buyRate: '购买率',
};
export const dims = {
  spu: '商品款式',
  sku: '商品 SKU',
  color: '颜色',
  device: '设备',
  date: '日期',
  camp: '广告系列',
  adGroup: '广告组',
  network: '广告网络',
  group: '广告组',
  hour: '投放小时',
  weekday: '星期',
  region: '用户所在地',
  placement: '展示位置',
  term: '搜索字词',
  keyword: '关键词分组',
  age: '年龄',
  gender: '性别',
  interest: '兴趣',
  intent: '购买意向',
};
export const adKeys = Object.keys(metrics).slice(0, 11),
  siteKeys = Object.keys(metrics).slice(11);
export const names = ['云朵托特包', '月牙腋下包', '复古邮差包', '水桶手提包', '迷你马鞍包', '通勤波士顿包'];
export const colors = {
  BK: ['曜石黑', '#373636'],
  BR: ['焦糖棕', '#a2643e'],
  IV: ['象牙白', '#e0d5c2'],
  WN: ['酒红色', '#854049'],
  OL: ['橄榄绿', '#74764e'],
  BL: ['雾霾蓝', '#7990a3'],
};
export const devices = ['手机', '电脑', '平板'],
  camps = ['PMax · 畅销款', 'Shopping · 品牌词', 'PMax · 新品', 'Shopping · 通勤包'];
export const dates = Array.from({ length: 90 }, (_, i) =>
  new Date(Date.UTC(2026, 11, 24 - 89 + i)).toISOString().slice(0, 10),
);
export const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export function total(rows) {
  const a = {};
  for (const r of rows)
    for (const k of [
      'cost',
      'imps',
      'clicks',
      'value',
      'orders',
      'views',
      'carts',
      'checkout',
      'buys',
      'sales',
      'weightedPosition',
    ])
      if (r[k] != null) a[k] = (a[k] || 0) + r[k];
  const ratio = (x, y) => (a[y] && a[x] != null ? a[x] / a[y] : null);
  return {
    ...a,
    roas: ratio('value', 'cost'),
    position: ratio('weightedPosition', 'imps'),
    ctr: ratio('clicks', 'imps'),
    cpc: ratio('cost', 'clicks'),
    cpa: ratio('cost', 'orders'),
    cpm: a.imps && a.cost != null ? (1000 * a.cost) / a.imps : null,
    cvr: ratio('orders', 'clicks'),
    cartRate: ratio('carts', 'views'),
    buyRate: ratio('buys', 'views'),
  };
}
export function groupBy(rows, keys) {
  const map = new Map();
  for (const r of rows) {
    const id = JSON.stringify(keys.map((k) => r[k]));
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(r);
  }
  return [...map.values()].map((g) => ({ items: g, labels: keys.map((k) => g[0][k]), a: total(g) }));
}
export function createDemoSource() {
  let seed = 61;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    round = Math.round;
  const catalog = names.flatMap((name, i) =>
    ['BK', 'BR IV WN OL BL IV'.split(' ')[i], 'IV BR BR IV BR WN'.split(' ')[i]].map((code, j) => ({
      name,
      spu: `B00${i + 1}`,
      sku: `B00${i + 1}-${code}`,
      color: colors[code][0],
      hex: colors[code][1],
      price: [89, 69, 99, 79, 59, 119][i],
      i,
      j,
    })),
  );
  const ads = [],
    site = [];
  for (const [d, date] of dates.entries()) {
    const lift =
      (0.78 + 0.004 * d) *
      (0.76 + 0.45 * rnd()) *
      (1 + 0.17 * Math.sin((d * 2 * Math.PI) / 7)) *
      (d === 62 ? 1.85 : d === 65 ? 1.6 : 1);
    for (const p of catalog)
      for (const [v, device] of devices.entries()) {
        const { spu, sku, color, i, j } = p,
          base = { date, spu, sku, color, device };
        const demand = [1, 0.86, 0.72, 0.57, 0.43, 0.38][i] * [1, 0.75, 0.48][j] * [1, 0.52, 0.16][v] * lift;
        let paid = 0;
        for (const [m, c] of [i < 3 ? 0 : 2, i % 2 ? 3 : 1].entries()) {
          const imps = round(2450 * demand * (m ? 0.6 : 1) * (0.64 + 0.72 * rnd())),
            clicks = round(imps * (0.017 + 0.026 * rnd())),
            cost = round(clicks * (0.49 + 0.49 * rnd()) * 100) / 100;
          const orders = round(
            clicks *
              (0.024 + 0.041 * rnd()) *
              ((j === 0 && v === 0) || (j === 1 && v === 1) ? 1.45 : 0.84) *
              (1 + d * 0.001),
          );
          paid += orders;
          ads.push({
            ...base,
            camp: camps[c],
            network: m ? 'Google 搜索' : '跨网络',
            group: m ? (i < 3 ? '经典系列' : '日常系列') : '不适用（PMax）',
            imps,
            clicks,
            cost,
            orders,
            value: orders * p.price,
          });
        }
        const views = round(173 * demand * (0.8 + rnd() * 0.6)) + paid * 5,
          carts = Math.max(paid, round(views * (0.13 + 0.11 * rnd()))),
          checkout = Math.max(paid, round(carts * (0.5 + 0.3 * rnd()))),
          buys = Math.max(paid, round(checkout * (0.42 + 0.31 * rnd())));
        site.push({ ...base, views, carts, checkout, buys, sales: buys * p.price });
      }
  }
  // Independent campaign-level marginal reports. They have no SKU keys.
  const plans = {
    hour: [
      Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':00'),
      [3, 2, 1, 1, 1, 2, 4, 6, 9, 11, 10, 9, 13, 14, 10, 8, 9, 12, 16, 18, 19, 15, 11, 6],
    ],
    region: [
      ['加利福尼亚州', '纽约州', '得克萨斯州', '佛罗里达州', '华盛顿州', '伊利诺伊州', '新泽西州', '其他州'],
      [25, 18, 16, 12, 8, 6, 5, 10],
    ],
    placement: [
      [
        'YouTube · 时尚穿搭频道',
        'YouTube · 通勤日常',
        'Google 自有资源',
        'lifestyle.example',
        'style.example',
        '其他展示位置',
      ],
      [22, 19, 28, 10, 8, 13],
    ],
    term: [
      [
        'leather tote bag',
        'crossbody bags for women',
        'black shoulder bag',
        'work bags for women',
        'brown purse',
        'small saddle bag',
        '其他或未披露',
      ],
      [18, 17, 15, 14, 12, 8, 16],
    ],
    age: [
      ['18–24 岁', '25–34 岁', '35–44 岁', '45–54 岁', '55–64 岁', '65 岁以上', '未知'],
      [14, 31, 24, 13, 7, 4, 7],
    ],
    gender: [
      ['女性', '男性', '未知'],
      [72, 16, 12],
    ],
    interest: [
      ['时尚穿搭', '购物达人', '旅行爱好者', '其他或未知'],
      [38, 29, 15, 18],
    ],
    intent: [
      ['手袋与皮具', '服装配饰', '礼品购物', '其他或未知'],
      [44, 20, 14, 22],
    ],
  };
  const reports = {};
  for (const [key, [labels, weights]] of Object.entries(plans)) {
    const out = (reports[key] = []);
    for (const { items, a } of groupBy(ads, ['date', 'camp'])) {
      const { date, camp } = items[0],
        pmax = camp.startsWith('PMax');
      if ((key === 'placement' && !pmax) || (key === 'term' && pmax)) continue;
      const weekday = weekdays[(new Date(date).getUTCDay() + 6) % 7];
      const factors = weights.map((w) => w * (0.68 + 0.68 * rnd()));
      const split = (amount, arr) => {
        let cum = 0,
          last = 0;
        const s = arr.reduce((a, b) => a + b, 0);
        return arr.map((w) => {
          cum += w;
          const n = round((amount * cum) / s),
            x = n - last;
          last = n;
          return x;
        });
      };
      const imps = split(a.imps, factors),
        clicks = split(
          a.clicks,
          factors.map((x) => x * (0.7 + rnd() * 0.6)),
        ),
        cost = split(
          round(a.cost * 100),
          clicks.map((x) => x * (0.8 + rnd() * 0.4)),
        ),
        orders = split(
          a.orders,
          clicks.map((x, i) => x * (0.4 + rnd()) * (key === 'hour' && i >= 17 && i <= 21 ? 1.45 : 1)),
        ),
        value = split(a.value, orders);
      labels.forEach((s, i) =>
        out.push({
          date,
          camp,
          [key]: s,
          weekday,
          imps: imps[i],
          ...(key === 'term'
            ? {
                keyword: [
                  'tote bag',
                  'crossbody bags',
                  'shoulder bag',
                  'work bag',
                  'brown purse',
                  'saddle bag',
                  '未披露',
                ][i],
              }
            : {}),
          ...(key === 'placement'
            ? {}
            : { clicks: clicks[i], cost: cost[i] / 100, orders: orders[i], value: value[i] }),
        }),
      );
    }
  }
  return { catalog, ads, site, reports };
}
