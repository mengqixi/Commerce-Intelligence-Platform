const fallbackColors = ['#15846c', '#537bdf', '#9071cf', '#e49845', '#298da6', '#cc7283', '#8b9889', '#526072', '#b7804a', '#65bba6', '#bac6ce'];

export const trendColorMap = Object.freeze({
  sales: '#107962',
  buys: '#496ac9',
  cost: '#c56c23',
  value: '#9256c3',
  roas: '#b5476b',
  orders: '#01839c',
  clicks: '#756f23',
  imps: '#298da6',
  ctr: '#e49845',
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
