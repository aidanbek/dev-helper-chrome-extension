(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;

  function textCell(column, value) {
    const input = document.createElement('input');
    input.type = column.type || 'text';
    input.className = column.className || column.key;
    if (column.placeholder) input.placeholder = column.placeholder;
    if (column.title) input.title = column.title;
    if (column.spellcheck === false) input.spellcheck = false;
    input.value = value == null ? '' : value;
    return { nodes: [input], input, read: () => input.value.trim() };
  }

  function listEditor(container, { columns, rowClass = 'row', removeTitle, keep, onRow, onChange }) {
    const cellsByRow = new WeakMap();

    function add(item = {}) {
      const row = document.createElement('div');
      row.className = rowClass;
      const cells = {};
      for (const column of columns) cells[column.key] = (column.render || textCell)(column, item[column.key]);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.textContent = '✕';
      remove.title = removeTitle;
      remove.addEventListener('click', () => {
        row.remove();
        if (onChange) onChange();
      });

      row.append(...Object.values(cells).flatMap((cell) => cell.nodes), remove);
      cellsByRow.set(row, cells);
      if (onRow) {
        row.addEventListener('input', () => onRow(cells, row));
        row.addEventListener('change', () => onRow(cells, row));
      }
      if (onChange) row.addEventListener('input', onChange);
      container.appendChild(row);
      if (onRow) onRow(cells, row);
      return row;
    }

    function set(items) {
      container.innerHTML = '';
      (items || []).forEach((item) => add(item));
      if (!items || !items.length) add();
    }

    function values() {
      const items = Array.from(container.children)
        .filter((row) => cellsByRow.has(row))
        .map((row) => {
          const item = {};
          for (const [key, cell] of Object.entries(cellsByRow.get(row))) item[key] = cell.read();
          return item;
        });
      return keep ? items.filter(keep) : items;
    }

    return { add, set, values };
  }

  DevHelper.listEditor = listEditor;
})();
