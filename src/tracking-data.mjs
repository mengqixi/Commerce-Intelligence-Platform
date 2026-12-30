import { analytics, days, pacific, shift } from './google.mjs';

// The keys are the source sheet numbers in the tracking form. Each row uses Excel column letters.
export const sources = {
  5: '店铺归因',
  6: '商品归因',
  7: '广告系列',
  8: '广告着陆页',
  9: '商品会话',
  12: '漏斗事件',
};
export const eventNames = ['session_start', 'view_item', 'add_to_cart', 'begin_checkout', 'purchase'];
const handle = (url) =>
  String(url || '')
    .match(/\/products\/([^/?#\]\)]+)/i)?.[1]
    ?.trim() || '';
const iso = (d) => d.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
export const serial = (d) => Date.parse(d) / 86400000 + 25569;
const numeric = (value) => {
  if (value == null || value === '' || !Number.isFinite(Number(value))) throw Error('报表数值缺失');
  return Number(value);
};
export async function attribution(api, type, a, b) {
  const store = type === 5;
  const fields = store
    ? 'sessions, sales SHOW sessions, orders, total_sales GROUP BY day, marketing_channel'
    : 'sales SHOW orders, gross_sales, net_sales, quantity_ordered, net_items_sold, discounts, sales_reversals, taxes, total_sales GROUP BY day, product_variant_sku, marketing_channel, product_title, product_variant_title, product_variant_id';
  const q = `FROM ${fields} WITH LAST_CLICK_ATTRIBUTION SINCE ${a} UNTIL ${b} LIMIT 1000`;
  const result = (await api('sales', { q }))?.shopifyqlQuery,
    rows = result?.tableData?.rows;
  if (result?.parseErrors?.length || !Array.isArray(rows)) throw Error('最后点击归因查询未通过');
  if (rows.length >= 1000) {
    if (a === b) throw Error('单日归因记录达到上限');
    const dates = days(a, b),
      mid = dates[Math.floor(dates.length / 2)];
    return [...(await attribution(api, type, a, shift(mid, -1))), ...(await attribution(api, type, mid, b))];
  }
  return rows
    .filter((r) => store || r.product_variant_sku || r.product_title)
    .map((r) => {
      const date = r.day,
        channel = r.marketing_channel || '',
        n = (k) => numeric(r[k + '__last_click']);
      return store
        ? { date, A: serial(date), B: channel, C: numeric(r.sessions), D: n('orders'), E: n('total_sales') }
        : {
            date,
            B: (r.product_variant_sku || '').slice(6, 11),
            C: r.product_title,
            D: r.product_variant_title,
            E: r.product_variant_sku,
            F: channel,
            G: serial(date),
            H: String(r.product_variant_id || ''),
            J: n('net_items_sold'),
            K: n('gross_sales'),
            L: n('discounts'),
            M: n('sales_reversals'),
            N: n('net_sales'),
            O: n('taxes'),
            P: n('total_sales'),
            Q: n('orders'),
            R: n('quantity_ordered'),
          };
    });
}
// activeUsers is distinct within a GA4 group. Do not add channel or URL subtotals.
async function funnelRows(api, a, b) {
  const include = (fieldName, values) => ({
    filter: { fieldName, inListFilter: { values, caseSensitive: true } },
  });
  const events = include('eventName', eventNames);
  const result = await analytics(api, a, b, ['date', 'landingPage', 'eventName'], ['activeUsers'], events);
  const groups = new Map();
  for (const [day, url, event, count] of result.rows) {
    const slug = handle(url);
    if (!slug || !eventNames.includes(event)) continue;
    if (!groups.has(slug)) groups.set(slug, { paths: new Set(), rows: [] });
    const group = groups.get(slug);
    group.paths.add(url);
    group.rows.push([day, event, count]);
  }
  const rows = [];
  for (const [slug, group] of groups) {
    const paths = [...group.paths];
    if (paths.length > 1) {
      const merged = await analytics(api, a, b, ['date', 'eventName'], ['activeUsers'], {
        andGroup: { expressions: [events, include('landingPage', paths)] },
      });
      result.warning ||= merged.warning;
      group.rows = merged.rows;
    }
    for (const [day, event, count] of group.rows) {
      const date = iso(day);
      rows.push({ date, A: slug, B: serial(date), E: event, F: numeric(count) });
    }
  }
  return { rows, warning: result.warning };
}
export async function googleRows(api, type, a, b) {
  if (type === 12) return funnelRows(api, a, b);
  if (type === 9) {
    const { rows, warning } = await analytics(
      api,
      a,
      b,
      ['date', 'landingPage', 'sessionDefaultChannelGroup'],
      [
        'sessions',
        'itemsViewed',
        'itemsClickedInPromotion',
        'itemsAddedToCart',
        'itemsPurchased',
        'itemRevenue',
      ],
    );
    return {
      warning,
      rows: rows.map(([day, url, ch, v, ...m]) => {
        const date = iso(day),
          slug = handle(url);
        return {
          date,
          A: serial(date),
          B: slug,
          C: ch,
          D: day,
          E: url,
          F: numeric(v),
          G: m[0],
          H: m[1],
          I: m[2],
          J: m[3],
          K: m[4],
        };
      }),
    };
  }
  const hourly = type === 7,
    end = hourly ? shift(b, 1) : b;
  const q = `SELECT segments.date, ${hourly ? 'segments.hour' : 'landing_page_view.unexpanded_final_url'}, campaign.name, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM ${hourly ? 'campaign' : 'landing_page_view'} WHERE segments.date BETWEEN '${a}' AND '${end}'`;
  const rows = [],
    groups = new Map();
  for (const r of await api.search(q)) {
    const { segments: s, metrics: m, campaign: c } = r,
      date = hourly ? pacific(s.date, Number(s.hour)).slice(0, 10) : s.date;
    if (date < a || date > b) continue;
    const imps = Number(m.impressions || 0),
      clicks = Number(m.clicks || 0),
      cost = Number(m.costMicros || 0) / 1e6,
      conv = Number(m.conversions || 0);
    if (!hourly) {
      const url = r.landingPageView.unexpandedFinalUrl;
      rows.push({
        date,
        A: handle(url),
        B: serial(date),
        C: c.name,
        D: url,
        E: imps,
        F: clicks,
        G: 'USD',
        H: cost,
        I: conv,
        J: Number(m.conversionsValue || 0),
      });
      continue;
    }
    const key = date + ' ' + c.name;
    if (!groups.has(key))
      groups.set(key, { date, A: serial(date), C: c.name, G: 'USD', M: 0, N: 0, P: 0, R: 0 });
    const row = groups.get(key);
    row.M += imps;
    row.N += clicks;
    row.P += cost;
    row.R += conv;
  }
  for (const r of groups.values()) rows.push({ ...r, O: ratio(r.N, r.M), Q: ratio(r.P, r.N) });
  return { rows };
}
const ratio = (n, d) => (n == null || !d ? null : n / d);
export function summarize(data, dates, slug) {
  const selected = Array.isArray(slug) ? new Set(slug.filter(Boolean)) : slug ? new Set([slug]) : null;
  const sum = (type, col, filter = () => true) => {
    let total = 0;
    for (const d of dates) {
      const rows = data[type].get(d);
      if (!rows) return null;
      for (const r of rows)
        if ((!selected || selected.has(type === 9 ? r.B : r.A)) && filter(r)) total += Number(r[col] || 0);
    }
    return Math.round(total * 1e8) / 1e8;
  };
  const sessions = slug ? sum(9, 'F') : sum(5, 'C'),
    units = sum(6, 'R'),
    orders = slug ? sum(6, 'Q') : sum(5, 'D'),
    sales = slug ? sum(6, 'K') : sum(5, 'E');
  const imps = slug ? sum(8, 'E') : sum(7, 'M'),
    clicks = slug ? sum(8, 'F') : sum(7, 'N'),
    cost = slug ? sum(8, 'H') : sum(7, 'P');
  const ad = (r) => r.F === 'google_ads' && Number(r.Q) > 0,
    storeAd = (r) => r.B === 'google_ads';
  const adOrders = slug ? sum(6, 'Q', ad) : sum(5, 'D', storeAd),
    adSales = slug ? sum(6, 'N', ad) : sum(5, 'E', storeAd);
  return [
    sessions,
    units,
    orders,
    ratio(orders, sessions),
    sales,
    imps,
    clicks,
    ratio(clicks, imps),
    cost,
    adOrders,
    adSales,
    ratio(adOrders, clicks),
    ratio(cost, clicks),
    ratio(cost, adSales),
    ratio(cost, sales),
  ];
}
export function funnel(data, d, slug) {
  const rows = data[12].get(d);
  if (!rows) return Array(13).fill(null);
  const selected = Array.isArray(slug) ? new Set(slug.filter(Boolean)) : slug ? new Set([slug]) : new Set();
  const v = eventNames.map((ev) => {
    const matches = rows.filter((r) => selected.has(r.A) && r.E === ev);
    if (Array.isArray(slug)) return matches.reduce((sum, row) => sum + Number(numeric(row.F) || 0), 0);
    return matches.length > 1 ? null : matches.length ? numeric(matches[0].F) : 0;
  });
  const [a, b, c, e, f] = v;
  return [
    ...v,
    ratio(b, a),
    ratio(c, b),
    ratio(e, c),
    ratio(f, e),
    ratio(f, b),
    ratio(c, a),
    ratio(e, a),
    ratio(f, a),
  ];
}
export function periods(end) {
  return [days(shift(end, -6), end), days(end.slice(0, 8) + '01', end)];
}
