// Preserve calendar gaps. A lone reading needs a marker even in a long range.
export function pointStyle(values, marked = () => true, previous = false) {
  const isolated = (i) =>
    Number.isFinite(values[i]) && !Number.isFinite(values[i - 1]) && !Number.isFinite(values[i + 1]);
  const hasIsolated = values.some((_, i) => isolated(i));
  return {
    showSymbol: !previous || hasIsolated,
    showAllSymbol: hasIsolated,
    symbol: 'circle',
    symbolSize: hasIsolated
      ? (_, { dataIndex: i }) => isolated(i) ? 7 : !previous && marked(i) ? 5.5 : 0
      : 5.5,
    connectNulls: false,
  };
}

// Two nonnegative metrics use four rows with independent units. Include the
// comparison period in both scales and never show fractional item counts.
function pairedScales(lines, axes) {
  if (axes.length !== 2) return [];
  const peaks = [0, 0];
  for (const { values, axisIndex = 0 } of lines) {
    for (const v of values) {
      if (!Number.isFinite(v)) continue;
      if (v < 0) return []; // Let the chart engine place zero for mixed signs.
      peaks[axisIndex] = Math.max(peaks[axisIndex], v);
    }
  }
  return peaks.map((peak, i) => {
    const target = (peak || 1) / 4;
    const base = 10 ** Math.floor(Math.log10(target));
    const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * base >= target) * base;
    const interval = axes[i].integer ? Math.ceil(step) : step;
    return { min: 0, max: interval * 4, interval };
  });
}

// Distribute labels over actual samples, including both endpoints.
export function dateTicks(count, width, spacing) {
  if (count <= 1) return new Set([0]);
  const last = count - 1;
  const step = Math.max(1, Math.ceil(last * spacing / Math.max(1, width)));
  const intervals = Math.max(1, Math.floor(last / step));
  return new Set(Array.from({ length: intervals + 1 }, (_, i) => Math.round((i * last) / intervals)));
}

// Equal totals alone do not mean the trend lines coincide. Never offset data points.
export function periodsOverlap([current, previous]) {
  return !!previous && current.values.length === previous.values.length &&
    current.values.some(Number.isFinite) &&
    current.values.every((v, i) => v === previous.values[i]);
}

function comparisonTip(pairs, index, format, missing) {
  const [current, previous] = pairs[0];
  const cell = line => {
    const value = line.values[index];
    if (!line.labels[index]) return '—';
    return Number.isFinite(value) ? format(value, line.axisIndex ?? 0, line) : missing;
  };
  const heading = line => `<span>${line.previous ? '上期' : '本期'}<br>${line.labels[index] ?? '—'}</span>`;
  return `<div class="trend-comparison"><span>指标</span>${heading(current)}${heading(previous)}${
    pairs.map(([a, b]) => `<span style="color:${a.color || '#107962'}">● ${a.caption}</span><b>${cell(a)}</b><b>${cell(b)}</b>`).join('')
  }</div>`;
}

export function trendOptions(lines, {
  format, axis, integer = false, axes = [{ axis, integer }], missing = '无数据',
  panel, paired = axes.length > 1, relative = false,
}) {
  // Use the same denominator for a metric in both periods. Keep original values for tooltips.
  const peaks = new Map();
  if (relative) {
    for (const { metric, values } of lines) {
      let peak = peaks.get(metric) || 0;
      for (const value of values) if (Number.isFinite(value)) peak = Math.max(peak, Math.abs(value));
      peaks.set(metric, peak);
    }
  }
  const count = Math.max(...lines.map((line) => line.labels.length));
  const hasCurrent = lines.some(line => !line.previous);
  const pairs = lines.filter(line => !line.previous && line.caption)
    .map(line => [line, lines.find(old => old.previous && old.metric === line.metric)])
    .filter(([, old]) => old);
  // Consecutive equal-length periods can span different numbers of calendar months.
  const labels = Array.from({ length: count }, (_, i) => lines[0].labels[i] ?? `上期 ${lines[1].labels[i]}`);
  const years = new Set(labels.map((s) => s.replace(/^上期 /, '').slice(0, 4)));
  const dateLabel = (s) => s.replace(/\d{4}-\d{2}-\d{2}$/, (date) =>
    (years.size === 1 ? date.slice(5) : date.slice(2)).replaceAll('-', '/'));
  const grid = { left: 54, right: paired ? 54 : 40, bottom: 32, top: 15 };
  const spacing = labels.some((s) => dateLabel(s).length > 5) ? 84 : 62;
  const scales = pairedScales(lines, axes);
  if (relative) {
    const negative = lines.some(({ values }) => values.some((v) => Number.isFinite(v) && v < 0));
    scales[0] = { min: negative ? -1 : 0, max: 1, interval: negative ? 0.5 : 0.25 };
  }
  let width, ticks;
  const marked = (i) => {
    const next = (panel?.clientWidth || 720) - grid.left - grid.right;
    if (next !== width) {
      width = next;
      ticks = dateTicks(count, width, spacing);
    }
    return ticks.has(i);
  };
  return {
    grid,
    tooltip: {
      trigger: 'axis',
      confine: true,
      transitionDuration: 0,
      axisPointer: { type: 'line', snap: true, lineStyle: { color: '#90ada6', width: 1, type: 'solid' } },
      backgroundColor: '#fff',
      borderColor: '#e3e9e8',
      textStyle: { fontSize: 12, color: '#253d38' },
      formatter: (items) => pairs.length && items.length
        ? comparisonTip(pairs, items[0].dataIndex, format, missing)
        : items
          .map(({ marker, seriesIndex, dataIndex }) => {
            const { labels, values, name } = lines[seriesIndex];
            const value = values[dataIndex];
            if (!labels[dataIndex]) return '';
            return `${marker} ${name} · ${labels[dataIndex]}　<b>${Number.isFinite(value) ? format(value, lines[seriesIndex].axisIndex ?? 0, lines[seriesIndex]) : missing}</b>`;
          })
          .filter(Boolean)
          .join('<br>'),
    },
    xAxis: {
      type: 'category',
      data: labels,
      boundaryGap: count === 1,
      axisTick: { show: false, alignWithLabel: true },
      axisLine: { show: false, onZero: false },
      splitLine: { show: true, interval: marked, lineStyle: { color: '#f0f4f3' } },
      axisLabel: {
        interval: marked,
        align: 'center',
        color: '#647b77',
        fontSize: 11,
        margin: 12,
        hideOverlap: true,
        showMinLabel: true,
        showMaxLabel: true,
        formatter: dateLabel,
      },
    },
    yAxis: axes.map(({ axis, integer, color }, j) => ({
      type: 'value',
      alignTicks: j > 0 && !scales.length,
      ...scales[j],
      splitNumber: 4,
      minInterval: integer ? 1 : 0,
      axisLabel: { color: color || '#647b77', fontSize: 11, margin: 10, formatter: axis },
      splitLine: { show: j === 0, lineStyle: { color: '#e6eeec' } },
    })),
    series: lines.map(({ values, name, metric, previous = false, axisIndex = 0, color = '#107962' }) => ({
      yAxisIndex: axisIndex,
      name,
      type: 'line',
      data: relative ? values.map((v) => Number.isFinite(v) ? v / (peaks.get(metric) || 1) : null) : values,
      ...pointStyle(values, marked, previous && hasCurrent),
      smooth: 0.3,
      clip: false,
      z: previous ? 2 : 3,
      itemStyle: { color, borderColor: '#fff', borderWidth: 1.3 },
      lineStyle: {
        type: previous ? [6, 5] : 'solid', cap: 'round', join: 'round',
        width: previous && hasCurrent ? 2 : 2.5, opacity: previous && hasCurrent ? 0.86 : 1,
      },
      areaStyle: previous || axes.length > 1 || relative || lines.some((line) => line.metric !== metric)
        ? undefined
        : {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: '#159c7938' },
                { offset: 1, color: '#149c7903' },
              ],
            },
          },
    })),
  };
}

export function trendPeriod(saved, available, fallback = 'both') {
  if (!available) return 'current';
  return ['current', 'previous', 'both'].includes(saved) ? saved : fallback;
}

export function periodButtons(mode, available) {
  const choices = [['current', '本期'], ['previous', '上期'], ['both', '两期']];
  return `<div class="trend-period" role="group" aria-label="趋势图显示时段">${choices.map(([key, label]) => {
    const disabled = key !== 'current' && !available;
    const title = disabled ? '没有可对比的完整上期' : key === 'both' ? '同时显示本期和上期' : '仅显示' + label;
    return `<button type="button" data-period="${key}" aria-pressed="${key === mode}" title="${title}" ${disabled ? 'disabled' : ''}>${key === 'both' ? '' : '<i aria-hidden="true"></i>'}${label}</button>`;
  }).join('')}</div>`;
}

export function bindPeriods(root, select) {
  root.onclick = event => {
    const button = event.target.closest('button[data-period]');
    if (!button || button.disabled || button.getAttribute('aria-pressed') === 'true') return;
    for (const b of root.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
    select(button.dataset.period);
  };
}
