import { PT, adsZone, pacific, shift, todayPT } from './pacific.mjs';
export { pacific, shift };
import { thumbnailURL } from './product-images.mjs';
// All destinations are fixed here. Never use a token URL supplied by a file.
const tokenURL = 'https://oauth2.googleapis.com/token',
  adsBase = 'https://googleads.googleapis.com/v24/';
const utf8 = new TextEncoder(),
  b64 = (bytes) =>
    btoa(String.fromCharCode(...bytes))
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
const encode = (x) => b64(utf8.encode(JSON.stringify(x)));
export async function digest(s) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(s)))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
}
export async function credentials(file) {
  if (file.size > 65536) throw Error('请选择 Google 服务账号 JSON。');
  try {
    const c = JSON.parse(await file.text());
    if (
      c.type !== 'service_account' ||
      c.token_uri !== tokenURL ||
      !/^[-.\w]+@[-.\w]+\.gserviceaccount\.com$/.test(c.client_email) ||
      !/^\w+$/.test(c.private_key_id)
    )
      throw Error();
    const raw = Uint8Array.from(
      atob(c.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----|\s/g, '')),
      (x) => x.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey(
      'pkcs8',
      raw,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    raw.fill(0);
    return { email: c.client_email, kid: c.private_key_id, key };
  } catch {
    throw Error('服务账号文件无效，请选择原始 Google JSON。');
  }
}
async function request(label, url, args) {
  for (let i = 0; i < 3; i++) {
    const abort = new AbortController(),
      timer = setTimeout(() => abort.abort(), 90000);
    try {
      const r = await fetch(url, {
        ...args,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: abort.signal,
      });
      if (r.ok) return await r.json();
      if (i === 2 || ![429, 500, 502, 503, 504].includes(r.status)) {
        const data = await r.json().catch(() => ({}));
        const code = data.error?.status || data.error;
        throw Error(
          `${label} · HTTP ${r.status} ${typeof code === 'string' && /^[A-Za-z_]+$/.test(code) ? code : ''}。${[401, 403].includes(r.status) ? '请核对服务账号权限。' : r.status === 400 ? '请核对字段组合、时间范围及账号授权。' : '请稍后再试。'}`,
        );
      }
    } catch (e) {
      if (!(e instanceof TypeError || e.name === 'AbortError')) throw e;
      if (i === 2) throw Error(`${label} 连接失败，请检查本机访问 Google 的网络。`);
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
}
async function session(c, scope, label) {
  const iat = Math.floor(Date.now() / 1000) - 10;
  const data =
    encode({ alg: 'RS256', typ: 'JWT', kid: c.kid }) +
    '.' +
    encode({
      iss: c.email,
      scope: 'https://www.googleapis.com/auth/' + scope,
      aud: tokenURL,
      iat,
      exp: iat + 3600,
    });
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', c.key, utf8.encode(data));
  const t = await request(label + ' 授权', tokenURL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: data + '.' + b64(new Uint8Array(sig)),
    }),
  });
  if (!t.access_token) throw Error(label + ' 授权失败');
  return (url, body) =>
    request(label, url, {
      headers: {
        Authorization: 'Bearer ' + t.access_token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
}
function single(arr, label, more) {
  if (more || arr?.length !== 1) throw Error(label + ' 未找到唯一的授权资源，已停止以防混用店铺。');
  return arr[0];
}
export async function connect(c) {
  const [ads, ga, gsc] = await Promise.all([
    session(c, 'adwords', 'Google Ads'),
    session(c, 'analytics.readonly', 'GA4'),
    session(c, 'webmasters.readonly', 'Search Console'),
  ]);
  const base = 'https://searchconsole.googleapis.com/webmasters/v3/sites';
  const [ac, props, sites] = await Promise.all([
    ads(adsBase + 'customers:listAccessibleCustomers'),
    ga('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200'),
    gsc(base),
  ]);
  const account = single(ac.resourceNames, 'Google Ads'),
    property = single(
      (props.accountSummaries || []).flatMap((a) => a.propertySummaries || []),
      'GA4',
      props.nextPageToken,
    ).property,
    site = single(
      (sites.siteEntry || []).filter((x) => x.permissionLevel !== 'siteUnverifiedUser'),
      'GSC',
    ).siteUrl;
  if (!/^customers\/\d+$/.test(account) || !/^properties\/\d+$/.test(property)) throw Error('账号编号异常');
  async function search(query) {
    const rows = [],
      tokens = new Set();
    let pageToken;
    do {
      const page = await ads(adsBase + account + '/googleAds:search', { query, pageToken });
      for (const r of page.results || []) rows.push(r);
      pageToken = page.nextPageToken;
      if (tokens.has(pageToken)) throw Error('Ads 分页重复');
      tokens.add(pageToken);
    } while (pageToken);
    return rows;
  }
  const cfg = single(
    await search('SELECT customer.currency_code, customer.time_zone, customer.manager FROM customer'),
    'Ads',
  ).customer;
  if (cfg.manager || cfg.currencyCode !== 'USD' || cfg.timeZone !== adsZone)
    throw Error('请核对 Ads 账号、币种与时区');
  return {
    id: await digest(JSON.stringify([account, property, site])),
    search,
    ads,
    ga,
    gsc,
    gaURL: 'https://analyticsdata.googleapis.com/v1beta/' + property,
    gscURL: base + '/' + encodeURIComponent(site) + '/searchAnalytics/query',
  };
}
export const cutoff = () => shift(todayPT(), -4);
export const days = (start, end) =>
  Array.from({ length: 1 + (Date.parse(end) - Date.parse(start)) / 86400000 }, (_, i) => shift(start, i));
export function ranges(start, end, existing, latestFirst = false) {
  const out = [];
  const list = days(start, end);
  if (latestFirst) list.reverse();
  for (const d of list) {
    if (existing.has(d)) continue;
    const last = out.at(-1);
    if (latestFirst && last && shift(last[0], -1) === d && shift(last[1], -27) <= d) last[0] = d;
    else if (last && shift(last[1], 1) === d && shift(last[0], 27) >= d) last[1] = d;
    else out.push([d, d]);
  }
  return out;
}
export const deviceLabel = (x, fallback = '其他') =>
  ({ mobile: '手机', desktop: '电脑', tablet: '平板', connected_tv: '电视', 'smart tv': '电视' })[
    String(x).toLowerCase()
  ] || fallback;
const text = (x, f = '未提供') => (x && !['(not set)', '(other)'].includes(x.trim()) ? x.trim() || f : f);
const sku = (x, source) =>
  text(x, `【${source} 未识别商品】`).replace(
    /^shopify_([a-z]{2})_(?=\d+_\d+$)/i,
    (_, cc) => `shopify_${cc.toUpperCase()}_`,
  );
export async function analytics(api, start, end, dimensions, metrics, dimensionFilter) {
  const args = {
    dateRanges: [{ startDate: start, endDate: end }],
    dimensions: dimensions.map((name) => ({ name })),
    metrics: metrics.map((name) => ({ name })),
    ...(dimensionFilter && { dimensionFilter }),
    orderBys: dimensions.map((dimensionName) => ({ dimension: { dimensionName } })),
    limit: '100000',
  };
  const rows = [];
  let warning = false;
  while (true) {
    const page = await api.ga(api.gaURL + ':runReport', { ...args, offset: String(rows.length) }),
      m = page.metadata || {};
    if (m.currencyCode !== 'USD' || m.timeZone !== PT) throw Error('GA4 时区或币种变化，已停止同步');
    warning ||= !!(m.subjectToThresholding || m.dataLossFromOtherRow || m.samplingMetadatas?.length);
    for (const row of page.rows || [])
      rows.push([
        ...row.dimensionValues.map((d) => d.value || ''),
        ...row.metricValues.map((v) => Number(v.value)),
      ]);
    if (rows.length >= (page.rowCount || 0)) return { rows, warning };
    if (!page.rows?.length) throw Error('GA4 分页不完整');
  }
}
export async function consoleRows(api, start, end, dims) {
  const rows = [];
  for (let startRow = 0; ; startRow += 25000) {
    const block =
      (
        await api.gsc(api.gscURL, {
          startDate: start,
          endDate: end,
          type: 'web',
          dimensions: dims,
          rowLimit: 25000,
          startRow,
          dataState: 'final',
        })
      ).rows || [];
    for (const r of block) rows.push(r);
    if (block.length < 25000) return rows;
  }
}
const plans = {
  hour: ['campaign', 'segments.hour, segments.device'],
  adGroup: ['ad_group', 'ad_group.id, ad_group.name, segments.hour, segments.device'],
  ad: ['ad_group_ad', 'ad_group.id, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, segments.device'],
  ads: [
    'shopping_performance_view',
    'segments.device, segments.product_item_id, segments.product_title, segments.ad_network_type, ad_group.id, ad_group.name',
  ],
  region: ['geographic_view', 'segments.geo_target_region, geographic_view.location_type'],
  groupRegion: ['geographic_view', 'segments.geo_target_region, geographic_view.location_type, ad_group.id, ad_group.name'],
  placement: ['performance_max_placement_view', 'performance_max_placement_view.placement'],
  term: ['search_term_view', 'search_term_view.search_term, ad_group.id, ad_group.name'],
  age: ['age_range_view', 'ad_group_criterion.age_range.type, ad_group.id, ad_group.name'],
  gender: ['gender_view', 'ad_group_criterion.gender.type, ad_group.id, ad_group.name'],
};
export const tables = ['site', ...Object.keys(plans), 'organic', 'query', 'page'];
// Older snapshots may lack whole tables, or only the group field on existing rows.
export const baseTables = tables.filter((k) => !['adGroup', 'ad', 'groupRegion'].includes(k));
export function missingAdTables(rows, meta) {
  const missing = [];
  if (!Array.isArray(rows.adGroup) || !meta.groupsPT) missing.push('adGroup');
  if (!Array.isArray(rows.ad)) missing.push('ad');
  if (!Array.isArray(rows.groupRegion) && rows.region.length) missing.push('groupRegion');
  for (const key of ['ads', 'term', 'age', 'gender'])
    if (rows[key].some((r) => !r.adGroup)) missing.push(key);
  return missing;
}
async function advertising(api, start, end, key) {
  const [from, extra] = plans[key],
    cols =
      'metrics.impressions' +
      (key === 'placement'
        ? ''
        : ', metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value');
  const hourly = key === 'hour' || key === 'adGroup';
  const region = from === 'geographic_view';
  const until = hourly ? shift(end, 1) : end;
  const q = `SELECT segments.date, campaign.id, campaign.name, ${extra}, ${cols} FROM ${from} WHERE segments.date BETWEEN '${start}' AND '${until}'${region ? " AND geographic_view.location_type = 'LOCATION_OF_PRESENCE'" : ''}`;
  const out = [];
  for (const e of await api.search(q)) {
    const { segments: s, metrics: m, campaign: c } = e;
    let date = s.date;
    const hour = hourly ? pacific(date, Number(s.hour)) : null;
    if (hour) date = hour.slice(0, 10);
    if (date < start || date > end) continue;
    const row = { date, camp: c.name + ' · ' + c.id, imps: Number(m.impressions || 0) };
    if (key !== 'placement')
      Object.assign(row, {
        clicks: Number(m.clicks || 0),
        cost: Number(m.costMicros || 0) / 1e6,
        orders: Number(m.conversions || 0),
        value: Number(m.conversionsValue || 0),
      });
    if (key === 'hour' || key === 'adGroup' || key === 'ad' || key === 'ads') row.device = deviceLabel(s.device);
    if (extra.includes('ad_group.id')) {
      const g = e.adGroup;
      row.adGroup =
        g?.name && g?.id ? `${g.name} · ${g.id}` : g?.name || g?.id || '未提供广告组';
    }
    if (key === 'ad') {
      const ad = e.adGroupAd?.ad;
      if (!ad?.id) throw Error('Google Ads 未返回广告 ID');
      row.ad = `${ad.name || ad.type || '广告'} · ${ad.id}`;
      row.adType = text(ad.type, '未提供类型');
    }
    if (key === 'ads')
      Object.assign(row, {
        sku: sku(s.productItemId, 'Ads'),
        title: text(s.productTitle, sku(s.productItemId, 'Ads')),
        network: text(s.adNetworkType),
      });
    if (hour)
      Object.assign(row, {
        hour: hour.slice(11),
        weekday: '周' + '日一二三四五六'[new Date(date).getUTCDay()],
      });
    if (region) row.region = text(s.geoTargetRegion, '未知地区');
    if (key === 'placement') row.placement = text(e.performanceMaxPlacementView.placement);
    if (key === 'term') row.term = text(e.searchTermView.searchTerm);
    if (key === 'age' || key === 'gender') {
      const val = e.adGroupCriterion[key === 'age' ? 'ageRange' : 'gender'].type;
      row[key] =
        {
          MALE: '男性',
          FEMALE: '女性',
          UNDETERMINED: '未知',
          AGE_RANGE_UNDETERMINED: '未知',
          AGE_RANGE_65_UP: '65 岁以上',
        }[val] || val.replace('AGE_RANGE_', '').replaceAll('_', '–');
    }
    out.push(row);
  }
  if (region) {
    const ids = [
        ...new Set(
          out
            .map((r) => r.region)
            .filter((r) => /^geoTargetConstants\/\d+$/.test(r))
            .map((r) => r.split('/')[1]),
        ),
      ],
      names = new Map();
    while (ids.length)
      for (const { geoTargetConstant: g } of await api.search(
        `SELECT geo_target_constant.resource_name, geo_target_constant.canonical_name FROM geo_target_constant WHERE geo_target_constant.id IN (${ids.splice(0, 200).join(',')})`,
      ))
        names.set(g.resourceName, g.canonicalName);
    for (const r of out) r.region = names.get(r.region) || r.region;
  }
  return out;
}
export async function collect(api, start, end, progress, previousDays, repair = ['adGroup']) {
  const chunks = new Map(
    days(start, end).map((date) => [date, { date, rows: Object.fromEntries(tables.map((k) => [k, []])) }]),
  );
  // Preserve the original tables on verified days. New and upgraded rows share the same key order.
  if (previousDays) {
    for (const d of chunks.values()) {
      const old = previousDays.get(d.date);
      if (!old) throw Error('缺少待校准的历史数据');
      for (const k of tables) if (!repair.includes(k)) d.rows[k] = old.rows[k] ?? [];
      d.warning = old.warning;
    }
  }
  async function load(key) {
    let data;
    if (key === 'site') {
      const result = await analytics(
        api,
        start,
        end,
        ['date', 'itemId', 'itemName', 'itemVariant', 'deviceCategory'],
        ['itemsViewed', 'itemsAddedToCart', 'itemsCheckedOut', 'itemsPurchased', 'itemRevenue'],
      );
      if (result.warning) for (const d of chunks.values()) d.warning = true;
      data = result.rows.map(([stamp, item, name, variant, device, views, carts, checkout, buys, sales]) => ({
        date: stamp.replace(/^(....)(..)(..)$/, '$1-$2-$3'),
        sku: sku(item, 'GA4'),
        title: text(name, sku(item, 'GA4')),
        color: text(variant, '未标注'),
        device: deviceLabel(device),
        views,
        carts,
        checkout,
        buys,
        sales,
      }));
    } else if (key in plans) data = await advertising(api, start, end, key);
    else
      data = (await consoleRows(api, start, end, key === 'organic' ? ['date'] : ['date', key])).map((r) => ({
        date: r.keys[0],
        ...(key === 'organic' ? {} : { [key]: r.keys[1] }),
        imps: r.impressions,
        clicks: r.clicks,
        weightedPosition: r.impressions * r.position,
      }));
    for (const r of data) {
      const day = chunks.get(r.date);
      if (!day) throw Error('平台返回异常日期');
      day.rows[key].push(r);
    }
    progress(key);
  }
  const ads = tables.filter((k) => k in plans),
    search = ['query', 'page', 'organic'];
  async function worker(queue) {
    while (queue.length) await load(queue.shift());
  }
  const queue = previousDays ? [...repair] : ads;
  const results = await Promise.allSettled([
    worker(queue),
    worker(queue),
    worker(queue),
    ...(previousDays ? [] : [load('site'), worker(search), worker(search)]),
  ]);
  for (const r of results) if (r.status === 'rejected') throw r.reason;
  for (const d of chunks.values()) {
    for (const k of previousDays ? repair : tables)
      d.rows[k] = d.rows[k]
        .map((r) => [JSON.stringify(r), r])
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map((x) => x[1]);
    d.hash = await digest(JSON.stringify(d.rows));
    d.generated = new Date().toISOString();
  }
  return [...chunks.values()];
}
export async function merchantAccount(c) {
  const get = await session(c, 'content', 'Merchant Center'),
    base = 'https://merchantapi.googleapis.com/';
  const a = await get(base + 'accounts/v1/accounts?pageSize=10');
  const account = single(a.accounts, 'GMC', a.nextPageToken).name;
  if (!/^accounts\/\d+$/.test(account)) throw Error('GMC 账号异常');
  return { get, base, account };
}
export async function verifyMerchant(c, expected) {
  const { account } = await merchantAccount(c);
  if ((await digest(account)) !== expected) throw Error('GMC 账号不同，请先切换店铺。');
}
export async function merchant(c) {
  const { get, base, account } = await merchantAccount(c);
  const images = Object.create(null);
  const products = [],
    seen = new Set();
  let token = '';
  do {
    if (seen.has(token)) throw Error('GMC 分页重复');
    seen.add(token);
    const page = await get(
      base +
        'products/v1/' +
        account +
        '/products?pageSize=1000' +
        (token ? '&pageToken=' + encodeURIComponent(token) : ''),
    );
    for (const item of page.products || []) {
      const a = item.productAttributes || {},
        s = item.productStatus || {};
      const price = (p) => (p ? `${p.currencyCode} ${(Number(p.amountMicros) / 1e6).toFixed(2)}` : '—');
      const review = (context) => {
        const d = s.destinationStatuses?.find((x) => x.reportingContext === context);
        return d?.approvedCountries?.includes('US')
          ? '已批准'
          : d?.disapprovedCountries?.includes('US')
            ? '未批准'
            : d?.pendingCountries?.includes('US')
              ? '待审核'
              : '未列出';
      };
      const image = thumbnailURL(a.imageLink);
      if (image && item.offerId) images[sku(item.offerId, 'GMC')] = image;
      products.push({
        sku: sku(item.offerId, 'GMC'),
        title: text(a.title),
        brand: text(a.brand),
        gcolor: text(a.color),
        group: text(a.itemGroupId),
        category: text(a.googleProductCategory),
        price: price(a.price),
        sale: price(a.salePrice),
        availability:
          { IN_STOCK: '有货', OUT_OF_STOCK: '缺货', PREORDER: '预售', BACKORDER: '可延期交货' }[
            a.availability
          ] ||
          a.availability ||
          '未知',
        shopping: review('SHOPPING_ADS'),
        free: review('FREE_LISTINGS'),
        feed: text(item.feedLabel),
        language: text(item.contentLanguage),
      });
    }
    token = page.nextPageToken;
  } while (token);
  products.sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0));
  return {
    date: todayPT(),
    products,
    images,
    hash: await digest(JSON.stringify(products)),
    account: await digest(account),
  };
}
