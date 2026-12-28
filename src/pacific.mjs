export const PT = 'America/Los_Angeles';
export const adsZone = 'America/New_York';
export const shift = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const zone = (timeZone) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
  });
const east = zone(adsZone);
export const west = zone(PT);
export const todayPT = () => west.format(new Date()).slice(0, 10);

// The coasts switch daylight saving time at different instants.
function accountHour(day, h) {
  const ms = Date.parse(day) + (h + 4) * 3600000;
  return Number(east.format(ms).slice(11, 13)) === h ? ms : ms + 3600000;
}
export const pacific = (day, h) => west.format(accountHour(day, h));

// Daily Ads totals cover the interval ending just before the next account midnight.
export const endDate = (date, accountDay = false) => accountDay
  ? west.format(accountHour(shift(date, 1), 0) - 1000) + ':59'
  : date + ' 23:59:59';
export const adsRange = (from, to) => `美西 ${pacific(from, 0)} 至 ${endDate(to, true)}`;
