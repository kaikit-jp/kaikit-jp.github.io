/* KAIKIT 自動化サンプル。DOM・通信・現在時刻に依存しない純粋な処理です。 */
(function () {
  'use strict';

  const text = value => value == null ? '' : String(value).trim();
  const blank = (row, keys) => row == null || keys.every(key => text(row[key]) === '');
  const requireText = (value, label) => {
    const result = text(value);
    if (!result) throw new Error(`${label}を入力してください。`);
    return result;
  };

  function integer(value, label, minimum = 0) {
    const source = text(value);
    // 空欄、指数表記、小数、単位つき、途中までしか読めない数字を受け付けません。
    if ((typeof value !== 'string' && typeof value !== 'number') ||
        !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(source)) {
      throw new Error(`${label}は${minimum}以上の整数で入力してください。`);
    }
    const number = Number(source.replace(/,/g, ''));
    if (!Number.isSafeInteger(number) || number < minimum) {
      throw new Error(`${label}は${minimum}以上の、計算できる範囲の整数で入力してください。`);
    }
    return number;
  }

  function safe(number, label) {
    if (!Number.isSafeInteger(number)) throw new Error(`${label}が計算できる範囲を超えています。`);
    return number;
  }

  /** [{ store, month: 'YYYY-MM', rows: [{ item, amount }] }] → 店舗別・月別の売上 */
  function summarizeSales(sheets) {
    if (!Array.isArray(sheets)) throw new Error('売上シートの一覧を指定してください。');
    const grouped = new Map();
    let total = 0;
    let ignoredRows = 0;
    for (const [sheetIndex, sheet] of sheets.entries()) {
      const label = `${sheetIndex + 1}枚目`;
      const store = requireText(sheet && sheet.store, `${label}の店舗名`);
      const month = requireText(sheet && sheet.month, `${label}の月`);
      if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) {
        throw new Error(`${label}の月は2026-09の形で入力してください。`);
      }
      if (!Array.isArray(sheet.rows)) throw new Error(`${label}の売上行を指定してください。`);
      const key = JSON.stringify([store, month]);
      if (!grouped.has(key)) grouped.set(key, { store, month, amount: 0 });
      sheet.rows.forEach((row, index) => {
        if (blank(row, ['item', 'amount'])) { ignoredRows += 1; return; }
        const rowLabel = `${store}・${month}の${index + 1}行目：`;
        requireText(row.item, `${rowLabel}品名`);
        const amount = integer(row.amount, `${rowLabel}売上`);
        const group = grouped.get(key);
        group.amount = safe(group.amount + amount, '店舗・月の合計');
        total = safe(total + amount, '売上の合計');
      });
    }
    return { rows: Array.from(grouped.values()), total, ignoredRows };
  }

  /** 取引先一覧の1行から1枚を作成。1行につき明細1件、税抜単価です。 */
  function createInvoices(rows) {
    if (!Array.isArray(rows)) throw new Error('取引先の一覧を指定してください。');
    const invoices = [];
    const ids = new Set();
    const keys = ['invoiceId', 'client', 'address', 'item', 'quantity', 'unitPrice'];
    rows.forEach((row, index) => {
      if (blank(row, keys)) return;
      const label = `${index + 1}行目：`;
      const invoiceId = requireText(row.invoiceId, `${label}請求番号`);
      if (ids.has(invoiceId)) throw new Error(`${label}請求番号が重複しています。`);
      ids.add(invoiceId);
      const client = requireText(row.client, `${label}宛名`);
      const address = requireText(row.address, `${label}住所`);
      const item = requireText(row.item, `${label}品名`);
      const quantity = integer(row.quantity, `${label}個数`, 1);
      const unitPrice = integer(row.unitPrice, `${label}単価`);
      const subtotal = safe(quantity * unitPrice, `${label}小計`);
      // 10%・円未満切り捨て。0.1の浮動小数点誤差を避け、整数で計算します。
      const tax = (subtotal - subtotal % 10) / 10;
      const total = safe(subtotal + tax, `${label}合計`);
      invoices.push({ invoiceId, client, address, item, quantity, unitPrice, subtotal, tax, total });
    });
    return invoices;
  }

  /** BOM、CRLF、引用符内のカンマ・改行・二重引用符を読み取ります。 */
  function parseCSV(source) {
    if (typeof source !== 'string') throw new Error('CSVの文字列を指定してください。');
    source = source.replace(/^\uFEFF/, '');
    if (!source) return [];
    const rows = [];
    let row = [], field = '', quoted = false, closed = false;
    function endField() { row.push(field); field = ''; closed = false; }
    function endRow() { endField(); rows.push(row); row = []; }
    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (quoted) {
        if (char === '"') {
          if (source[i + 1] === '"') { field += '"'; i += 1; }
          else { quoted = false; closed = true; }
        } else if (char === '\r') {
          field += '\n';
          if (source[i + 1] === '\n') i += 1;
        } else field += char;
      } else if (char === ',') endField();
      else if (char === '\n' || char === '\r') {
        endRow();
        if (char === '\r' && source[i + 1] === '\n') i += 1;
      } else if (char === '"' && !field && !closed) quoted = true;
      else {
        if (closed || char === '"') throw new Error(`CSVの${rows.length + 1}レコード目：引用符の位置を確認してください。`);
        field += char;
      }
    }
    if (quoted) throw new Error('CSVの引用符が閉じられていません。');
    if (row.length || field || closed) endRow();
    return rows;
  }

  /** 注文CSV → 1注文1行。同じ品名は個数も合算し、宛先違いは止めます。 */
  function prepareShipments(csv) {
    const grid = parseCSV(csv);
    const required = ['注文番号', '宛名', '住所', '品名', '個数'];
    const headerIndex = grid.findIndex(row => row.some(cell => text(cell)));
    if (headerIndex < 0) return { rows: [], inputRows: 0, ignoredRows: grid.length };
    const headers = grid[headerIndex].map(text);
    for (const name of required) {
      if (!headers.includes(name)) throw new Error(`CSVの見出しに「${name}」がありません。`);
      if (headers.indexOf(name) !== headers.lastIndexOf(name)) throw new Error(`CSVの見出し「${name}」が重複しています。`);
    }
    const columns = required.map(name => headers.indexOf(name));
    const orders = new Map();
    let inputRows = 0;
    let ignoredRows = headerIndex;
    grid.slice(headerIndex + 1).forEach((row, index) => {
      if (row.every(cell => !text(cell))) { ignoredRows += 1; return; }
      const label = `CSVの${headerIndex + index + 2}レコード目：`;
      if (row.length !== headers.length) throw new Error(`${label}列の数が見出しと合いません。`);
      const [orderId, name, address, item, rawQuantity] = columns.map(column => text(row[column]));
      [orderId, name, address, item].forEach((value, i) => requireText(value, `${label}${required[i]}`));
      const quantity = integer(rawQuantity, `${label}個数`, 1);
      if (!orders.has(orderId)) orders.set(orderId, { orderId, name, address, items: new Map(), quantity: 0 });
      const order = orders.get(orderId);
      if (order.name !== name || order.address !== address) {
        throw new Error(`${label}同じ注文番号で宛名・住所が異なります。元のCSVを確認してください。`);
      }
      order.items.set(item, safe((order.items.get(item) || 0) + quantity, `${label}品名ごとの個数`));
      order.quantity = safe(order.quantity + quantity, `${label}注文の個数`);
      inputRows += 1;
    });
    const rows = Array.from(orders.values(), order => ({
      ...order, items: Array.from(order.items, ([name, quantity]) => ({ name, quantity }))
    }));
    return { rows, inputRows, ignoredRows };
  }

  /** UTF-8 BOM付きCSV。表計算ソフトで文字列が数式になるのを抑えます。 */
  function toCSV(rows) {
    return '\uFEFF' + rows.map(row => row.map(value => {
      let cell = value == null ? '' : String(value);
      if (typeof value === 'string' && /^(?:\s*[=+@-]|[\t\r\n])/.test(cell)) cell = "'" + cell;
      return '"' + cell.replace(/"/g, '""') + '"';
    }).join(',')).join('\r\n');
  }

  const api = { summarizeSales, createInvoices, prepareShipments, parseCSV, toCSV };
  if (typeof window !== 'undefined') window.AutoSamples = api;
  if (typeof module !== 'undefined') module.exports = api;
}());
