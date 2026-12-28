// Preserve calendar gaps. A lone reading needs a marker even in a long range.
export function pointStyle(values) {
  const isolated = (i) =>
    Number.isFinite(values[i]) && !Number.isFinite(values[i - 1]) && !Number.isFinite(values[i + 1]);
  const short = values.length <= 7;
  return {
    showSymbol: short || values.some((_, i) => isolated(i)),
    showAllSymbol: true,
    symbol: 'circle',
    symbolSize: short ? 7 : (_, { dataIndex }) => (isolated(dataIndex) ? 7 : 0),
    connectNulls: false,
  };
}

export function trendOptions(lines, { format, axis, integer = false, axes = [{ axis, integer }], missing = '无数据' }) {
  const count = Math.max(...lines.map((line) => line.labels.length));
  // Consecutive equal-length periods can span different numbers of calendar months.
  const labels = Array.from({ length: count }, (_, i) => lines[0].labels[i] ?? `上期 ${lines[1].labels[i]}`);
  const years = new Set(labels.map((s) => s.slice(0, 4)));
  return {
    grid: { left: 8, right: 14, bottom: 8, top: 16, containLabel: true },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: '#fff',
      borderColor: '#e3e9e8',
      textStyle: { fontSize: 12, color: '#253d38' },
      formatter: (items) =>
        items
          .map(({ marker, seriesIndex, dataIndex }) => {
            const { labels, values, name } = lines[seriesIndex];
            const value = values[dataIndex];
            if (!labels[dataIndex]) return '';
            return `${marker} ${name} · ${labels[dataIndex]}　<b>${Number.isFinite(value) ? format(value, lines[seriesIndex].axisIndex ?? 0) : missing}</b>`;
          })
          .filter(Boolean)
          .join('<br>'),
    },
    xAxis: {
      type: 'category',
      data: labels,
      boundaryGap: count === 1,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: {
        color: '#647b77',
        fontSize: 11,
        margin: 12,
        hideOverlap: true,
        showMinLabel: true,
        showMaxLabel: true,
        formatter: (s) =>
          /^\d{4}-\d{2}-\d{2}$/.test(s)
            ? (years.size === 1 ? s.slice(5) : s.slice(2)).replaceAll('-', '/')
            : s,
      },
    },
    yAxis: axes.map(({ axis, integer, color }, j) => ({
      type: 'value',
      splitNumber: 4,
      minInterval: integer ? 1 : 0,
      axisLabel: { color: color || '#647b77', fontSize: 11, formatter: axis },
      splitLine: { show: j === 0, lineStyle: { type: 'dashed', color: '#e4ece9' } },
    })),
    series: lines.map(({ values, name, previous = false, axisIndex = 0, color = '#107962' }) => ({
      yAxisIndex: axisIndex,
      name,
      type: 'line',
      data: values,
      ...pointStyle(values),
      z: previous ? 2 : 3,
      itemStyle: { color },
      lineStyle: { type: previous ? 'dashed' : 'solid', width: previous ? 1.7 : 2.4, opacity: previous ? 0.7 : 1 },
      areaStyle: previous || axes.length > 1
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
