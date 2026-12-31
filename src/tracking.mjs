import { cutoff, days, shift, ranges, digest } from './google.mjs';
import { sources, attribution, googleRows, summarize, funnel } from './tracking-data.mjs';
import { parseBook, exportBook, tabs } from './tracking-xlsx.mjs';
import { thumbnail } from './product-images.mjs';
import { icon } from './art.mjs';
import { uiSettings } from './preferences.mjs';

const types = Object.keys(sources).map(Number);
const labels = [
  '会话数',
  '下单件数',
  '订单数',
  '转化率',
  '销售额',
  '曝光',
  '点击',
  'CTR',
  '花费',
  '广告订单',
  '广告销售额',
  '广告转化率',
  '点击均价',
  'ACOS',
  '广告费占比',
];
const stages = [
  '访问人数',
  '商品浏览人数',
  '加购人数',
  '发起结账人数',
  '购买人数',
  '商品浏览率',
  '浏览加购率',
  '加购结账率',
  '结账购买率',
  '浏览购买率',
  '整体加购率',
  '整体结账率',
  '整体购买率',
];
const digits = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }),
  usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const fmt = (v, k) =>
  v == null
    ? '—'
    : /率|占比|CTR|ACOS/.test(k)
      ? (v * 100).toFixed(2) + '%'
      : /额|花费|均价/.test(k)
        ? usd.format(v)
        : digits.format(v);
function matchProduct(book, r) {
  const options = book.base.filter((x) => x.spu === r.B);
  const exact = (options.length ? options : book.base).filter((x) => x.title && x.title === r.C);
  const product = exact.length === 1 ? exact[0] : options.length === 1 ? options[0] : null;
  return { ...r, A: product?.slug || '未匹配' };
}
// Use exact workbook handles, so two links sharing a style never inherit each other's SKUs.
export function trackingSearchIndex(history, inventory, variants) {
  const aliases = new Map();
  function add(slug, variant, sku, ...values) {
    if (!slug || slug === '未匹配') return;
    if (!aliases.has(slug)) aliases.set(slug, new Set());
    for (const value of [...values, variant, sku]) if (value) aliases.get(slug).add(value);
    if (variants && sku && sku !== '未标注') {
      if (!variants.has(slug)) variants.set(slug, new Map());
      variants.get(slug).set(sku, variant && variant !== '未标注' ? variant : '');
    }
  }
  for (const rows of history.values())
    for (const r of rows) add(r.A, r.D, r.E, r.B, r.C, r.H);
  for (const r of inventory || []) add(r.handle, r.variant, r.sku, r.title, r.variantId);
  return p => [p.spu, p.title, p.slug, ...(aliases.get(p.slug) || [])].join(' ').toLowerCase();
}
const normalizeSearch = value => value.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1');
export function trackingRowFilter(query) {
  const terms = normalizeSearch(query).trim().split(/\s+/);
  return text => terms.every(word => text.includes(word));
}
// Workbook extras can be strings. Keep raw ratios and money at full precision.
export function trackingNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = String(value ?? '').trim().replace(/^[$￥¥]\s*/, '').replace(/,/g, '');
  if (!raw) return null;
  const percent = raw.endsWith('%');
  const digits = percent ? raw.slice(0, -1).trim() : raw;
  if (!digits) return null;
  const n = Number(digits) / (percent ? 100 : 1);
  return Number.isFinite(n) ? n : null;
}
export function compareTracking(a, b, asc) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return asc ? a - b : b - a;
}
function bindTrackingSort(tbody, values, saved, save, traffic, metricCount) {
  const cells = Array.from(tbody.closest('table').tHead.rows[1].cells);
  const rows = values.map((keys, i) => ({ keys, row: tbody.rows[i] }));
  const sortable = cells.filter((cell, i) => {
    if (i === 0 || (traffic ? i >= 5 : i >= 2 && i < 2 + metricCount)) return true;
    if (['在售库存','在途库存','生产中','大类排名','小类排名','售价','评分','评论数'].includes(cell.textContent)) return true;
    return rows.some(r => r.keys[i] != null);
  });
  let order = sortable.some(c => c.cellIndex === saved?.column) && typeof saved.asc === 'boolean'
    ? saved : traffic ? null : { column: 0, asc: false };
  function sort() {
    for (const th of sortable) {
      const active = order?.column === th.cellIndex;
      th.setAttribute('aria-sort', active ? order.asc ? 'ascending' : 'descending' : 'none');
      const button = th.firstElementChild;
      button.querySelector('span').innerHTML = active
        ? icon(order.asc ? 'ArrowUp' : 'ArrowDown', 18)
        : icon('ChevronsUpDown', 14);
      button.title = active && !order.asc ? '升序排列' : active && traffic ? '恢复原表顺序' : '降序排列';
    }
    // Always start from the source order so ties are stable even after switching columns.
    const sorted = order ? [...rows].sort((a, b) =>
      compareTracking(a.keys[order.column], b.keys[order.column], order.asc)) : rows;
    const fragment = document.createDocumentFragment();
    for (const {row} of sorted) fragment.append(row);
    tbody.prepend(fragment);
    tbody.closest('.scroller').scrollTop = 0;
  }
  for (const th of sortable) {
    const column = th.cellIndex;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.trackSort = column;
    button.textContent = th.textContent;
    button.insertAdjacentHTML('beforeend', '<span aria-hidden="true"></span>');
    button.onclick = () => {
      const same = order?.column === column;
      order = traffic && same && order.asc ? null : { column, asc: same && !order.asc };
      sort();
      save(order);
    };
    th.replaceChildren(button);
  }
  sort();
}
function rowSearch(tbody, extraText) {
  // Search what is visible in the table without changing the data used by Excel.
  const entries = Array.from(tbody.rows, (row, i) => {
    const values = Array.from(row.cells, cell => cell.textContent);
    if (extraText) values.push(extraText(i));
    return { row, text: normalizeSearch(values.join(' ')) };
  });
  const empty = tbody.insertRow();
  empty.innerHTML = `<td colspan="${tbody.closest('table').tHead.rows[1].cells.length}"><span>没有匹配的记录</span></td>`;
  return (query, preview = false) => {
    const matches = trackingRowFilter(query);
    let visible = 0;
    for (const { row, text } of entries) {
      const found = matches(text);
      if (found) visible++;
      if (!preview) row.hidden = !found;
    }
    if (!preview) {
      empty.hidden = visible > 0;
      tbody.closest('.scroller').scrollTop = 0;
    }
    return visible;
  };
}
const searchBox = hint => `<label class="track-search">${icon('Search', 16)}<input type="search" id="trackSearch" placeholder="${hint}" aria-label="${hint}"></label>`;
function trackingDialog(root, title, content) {
  const dialog = document.createElement('dialog');
  dialog.className = 'track-picker';
  dialog.setAttribute('aria-labelledby', 'trackPickerTitle');
  dialog.innerHTML = `<div class="mtitle"><h2 id="trackPickerTitle">${title}</h2><button class="ghost" aria-label="关闭">${icon('X', 18)}</button></div>${content}`;
  root.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.querySelector('.mtitle button').onclick = () => dialog.close();
  dialog.showModal();
  return dialog;
}
function pickRange(root, start, end, first, last, apply) {
  const dialog = trackingDialog(root, '选择日期', `
    <form><div class="mbody"><div class="date-fields">
      <label>起始日期<input type="date" id="trackFrom" min="${start}" max="${end}" value="${first}" required></label>
      <span>至</span>
      <label>截止日期<input type="date" id="trackTo" min="${start}" max="${end}" value="${last}" required></label>
    </div></div>
    <div class="mfoot"><button type="button" class="ghost" id="trackRecent">近 7 天</button>
      <button type="button" class="ghost" id="trackAll">全部日期</button><div class="grow"></div>
      <button type="submit" class="primary">${icon('Check', 16)}应用</button></div></form>`);
  const from = dialog.querySelector('#trackFrom'), until = dialog.querySelector('#trackTo');
  const validate = () => until.setCustomValidity(from.value > until.value ? '截止日期不能早于起始日期' : '');
  from.oninput = until.oninput = validate;
  dialog.querySelector('#trackRecent').onclick = () => {
    dialog.close();
    apply({ last: 7 });
  };
  dialog.querySelector('#trackAll').onclick = () => {
    dialog.close();
    apply({ all: true });
  };
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    dialog.close();
    apply({ from: from.value, until: until.value });
  };
}
function findInSheet(root, { esc, query, search, products, history, inventory, selected, onFilter, onProduct }) {
  const dialog = trackingDialog(root, '搜索商品或表格', `
    ${searchBox('搜索款号、SKU、商品、规格、日期或数值')}
    <div class="track-results"></div>
    <div class="mfoot track-pick-actions">
      <button type="button" data-pick-all>全选商品</button>
      <button type="button" data-pick-none>全不选</button>
      <span data-pick-count></span>
      <button type="button" class="primary" data-pick-apply>${icon('Check', 16)}应用</button>
    </div>`);
  const input = dialog.querySelector('input'), list = dialog.querySelector('.track-results');
  const chosen = new Set((Array.isArray(selected) ? selected : selected ? [selected] : []).filter(Boolean));
  const variants = new Map();
  const index = trackingSearchIndex(history, inventory, variants);
  const entries = products.map(p => ({ p, text: normalizeSearch(index(p)) }));
  list.style.setProperty('--result-height', Math.max(185, entries.length * 90 + 45) + 'px');
  function variantLines(p, term) {
    const lines = [...(variants.get(p.slug) || [])].map(([sku, name]) => [name, sku].filter(Boolean).join('　'));
    const tokens = normalizeSearch(term).split(/\s+/).filter(Boolean);
    const matching = lines.filter(line => tokens.some(t => normalizeSearch(line).includes(t)));
    const visible = matching.length ? matching : lines.slice(0, 3);
    const more = !matching.length && lines.length > 3 ? `<small>共 ${lines.length} 个 SKU</small>` : '';
    return visible.map(line => `<small>${esc(line)}</small>`).join('') + more;
  }
  let visible = entries;
  function find(keepPosition = false) {
    const top = keepPosition === true ? list.scrollTop : 0;
    const term = input.value.trim();
    const matches = trackingRowFilter(term);
    const items = entries.filter(entry => matches(entry.text));
    visible = items;
    dialog.querySelector('[data-pick-all]').textContent = term ? '全选结果' : '全选商品';
    dialog.querySelector('[data-pick-all]').disabled = items.length === 0;
    const count = term ? search(term, true) : 0;
    const rowChoice = count
      ? `<button data-rows>${icon('TableProperties', 17)}<span>筛选本表</span>${count} 条${icon('ChevronRight', 15)}</button>`
      : !term && query ? `<button data-rows>${icon('RefreshCcw', 16)}显示全部记录</button>` : '';
    const heading = items.length ? `<div class="track-result-title">选择商品（${items.length}）</div>` : '';
    list.innerHTML = rowChoice + heading + items.map(({ p }) =>
      `<button data-slug="${esc(p.slug)}" title="${esc(p.slug)}" aria-pressed="${chosen.has(p.slug)}">${thumbnail(p.slug, esc)}<span>${esc(p.title || p.slug)}<small>SPU ${esc(p.spu)}　${esc(p.slug)}</small>${variantLines(p, term)}</span><i class="track-check${chosen.has(p.slug) ? ' checked' : ''}" aria-hidden="true">${chosen.has(p.slug) ? icon('Check', 14) : ''}</i></button>`
    ).join('') || '<p role="status">没有匹配的商品或记录</p>';
    list.scrollTop = top;
    dialog.querySelector('[data-pick-count]').textContent = chosen.size ? `已选 ${chosen.size} 个商品` : '未选择商品';
  }
  input.value = query;
  input.oninput = find;
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      dialog.close();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const rows = list.querySelector('[data-rows]');
      const results = list.querySelectorAll('[data-slug]');
      if (rows) rows.click();
      else if (results.length === 1 && input.value.trim()) results[0].click();
    }
  };
  list.onclick = e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-rows')) {
      dialog.close();
      onFilter(input.value.trim());
      return;
    }
    const value = button.dataset.slug;
    if (!value) return;
    if (chosen.has(value)) chosen.delete(value);
    else chosen.add(value);
    find(true);
    list.querySelector(`[data-slug="${CSS.escape(value)}"]`)?.focus({ preventScroll: true });
  };
  dialog.querySelector('[data-pick-all]').onclick = () => {
    visible.forEach(({ p }) => chosen.add(p.slug));
    find(true);
  };
  dialog.querySelector('[data-pick-none]').onclick = () => {
    chosen.clear();
    find(true);
  };
  dialog.querySelector('[data-pick-apply]').onclick = () => {
    dialog.close();
    onProduct([...chosen]);
  };
  find();
  input.focus();
  input.select();
}
const key = (type, d) => `tracking:${type === 12 ? 2 : 1}:${type}:${d}`;
// The daily sheets can start on different days. Keep the full history selectable in every tab.
const trackingStart = book => Object.values(book.starts).sort()[0];
export function trackingRange(book, end, period) {
  const start = trackingStart(book);
  const valid = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
    d >= start && d <= end && Number.isFinite(Date.parse(d)) && shift(d, 0) === d;
  if (valid(period?.from) && valid(period?.until) && period.from <= period.until)
    return { start, first: period.from, last: period.until };
  const recent = shift(end, -6);
  return { start, first: period?.all === true || recent < start ? start : recent, last: end };
}
export async function fillTracking(book, end, { storage, google, shop, progress, cacheOnly, recheckRecent }, force = false) {
  const data = {},
    issues = [],
    coverage = [],
    warnings = new Set(),
    settledThrough = cutoff();
  let failed = false;
  let ga, shopApi;
  const earliest = trackingStart(book);
  // The original Excel template also requires a full week and month of product data.
  const productStart = [earliest, shift(end, -6), end.slice(0, 8) + '01'].sort()[0];
  for (const type of types) {
    const start = [6, 8, 9].includes(type) ? productStart : earliest;
    // Legacy channel rows cannot establish distinct user counts. Keep them in the
    // workbook, but only use verified daily totals in the funnel.
    const manual = type === 12 ? new Map() : book.manual[type];
    const dates = days(start, end),
      wanted = dates.filter((d) => !manual.has(d)),
      settled = new Set(manual.keys());
    const all = (data[type] = new Map(manual));
    if (type === 12) for (const d of dates) if (book.funnelDays?.has(d)) all.set(d, book.funnelDays.get(d));
    const cached = await storage(wanted.map((d) => key(type, d)));
    const add = (d, rows, warning) => {
      all.set(d, type === 6 ? rows.map((r) => matchProduct(book, r)) : rows);
      if (warning) warnings.add(sources[type]);
    };
    await Promise.all(
      cached.map(async (c, i) => {
        const date = wanted[i];
        if (!Array.isArray(c?.rows) || c.date !== date || c.hash !== (await digest(JSON.stringify(c.rows))))
          return;
        add(date, c.rows, c.warning);
        // Startup, hourly and manual refreshes recheck provisional dates.
        // Gap-only checks wait for the normal cutoff. Failed reads retain the old rows.
        if (!force && (!c.provisional || (!recheckRecent && date > settledThrough))) settled.add(date);
      }),
    );
    for (const [a, b] of cacheOnly ? [] : ranges(start, end, settled)) {
      progress(`${sources[type]}　${a} 至 ${b}`);
      try {
        let res;
        if (type < 7) {
          if (!shop?.connected) throw Error('请连接 Shopify');
          shopApi ??= shop.trackingApi();
          res = { rows: await attribution(await shopApi, type, a, b) };
        } else {
          ga ??= google();
          res = await googleRows(await ga, type, a, b);
        }
        const grouped = new Map(days(a, b).map((d) => [d, []]));
        for (const row of res.rows) {
          if (
            !grouped.has(row.date) ||
            Object.values(row).some((v) => typeof v === 'number' && !Number.isFinite(v))
          )
            throw Error('日期或数值异常');
          grouped.get(row.date).push(row);
        }
        const writes = await Promise.all(
          [...grouped].map(async ([date, rows]) => [
            key(type, date),
            {
              date,
              rows,
              hash: await digest(JSON.stringify(rows)),
              warning: res.warning,
              provisional: type >= 7 && date > settledThrough,
            },
          ]),
        );
        await storage([], writes);
        for (const [date, rows] of grouped) add(date, rows, res.warning);
      } catch (e) {
        failed = true;
        issues.push(sources[type] + ' · ' + e.message);
        break;
      }
    }
    coverage.push({
      name: sources[type],
      total: dates.length,
      manual: dates.length - wanted.length,
      api: wanted.filter((d) => all.has(d) && all.get(d) !== book.funnelDays?.get(d)).length,
      imported:
        type === 12 ? dates.filter((d) => all.has(d) && all.get(d) === book.funnelDays?.get(d)).length : 0,
      missing: wanted.filter((d) => !all.has(d)),
    });
  }
  const unmatched = [...data[6].values()].flat().filter((r) => r.A === '未匹配' && Number(r.Q) > 0).length;
  if (unmatched) issues.push(`${unmatched} 条商品记录未匹配链接，请核对 Base 映射`);
  if (warnings.size) issues.push([...warnings].join('、') + ' 有 GA4 阈值、采样或合并提示');
  return { data, coverage, issues, failed };
}
function deliver(bytes, end, partial) {
  const name = `独立站追踪表_${end}_${partial ? '部分数据' : '更新副本'}.xlsx`;
  const mac = window.webkit?.messageHandlers?.saveXLSX;
  if (mac || (window.__desktop && window.chrome?.webview)) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 24576)
      text += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
    if (mac) mac.postMessage({ name, xlsx: text });
    else window.chrome.webview.postMessage(JSON.stringify({ name, xlsx: text }));
    return;
  }
  const url = URL.createObjectURL(
      new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    ),
    link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function readBoundBook() {
  const mac = window.webkit?.messageHandlers?.teamResource;
  if (mac) {
    const { name, workbook } = await mac.postMessage('trackingImport');
    return { name, bytes: Uint8Array.from(atob(workbook), (c) => c.charCodeAt(0)) };
  }
  const bridge = window.chrome.webview;
  return new Promise((resolve, reject) => {
    const done = (data) => {
      clearTimeout(timer);
      bridge.removeEventListener('message', receive);
      if (!data?.trackingImport) return reject(Error('无法读取绑定的副本，请重新选择原表。'));
      resolve({
        name: data.trackingImport,
        bytes: Uint8Array.from(atob(data.workbook), (c) => c.charCodeAt(0)),
      });
    };
    const receive = ({ data }) => {
      if (data?.trackingImport !== undefined) done(data);
    };
    const timer = setTimeout(() => done(), 10000);
    bridge.addEventListener('message', receive);
    bridge.postMessage(JSON.stringify({ trackingImport: 'read' }));
  });
}
export function tracking(deps) {
  const { storage } = deps;
  const searches = new Map();
  const sorts = new Map();
  const view = uiSettings('tracking');
  // Workbook indexes stay fixed for import/export. Sheet 3 has its own sidebar entry.
  const originalTabs = [1, 2, 4];
  const handles = page => page === 'tracking' || page === 'productTraffic';
  const currentTab = () => document.body.dataset.page === 'productTraffic' ? 3 : originalTab;
  function remember() {
    view.save({ tab: originalTab, period, trafficSelection, searches: Object.fromEntries(searches), sorts: Object.fromEntries(sorts),
      product: book.chosen[2], funnel: book.chosen[4] });
  }
  let template,
    book,
    report,
    originalTab = 1,
    trafficSelection = null,
    end,
    message = '',
    error = '',
    failed = false,
    busy = false,
    loading = false,
    root,
    esc,
    rangeButton,
    period;
  const $ = (s) => root?.querySelector(s);
  const active = () => root?.isConnected && handles(document.body.dataset.page);
  function progress(msg) {
    message = msg;
    if (active() && $('#trackStatus')) $('#trackStatus').textContent = msg;
  }
  async function loadBook(file, until) {
    const [saved, skip] = file ? [] : await storage(['trackingBook', 'skipImport']);
    const next = file
      ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
      : saved || (deps.importEnabled && !skip ? await readBoundBook() : null);
    if (!next) return;
    const parsed = next.parsedV3 || parseBook(next.bytes);
    if (Object.values(parsed.starts).some((d) => d > until)) throw Error('原表开始日期晚于美西昨天');
    // Stage the preview first. Commit workbook and images in one IndexedDB transaction.
    const candidate = await fillTracking(parsed, until, { ...deps, cacheOnly: true });
    const writes = next.parsedV3 ? [] : [
      ['trackingBook', { name: next.name, bytes: next.bytes, parsedV3: parsed }],
      ['skipImport', true],
    ];
    const changedImages = await deps.storeTrackingBook(parsed.products, writes, !!file);
    end = until;
    report = candidate;
    template = next;
    book = parsed;
    searches.clear();
    const prefs = file ? { sorts: Object.fromEntries(sorts) } : view.saved;
    if (originalTabs.includes(prefs.tab)) originalTab = prefs.tab;
    // Null follows the full catalog, while an explicit empty selection stays empty.
    const productSlugs = new Set(book.products.map(p => p.slug));
    trafficSelection = Array.isArray(prefs.trafficSelection)
      ? prefs.trafficSelection.filter(slug => productSlugs.has(slug)) : null;
    for (const [page, value] of [[2, prefs.product], [4, prefs.funnel]]) {
      const values = Array.isArray(value) ? value : value ? [value] : [];
      const valid = values.filter((slug) => book.base.some(p => p.slug === slug));
      if (valid.length || (Array.isArray(value) && !value.length))
        book.chosen[page] = valid.length === 1 ? valid[0] : valid;
    }
    sorts.clear();
    for (const page of [1,2,3,4]) {
      if (typeof prefs.searches?.[page] === 'string') searches.set(page, prefs.searches[page]);
      if (prefs.sorts?.[page]) sorts.set(page, prefs.sorts[page]);
    }
    period = prefs.period ?? { from: prefs.from, until: prefs.until };
    if (file) remember();
    window.__local?.refreshCodes?.();
    if (changedImages && !active()) window.__local?.refreshImages?.();
    render();
  }
  async function preview() {
    loading = true;
    try {
      await loadBook(null, shift(cutoff(), 3));
    } catch (e) {
      failed = true;
      error = e.message || '无法读取原表';
    } finally {
      loading = false;
      render();
      deps.lock();
    }
  }
  async function refresh(file, force = false, recheckRecent = false) {
    if (busy || loading || deps.blocked() || (!file && !book)) {
      render();
      return;
    }
    busy = true;
    const previous = template;
    error = '';
    deps.lock();
    progress(file ? '正在核对原表结构…' : '正在补齐数据…');
    render();
    try {
      const until = shift(cutoff(), 3);
      if (file) await loadBook(file, until);
      report = await fillTracking(book, until, { ...deps, progress, recheckRecent }, force);
      end = until;
      window.__local?.refreshCodes?.();
      failed = report.failed;
      const gaps = report.coverage.reduce((s, c) => s + c.missing.length, 0);
      message = gaps ? `还缺 ${gaps} 份日报，已保留可用数据` : '六项来源已齐全';
      error = report.issues.join('　');
    } catch (e) {
      const retained = file && previous && template === previous;
      if (!retained) failed = true;
      message = '';
      error = (retained ? '更换失败，已保留原表。' : '') + (e.message || '原表无法读取，请选择未加密的 .xlsx 文件。');
    } finally {
      busy = false;
      deps.lock();
      render();
    }
  }
  function render() {
    if (!active()) return;
    window.__local?.fresh?.();
    const disabled = busy || loading || deps.blocked() ? 'disabled' : '';
    const tab = currentTab(),
      traffic = tab === 3,
      steps = tab === 4;
    const metrics = steps ? stages : traffic ? labels.slice(0, 14) : labels;
    const extra =
      tab === 1
        ? ['在售库存', '在途库存', '生产中']
        : tab === 2
          ? [
              '大类排名',
              '小类排名',
              '售价',
              '评分',
              '评论数',
              '优惠券',
              '促销形式',
              '在售库存',
              '在途库存',
              '生产中',
              '1',
              '2',
              '3',
              '4',
              '5',
              '分析与优化',
            ]
          : [];
    const { start, first, last } = book ? trackingRange(book, end, period) : {};
    const dateText = !first ? '' : first.replaceAll('-', '/') + (first === last ? '' : ' – ' +
      (first.slice(0, 4) === last.slice(0, 4) ? last.slice(5) : last).replaceAll('-', '/'));
    if (rangeButton) {
      rangeButton.hidden = !report;
      rangeButton.setAttribute('aria-label', '选择日期，' + dateText);
      rangeButton.innerHTML = icon('CalendarDays', 16) + dateText + icon('ChevronDown', 14);
      rangeButton.onclick = () => pickRange(root, start, end, first, last, selection => {
        period = selection;
        render();
      });
    }
    const headings = traffic
      ? ['年份', 'Handle', '商品名称', 'SPU', '图片', '排序', ...metrics]
      : ['日期', '星期', ...metrics, ...extra];
    const groups = traffic
      ? [
          ['商品资料', 6],
          [dateText ? `${dateText} · 销售` : '销售', 5],
          [dateText ? `${dateText} · 广告` : '广告', 9],
        ]
      : steps
        ? [
            ['日期', 2],
            ['转化漏斗', 5],
            ['转化率', 8],
          ]
        : [
            ['日期', 2],
            [tab === 1 ? '店铺表现' : '单品表现', 5],
            ['广告表现', 10],
            ...(tab === 1
              ? [['库存', 3]]
              : [
                  ['商品信息', 7],
                  ['库存', 3],
                  ['运营记录', 6],
                ]),
          ];
    const bands = groups.map(([name, n]) => `<th colspan="${n}" scope="colgroup">${name}</th>`).join('');
    const tabsBar = traffic ? '' : `<div class="tabs trackTabs">${originalTabs.map(id => `<button class="tab" data-track="${id}" aria-pressed="${id === tab}">${tabs[id - 1]}</button>`).join('')}</div>`;
    root.innerHTML = `${tabsBar}<section class="list trackList"><div class="trackHead"><div class="trackFilter"></div><small role="status" id="trackStatus">${esc(loading ? '正在读取原表…' : busy || !template || report?.coverage.some((c) => c.missing.length) ? message : '')}</small>
      <div class="track-actions"><input type="file" id="trackFile" accept=".xlsx" hidden><button id="trackImport" ${disabled} class="${template ? '' : 'primary'}">${template ? '更换原表' : '选择原表'}</button>${template ? `<button class="primary" id="trackExport" ${disabled || (!report ? 'disabled' : '')}>导出 Excel</button>` : ''}</div>
    </div>${error ? `<div class="trackError">${esc(error)}</div>` : ''}<div class="scroller"><table><thead><tr class="trackBands">${bands}</tr><tr>${headings.map((k) => `<th>${k}</th>`).join('')}</tr></thead><tbody></tbody></table></div></section>`;
    for (const btn of root.querySelectorAll('[data-track]'))
      btn.onclick = () => {
        originalTab = Number(btn.dataset.track);
        render();
      };
    $('#trackImport').onclick = () => $('#trackFile').click();
    $('#trackFile').onchange = (e) => {
      const f = e.target.files[0];
      if (f) {
        if (f.size > 30000000) {
          error = '原表不能超过 30 MB';
          render();
          return;
        }
        if (!busy && !deps.blocked()) refresh(f);
      }
    };
    if (!template) {
      $('.trackList').classList.add('track-empty');
      if (!loading && !busy && !error) $('#trackStatus').textContent = '导入追踪表（.xlsx）后查看数据';
      return;
    }
    $('#trackExport').onclick = async () => {
      const partial = report.coverage.some((c) => c.missing.length);
      if (partial && !confirm('部分日期尚未补齐。缺失的来源和依赖它的结果会留空，是否导出部分数据？')) return;
      busy = true;
      deps.lock();
      render();
      const old = message;
      progress('正在生成 Excel 副本…');
      try {
        await new Promise((resolve) => setTimeout(resolve, 30));
        deliver(exportBook(template.bytes, book, report.data, end), end, partial);
      } catch (e) {
        error = e.message;
      } finally {
        busy = false;
        message = old;
        deps.lock();
        render();
      }
    };
    if (!report) return;
    const { coverage, data } = report;
    const details = `<details class="trackInfo"><summary>原表与同步明细</summary><p>${esc(template.name)}</p><div>${coverage.map((c) => `<span>${c.name}　原表 ${c.manual + c.imported} 天，接口 ${c.api} 天${c.missing.length ? `，缺 ${c.missing.length} 天，首缺 ${c.missing[0]}` : ''}</span>`).join('')}</div><p>原表已有来源日期优先，漏斗单独去重。新补店铺广告按美西小时合并，链接广告按美西前日 21:00 至当日 20:59:59 统计。最近 3 天 Google 数据可能修订。销量按下单件数统计。单品销售额取毛销售额，广告销售额取 Google Ads 最后点击的净销售额。库存、排名、评论与运营备注仅显示原表已有值，切换单品后留空。外部链接和已有公式错误需人工核对。</p><button id="trackRecheck" ${disabled}>重新核对接口数据</button></details>`;
    root.insertAdjacentHTML('beforeend', details);
    $('#trackRecheck').onclick = () => {
      if (confirm('重新读取接口补录数据及全部漏斗日期？原表明细保持不变。')) refresh(null, true);
    };
    const filter = $('.trackFilter'),
      products = traffic ? book.products : book.base,
      slug = traffic ? trafficSelection ?? products.map(p => p.slug) : book.chosen[tab],
      selected = Array.isArray(slug) ? slug : slug ? [slug] : [];
    const emptySelection = tab !== 1 && !selected.length;
    const visibleSlugs = traffic && trafficSelection ? new Set(selected) : null;
    const links = visibleSlugs ? products.filter(p => visibleSlugs.has(p.slug)) : products;
    const dates = emptySelection ? [] : days(first, last);
    const current = selected.length === 1 ? products.find(p => p.slug === selected[0]) : null;
    const caption = traffic && !visibleSlugs ? '' : current
      ? [current.spu, current.title || current.slug].join('　')
      : selected.length > 1 ? `已选 ${selected.length} 个商品` : '';
    const hint = emptySelection ? '选择商品' : '搜索商品、SKU 或表格内容';
    filter.innerHTML = `
      <div class="track-find">
        <button id="trackProduct" aria-haspopup="dialog" aria-label="搜索商品或表格">${icon('Search', 16)}<span></span></button>
        <button id="trackClear" aria-label="清除表内搜索" hidden>${icon('X', 14)}</button>
      </div>`;
    filter.insertAdjacentHTML('beforeend', '<small id="trackCount" role="status"></small>');

    const cell = (v) => `<td title="${esc(v ?? '')}">${esc(v ?? '—')}</td>`;
    const numbers = (values) => metrics.map((k, i) => `<td>${fmt(values[i], k)}</td>`).join('');
    const tbody = $('.trackList tbody');
    const sortValues = [];
    tbody.innerHTML = traffic
      ? links
          .map((p) => {
            const values = summarize(data, dates, p.slug);
            sortValues.push([p.year, null, null, p.spu, null, p.sort, ...values].map(trackingNumber));
            return `<tr>${[p.year, p.slug, p.title, p.spu].map(cell).join('')}<td>${thumbnail(p.slug, esc) || (p.picture ? `<img alt="商品图" loading="lazy" width="42" height="42" src="${esc(p.picture)}">` : '')}</td>${cell(p.sort)}${numbers(values)}</tr>`;
          })
          .join('')
      : dates
          .reverse()
          .map((d) => {
            const values = steps ? funnel(data, d, slug) : summarize(data, [d], slug);
            const cached = tab === 2 && (Array.isArray(slug) || slug !== book.originalSlug) ? null : book.extras[tab]?.get(d);
            sortValues.push([Date.parse(d), null, ...values, ...extra.map((_, i) => cached?.[i])].map(trackingNumber));
            return `<tr>${cell(d)}${cell('周' + '日一二三四五六'[new Date(d).getUTCDay()])}${numbers(values)}${extra.map((_, i) => cell(cached?.[i])).join('')}</tr>`;
          })
          .join('');
    const aliases = traffic && trackingSearchIndex(data[6], deps.shop?.inv?.rows);
    const search = rowSearch(tbody, traffic && (i => aliases(links[i])));
    bindTrackingSort(tbody, sortValues, sorts.get(tab), order => {
      if (order) sorts.set(tab, order);
      else sorts.delete(tab);
      remember();
    }, traffic, metrics.length);
    if (emptySelection) tbody.querySelector('td span').textContent = '请先选择商品';
    const applySearch = query => {
      searches.set(tab, query);
      remember();
      const count = search(query);
      $('#trackCount').textContent = query.trim() ? `${count} 条` : traffic ? `${count} 条链接` : '';
      const button = $('#trackProduct');
      const text = [query, caption].filter(Boolean).join(' · ') || hint;
      button.title = text;
      button.querySelector('span').textContent = text;
      button.classList.toggle('has-value', !!(query || caption));
      const clear = $('#trackClear');
      clear.hidden = !query && !visibleSlugs;
      clear.setAttribute('aria-label', query ? '清除表内搜索' : '显示全部商品');
    };
    const query = searches.get(tab) || '';
    $('#trackClear').onclick = () => {
      if (searches.get(tab)) return applySearch('');
      trafficSelection = null;
      render();
    };
    $('#trackProduct').onclick = () => findInSheet(root, {
      esc, query: searches.get(tab) || '', search, products, selected,
      history: data[6], inventory: deps.shop?.inv?.rows,
      onFilter: applySearch,
      onProduct: value => {
        if (traffic) {
          trafficSelection = value.length === products.length ? null : value;
          searches.delete(tab);
        } else {
          // Store totals cannot be attributed to one SKU. Open the single-link sheet.
          if (tab === 1 && !value.length) return;
          originalTab = tab === 1 ? 2 : tab;
          book.chosen[originalTab] = value.length === 1 ? value[0] : value;
          searches.delete(originalTab);
        }
        render();
      },
    });
    applySearch(query);
    $('.trackInfo').insertAdjacentHTML(
      'beforeend',
      `<p>${steps ? '按天、商品链接和事件统计 GA4 去重活跃用户。' : tab === 1 ? '广告订单与销售额取 Shopify 最后点击归因。' : '链接广告按美西前日 21:00 至当日 20:59:59 统计。广告订单与销售额取 Shopify 最后点击归因。'}　— 表示缺数据或比率无分母。筛选仅用于预览，导出包含全部日期和所有工作表。</p>`,
    );
  }
  return {
    handles,
    trafficTitle: tabs[2],
    get productBase() {
      return book?.base;
    },
    get productHistory() {
      return report?.data[6];
    },
    get cutoffInfo() {
      if (!report) return null;
      const tab = currentTab();
      const scope = tab === 1 ? [5, 6, 7] : tab === 4 ? [12] : [6, 8, 9];
      const { first, last: date } = trackingRange(book, end, period);
      const available = (type) =>
        [...report.data[type].keys()]
          .filter((d) => d >= first && d <= date)
          .sort()
          .at(-1);
      const dates = scope.map(available);
      return {
        date: dates.every(Boolean) ? dates.sort()[0] : null,
        link: scope.includes(8),
        gaps: scope.some((type) => report.coverage[types.indexOf(type)].missing.some((d) => d >= first && d <= date)),
      };
    },
    get rawTables() {
      if (!report) return [];
      return types.map((type) => ({
        type: `tracking${type}`,
        title: sources[type],
        dates: [...report.data[type].keys()].sort(),
        read(dates) {
          return dates.flatMap((date) =>
            (report.data[type].get(date) || []).map((row) => ({
              date,
              origin: (
                type === 12
                  ? report.data[type].get(date) === book.funnelDays?.get(date)
                  : book.manual[type].has(date)
              )
                ? '原表'
                : '接口',
              ...row,
            })),
          );
        },
      }));
    },
    get busy() {
      return busy;
    },
    get failed() {
      return failed;
    },
    get hasGaps() {
      return report?.coverage.some((c) => c.missing.length);
    },
    preview,
    refresh,
    render,
    view(el, escape, button) {
      root = el;
      esc = escape;
      rangeButton = button;
      render();
    },
  };
}
