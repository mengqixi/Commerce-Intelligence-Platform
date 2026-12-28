// Each grid owns a small window of already sorted, filtered local rows.
const sizes = [10, 20, 25, 50, 100];
const windowPages = 5;
const edgeDistance = 100;
const windows = new WeakMap();

export function pagination(total, index, size, previousGrid) {
  const pages = Math.max(1, Math.ceil(total / size));
  const clamp = n => Math.max(0, Math.min(n, pages - 1));
  const saved = windows.get(previousGrid);
  const page = clamp(saved?.current ?? index);
  const start = saved ? Math.min(saved.first, page * size) : page * size;
  const end = Math.min(total, Math.max((page + 1) * size, saved?.last || 0));
  const top = saved ? previousGrid.scrollTop : 0;

  function mount(footer, change, renderRows, onPage) {
    const grid = footer.previousElementSibling;
    grid.onscroll = grid.onwheel = null;
    grid.classList.add('report-grid');
    grid.classList.toggle('paged', pages > 1);
    grid.classList.toggle('short-page', pages > 1 && size === 10);
    footer.classList.add('report-pager');
    const count = total.toLocaleString('zh-CN');
    const state = { first: start, last: end, current: page };
    windows.set(grid, state);
    footer.innerHTML = `<span class="page-count" role="status">${total ? `共 ${count} 条` : '没有匹配的记录'}</span><div class="grow"></div>
      ${total > sizes[0] ? `<select aria-label="每页行数">${sizes.map(n =>
        `<option value="${n}" ${n === size ? 'selected' : ''}>${n} 条/页</option>`).join('')}</select>` : ''}
      ${pages > 1 ? `<button data-step="prev">上一页</button>
        <label><input type="text" inputmode="numeric" aria-label="跳转页码" title="输入页码后按回车"
          style="width:${Math.max(4, String(pages).length + 2)}ch"> / ${pages}</label>
        <button data-step="next">下一页</button>` : ''}`;
    const select = footer.querySelector('select');
    if (select) select.onchange = () => {
      const nextSize = Number(select.value);
      change(Math.floor(state.current * size / nextSize), nextSize);
    };
    grid.scrollTop = top;
    if (pages === 1) return;
    const input = footer.querySelector('input');
    const prev = footer.querySelector('[data-step=prev]'), next = footer.querySelector('[data-step=next]');
    const reset = () => { input.value = state.current + 1; };
    function indicate(current) {
      state.current = current;
      if (document.activeElement !== input) reset();
      prev.disabled = current === 0;
      next.disabled = current === pages - 1;
      onPage?.(current);
    }
    indicate(page);
    input.onfocus = () => input.select();
    input.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'Escape') reset();
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        input.blur();
      }
    };
    input.onblur = e => {
      const text = input.value.trim();
      reset();
      if (footer.contains(e.relatedTarget) || !/^\d+$/.test(text)) return;
      const target = clamp(Number(text) - 1);
      if (target !== state.current) change(target, size);
    };
    for (const button of [prev, next]) {
      button.onpointerdown = reset;
      button.onclick = () => change(clamp(state.current + (button === prev ? -1 : 1)), size);
    }

    const body = grid.querySelector('tbody');
    const summary = body.querySelector('tr.total');
    const bounds = () => grid.getBoundingClientRect().top + grid.querySelector('thead').offsetHeight;
    function extend(down) {
      // Anchor a row near the edge being read, even when new cells change column widths.
      const anchor = body.rows[down ? state.last - state.first - 1 : 0];
      const y = anchor.getBoundingClientRect().top;
      if (down) {
        const limit = Math.min(total, state.last + size);
        const html = renderRows(state.last, limit);
        if (summary) summary.insertAdjacentHTML('beforebegin', html);
        else body.insertAdjacentHTML('beforeend', html);
        state.last = limit;
        if (state.last - state.first > size * windowPages) {
          for (let i = 0; i < size; i++) body.deleteRow(0);
          state.first += size;
        }
      } else {
        body.insertAdjacentHTML('afterbegin', renderRows(state.first - size, state.first));
        state.first -= size;
        const limit = state.first + size * windowPages;
        while (state.last > limit) {
          state.last--;
          body.deleteRow(state.last - state.first);
        }
      }
      grid.scrollTop += anchor.getBoundingClientRect().top - y;
    }
    let lastTop = grid.scrollTop;
    function updatePage() {
      lastTop = grid.scrollTop;
      // Only inspect page boundaries, never scan the full result on scroll.
      const edge = bounds();
      let current = state.first / size;
      while ((current + 1) * size < state.last &&
        body.rows[(current + 1) * size - state.first].getBoundingClientRect().top <= edge + 1) current++;
      if (state.last === total && grid.scrollHeight - grid.clientHeight - lastTop < 1) current = pages - 1;
      if (state.current !== current) indicate(current);
    }
    grid.onscroll = () => {
      if (grid.scrollTop === lastTop || !grid.isConnected) return;
      const down = grid.scrollTop > lastTop;
      if (down && state.last < total && grid.scrollHeight - grid.clientHeight - grid.scrollTop < edgeDistance) extend(true);
      if (!down && state.first && grid.scrollTop < edgeDistance) extend(false);
      updatePage();
    };
    // After a direct jump the first upward wheel may start at scrollTop 0.
    grid.onwheel = e => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const down = e.deltaY > 0;
      if (down ? grid.scrollHeight > grid.clientHeight || state.last === total : grid.scrollTop > 0 || !state.first) return;
      e.preventDefault();
      extend(down);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? grid.clientHeight : 1;
      grid.scrollTop += e.deltaY * unit;
      updatePage();
    };
  }
  return { page, start, end, mount };
}
