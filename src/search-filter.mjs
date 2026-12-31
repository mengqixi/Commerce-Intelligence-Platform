import { icon } from './art.mjs';

// Store only explicitly chosen values. A row can match any value in a field,
// but must satisfy every field that has a selection.
export function selections(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(p => Array.isArray(p) && typeof p[0] === 'string' &&
    Array.isArray(p[1]) && p[1].length && p[1].every(v => typeof v === 'string'));
}
const text = value => String(value ?? '').trim();
export function selectionFilter(picks, columns) {
  const tests = selections(picks).map(([key, values]) => {
    const col = columns.find(c => c.key === key);
    const set = new Set(values);
    return col && (row => set.has(text(col.get(row))));
  }).filter(Boolean);
  return row => tests.every(test => test(row));
}
export const objectColumns = (keys, label) => keys.map(key => ({key, label: label(key), get: row => row[key]}));

const count = entries => entries.reduce((n, [, values]) => n + values.length, 0);
export function bindSearch(input, { rows, columns, picks, apply, title = '搜索筛选' }) {
  if (!input) return;
  const hint = input.dataset.hint ??= input.placeholder;
  input.classList.add('multi-search');
  input.setAttribute('aria-haspopup', 'dialog');
  const update = () => {
    const n = count(selections(picks()));
    input.classList.toggle('has-picks', !!n);
    input.placeholder = n ? '已选 ' + n + ' 项' : hint;
    input.title = n ? input.placeholder + '，点击修改' : '点击搜索或多选';
  };
  update();
  const open = () => {
    if (!input.isConnected || document.querySelector('.search-dialog[open]')) return;
    const cols = columns();
    const data = rows();
    const draft = new Map(selections(picks()).filter(([key]) => cols.some(c => c.key === key))
      .map(([key, values]) => [key, new Set(values)]));
    const dialog = document.createElement('dialog');
    dialog.className = 'search-dialog';
    dialog.setAttribute('aria-label', title);
    dialog.innerHTML = `<div class="mtitle"><h2></h2><button class="ghost" aria-label="关闭">${icon('X',18)}</button></div>
      <div class="search-query"><select aria-label="筛选字段"></select>
      <label>${icon('Search',16)}<input type="search" aria-label="搜索选项" autocomplete="off"></label></div>
      <div class="search-values"></div>
      <div class="mfoot"><button data-all-results>全选结果</button><button data-clear-results>清空</button>
        <button class="ghost" data-review aria-pressed="false"></button>
        <div class="grow"></div><button class="primary" data-apply-results>${icon('Check',16)}应用</button></div>`;
    const $ = selector => dialog.querySelector(selector);
    $('h2').textContent = title;
    const select = $('select'), query = $('input'), list = $('.search-values');
    const review = $('[data-review]'), bulk = $('[data-all-results]');
    for (const col of cols) select.add(new Option(col.label, col.key));
    select.hidden = cols.length < 2;
    if (draft.size) select.value = draft.keys().next().value;
    query.value = input.value;
    query.placeholder = hint;
    let entries, visible, offset, only = false;
    const available = new Map();
    const chosen = key => {
      if (!draft.has(key)) draft.set(key, new Set());
      return draft.get(key);
    };
    function status() {
      let n = 0;
      for (const [i, item] of cols.entries()) {
        const size = draft.get(item.key)?.size || 0;
        n += size;
        select.options[i].textContent = item.label + (size ? ' · ' + size : '');
      }
      review.textContent = only ? '查看全部' : '已选 ' + n + ' 项';
      review.title = only ? '查看全部选项' : '查看已选项';
      review.setAttribute('aria-pressed', String(only));
      review.disabled = !n && !only;
      bulk.disabled = only || !visible.length;
    }
    function more() {
      const fragment = document.createDocumentFragment();
      for (const entry of visible.slice(offset, offset + 100)) {
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = chosen(entry.key).has(entry.value);
        box.onchange = () => {
          const values = chosen(entry.key);
          if (box.checked) values.add(entry.value);
          else values.delete(entry.value);
          status();
          if (only) paint(true);
        };
        const caption = document.createElement('span');
        caption.textContent = entry.name;
        const note = only ? [entry.field, entry.note].filter(Boolean).join(' · ') : entry.note;
        if (note) {
          const small = document.createElement('small');
          small.textContent = note;
          caption.append(small);
        }
        if (entry.image) {
          const img = document.createElement('img');
          img.alt = '';
          img.referrerPolicy = 'no-referrer';
          img.onerror = () => img.remove();
          img.loading = 'lazy';
          img.src = entry.image;
          label.append(img);
        }
        label.append(caption, box);
        fragment.append(label);
      }
      list.append(fragment);
      offset += 100;
    }
    list.onscroll = () => {
      if (offset < visible.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 100) more();
    };
    function paint(keep = false) {
      const top = keep ? list.scrollTop : 0;
      const column = cols.find(c => c.key === select.value);
      query.placeholder = only ? '搜索已选项' : column ? '搜索 ' + column.label : hint;
      const terms = query.value.trim().toLowerCase().split(/\s+/);
      let choices = entries;
      if (only) {
        choices = [];
        for (const item of cols) for (const value of draft.get(item.key) || []) {
          const name = item.display?.(value) || value;
          const entry = available.get(item.key)?.get(value);
          choices.push({key:item.key, field:item.label, value, name, ...entry,
            search:[item.label, value, name, entry?.search].join(' ').toLowerCase()});
        }
      }
      visible = choices.filter(entry => terms.every(word => entry.search.includes(word)));
      list.replaceChildren();
      offset = 0;
      if (!visible.length) {
        const empty = document.createElement('p');
        empty.textContent = only ? '没有匹配的已选项' : '没有匹配的选项';
        list.append(empty);
      } else {
        more();
        while (offset < visible.length && top > list.scrollHeight - list.clientHeight) more();
      }
      list.scrollTop = top;
      status();
    }
    function populate() {
      const col = cols.find(c => c.key === select.value);
      if (col) {
        if (available.has(col.key)) {
          entries = [...available.get(col.key).values()];
          paint();
          return;
        }
      }
      const unique = new Map();
      if (col) for (const row of data) {
        const value = text(col.get(row));
        if (!value || unique.has(value)) continue;
        const name = text(col.display?.(value, row)) || value;
        const note = text(col.note?.(row));
        unique.set(value, { key:col.key, value, name, note, image:col.image?.(row),
          search: [name, value, note].join(' ').toLowerCase() });
      }
      if (col) available.set(col.key, unique);
      entries = [...unique.values()];
      paint();
    }
    function finish() {
      const values = [...draft].filter(([, set]) => set.size).map(([key, set]) => [key, [...set]]);
      const keyword = values.length ? '' : query.value.trim();
      dialog.close();
      if (!input.isConnected) return;
      input.value = keyword;
      apply(keyword, values);
      update();
    }
    select.onchange = () => { only = false; query.value = ''; populate(); query.focus(); };
    query.oninput = () => paint();
    query.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); dialog.close(); }
      if (e.key === 'Enter') { e.preventDefault(); finish(); }
    };
    bulk.onclick = () => {
      for (const entry of visible) chosen(entry.key).add(entry.value);
      for (const box of list.querySelectorAll('input')) box.checked = true;
      status();
    };
    $('[data-clear-results]').onclick = () => { draft.clear(); query.value = ''; only = false; paint(); query.focus(); };
    review.onclick = () => {
      only = !only;
      query.value = '';
      paint();
    };
    $('[data-apply-results]').onclick = finish;
    $('.mtitle button').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    input.closest('section, #content').append(dialog);
    dialog.showModal();
    populate();
    query.focus();
    query.select();
  };
  input.onclick = open;
  input.onkeydown = e => {
    if (e.key === 'ArrowDown' && !e.isComposing) { e.preventDefault(); open(); }
  };
  return update;
}
