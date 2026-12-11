// Giả lập các dịch vụ Google Apps Script để chạy apps-script/dist/Code.gs trong Node (không cần mạng, không gửi gì thật).
import vm from 'node:vm';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const signed = (buf) => [...buf].map((b) => (b > 127 ? b - 256 : b));

class FakeRange {
  constructor(sheet, row, col, nr, nc) { Object.assign(this, { sheet, row, col, nr, nc }); }
  getRow() { return this.row; }
  getValues() {
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const src = this.sheet.rows[this.row - 1 + r] || [];
      const line = [];
      for (let c = 0; c < this.nc; c++) { const v = src[this.col - 1 + c]; line.push(v === undefined ? '' : v); }
      out.push(line);
    }
    return out;
  }
  getValue() { return this.getValues()[0][0]; }
  setValues(vals) {
    vals.forEach((line, r) => line.forEach((v, c) => this.sheet._set(this.row + r, this.col + c, v)));
    return this;
  }
  setValue(v) { this.sheet._set(this.row, this.col, v); return this; }
  setNumberFormat() { return this; }
  createTextFinder(text) {
    const range = this;
    let entire = false;
    return {
      matchEntireCell(b) { entire = b; return this; },
      findAll() {
        const hits = [];
        range.getValues().forEach((line, r) => line.forEach((v, c) => {
          const s = v instanceof Date ? v.toISOString() : String(v);
          if (entire ? s === String(text) : s.includes(String(text))) hits.push(new FakeRange(range.sheet, range.row + r, range.col + c, 1, 1));
        }));
        return hits;
      },
    };
  }
}

class FakeSheet {
  constructor(name) { this.name = name; this.rows = []; this.maxRows = 1000; this.protections = 0; }
  getName() { return this.name; }
  _set(r, c, v) {
    while (this.rows.length < r) this.rows.push([]);
    const row = this.rows[r - 1];
    while (row.length < c) row.push('');
    row[c - 1] = typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v; // Sheets bỏ dấu ' khi lưu văn bản
  }
  getLastRow() {
    for (let i = this.rows.length; i > 0; i--) if (this.rows[i - 1].some((v) => v !== '' && v !== null && v !== undefined)) return i;
    return 0;
  }
  getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); }
  getMaxRows() { return this.maxRows; }
  getRange(r, c, nr = 1, nc = 1) { return new FakeRange(this, r, c, nr, nc); }
  // Giống Sheets thật (đã gặp trên Staging): appendRow tự đổi chuỗi dạng số thành số, mất số 0 đầu — trừ khi có dấu ' phía trước
  appendRow(arr) { const r = this.getLastRow() + 1; arr.forEach((v, i) => this._set(r, i + 1, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v)); return this; }
  deleteRow(r) { this.rows.splice(r - 1, 1); }
  setFrozenRows() { return this; }
  protect() {
    this.protections++;
    const p = { setDescription: () => p, addEditor: () => p, removeEditors: () => p, getEditors: () => [], canDomainEdit: () => false, setDomainEdit: () => p };
    return p;
  }
  /** Tiện cho kiểm thử: các dòng dưới dạng object theo tiêu đề. */
  objects() {
    const [head, ...rest] = this.rows;
    return rest.filter((r) => r.some((v) => v !== '')).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
  }
}

class FakeSpreadsheet {
  constructor() { this.sheets = {}; }
  getSheetByName(n) { return this.sheets[n] || null; }
  insertSheet(n) { return (this.sheets[n] = new FakeSheet(n)); }
}

export function createGas({ props = {}, mailQuota = 100, fetchHandler } = {}) {
  const ss = new FakeSpreadsheet();
  const properties = { ...props };
  const cache = new Map();
  const mails = [];
  const fetches = [];
  const state = { mailQuota, fetchHandler: fetchHandler || (() => ({ status: 404, body: {} })), alerts: [], uiAnswer: 'YES', lockLog: [] };

  const sandbox = {
    console: { log() {}, error() {}, warn() {} },
    SpreadsheetApp: {
      getActive: () => ss,
      flush: () => { state.lockLog.push('flush'); },
      openById: () => (state.archive = state.archive || new FakeSpreadsheet()),
      getActiveSheet: () => state.activeSheet,
      getUi: () => ({
        alert: (msg) => { state.alerts.push(msg); return state.uiAnswer; },
        ButtonSet: { YES_NO: 'YES_NO' }, Button: { YES: 'YES', NO: 'NO' },
        createMenu: () => { const m = { addItem: () => m, addSeparator: () => m, addToUi: () => m }; return m; },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (properties[k] === undefined ? null : properties[k]),
        setProperty: (k, v) => { properties[k] = String(v); },
        deleteProperty: (k) => { delete properties[k]; },
        getProperties: () => ({ ...properties }),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { cache.set(k, String(v)); },
        remove: (k) => { cache.delete(k); },
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock() { state.lockLog.push('lock'); }, releaseLock() { state.lockLog.push('release'); } }) },
    Utilities: {
      Charset: { UTF_8: 'utf8' },
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeHmacSha256Signature: (v, k) => signed(createHmac('sha256', k).update(String(v), 'utf8').digest()),
      computeDigest: (alg, v) => signed(createHash('sha256').update(String(v), 'utf8').digest()),
      getUuid: () => randomUUID(),
      base64Encode: (s) => Buffer.from(String(s), 'utf8').toString('base64'),
    },
    MailApp: {
      sendEmail: (m) => { if (state.failMail) { state.failMail--; throw new Error('SMTP giả lỗi'); } state.mailQuota--; mails.push(m); },
      getRemainingDailyQuota: () => state.mailQuota,
    },
    UrlFetchApp: {
      fetch: (url, opt = {}) => {
        const body = opt.payload ? JSON.parse(opt.payload) : null;
        fetches.push({ url, method: opt.method || 'get', body, headers: opt.headers });
        const r = state.fetchHandler(url, { ...opt, body }) || { status: 200, body: {} };
        return { getContentText: () => JSON.stringify(r.body), getResponseCode: () => r.status || 200 };
      },
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ body: s, setMimeType() { return this; } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.test' }) },
    ScriptApp: {
      getService: () => ({ getUrl: () => properties.__EXEC_URL || 'https://script.google.com/macros/s/TEST/exec' }),
      getProjectTriggers: () => state.triggers || [],
      deleteTrigger: () => {},
      newTrigger: (fn) => {
        const b = { timeBased: () => b, everyMinutes: () => b, everyDays: () => b, atHour: () => b, onMonthDay: () => b,
          create: () => { (state.triggers = state.triggers || []).push({ getHandlerFunction: () => fn }); } };
        return b;
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(new URL('../../apps-script/dist/Code.gs', import.meta.url), 'utf8'), sandbox, { filename: 'Code.gs' });
  const g = sandbox;
  return {
    g, ss, props: properties, cache, mails, fetches, state,
    sheet: (n) => ss.getSheetByName(n),
    rows: (n) => (ss.getSheetByName(n) ? ss.getSheetByName(n).objects() : []),
    setNow: (ms) => { g.Clock.now = () => ms; },
    post: (obj) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(obj) } }).body),
  };
}

/** Dựng dữ liệu cũ giống production: tab "Đơn hàng" và "Kho sản phẩm" (link giao file giả). */
export function seedLegacy(env) {
  const ss = env.ss;
  const o = ss.insertSheet('Đơn hàng');
  o.appendRow(['Thời gian tạo', 'Mã đơn (orderCode)', 'Mã SP', 'Tên SP', 'Số tiền', 'Họ tên', 'Email', 'SĐT / Zalo', 'Trạng thái', 'Thời điểm gửi mail', 'Ghi chú', 'Đồng ý nhận khuyến mãi']);
  const k = ss.insertSheet('Kho sản phẩm');
  k.appendRow(['Mã SP', 'Tên', 'Giá', 'Trạng thái', 'deliveryUrl', 'Ghi chú', 'Gồm mã (chỉ dùng cho combo)']);
  [
    ['OT01', 'Weekly Planner', 69000, 'selling', 'https://docs.google.com/spreadsheets/d/FAKE_OT01/copy', '', ''],
    ['OT02', 'Việc của team', 79000, 'selling', 'https://docs.google.com/spreadsheets/d/FAKE_OT02/copy', '', ''],
    ['OT03', 'Thu chi & Lãi lỗ quán cà phê', 75000, 'selling', 'https://docs.google.com/spreadsheets/d/FAKE_OT03/copy', '', ''],
    ['CB01', 'Bộ quản lý việc', 129000, 'selling', '', '', 'OT01,OT02'],
    ['OT04', 'Sổ chi tiêu cá nhân', 59000, 'selling', 'https://docs.google.com/spreadsheets/d/FAKE_OT04/copy', '', ''],
    ['CB02', 'Bộ kế hoạch & chi tiêu cá nhân', 109000, 'selling', '', '', 'OT01,OT04'],
    ['CB03', 'Bộ thu chi quán & chi tiêu cá nhân', 115000, 'selling', '', '', 'OT03,OT04'],
  ].forEach((r) => k.appendRow(r));
}

export const BASE_PROPS = {
  PAYOS_CLIENT_ID: 'cid', PAYOS_API_KEY: 'key', PAYOS_CHECKSUM_KEY: 'checksum-test', SITE_URL: 'https://otinh.example.test',
  GATEWAY_SECRET: 'gw-secret-test', PASSWORD_PEPPER: 'pepper-test', MAIL_MODE: 'live',
};

/** payOS giả: tạo link thành công; GET trạng thái theo bảng state.payos[orderCode]. */
export function payosHandler(env, { failCreate = false } = {}) {
  return (url, opt) => {
    if (url.endsWith('/v2/payment-requests') && opt.method === 'post') {
      if (failCreate) return { status: 200, body: { code: '20', desc: 'Lỗi giả lập' } };
      return { status: 200, body: { code: '00', data: { checkoutUrl: 'https://pay.payos.vn/web/' + opt.body.orderCode, paymentLinkId: 'plink-' + opt.body.orderCode } } };
    }
    const m = url.match(/\/v2\/payment-requests\/(\d+)$/);
    if (m) {
      const info = (env.state.payos || {})[m[1]];
      return info ? { status: 200, body: { code: '00', data: info } } : { status: 200, body: { code: '101', desc: 'not found' } };
    }
    if (url.endsWith('/catalog.json')) return { status: 200, body: env.state.siteCatalog || { items: [] } };
    return { status: 404, body: {} };
  };
}

/** Ký gói tin như Vercel Gateway. */
export function gwEnvelope(action, data, { token = '', ip_hash = '', ua_hash = '', click_id = '', secret = BASE_PROPS.GATEWAY_SECRET, ts = Date.now(), nonce } = {}) {
  const body = JSON.stringify(data || {});
  const n = nonce || randomUUID().replace(/-/g, '');
  const base = [1, action, ts, n, ip_hash, ua_hash, click_id, token, body].join('\n');
  return { gw: 1, v: 1, action, ts, nonce: n, ip_hash, ua_hash, click_id, token, body, sig: createHmac('sha256', secret).update(base, 'utf8').digest('hex') };
}

/** Ký webhook payOS như payOS. */
export function signWebhook(data, key = BASE_PROPS.PAYOS_CHECKSUM_KEY) {
  const text = Object.keys(data).sort().map((k) => {
    let v = data[k];
    if (v === null || v === undefined || v === 'null' || v === 'undefined') v = '';
    else if (typeof v === 'object') v = JSON.stringify(v);
    return k + '=' + v;
  }).join('&');
  return { code: '00', desc: 'success', success: true, data, signature: createHmac('sha256', key).update(text, 'utf8').digest('hex') };
}
