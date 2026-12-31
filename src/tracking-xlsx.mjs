import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { days } from './google.mjs';
import { sources, serial, summarize, funnel, periods, eventNames } from './tracking-data.mjs';

export const tabs = ['每日店铺数据', '每日链接单品数据', '产品流量数据', '漏斗分析'];
const names = [
  ...tabs,
  'shopify店铺层级数据',
  'shopify商品层级数据',
  'GoogleAds店铺层级',
  'GoogleAds链接层级',
  'GA4',
  'Base(映射)',
  null,
  '消费者行为分析',
];
const keys = { 5: 'A', 6: 'G', 7: 'A', 8: 'B', 9: 'A', 12: 'B' };
const numericColumns = { 5: 'CDE', 6: 'KNQR', 7: 'MNP', 8: 'EFH', 9: 'F' };
const funnelHeaders = { H: 'GA4 去重日期', I: 'Handle', J: '事件', K: '去重活跃用户' };
const required = {
  1: { C4: '会话数', Q4: '广告花费/总业绩' },
  2: { C4: '会话数', Q4: '广告花费/总业绩' },
  3: { B2: 'Handle', D2: 'SPU', AH2: 'ACOS' },
  4: { C4: '访问人数', G4: '购买人数' },
  5: { A1: 'Day', B1: 'Marketing channel', C1: 'Sessions', D1: 'Orders (last click)', E1: 'Total sales (last click)' },
  6: { E1: 'Product variant SKU', F1: 'Marketing channel', G1: 'Day', K1: 'Gross sales (last click)',
    N1: 'Net sales (last click)', Q1: 'Orders (last click)', R1: 'Quantity Ordered' },
  7: { A1: '天', M1: '展示次数', N1: '点击次数', P1: '费用' },
  8: { B1: '天', D1: '着陆页', E1: '展示次数', F1: '点击次数', H1: '费用' },
  9: { E1: '着陆页', F1: '会话数' },
  10: { B1: 'Handle', D1: 'SPU' },
  12: { B1: '日期', C1: '着陆页' },
};
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').concat('AA', 'AB', 'AC', 'AD', 'AE', 'AF', 'AG', 'AH');
const column = (c) => c.getAttribute('r').replace(/\d/g, '');
const attr = (c, k) => c?.getAttribute(k),
  tag = (node, key) => node.getElementsByTagName(key)[0];
const fail = (msg) => {
  throw Error(msg || '请使用原版 .xlsx 追踪表，工作表或列位置不匹配。');
};
const looseNumber = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw || ['-', '—', '–', 'N/A', 'n/a'].includes(raw)) return 0;
  const percent = raw.endsWith('%');
  const cleaned = raw
    .replace(/[$￥¥,\s]/g, '')
    .replace(/%$/, '');
  const number = Number(cleaned);
  return Number.isFinite(number) ? number / (percent ? 100 : 1) : null;
};
const xml = (bytes) => {
  if (!bytes) fail();
  const text = strFromU8(bytes);
  if (/<!DOCTYPE/i.test(text)) fail();
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (tag(doc, 'parsererror')) fail();
  return doc;
};
function filesOf(bytes) {
  let total = 0,
    count = 0;
  if (bytes.length > 30000000) fail('原表不能超过 30 MB');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) fail('请选择未加密的 .xlsx 追踪表');
  return unzipSync(bytes, {
    filter: (f) => {
      total += f.originalSize;
      if (++count > 2500 || total > 120000000 || /(^|\/)\.\.(\/|$)|vbaProject\.bin|__proto__/i.test(f.name))
        fail('文件过大或含不支持的内容');
      return true;
    },
  });
}
function archive(bytes) {
  const files = filesOf(bytes),
    wb = xml(files['xl/workbook.xml']),
    rels = xml(files['xl/_rels/workbook.xml.rels']);
  const sheets = Array.from(wb.getElementsByTagName('sheet')),
    paths = {},
    ids = {};
  for (const [i, name] of names.entries()) {
    if (!name) continue;
    const index = sheets.findIndex((s) => attr(s, 'name') === name);
    if (index < 0) fail('原表缺少「' + name + '」');
    const path = attr(
      Array.from(rels.documentElement.children).find((r) => attr(r, 'Id') === attr(sheets[index], 'r:id')),
      'Target',
    );
    if (!/^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(path)) fail();
    paths[i + 1] = path.startsWith('/') ? path.slice(1) : 'xl/' + path;
    ids[i + 1] = index;
  }
  if (['1', 'true'].includes(attr(tag(wb, 'workbookPr'), 'date1904')))
    fail('原表使用 1904 日期系统，请先在 Excel 中转为 1900 日期系统并核对日期');
  return { files, wb, paths, ids, rels };
}
const excelDate = (n) => new Date((n - 25569) * 86400000).toISOString().slice(0, 10);
function sourceDay(raw, sheet, ref) {
  const value = raw.trim();
  if (Number.isInteger(+value) && +value >= 36526 && +value <= 73050) return +value;
  const m = /^(20\d{2})(?:[-/](\d{1,2})[-/](\d{1,2})|(\d{2})(\d{2}))$/.exec(value);
  if (m) {
    const iso = [m[1], (m[2] || m[4]).padStart(2,'0'), (m[3] || m[5]).padStart(2,'0')].join('-');
    const day = serial(iso);
    if (Number.isInteger(day) && excelDate(day) === iso) return day;
  }
  fail(`${names[sheet - 1]} ${ref} 日期无效，请使用 Excel 日期或年/月/日`);
}
// WPS DISPIMG cells can reference pictures already inside the workbook. Never fetch linked images.
function pictures(files) {
  const images = new Map();
  if (!files['xl/cellimages.xml'] || !files['xl/_rels/cellimages.xml.rels']) return images;
  const targets = new Map(
    Array.from(xml(files['xl/_rels/cellimages.xml.rels']).documentElement.children, (r) => [
      attr(r, 'Id'),
      attr(r, 'Target'),
    ]),
  );
  for (const item of xml(files['xl/cellimages.xml']).documentElement.children) {
    const id = attr(tag(item, 'xdr:cNvPr'), 'name');
    const path = targets.get(attr(tag(item, 'a:blip'), 'r:embed'));
    if (!id || !/^media\/[^/]+\.(?:jpe?g|png)$/i.test(path)) continue;
    const bytes = files['xl/' + path];
    if (!bytes || bytes.length > 2000000) continue;
    let text = '';
    for (let i = 0; i < bytes.length; i += 24576)
      text += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
    images.set(id, `data:image/${/png$/i.test(path) ? 'png' : 'jpeg'};base64,${text}`);
  }
  return images;
}
export function parseBook(bytes) {
  const { files, paths } = archive(bytes),
    strings = files['xl/sharedStrings.xml']
      ? Array.from(xml(files['xl/sharedStrings.xml']).documentElement.children, (x) => x.textContent)
      : [];
  let anchored = false;
  const images = pictures(files),
    extras = { 1: new Map(), 2: new Map() },
    manual = {},
    dateFixes = {},
    funnelDays = new Map(),
    starts = {},
    chosen = {},
    base = [],
    products = [];
  for (const [idx, path] of Object.entries(paths)) {
    const i = Number(idx),
      sheet = xml(files[path]),
      header = {};
    if (keys[i]) manual[i] = new Map();
    const body = tag(sheet, 'sheetData');
    if (!body) fail(`请检查「${names[i - 1]}」的工作表结构`);
    const handles = new Set();
    for (const row of body.children) {
      const line = Number(attr(row, 'r')),
        r = {};
      let dateCell;
      if (i === 4 && line > 5) break;
      for (const c of row.children) {
        if (c.localName !== 'c') continue;
        const type = attr(c, 't'),
          v = tag(c, 'v')?.textContent;
        if (i <= 2 && line > 4 && type === 'e') continue;
        if (i === 12 && /^[HIJK]$/.test(column(c)) && tag(c,'f'))
          fail('消费者行为分析 H:K 含公式，请先移到其他空白列');
        const value = type === 'inlineStr' ? tag(c, 'is')?.textContent : type === 's' ? strings[v] : v;
        if (value == null || value === '') continue;
        const col = column(c);
        if (col === keys[i]) dateCell = c;
        r[col] = value;
        if (line <= 5) header[attr(c, 'r')] = value;
      }
      if (
        i === 12 &&
        line === 1 &&
        Object.keys(funnelHeaders).some((k) => r[k] != null) &&
        !Object.entries(funnelHeaders).every(([k, name]) => r[k] === name)
      )
        fail('消费者行为分析 H:K 已有其他内容，请先移到空白区域');
      if (i === 12 && line > 1 && Object.keys(funnelHeaders).some((k) => r[k] != null)) {
        if (header.H1 !== funnelHeaders.H || !Number.isInteger(+r.H) || +r.H < 36526 || +r.H > 73050)
          fail('请检查消费者行为分析 H:K 去重数据');
        const date = excelDate(+r.H);
        if (!funnelDays.has(date)) funnelDays.set(date, []);
        if (r.I || r.J || r.K != null) {
          if (!r.I || !eventNames.includes(r.J) || !Number.isInteger(+r.K) || +r.K < 0)
            fail('请检查漏斗事件及去重人数');
          const rows = funnelDays.get(date);
          if (rows.some((x) => x.A === r.I && x.E === r.J)) fail('漏斗去重明细重复');
          rows.push({ date, A: r.I, B: +r.H, E: r.J, F: +r.K });
        }
      }
      if (line <= 1) continue;
      if (i <= 2 && line > 4 && Number.isInteger(+r.A) && +r.A >= 36526 && +r.A <= 73050) {
        const cols = letters.slice(17, i === 1 ? 20 : 33);
        extras[i].set(
          excelDate(+r.A),
          cols.map((k) => r[k]),
        );
      }
      const numeric = numericColumns[i] || '';
      if (numeric && !r[keys[i]] && [...numeric].some(k => r[k] != null))
        fail(`${names[i - 1]} ${keys[i]}${line} 缺少日期，请在 Excel 或 WPS 中重新计算并保存`);
      if (keys[i] && r[keys[i]]) {
        const ref = keys[i] + line;
        const n = sourceDay(r[keys[i]], i, ref);
        if ((attr(dateCell, 't') && attr(dateCell, 't') !== 'n') || +r[keys[i]] !== n) {
          if (tag(dateCell, 'f')) fail(`${names[i - 1]} ${ref} 请让公式返回 Excel 日期数值`);
          (dateFixes[i] ??= {})[ref] = n;
        }
        for (const k of numeric) {
          if (r[k] == null) continue;
          const value = looseNumber(r[k]);
          if (value != null) r[k] = value;
          else fail(`${names[i - 1]} ${k}${line} 应为数值或留空`);
        }
        const d = excelDate(n);
        if (!manual[i].has(d)) manual[i].set(d, []);
        manual[i].get(d).push(r);
      }
      if (((i === 3 && line > 2) || i === 10) && r.B && r.D && r.B !== '守门数据行') {
        // 同一 Handle 的重复行可能来自人工复制或不同排序。保留数据，不因重复直接拒绝导入。
        handles.add(r.B);
        (i === 3 ? products : base).push({
          line,
          year: r.A,
          picture: i === 3 ? images.get(r.E?.match(/DISPIMG\("([^"]+)"/)?.[1]) : undefined,
          slug: r.B,
          spu: r.D,
          title: r.C || '',
          sort: r.F,
          image: r.E,
        });
      }
    }
    if (i === 3) anchored = header.A1 === '截至美西';
    // 表头文字允许人工版、WPS 版和旧版模板存在小差异。实际列位置仍按模板读取，
    // 关键数据缺失会在后续产品映射、日期和数据校验中被拦截。
    if ([1, 2, 4].includes(i)) {
      const [y, m, d] = i === 1 ? [header.A1, header.C1, header.E1] : [header.B1, header.D1, header.F1];
      const start = new Date(Date.UTC(+y, +m - 1, +d));
      if (!(
        start.getUTCFullYear() >= 2000 &&
        start.getUTCFullYear() <= 2099 &&
        start.getUTCMonth() === +m - 1 &&
        start.getUTCDate() === +d
      ))
        fail('请检查开始日期');
      starts[i] = start.toISOString().slice(0, 10);
      if (i !== 1) chosen[i] = header.A3;
    }
  }
  if (
    !products.length ||
    !base.length ||
    (!funnelDays.size && ![...manual[12].values()].flat().some((r) => r.E === 'session_start' && r.F != null))
  )
    fail('请检查产品映射及漏斗事件列 E、人数列 F');
  const originalSlug = chosen[2];
  for (const i of [2, 4]) if (!base.some((p) => p.slug === chosen[i])) chosen[i] = base[0].slug;
  return { manual, funnelDays, starts, chosen, base, products, anchored, extras, originalSlug, dateFixes };
}
const create = (node, name) => node.ownerDocument.createElementNS(node.namespaceURI, name);
function cell(row, col) {
  const ref = col + attr(row, 'r'),
    existing = Array.from(row.children).find((c) => attr(c, 'r') === ref);
  if (existing) return existing;
  const c = create(row, 'c');
  c.setAttribute('r', ref);
  row.insertBefore(
    c,
    Array.from(row.children).find((x) => letters.indexOf(column(x)) > letters.indexOf(col)) || null,
  );
  return c;
}
function value(c, v) {
  tag(c, 'v')?.remove();
  tag(c, 'is')?.remove();
  c.removeAttribute('t');
  if (v == null || v === '') {
    if (tag(c, 'f')) c.setAttribute('t', 'str');
    return;
  }
  let node = create(c, 'v');
  if (typeof v === 'string') {
    if (tag(c, 'f')) c.setAttribute('t', 'str');
    else {
      c.setAttribute('t', 'inlineStr');
      const is = create(c, 'is');
      node = create(c, 't');
      is.append(node);
      c.append(is);
    }
  } else if (!Number.isFinite(v)) fail('原表含异常数值，已停止导出');
  node.textContent = String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  if (!node.parentNode) c.append(node);
}
function formula(c, text) {
  const f = tag(c, 'f') || create(c, 'f');
  f.textContent = text;
  if (!f.parentNode) c.prepend(f);
}
function extend(sheet, wb, index, last) {
  for (const k of ['dimension', 'autoFilter']) {
    const el = tag(sheet, k),
      ref = attr(el, 'ref');
    if (!ref) continue;
    el.setAttribute(
      'ref',
      ref.replace(/\d+$/, (n) => Math.max(+n, last)),
    );
  }
  for (const el of wb.getElementsByTagName('definedName'))
    if (attr(el, 'name') === '_xlnm._FilterDatabase' && attr(el, 'localSheetId') === String(index))
      el.textContent = el.textContent.replace(/\d+$/, (n) => Math.max(+n, last));
}
function appendRows(sheet, rows) {
  const body = tag(sheet, 'sheetData'),
    styles = {};
  for (const c of body.children[1]?.children || []) styles[column(c)] = attr(c, 's');
  let line = Number(attr(body.lastElementChild, 'r'));
  for (const data of rows) {
    if (++line > 1048576) fail('来源表已到 Excel 行数上限');
    const row = create(body, 'row');
    row.setAttribute('r', line);
    for (const col of letters) {
      if (data[col] == null || data[col] === '') continue;
      const c = create(row, 'c');
      c.setAttribute('r', col + line);
      if (styles[col]) c.setAttribute('s', styles[col]);
      value(c, data[col]);
      row.append(c);
    }
    body.append(row);
  }
  return line;
}
// Keep the original channel breakdown in A:F. H:K is independent of its row
// order and can be regenerated on re-export without double-counting either source.
function writeFunnelDays(sheet, data, end) {
  const body = tag(sheet, 'sheetData');
  const rows = new Map(Array.from(body.children, (r) => [+attr(r, 'r'), r]));
  const columns = Object.keys(funnelHeaders);
  const dateStyle = attr(rows.get(2)?.querySelector('c[r="B2"]'), 's');
  const originalLast = +attr(body.lastElementChild, 'r');
  for (const row of rows.values())
    for (const c of Array.from(row.children)) {
      if (!columns.includes(column(c))) continue;
      if (tag(c, 'f')) fail('消费者行为分析 H:K 含已有公式，已停止导出');
      c.remove();
    }
  for (const col of columns) value(cell(rows.get(1), col), funnelHeaders[col]);
  let line = 1;
  for (const d of [...data.keys()].sort()) {
    if (d > end) continue;
    const list = data.get(d);
    // A date-only row distinguishes a successful empty response from a missing day.
    for (const r of list.length ? list : [{}]) {
      if (++line > 1048576) fail('漏斗明细超过 Excel 行数上限');
      let row = rows.get(line);
      if (!row) {
        row = create(body, 'row');
        row.setAttribute('r', line);
        if (line > originalLast) body.append(row);
        else body.insertBefore(row, Array.from(body.children).find((x) => +attr(x, 'r') > line) || null);
      }
      const date = cell(row, 'H');
      if (dateStyle) date.setAttribute('s', dateStyle);
      value(date, serial(d));
      if (r.A) {
        value(cell(row, 'I'), r.A);
        value(cell(row, 'J'), r.E);
        value(cell(row, 'K'), Number(r.F));
      }
    }
  }
  const dimension = tag(sheet, 'dimension');
  if (dimension) {
    const lastCol = attr(dimension, 'ref')?.match(/:([A-Z]+)\d+$/)?.[1] || 'A';
    const right = lastCol.length > 1 || lastCol > 'K' ? lastCol : 'K';
    dimension.setAttribute('ref', `A1:${right}${Math.max(line, originalLast)}`);
  }
}
// A missing day would look like zero in SUMIFS. Protect only direct inputs. The original
// IFERROR ratios already render blank when a dependency evaluates to the empty string.
function guard(c, data, dates, page, metric) {
  const f = tag(c, 'f');
  if (!f?.textContent || attr(f, 't') === 'shared') return;
  if (page === 4) return;
  const source =
    page === 1
      ? [5, 6, 5, null, 5, 7, 7, null, 7, 5, 5][metric]
      : [9, 6, 6, null, 6, 8, 8, null, 8, 6, 6][metric];
  if (!source || metric < 0) return;
  const base = f.textContent.replace(
    /^IF\(AND\((?:COUNTIF\('[^']+'!\$[A-Z]:\$[A-Z],\d+\)>0,?)+\),(.*),""\)$/,
    '$1',
  );
  const missing = dates.filter((d) => !data[source].has(d));
  const col = keys[source];
  const tests = missing.map((d) => `COUNTIF('${names[source - 1]}'!$${col}:$${col},${serial(d)})>0`);
  f.textContent = tests.length ? `IF(AND(${tests.join(',')}),${base},"")` : base;
}
function correctedFormula(c, page, k, line) {
  if (page === 1 && k === 3) {
    const source = `'${names[5]}'!`;
    formula(c, `SUMIFS(${source}$R:$R,${source}$G:$G,$A${line})`);
  }
  if (page === 4 && k >= 2 && k <= 6) {
    const source = `'${names[11]}'!`;
    const day = `$A${line}`;
    formula(
      c,
      `IF(OR($A$3="",COUNTIF(${source}$H:$H,${day})=0),"",SUMIFS(${source}$K:$K,${source}$I:$I,$A$3,${source}$H:$H,${day},${source}$J:$J,"${eventNames[k - 2]}"))`,
    );
  }
}
function daily(sheet, i, book, data, end) {
  const body = tag(sheet, 'sheetData'),
    rows = new Map(Array.from(body.children, (r) => [+attr(r, 'r'), r])),
    slug = Array.isArray(book.chosen[i])
      ? book.base.find(p => p.slug === tag(cell(rows.get(3), 'A'), 'v')?.textContent)?.slug || book.base[0].slug
      : book.chosen[i];
  if (slug) {
    const p = book.base.find((x) => x.slug === slug),
      ref = `'Base(映射)'!`,
      code = cell(rows.get(2), 'A');
    if (tag(code, 'f')) fail('原表选品单元格含公式，请核对模板');
    value(code, /^[1-9]\d{0,12}$/.test(p.spu) ? Number(p.spu) : p.spu);
    for (const [row, col, src, v] of [
      [3, 'A', 'B', slug],
      [1, 'H', 'F', Number(p.sort) || p.sort],
      [2, 'B', 'E', p.image],
    ]) {
      const c = cell(rows.get(row), col),
        f = tag(c, 'f');
      if (!f) continue;
      // Keep the original lookup for later manual changes, but disambiguate a shared SPU by its exact Base row.
      const original = f.textContent.replace(
        /^IF\(\$A\$2='Base\(映射\)'!\$D\$\d+,'Base\(映射\)'!\$[BEF]\$\d+,(.*)\)$/,
        '$1',
      );
      formula(c, `IF($A$2=${ref}$D$${p.line},${ref}$${src}$${p.line},${original})`);
      value(c, v);
    }
  }
  let last = 0;
  for (const [offset, d] of days(book.starts[i], end).entries()) {
    const line = offset + 5;
    last = line;
    let row = rows.get(line);
    if (!row) {
      row = create(body, 'row');
      row.setAttribute('r', line);
      body.append(row);
      rows.set(line, row);
    }
    const vals = i === 4 ? funnel(data, d, slug) : summarize(data, [d], slug);
    const weekday = '星期' + '日一二三四五六'[new Date(d).getUTCDay()];
    const all = [serial(d), weekday, ...vals];
    for (const [k, v] of all.entries()) {
      const col = letters[k],
        c = cell(row, col),
        f = tag(c, 'f');
      if (!f && c.children.length) continue;
      if (!f) {
        const sample = cell(rows.get(5), col),
          base = tag(sample, 'f')?.textContent;
        if (attr(sample, 's')) c.setAttribute('s', attr(sample, 's'));
        if (k === 0) formula(c, `A${line - 1}+1`);
        else if (i === 4 && k >= 7 && k <= 10)
          formula(c, `IFERROR(${letters[k - 4]}${line}/${letters[k - 5]}${line},"")`);
        else if (base)
          formula(
            c,
            base
              .replace(/^IF\(AND\((?:COUNTIF\('[^']+'!\$[A-Z]:\$[A-Z],\d+\)>0,?)+\),(.*),""\)$/, '$1')
              .replace(/(\$?[A-Z]+)5\b/g, (_, col) => col + line),
          );
        else fail('无法扩展原表公式');
      }
      correctedFormula(c, i, k, line);
      guard(c, data, [d], i, k - 2);
      value(c, v);
    }
  }
  // Keep the template's prefilled daily rows consistent when Excel recalculates.
  if (i === 1 || i === 4)
    for (const [line, row] of rows)
      if (line > last)
        for (const c of row.children)
          if (tag(c, 'f')?.textContent?.includes('SUMIFS('))
            correctedFormula(c, i, letters.indexOf(column(c)), line);
  return last;
}
function traffic(sheet, book, data, end, dateStyle) {
  const body = tag(sheet, 'sheetData'),
    rows = new Map(Array.from(body.children, (r) => [+attr(r, 'r'), r])),
    [week, month] = periods(end);
  const first = rows.get(1),
    heading = cell(first, 'A'),
    anchor = cell(first, 'C'),
    merges = tag(sheet, 'mergeCells');
  if (!merges) fail('请检查产品流量表首行');
  const existing = Array.from(merges.children, (m) => attr(m, 'ref'));
  const prior = existing.includes('A1:B1') && existing.includes('C1:F1') && book.anchored;
  if (!prior) {
    if (
      Array.from(first.children).some((c) => letters.indexOf(column(c)) < 6 && c.children.length) ||
      existing.some((r) => /^[A-F]1:/.test(r))
    )
      fail('产品流量表 A1:F1 已有内容，请检查模板');
    for (const ref of ['A1:B1', 'C1:F1']) {
      const m = create(merges, 'mergeCell');
      m.setAttribute('ref', ref);
      merges.append(m);
    }
    merges.setAttribute('count', merges.children.length);
  }
  value(heading, '截至美西');
  value(anchor, serial(end));
  if (dateStyle) anchor.setAttribute('s', dateStyle);
  // C1 is the inclusive Pacific cutoff, never the receiving computer’s local TODAY().
  for (const p of book.products) {
    const row = rows.get(p.line),
      vals = [...summarize(data, week, p.slug).slice(0, 14), ...summarize(data, month, p.slug).slice(0, 14)];
    for (const [j, v] of vals.entries()) {
      const c = cell(row, letters[j + 6]),
        f = tag(c, 'f');
      if (!f) continue;
      if (f.textContent.includes('TODAY()'))
        f.textContent = f.textContent
          .replaceAll('YEAR(TODAY())', 'YEAR($C$1)')
          .replaceAll('MONTH(TODAY())', 'MONTH($C$1)')
          .replaceAll('TODAY()', '($C$1+1)');
      guard(c, data, j < 14 ? week : month, 3, j % 14);
      value(c, v);
    }
  }
}
// The original sheets use single-link lookup formulas. Keep those editable and
// append a values-only summary for each multi-selection, without copying manual notes.
function appendSelection({ files, wb, rels }, save, source, i, book, data, end) {
  const selected = book.chosen[i];
  const sheets = tag(wb, 'sheets');
  const relation = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const title = i === 2 ? '单品多选汇总' : '漏斗多选汇总';
  let name = title, n = 1;
  while (Array.from(sheets.children).some(s => attr(s, 'name') === name)) name = title + ' ' + (++n);
  let id = Math.max(...Array.from(sheets.children, s => Number(attr(s, 'sheetId')))) + 1;
  if (!Number.isSafeInteger(id) || id < 1 || id > 4294967295) fail('工作表编号无效');
  while (files[`xl/worksheets/sheet${id}.xml`] || Array.from(rels.documentElement.children).some(r => attr(r, 'Id') === 'rId' + id)) id++;
  const path = `worksheets/sheet${id}.xml`;
  const entry = create(sheets, 'sheet');
  entry.setAttribute('name', name);
  entry.setAttribute('sheetId', id);
  entry.setAttributeNS(relation, 'r:id', 'rId' + id);
  sheets.append(entry);
  const link = create(rels.documentElement, 'Relationship');
  link.setAttribute('Id', 'rId' + id);
  link.setAttribute('Type', relation + '/worksheet');
  link.setAttribute('Target', path);
  rels.documentElement.append(link);
  save('xl/_rels/workbook.xml.rels', rels);
  const types = xml(files['[Content_Types].xml']);
  const override = create(types.documentElement, 'Override');
  override.setAttribute('PartName', '/xl/' + path);
  override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
  types.documentElement.append(override);
  save('[Content_Types].xml', types);
  const sheet = xml(strToU8(`<worksheet xmlns="${source.documentElement.namespaceURI}"><cols><col min="1" max="17" width="16" customWidth="1"/></cols><sheetData/></worksheet>`));
  const body = tag(sheet, 'sheetData');
  const rowAt = line => {
    const row = create(body, 'row');
    row.setAttribute('r', line);
    body.append(row);
    return row;
  };
  value(cell(rowAt(1), 'A'), `已选 ${selected.length} 个商品`);
  const links = rowAt(2);
  value(cell(links, 'A'), selected.join('、'));
  const header = rowAt(3), width = i === 2 ? 17 : 15;
  const sample = source.querySelector('row[r="5"]');
  for (const col of letters.slice(0, width)) {
    const c = source.querySelector(`c[r="${col}4"]`)?.cloneNode(true);
    if (!c) continue;
    c.setAttribute('r', col + '3');
    if (i === 2 && ['L', 'M', 'N'].includes(col))
      value(c, { L: '广告订单数', M: '广告销售额', N: '广告转化率' }[col]);
    header.append(c);
  }
  const start = Object.values(book.starts).sort()[0];
  for (const [j, date] of days(start, end).entries()) {
    const row = rowAt(j + 4);
    const metrics = i === 2 ? summarize(data, [date], selected) : funnel(data, date, selected);
    const values = [serial(date), '星期' + '日一二三四五六'[new Date(date).getUTCDay()], ...metrics];
    for (const [k, v] of values.entries()) {
      const c = cell(row, letters[k]);
      const style = attr(cell(sample, letters[k]), 's');
      if (style) c.setAttribute('s', style);
      value(c, v);
    }
  }
  save('xl/' + path, sheet);
}
export function exportBook(bytes, book, data, end) {
  const workbook = archive(bytes);
  const { files, wb, paths, ids } = workbook;
  const save = (path, doc) => {
    files[path] = strToU8(new XMLSerializer().serializeToString(doc));
  };
  const storeSheet = xml(files[paths[1]]);
  const dateStyle = attr(storeSheet.querySelector('c[r="A5"]'), 's');
  for (const idx of Object.keys(sources)) {
    const fixes = book.dateFixes?.[idx];
    const added = [];
    if (idx !== '12') {
      for (const d of [...data[idx].keys()].sort())
        if (d <= end && !book.manual[idx].has(d)) for (const row of data[idx].get(d)) added.push(row);
      if (!added.length && !fixes) continue;
    }
    const sheet = xml(files[paths[idx]]);
    // Excel SUMIFS needs numeric dates. Normalize only the exported copy.
    if (fixes) for (const c of sheet.getElementsByTagName('c')) {
      const ref = attr(c, 'r');
      if (!Object.hasOwn(fixes, ref)) continue;
      value(c, fixes[ref]);
      if (dateStyle) c.setAttribute('s', dateStyle);
    }
    if (idx === '12') writeFunnelDays(sheet, data[12], end);
    else if (added.length) extend(sheet, wb, ids[idx], appendRows(sheet, added));
    save(paths[idx], sheet);
  }
  for (const i of [1, 2, 3, 4]) {
    const sheet = i === 1 ? storeSheet : xml(files[paths[i]]);
    if (i === 3) {
      traffic(sheet, book, data, end, dateStyle);
    } else extend(sheet, wb, ids[i], daily(sheet, i, book, data, end));
    if (Array.isArray(book.chosen[i]) && book.chosen[i].length)
      appendSelection(workbook, save, sheet, i, book, data, end);
    save(paths[i], sheet);
  }
  const calc = tag(wb, 'calcPr');
  if (calc)
    for (const [k, v] of Object.entries({
      calcMode: 'autoNoTable',
      fullCalcOnLoad: 1,
      iterate: 1,
      iterateCount: 100,
      iterateDelta: 0.001,
    }))
      calc.setAttribute(k, v);
  save('xl/workbook.xml', wb);
  return zipSync(files, { level: 5 });
}
