import { groupBy } from './data.mjs';

// Each Ads view describes a separate population. Group within a view only.
export const breakdowns = {
  hour: ['hour', 'region', 'placement'],
  term: ['term', 'age', 'gender'],
};

// Use the same population for summary, details, comparison and heatmap.
export function breakdownRows(reports, key, group) {
  if (!group) return reports[key] || [];
  if (key === 'placement') return [];
  return reports[{ hour: 'adGroup', region: 'groupRegion' }[key] || key] || [];
}

export function adOptions(lists, camp, selected) {
  const campaigns = new Set(camp ? [camp] : []);
  const groups = new Set(selected ? [selected] : []);
  for (const list of lists) {
    for (const r of list || []) {
      if (r.camp) campaigns.add(r.camp);
      if (r.adGroup && r.adGroup !== '未提供广告组' && (!camp || r.camp === camp)) groups.add(r.adGroup);
    }
  }
  return { campaigns: [...campaigns].sort(), availGroups: [...groups].sort() };
}

export const distributionMetrics = ['imps', 'clicks', 'ctr', 'cost', 'orders', 'value', 'roas'];

export function hourMetrics(saved) {
  const keys = distributionMetrics.filter(k => Array.isArray(saved.hourMetrics) && saved.hourMetrics.includes(k));
  if (keys.length) return keys;
  if (saved.adMetric !== 'imps' && distributionMetrics.includes(saved.adMetric)) return [saved.adMetric];
  return ['imps', 'clicks'];
}

// Aggregate once across all dates before pagination, including the denominators of CTR and ROAS.
export function hourlyData(active) {
  const totals = new Map(groupBy(active, ['hour']).map(({ labels, a }) => [labels[0], a]));
  return Array.from({ length: 24 }, (_, h) => {
    const label = String(h).padStart(2, '0') + ':00';
    return { label, values: totals.get(label) || {} };
  });
}

export function adChartData(active, key, metric) {
  const points = groupBy(active, [key]).map(({ labels, a }) => ({ label: labels[0], value: a[metric] }))
    .filter(({ value }) => Number.isFinite(value));
  points.sort((a, b) => b.value - a.value || String(a.label).localeCompare(String(b.label), 'zh-CN'));
  return { points: points.slice(0, 5), ranked: points.length > 5 };
}
