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
