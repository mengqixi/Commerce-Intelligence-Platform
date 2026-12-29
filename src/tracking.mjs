import { cutoff, days, shift, ranges, digest } from './google.mjs';
import { sources, attribution, googleRows, summarize, funnel, periods } from './tracking-data.mjs';
import { parseBook, exportBook, tabs } from './tracking-xlsx.mjs';
import { thumbnail } from './product-images.mjs';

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
const key = (type, d) => `tracking:${type === 12 ? 2 : 1}:${type}:${d}`;
export async function fillTracking(book, end, { storage, google, shop, progress, cacheOnly, recheckRecent }, force = false) {
  const data = {},
    issues = [],
    coverage = [],
    warnings = new Set(),
    settledThrough = cutoff();
  let failed = false;
  let ga, shopApi;
  const earliest = [book.starts[1], book.starts[2]].sort()[0];
  const productStart = [book.starts[2], shift(end, -6), end.slice(0, 8) + '01'].sort()[0];
  for (const type of types) {
    const start =
      type === 12
        ? book.starts[4]
        : [5, 7].includes(type)
          ? book.starts[1]
          : type === 6
            ? [earliest, productStart].sort()[0]
            : productStart;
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
  let template,
    book,
    report,
    tab = 1,
    end,
    message = '',
    error = '',
    failed = false,
    busy = false,
    loading = false,
    root,
    esc,
    from,
    until;
  const $ = (s) => root?.querySelector(s);
  const active = () => root?.isConnected && document.body.dataset.page === 'tracking';
  function progress(msg) {
    message = msg;
    if (active() && $('#trackStatus')) $('#trackStatus').textContent = msg;
  }
  async function loadBook(file) {
    const [saved, skip] = file ? [] : await storage(['trackingBook', 'skipImport']);
    const next = file
      ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
      : saved || (deps.importEnabled && !skip ? await readBoundBook() : null);
    if (!next) return;
    const parsed = next.parsedV3 || parseBook(next.bytes);
    if (Object.values(parsed.starts).some((d) => d > end)) throw Error('原表开始日期晚于美西昨天');
    if (!next.parsedV3)
      await storage(
        [],
        [
          ['trackingBook', { name: next.name, bytes: next.bytes, parsedV3: parsed }],
          ['skipImport', true],
        ],
      );
    template = next;
    book = parsed;
    await deps.importProductImages?.(book.products);
    from = until = null;
    report = await fillTracking(book, end, { ...deps, cacheOnly: true });
    window.__local?.refreshCodes?.();
    render();
  }
  async function preview() {
    loading = true;
    end = shift(cutoff(), 3);
    try {
      await loadBook();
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
    if (busy || deps.blocked() || (!file && !book)) {
      render();
      return;
    }
    busy = true;
    error = '';
    deps.lock();
    progress(file ? '正在核对原表结构…' : '正在补齐数据…');
    render();
    try {
      end = shift(cutoff(), 3);
      if (file) await loadBook(file);
      report = await fillTracking(book, end, { ...deps, progress, recheckRecent }, force);
      window.__local?.refreshCodes?.();
      failed = report.failed;
      const gaps = report.coverage.reduce((s, c) => s + c.missing.length, 0);
      message = gaps ? `还缺 ${gaps} 份日报，已保留可用数据` : '六项来源已齐全';
      error = report.issues.join('　');
    } catch (e) {
      failed = true;
      message = '';
      error = e.message || '原表无法读取，请选择未加密的 .xlsx 文件。';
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
    const traffic = tab === 3,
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
    const headings = traffic
      ? ['年份', 'Handle', '商品名称', 'SPU', '图片', '排序', ...metrics, ...metrics]
      : ['日期', '星期', ...metrics, ...extra];
    const groups = traffic
      ? [
          ['商品资料', 6],
          ['近 7 天 · 销售', 5],
          ['近 7 天 · 广告', 9],
          ['本月至今 · 销售', 5],
          ['本月至今 · 广告', 9],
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
    const tabsBar = `<div class="tabs trackTabs">${tabs.map((t, i) => `<button class="tab" data-track="${i + 1}" aria-pressed="${i + 1 === tab}">${t}</button>`).join('')}</div>`;
    root.innerHTML = `${tabsBar}<section class="list trackList"><div class="trackHead"><div class="trackFilter"></div><div class="grow"></div><small role="status" id="trackStatus">${esc(loading ? '正在读取原表…' : busy || !template || report?.coverage.some((c) => c.missing.length) ? message : '')}</small><input type="file" id="trackFile" accept=".xlsx" hidden><button id="trackImport" ${disabled} class="${template ? '' : 'primary'}">${template ? '更换原表' : '选择原表'}</button>${template ? `<button class="primary" id="trackExport" ${disabled || (!report ? 'disabled' : '')}>导出 Excel</button>` : ''}</div>${error ? `<div class="trackError">${esc(error)}</div>` : ''}<div class="scroller"><table><thead><tr class="trackBands">${bands}</tr><tr>${headings.map((k) => `<th>${k}</th>`).join('')}</tr></thead><tbody></tbody></table></div></section>`;
    for (const btn of root.querySelectorAll('[data-track]'))
      btn.onclick = () => {
        tab = Number(btn.dataset.track);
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
      $('.trackList tbody').innerHTML =
        `<tr><td colspan="${headings.length}">${loading ? '正在读取…' : '首次使用，请先选择追踪表（.xlsx）'}</td></tr>`;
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
      slug = book.chosen[tab];
    const start = book.starts[tab],
      last = until && until >= start && until <= end ? until : end,
      first = from && from >= start && from <= last ? from : start;
    const dates = traffic ? periods(end) : days(first, last);
    if (slug) {
      filter.innerHTML = `<select id="trackProduct" aria-label="选择产品链接">${book.base.map((p) => `<option value="${esc(p.slug)}" ${p.slug === slug ? 'selected' : ''}>${esc(p.spu + '　' + p.title)}</option>`).join('')}</select>`;
      $('#trackProduct').onchange = (e) => {
        book.chosen[tab] = e.target.value;
        render();
      };
    }
    if (traffic) {
      filter.innerHTML = `<small>${book.products.length} 条链接</small>`;
    } else {
      filter.insertAdjacentHTML(
        'beforeend',
        `<input aria-label="起始日期" type="date" id="trackFrom" min="${start}" max="${last}" value="${first}">至<input aria-label="截止日期" type="date" id="trackTo" min="${first}" max="${end}" value="${last}"><button id="trackAll">全部日期</button>`,
      );
      $('#trackFrom').onchange = (e) => {
        from = e.target.value;
        render();
      };
      $('#trackTo').onchange = (e) => {
        until = e.target.value;
        render();
      };
      $('#trackAll').onclick = () => {
        from = until = null;
        render();
      };
    }

    const cell = (v) => `<td title="${esc(v ?? '')}">${esc(v ?? '—')}</td>`;
    const numbers = (values) => metrics.map((k, i) => `<td>${fmt(values[i], k)}</td>`).join('');
    $('.trackList tbody').innerHTML = traffic
      ? book.products
          .map(
            (p) =>
              `<tr>${[p.year, p.slug, p.title, p.spu].map(cell).join('')}<td>${thumbnail(p.slug, esc) || (p.picture ? `<img alt="商品图" loading="lazy" width="42" height="42" src="${esc(p.picture)}">` : '')}</td>${cell(p.sort)}${dates.map((range) => numbers(summarize(data, range, p.slug))).join('')}</tr>`,
          )
          .join('')
      : dates
          .reverse()
          .map((d) => {
            const values = steps ? funnel(data, d, slug) : summarize(data, [d], slug);
            const cached = tab === 2 && slug !== book.originalSlug ? null : book.extras[tab]?.get(d);
            return `<tr>${cell(d)}${cell('周' + '日一二三四五六'[new Date(d).getUTCDay()])}${numbers(values)}${extra.map((_, i) => cell(cached?.[i])).join('')}</tr>`;
          })
          .join('');
    $('.trackInfo').insertAdjacentHTML(
      'beforeend',
      `<p>${steps ? '按天、商品链接和事件统计 GA4 去重活跃用户。' : tab === 1 ? '广告订单与销售额取 Shopify 最后点击归因。' : '链接广告按美西前日 21:00 至当日 20:59:59 统计。广告订单与销售额取 Shopify 最后点击归因。'}　— 表示缺数据或比率无分母。筛选仅用于预览，导出包含全部日期和所有工作表。</p>`,
    );
  }
  return {
    get productBase() {
      return book?.base;
    },
    get productHistory() {
      return report?.data[6];
    },
    get cutoffInfo() {
      if (!report) return null;
      const scope = tab === 1 ? [5, 6, 7] : tab === 4 ? [12] : [6, 8, 9];
      const date = tab !== 3 && until && until >= book.starts[tab] && until <= end ? until : end;
      const available = (type) =>
        [...report.data[type].keys()]
          .filter((d) => d <= date)
          .sort()
          .at(-1);
      const dates = scope.map(available);
      return {
        date: dates.every(Boolean) ? dates.sort()[0] : null,
        link: scope.includes(8),
        gaps: scope.some((type) => report.coverage[types.indexOf(type)].missing.some((d) => d <= date)),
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
    view(el, escape) {
      root = el;
      esc = escape;
      render();
    },
  };
}
