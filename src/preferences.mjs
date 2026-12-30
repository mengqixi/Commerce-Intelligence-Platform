// Invalid UI preferences must never stop the dashboard from opening its reports.
export function preference(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function dateRange(dates, period) {
  const from = dates.indexOf(period?.from), to = dates.indexOf(period?.to);
  if (from >= 0 && to >= from) return { from, to };
  const last = Number.isSafeInteger(period?.last) && period.last > 0 ? period.last : 28;
  return { from: period?.all === true ? 0 : Math.max(0, dates.length - last), to: dates.length - 1 };
}

// Only named view settings belong here. Never serialize application state or API responses.
export function uiSettings(name, prefix = window.__local?.keyName || 'mqx-local-v1') {
  const key = prefix + '-ui-' + name;
  const saved = preference(key);
  return {
    saved: saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {},
    save(value) {
      try { localStorage.setItem(key, JSON.stringify(value)); }
      catch { return false; }
      return true;
    },
    clear() {
      try { localStorage.removeItem(key); } catch {}
    },
  };
}
export const pageLength = (value, fallback) => [10, 20, 25, 50, 100].includes(value) ? value : fallback;
export function savedRange(dates, from, to) {
  if (!dates.length || !dates[from] || !dates[to] || to < from) return;
  return to === dates.length - 1
    ? (from === 0 ? { all: true } : { last: to - from + 1 })
    : { from: dates[from], to: dates[to] };
}
