const fallbackColors = ['#2563eb', '#d9485f', '#2f9e44', '#f08c00', '#7c3aed', '#0891b2', '#e45756', '#0f766e', '#c2410c', '#db2777', '#475569'];

// 占比图使用高区分度的分类色。设备等常见维度有固定语义色，避免手机和电脑落到相近的橙色。
const shareColorMap = Object.freeze({
  手机: '#2563eb',
  mobile: '#2563eb',
  平板: '#7c3aed',
  tablet: '#7c3aed',
  电脑: '#f08c00',
  desktop: '#f08c00',
});

export const trendColorMap = Object.freeze({
  sales: '#107962',
  buys: '#496ac9',
  cost: '#c56c23',
  value: '#9256c3',
  roas: '#b5476b',
  orders: '#01839c',
  clicks: '#199563',
  imps: '#356ed0',
  ctr: '#d99b12',
  position: '#526072',
  views: '#65bba6',
  carts: '#b7804a',
  checkout: '#cc7283',
  cartRate: '#537bdf',
  buyRate: '#9071cf',
  cpc: '#15846c',
  cpa: '#526072',
  cpm: '#e49845',
  cvr: '#9256c3',
});

export function trendColor(metric) {
  if (trendColorMap[metric]) return trendColorMap[metric];
  return stableColor(metric);
}

function stableIndex(value) {
  let hash = 0;
  for (const char of String(value)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % fallbackColors.length;
}

export function stableColor(value) {
  return fallbackColors[stableIndex(value)];
}

export function shareColor(value) {
  const key = String(value ?? '').trim();
  return shareColorMap[key] || stableColor(key);
}
