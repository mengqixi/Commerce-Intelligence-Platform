// Only request names for resource references actually returned by this report.
const references = [
  ['product_category_constant', 'productCategoryConstant', 'localizations', /^productCategoryConstants\/LEVEL[1-5]~\d+$/],
  ['language_constant', 'languageConstant', 'code', /^languageConstants\/\d+$/],
  ['geo_target_constant', 'geoTargetConstant', 'country_code', /^geoTargetConstants\/\d+$/],
];
const enums = {
  product_channel: { ONLINE: '线上', LOCAL: '本地门店' },
  product_channel_exclusivity: { SINGLE_CHANNEL: '单渠道', MULTI_CHANNEL: '多渠道' },
  product_condition: { NEW: '全新', USED: '二手', REFURBISHED: '翻新' },
};

export function productConflict(d, m) {
  if (!d.includes('segments.product_store_id')) return '';
  const costs = m.filter(k => /^metrics\.(all_)?cost_of_goods_sold_micros$/.test(k));
  if (!costs.length) return '';
  return '门店 ID 与售出商品成本不兼容，请取消门店 ID 或相关成本指标。';
}

export async function productNames(api, dims, rows) {
  const names = {};
  const columns = dims.flatMap((k, i) =>
    /^segments\.product_(category_level[1-5]|language|country)$/.test(k) ? [i] : []);
  if (!columns.length) return names;
  const refs = new Set();
  for (const row of rows) for (const i of columns) refs.add(row[i]);
  await Promise.all(references.map(async ([resource, key, field, valid]) => {
    const ids = [...refs].filter(v => typeof v === 'string' && valid.test(v));
    for (let start = 0; start < ids.length; start += 200) {
      const list = ids.slice(start, start + 200).map(v => `'${v}'`).join(', ');
      try {
        const data = await api.search(`SELECT ${resource}.resource_name, ${resource}.${field} FROM ${resource} WHERE ${resource}.resource_name IN (${list})`);
        for (const result of data) {
          const r = result[key];
          if (!r || !valid.test(r.resourceName)) continue;
          const options = r.localizations || [];
          const label = options.find(x => x.languageCode === 'zh' && x.regionCode === 'CN')
            || options.find(x => x.languageCode === 'zh') || options.find(x => x.languageCode === 'en');
          if (label?.value) names[r.resourceName] = label.value;
          else if (r.code || r.countryCode) {
            const code = r.code || r.countryCode;
            names[r.resourceName] = new Intl.DisplayNames('zh-CN', { type: r.code ? 'language' : 'region' }).of(code) || code;
          }
        }
      } catch {
        // The report remains usable with the original IDs if a lookup is unavailable.
        break;
      }
    }
  }));
  return names;
}

export function productValue(key, value, names) {
  if (typeof value !== 'string' || !key.startsWith('segments.product_')) return value;
  const field = key.slice('segments.'.length);
  if (Object.hasOwn(enums, field) && Object.hasOwn(enums[field], value)) return enums[field][value];
  if (/^product_(category_level[1-5]|language|country)$/.test(field) && Object.hasOwn(names, value))
    return names[value];
  return value;
}
