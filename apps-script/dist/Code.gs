// ===== FILE SINH TỰ ĐỘNG bởi apps-script/build.mjs — KHÔNG SỬA TRỰC TIẾP. Sửa apps-script/src/ rồi chạy npm run gas:build =====
// Sinh lúc 2026-12-13T12:44:11.750Z từ 19 file nguồn
var CATALOG_META_BUILD = {"products":[{"code":"OT01","slug":"weekly-planner","name":"Weekly Planner","kind":"single","price":69000,"original_price":99000},{"code":"OT02","slug":"viec-cua-team","name":"Việc của team","kind":"single","price":79000,"original_price":119000},{"code":"OT03","slug":"thu-chi-quan-ca-phe","name":"Thu chi & Lãi lỗ quán cà phê","kind":"single","price":75000,"original_price":109000},{"code":"OT04","slug":"so-chi-tieu-ca-nhan","name":"Sổ chi tiêu cá nhân","kind":"single","price":59000,"original_price":99000}],"bundles":[{"code":"CB01","slug":"bo-quan-ly-viec","name":"Bộ quản lý việc","kind":"combo","price":129000,"original_price":218000,"items":["OT01","OT02"]},{"code":"CB02","slug":"bo-ke-hoach-chi-tieu-ca-nhan","name":"Bộ kế hoạch & chi tiêu cá nhân","kind":"combo","price":109000,"original_price":128000,"items":["OT01","OT04"]},{"code":"CB03","slug":"bo-thu-chi-quan-va-chi-tieu-ca-nhan","name":"Bộ thu chi quán & chi tiêu cá nhân","kind":"combo","price":115000,"original_price":134000,"items":["OT03","OT04"]}]};

// ===== 00_config.js =====
/**
 * Ô Tính · Backend Apps Script (Affiliate MVP)
 * File sinh tự động: KHÔNG sửa trực tiếp apps-script/dist/Code.gs, sửa trong apps-script/src/ rồi chạy `npm run gas:build`.
 *
 * Kiến trúc: router (30) → services (20–29) → repositories (11) → SheetsTable (10) → Google Sheets.
 * Services không gọi SpreadsheetApp; mọi dịch vụ Google đi qua adapter trong 12_adapters.js.
 *
 * Script Properties (Cài đặt dự án → Thuộc tính tập lệnh), KHÔNG ghi vào code:
 *   PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY   khoá payOS
 *   SITE_URL              https://otinhsheet.vercel.app (không có / cuối)
 *   SUPPORT_ZALO          (tuỳ chọn) số Zalo trong email
 *   MAIL_SHARED_SECRET    (tuỳ chọn) bí mật cho handleSendMail
 *   GATEWAY_SECRET        bí mật dùng chung với Vercel Gateway (api/gw.js)
 *   PASSWORD_PEPPER       bí mật trộn vào băm mật khẩu
 *   DATA_MODE             legacy (mặc định) | v2  → nơi lưu đơn mới
 *   MAIL_MODE             live (mặc định) | log | redirect → staging dùng log/redirect
 *   MAIL_REDIRECT_TO      email nhận mọi thư khi MAIL_MODE=redirect
 *   ENV_NAME              production | staging (hiện trong dashboard)
 *   ADMIN_EMAIL, ADMIN_INITIAL_PASSWORD   chỉ dùng một lần cho setupAdmin(); xoá sau khi đổi mật khẩu
 */

var APP = {
  VERSION: '2.0.0-affiliate-mvp',
  TZ: 'Asia/Ho_Chi_Minh',
  LEGACY_ORDERS: 'Đơn hàng',
  LEGACY_STORE: 'Kho sản phẩm',
  PAYOS_HOST: 'https://api-merchant.payos.vn',
  SESSION_DAYS: 7,
  CLICK_DEDUPE_MINUTES: 30,
  LOGIN_MAX_FAILS: 5,
  LOGIN_LOCK_MINUTES: 15,
  GATEWAY_MAX_SKEW_MS: 5 * 60 * 1000,
  MAX_PAGE_SIZE: 100,
  KDF: { N: 32768, r: 8, p: 1 }, // scrypt ở Gateway (xem docs/affiliate/05_AFFILIATE_SECURITY.md)
};

// Kiểu cột: id/int = số nguyên · money = số nguyên VNĐ · rate = thập phân · bool = TRUE/FALSE
//           iso = chuỗi ISO 8601 UTC · json = chuỗi JSON · text = chuỗi (định dạng @, chống công thức)
var SCHEMA = {
  users: {
    seq: 'users',
    cols: [['id', 'id'], ['email', 'text'], ['password_hash', 'text'], ['role', 'text'], ['status', 'text'],
      ['last_login_at', 'iso'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  affiliate_profiles: {
    seq: 'affiliate_profiles',
    cols: [['id', 'id'], ['user_id', 'int'], ['affiliate_code', 'text'], ['full_name', 'text'], ['email', 'text'],
      ['phone', 'text'], ['bank_name', 'text'], ['bank_account', 'text'], ['bank_account_last4', 'text'],
      ['bank_owner', 'text'], ['rate_single_override', 'rate'], ['rate_combo_override', 'rate'], ['status', 'text'],
      ['approved_at', 'iso'], ['approved_by_id', 'int'], ['reject_reason', 'text'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  products: {
    seq: 'products',
    cols: [['id', 'id'], ['product_code', 'text'], ['slug', 'text'], ['name', 'text'], ['product_type', 'text'],
      ['price', 'money'], ['original_price', 'money'], ['status', 'text'], ['delivery_url', 'text'],
      ['commission_rate_override', 'rate'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  combos: {
    seq: 'products', // dùng chung bộ đếm với products (cùng bảng products ở MySQL)
    cols: [['id', 'id'], ['product_code', 'text'], ['slug', 'text'], ['name', 'text'], ['product_type', 'text'],
      ['price', 'money'], ['original_price', 'money'], ['status', 'text'], ['commission_rate_override', 'rate'],
      ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  combo_items: {
    cols: [['combo_id', 'int'], ['product_id', 'int'], ['position', 'int']],
  },
  orders: {
    seq: 'orders',
    cols: [['id', 'id'], ['order_code', 'text'], ['product_id', 'int'], ['product_code', 'text'], ['product_name', 'text'],
      ['product_type', 'text'], ['unit_price', 'money'], ['subtotal', 'money'], ['discount_amount', 'money'],
      ['total_amount', 'money'], ['buyer_name', 'text'], ['buyer_email', 'text'], ['buyer_phone', 'text'],
      ['marketing_opt_in', 'bool'], ['payment_status', 'text'], ['order_status', 'text'], ['affiliate_id', 'int'],
      ['affiliate_click_id', 'int'], ['attribution_type', 'text'], ['match_email', 'bool'], ['match_phone', 'bool'],
      ['commission_rate_snapshot', 'rate'], ['ip_hash', 'text'], ['is_test', 'bool'], ['source', 'text'],
      ['payment_link_id', 'text'], ['transaction_reference', 'text'], ['counter_account_masked', 'text'],
      ['paid_at', 'iso'], ['delivered_at', 'iso'], ['delivery_attempts', 'int'], ['delivery_locked_at', 'iso'],
      ['last_error', 'text'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  affiliate_clicks: {
    seq: 'affiliate_clicks',
    cols: [['id', 'id'], ['click_id', 'text'], ['affiliate_id', 'int'], ['landing_page', 'text'], ['product_code', 'text'],
      ['referrer', 'text'], ['ip_hash', 'text'], ['ua_hash', 'text'], ['clicked_at', 'iso']],
  },
  commissions: {
    seq: 'commissions',
    cols: [['id', 'id'], ['affiliate_id', 'int'], ['order_id', 'int'], ['attribution_type', 'text'], ['order_amount', 'money'],
      ['commission_rate', 'rate'], ['commission_amount', 'money'], ['status', 'text'], ['available_at', 'iso'],
      ['payout_id', 'int'], ['created_at', 'iso'], ['approved_at', 'iso'], ['paid_at', 'iso'], ['reversed_at', 'iso'],
      ['reversal_reason', 'text']],
  },
  commission_adjustments: {
    seq: 'commission_adjustments',
    cols: [['id', 'id'], ['commission_id', 'int'], ['refund_id', 'int'], ['amount', 'money'], ['reason', 'text'],
      ['payout_id', 'int'], ['created_at', 'iso']],
  },
  payouts: {
    seq: 'payouts',
    cols: [['id', 'id'], ['payout_code', 'text'], ['affiliate_id', 'int'], ['amount', 'money'], ['tax_withheld', 'money'],
      ['bank_name', 'text'], ['bank_account', 'text'], ['bank_owner', 'text'], ['status', 'text'],
      ['transaction_reference', 'text'], ['note', 'text'], ['created_by_id', 'int'], ['created_at', 'iso'],
      ['approved_at', 'iso'], ['paid_at', 'iso']],
  },
  risk_alerts: {
    seq: 'risk_alerts',
    cols: [['id', 'id'], ['dedupe_key', 'text'], ['affiliate_id', 'int'], ['rule_code', 'text'], ['ip_hash', 'text'],
      ['window_date', 'text'], ['order_count', 'int'], ['order_ids', 'json'], ['status', 'text'], ['reviewed_by_id', 'int'],
      ['reviewed_at', 'iso'], ['review_note', 'text'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  settings: {
    cols: [['setting_key', 'text'], ['setting_value', 'text'], ['value_type', 'text'], ['description', 'text'],
      ['updated_by_id', 'int'], ['updated_at', 'iso']],
  },
  audit_logs: {
    seq: 'audit_logs',
    cols: [['id', 'id'], ['actor_user_id', 'int'], ['action', 'text'], ['entity', 'text'], ['entity_id', 'text'],
      ['before', 'json'], ['after', 'json'], ['ip_hash', 'text'], ['created_at', 'iso']],
  },
  user_sessions: {
    seq: 'user_sessions',
    cols: [['id', 'id'], ['user_id', 'int'], ['token_hash', 'text'], ['expires_at', 'iso'], ['revoked_at', 'iso'],
      ['ip_hash', 'text'], ['created_at', 'iso']],
  },
  payment_events: {
    seq: 'payment_events',
    cols: [['id', 'id'], ['event_key', 'text'], ['order_code', 'text'], ['signature_valid', 'bool'], ['payload', 'json'],
      ['result', 'text'], ['received_at', 'iso'], ['processed_at', 'iso']],
  },
  refunds: {
    seq: 'refunds',
    cols: [['id', 'id'], ['order_id', 'int'], ['amount', 'money'], ['reason', 'text'], ['status', 'text'],
      ['bank_reference', 'text'], ['created_by_id', 'int'], ['created_at', 'iso'], ['done_at', 'iso']],
  },
};

// Cấu hình mặc định: chỉ thêm khi thiếu, không ghi đè giá trị admin đã sửa
var DEFAULT_SETTINGS = [
  ['AFFILIATE_ENABLED', 'false', 'boolean', 'Bật/tắt toàn bộ Affiliate'],
  ['PRODUCT_COMMISSION', '0.35', 'decimal', 'Tỷ lệ hoa hồng mặc định cho mẫu lẻ (0–0.9)'],
  ['COMBO_COMMISSION', '0.40', 'decimal', 'Tỷ lệ hoa hồng mặc định cho combo (0–0.9)'],
  ['COOKIE_DAYS', '30', 'integer', 'Số ngày ghi nhận người giới thiệu (1–365)'],
  ['COMMISSION_HOLD_DAYS', '7', 'integer', 'Số ngày giữ hoa hồng trước khi duyệt (0–90)'],
  ['MIN_PAYOUT', '100000', 'integer', 'Số dư tối thiểu để chi (VNĐ)'],
  ['PAYOUT_DAY', '5', 'integer', 'Ngày chi hoa hồng hằng tháng (1–28)'],
  ['RISK_SAME_IP_MAX_ORDERS', '3', 'integer', 'Số đơn đã trả cùng ip_hash của 1 CTV để tạo cảnh báo (2–100)'],
  ['RISK_WINDOW_HOURS', '24', 'integer', 'Khoảng thời gian xét cảnh báo IP (giờ, 1–720)'],
];

var SETTING_RULES = {
  AFFILIATE_ENABLED: { type: 'boolean' },
  PRODUCT_COMMISSION: { type: 'decimal', min: 0, max: 0.9 },
  COMBO_COMMISSION: { type: 'decimal', min: 0, max: 0.9 },
  COOKIE_DAYS: { type: 'integer', min: 1, max: 365 },
  COMMISSION_HOLD_DAYS: { type: 'integer', min: 0, max: 90 },
  MIN_PAYOUT: { type: 'integer', min: 0, max: 100000000 },
  PAYOUT_DAY: { type: 'integer', min: 1, max: 28 },
  RISK_SAME_IP_MAX_ORDERS: { type: 'integer', min: 2, max: 100 },
  RISK_WINDOW_HOURS: { type: 'integer', min: 1, max: 720 },
};

var STATUS = {
  PAY: { PENDING: 'pending', PAID: 'paid', FAILED: 'failed', EXPIRED: 'expired', CANCELLED: 'cancelled', REFUNDED: 'refunded', PARTIAL: 'partially_refunded' },
  ORDER: { NEW: 'new', DELIVERED: 'delivered', DELIVERY_FAILED: 'delivery_failed', CANCELLED: 'cancelled' },
  AFF: { PENDING: 'pending', APPROVED: 'approved', LOCKED: 'locked', REJECTED: 'rejected' },
  COM: { PENDING: 'pending', APPROVED: 'approved', PAID: 'paid', REVERSED: 'reversed' },
  PAYOUT: { DRAFT: 'draft', APPROVED: 'approved', PAID: 'paid', CANCELLED: 'cancelled' },
  RISK: ['open', 'reviewed_ok', 'reviewed_suspicious', 'dismissed'],
  REFUND: ['requested', 'done', 'rejected'],
};

// Thông tin công khai của danh mục (sinh từ data/products.json lúc gas:build). KHÔNG chứa link giao file.
var CATALOG_META = typeof CATALOG_META_BUILD !== 'undefined' ? CATALOG_META_BUILD : { products: [], bundles: [] };


// ===== 01_util.js =====
// ---------- Tiện ích thuần (không gọi dịch vụ Google) ----------

/** Lỗi trả về cho người dùng: message thân thiện + mã lỗi máy đọc được. */
function AppError(message, code, status) {
  var e = new Error(message);
  e.userMessage = message;
  e.code = code || 'BAD_REQUEST';
  e.status = status || 400;
  return e;
}
function userError(msg) { return AppError(msg, 'BAD_REQUEST'); } // giữ tên cũ cho code phiên bản 5

function normEmail(s) { return String(s || '').trim().toLowerCase().slice(0, 254); }
function isEmail(s) { return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(s || '')); }

/** SĐT Việt Nam → 0xxxxxxxxx (docs/audit/08). Trả '' nếu trống. */
function normPhone(raw) {
  var s = String(raw || '').replace(/[\s.\-()]/g, '');
  if (!s) return '';
  if (s.indexOf('+84') === 0) s = '0' + s.slice(3);
  else if (/^84\d{9}$/.test(s)) s = '0' + s.slice(2);
  return s.slice(0, 20);
}

function money(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; }

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Đảm bảo link giao hàng luôn là dạng /copy (khách thấy ngay hộp thoại "Tạo bản sao", không mở file gốc)
function toCopyUrl(url) {
  var m = String(url).match(/\/d\/([A-Za-z0-9_-]+)/);
  if (!m) return url;
  return 'https://docs.google.com/spreadsheets/d/' + m[1] + '/copy';
}

/** Đồng hồ dùng chung (kiểm thử có thể thay Clock.now). */
var Clock = { now: function () { return Date.now(); } };
function isoNow(ms) { return new Date(ms === undefined ? Clock.now() : ms).toISOString(); }
function isoAddDays(iso, days) { return new Date(new Date(iso).getTime() + days * 86400000).toISOString(); }
function msOf(iso) { var t = iso ? new Date(iso).getTime() : NaN; return isNaN(t) ? 0 : t; }

/** Ngày theo giờ Việt Nam (UTC+7, không đổi giờ) dạng YYYY-MM-DD. */
function vnDate(iso) { return new Date(msOf(iso) + 7 * 3600000).toISOString().slice(0, 10); }

function toInt(v, def) { var n = parseInt(v, 10); return isNaN(n) ? def : n; }
function clampInt(v, min, max, def) { var n = toInt(v, def); return Math.max(min, Math.min(max, n)); }

/** Che email: n***@gmail.com · che mã đơn: 1795…7168 · 4 số cuối TK. */
function maskEmail(e) { var s = String(e || ''); var i = s.indexOf('@'); return i > 0 ? s[0] + '***' + s.slice(i) : ''; }
function maskOrderCode(c) { var s = String(c || ''); return s.length > 8 ? s.slice(0, 4) + '…' + s.slice(-4) : s; }
function last4(acc) { var s = String(acc || '').replace(/\s+/g, ''); return s ? s.slice(-4) : ''; }
function maskAccount(acc) { var s = last4(acc); return s ? '****' + s : ''; }

function pick(obj, keys) { var o = {}; keys.forEach(function (k) { o[k] = obj[k]; }); return o; }
function round0(n) { return Math.round(Number(n) || 0); }

/** Giới hạn độ dài chuỗi nhập từ người dùng. */
function str(v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 200); }

/** Phân trang chung. */
function paginate(rows, page, size) {
  var s = clampInt(size, 1, APP.MAX_PAGE_SIZE, 20);
  var p = clampInt(page, 1, 100000, 1);
  return { items: rows.slice((p - 1) * s, p * s), page: p, size: s, total: rows.length };
}

/** Khoảng thời gian cho báo cáo: today | 7d | 30d | month | custom{from,to} (YYYY-MM-DD giờ VN). */
function rangeOf(range, nowMs) {
  var now = nowMs || Clock.now();
  var vnNow = new Date(now + 7 * 3600000);
  var startOfDayVn = Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate()) - 7 * 3600000;
  var r = range || {};
  var kind = typeof r === 'string' ? r : r.kind || '30d';
  if (kind === 'all') return { from: 0, to: now + 1 };
  if (kind === 'today') return { from: startOfDayVn, to: now + 1 };
  if (kind === '7d') return { from: startOfDayVn - 6 * 86400000, to: now + 1 };
  if (kind === 'month') return { from: Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), 1) - 7 * 3600000, to: now + 1 };
  if (kind === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(r.from || '') && /^\d{4}-\d{2}-\d{2}$/.test(r.to || '')) {
    return { from: new Date(r.from + 'T00:00:00+07:00').getTime(), to: new Date(r.to + 'T00:00:00+07:00').getTime() + 86400000 };
  }
  return { from: startOfDayVn - 29 * 86400000, to: now + 1 };
}
function inRange(iso, rg) { var t = msOf(iso); return t >= rg.from && t < rg.to; }


// ===== 10_sheets_table.js =====
// ---------- SheetsTable: đọc/ghi một tab theo TÊN CỘT, không dùng số dòng làm định danh ----------
// Chỉ lớp này (và 12_adapters, 50_setup) được gọi SpreadsheetApp.

function SheetsTable(ss, name) {
  this.ss = ss;
  this.name = name;
  this.def = SCHEMA[name];
  this.sheet = ss.getSheetByName(name);
  this._cache = null;
  if (!this.def) throw new Error('Không có schema cho tab ' + name);
}

SheetsTable.prototype.exists = function () { return !!this.sheet; };

SheetsTable.prototype._require = function () {
  if (!this.sheet) throw AppError('Hệ thống chưa khởi tạo tab "' + this.name + '". Chạy setupSchema().', 'NOT_READY', 503);
  if (!this._header) {
    var lastCol = this.sheet.getLastColumn();
    var header = lastCol ? this.sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    var idx = {};
    header.forEach(function (h, i) { if (h) idx[h] = i; });
    this.def.cols.forEach(function (c) {
      if (idx[c[0]] === undefined) throw new Error('Tab ' + this.name + ' thiếu cột ' + c[0]);
    }, this);
    this._header = header;
    this._idx = idx;
  }
  return this.sheet;
};

/** Ghi: chuỗi bắt đầu bằng = + - @ được thêm ' để Sheets không hiểu là công thức. */
function cellOut(type, v) {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'bool') return v === true || v === 'TRUE' || v === 'true';
  if (type === 'id' || type === 'int' || type === 'money') { var n = Number(v); return isNaN(n) ? '' : Math.round(n); }
  if (type === 'rate') { var r = Number(v); return isNaN(r) ? '' : r; }
  var s = type === 'json' ? JSON.stringify(v).slice(0, 45000) : String(v);
  // Dấu ' giữ nguyên văn bản: chặn công thức (= + - @) và chặn Sheets tự đổi chuỗi dạng số/ngày/TRUE thành số
  // (đã gặp trên Staging: SĐT 0943… mất số 0 đầu khi appendRow, làm sai nhận diện "tự mua" theo SĐT).
  return /^[=+\-@0-9.]/.test(s) || /^(true|false)$/i.test(s) ? "'" + s : s;
}

/** Đọc: đổi giá trị ô về kiểu JS. */
function cellIn(type, v) {
  if (type === 'bool') return v === true || String(v).toUpperCase() === 'TRUE';
  if (v === '' || v === null || v === undefined) return null;
  if (type === 'id' || type === 'int' || type === 'money') { var n = Number(v); return isNaN(n) ? null : n; }
  if (type === 'rate') { var r = Number(v); return isNaN(r) ? null : r; }
  if (type === 'json') { try { return JSON.parse(String(v)); } catch (e) { return null; } }
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

SheetsTable.prototype._toObj = function (rowValues, rowNum) {
  var o = { _row: rowNum };
  var idx = this._idx;
  this.def.cols.forEach(function (c) { o[c[0]] = cellIn(c[1], rowValues[idx[c[0]]]); });
  return o;
};

SheetsTable.prototype._toRow = function (obj) {
  var row = this._header.map(function () { return ''; });
  var idx = this._idx;
  this.def.cols.forEach(function (c) { row[idx[c[0]]] = cellOut(c[1], obj[c[0]]); });
  return row;
};

/** Toàn bộ dòng (cache trong một lần chạy, xoá khi ghi). */
SheetsTable.prototype.all = function () {
  if (this._cache) return this._cache;
  var sh = this._require();
  var last = sh.getLastRow();
  if (last < 2) return (this._cache = []);
  var values = sh.getRange(2, 1, last - 1, this._header.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    if (values[i].join('') === '') continue; // bỏ dòng trống
    out.push(this._toObj(values[i], i + 2));
  }
  return (this._cache = out);
};

/** Tìm 1 dòng theo khoá bằng TextFinder trên đúng cột, rồi kiểm tra lại giá trị trong dòng. */
SheetsTable.prototype.findOne = function (col, value) {
  if (value === null || value === undefined || value === '') return null;
  var sh = this._require();
  var last = sh.getLastRow();
  if (last < 2) return null;
  var c = this._idx[col] + 1;
  var matches = sh.getRange(2, c, last - 1, 1).createTextFinder(String(value)).matchEntireCell(true).findAll();
  for (var i = 0; i < matches.length; i++) {
    var r = matches[i].getRow();
    var obj = this._toObj(sh.getRange(r, 1, 1, this._header.length).getValues()[0], r);
    if (String(obj[col]) === String(value)) return obj;
  }
  return null;
};

SheetsTable.prototype.findAll = function (col, value) {
  return this.all().filter(function (o) { return String(o[col]) === String(value); });
};

SheetsTable.prototype.get = function (id) { return id === null || id === undefined ? null : this.findOne('id', id); };

/** Thêm dòng. Người gọi PHẢI đang giữ LockService (ctx.withLock). */
SheetsTable.prototype.insert = function (obj) {
  var sh = this._require();
  sh.appendRow(this._toRow(obj));
  this._cache = null;
  return obj;
};

/** Cập nhật theo khoá (mặc định id). Ghi lại cả dòng sau khi xác minh khoá. Người gọi PHẢI giữ lock. */
SheetsTable.prototype.update = function (keyValue, patch, keyCol) {
  var col = keyCol || 'id';
  var cur = this.findOne(col, keyValue);
  if (!cur) throw new Error('Không tìm thấy ' + this.name + ' ' + col + '=' + keyValue);
  var next = {};
  for (var k in cur) next[k] = cur[k];
  for (var p in patch) next[p] = patch[p];
  if (this._idx.updated_at !== undefined && patch.updated_at === undefined) next.updated_at = isoNow();
  this.sheet.getRange(cur._row, 1, 1, this._header.length).setValues([this._toRow(next)]);
  this._cache = null;
  next._row = cur._row;
  return next;
};


// ===== 11_repositories.js =====
// ---------- Repositories: truy cập dữ liệu theo nghiệp vụ, services chỉ dùng lớp này ----------

function makeRepos(ss, props, cache) {
  var t = {};
  Object.keys(SCHEMA).forEach(function (name) { t[name] = new SheetsTable(ss, name); });

  /** Cấp ID tăng dần từ Script Properties. Người gọi PHẢI giữ lock. Lần đầu tính từ ID lớn nhất đang có. */
  function nextId(tableName) {
    var seq = SCHEMA[tableName].seq;
    var key = 'SEQ_' + seq;
    var cur = toInt(props.getProperty(key), NaN);
    if (isNaN(cur)) {
      cur = 0;
      Object.keys(SCHEMA).forEach(function (n) {
        if (SCHEMA[n].seq === seq && t[n].exists()) t[n].all().forEach(function (r) { if (r.id > cur) cur = r.id; });
      });
    }
    cur += 1;
    props.setProperty(key, String(cur));
    return cur;
  }

  function insertWithId(name, obj) {
    obj.id = nextId(name);
    var now = isoNow();
    if (SCHEMA[name].cols.some(function (c) { return c[0] === 'created_at'; }) && !obj.created_at) obj.created_at = now;
    if (SCHEMA[name].cols.some(function (c) { return c[0] === 'updated_at'; }) && !obj.updated_at) obj.updated_at = now;
    return t[name].insert(obj);
  }

  // ----- danh mục (cache 10 phút, xoá khi admin sửa) -----
  var CATALOG_KEY = 'catalog_v2';
  function catalog() {
    var hit = cache.get(CATALOG_KEY);
    if (hit) return JSON.parse(hit);
    var products = t.products.all(), combos = t.combos.all(), items = t.combo_items.all();
    var data = { products: products, combos: combos, items: items };
    try { cache.put(CATALOG_KEY, JSON.stringify(data), 600); } catch (e) {}
    return data;
  }
  function clearCatalog() { cache.remove(CATALOG_KEY); }

  // ----- cấu hình (cache 10 phút) -----
  var SETTINGS_KEY = 'settings_v2';
  function settingsMap() {
    var hit = cache.get(SETTINGS_KEY);
    if (hit) return JSON.parse(hit);
    var map = {};
    DEFAULT_SETTINGS.forEach(function (d) { map[d[0]] = d[1]; });
    if (t.settings.exists()) t.settings.all().forEach(function (r) { map[r.setting_key] = r.setting_value; });
    try { cache.put(SETTINGS_KEY, JSON.stringify(map), 600); } catch (e) {}
    return map;
  }

  return {
    tables: t,
    nextId: nextId,
    insert: insertWithId,
    catalog: catalog,
    clearCatalog: clearCatalog,
    settingsMap: settingsMap,
    clearSettings: function () { cache.remove(SETTINGS_KEY); },

    users: {
      get: function (id) { return t.users.get(id); },
      byEmail: function (email) { return t.users.findOne('email', normEmail(email)); },
      insert: function (o) { return insertWithId('users', o); },
      update: function (id, p) { return t.users.update(id, p); },
      all: function () { return t.users.all(); },
    },
    profiles: {
      get: function (id) { return t.affiliate_profiles.get(id); },
      byUser: function (userId) { return t.affiliate_profiles.findOne('user_id', userId); },
      byCode: function (code) { return t.affiliate_profiles.findOne('affiliate_code', String(code || '').toUpperCase()); },
      byEmail: function (email) { return t.affiliate_profiles.findOne('email', normEmail(email)); },
      insert: function (o) { return insertWithId('affiliate_profiles', o); },
      update: function (id, p) { return t.affiliate_profiles.update(id, p); },
      all: function () { return t.affiliate_profiles.all(); },
    },
    orders: {
      get: function (id) { return t.orders.get(id); },
      byCode: function (code) { return t.orders.findOne('order_code', String(code)); },
      insert: function (o) { return insertWithId('orders', o); },
      update: function (id, p) { return t.orders.update(id, p); },
      all: function () { return t.orders.all(); },
      byAffiliate: function (affId) { return t.orders.findAll('affiliate_id', affId); },
      exists: function () { return t.orders.exists(); },
    },
    clicks: {
      byClickId: function (cid) { return t.affiliate_clicks.findOne('click_id', cid); },
      get: function (id) { return t.affiliate_clicks.get(id); },
      insert: function (o) { return insertWithId('affiliate_clicks', o); },
      all: function () { return t.affiliate_clicks.all(); },
      byAffiliate: function (affId) { return t.affiliate_clicks.findAll('affiliate_id', affId); },
    },
    commissions: {
      get: function (id) { return t.commissions.get(id); },
      byOrder: function (orderId) { return t.commissions.findOne('order_id', orderId); },
      insert: function (o) { return insertWithId('commissions', o); },
      update: function (id, p) { return t.commissions.update(id, p); },
      all: function () { return t.commissions.all(); },
      byAffiliate: function (affId) { return t.commissions.findAll('affiliate_id', affId); },
    },
    adjustments: {
      byRefund: function (refundId) { return t.commission_adjustments.findOne('refund_id', refundId); },
      byCommission: function (cid) { return t.commission_adjustments.findAll('commission_id', cid); },
      insert: function (o) { return insertWithId('commission_adjustments', o); },
      update: function (id, p) { return t.commission_adjustments.update(id, p); },
      all: function () { return t.commission_adjustments.all(); },
    },
    payouts: {
      get: function (id) { return t.payouts.get(id); },
      insert: function (o) { return insertWithId('payouts', o); },
      update: function (id, p) { return t.payouts.update(id, p); },
      all: function () { return t.payouts.all(); },
      byAffiliate: function (affId) { return t.payouts.findAll('affiliate_id', affId); },
    },
    risks: {
      get: function (id) { return t.risk_alerts.get(id); },
      byKey: function (k) { return t.risk_alerts.findOne('dedupe_key', k); },
      insert: function (o) { return insertWithId('risk_alerts', o); },
      update: function (id, p) { return t.risk_alerts.update(id, p); },
      all: function () { return t.risk_alerts.all(); },
    },
    settings: {
      get: function (k) { return t.settings.findOne('setting_key', k); },
      insert: function (o) { o.updated_at = o.updated_at || isoNow(); return t.settings.insert(o); },
      update: function (k, p) { return t.settings.update(k, p, 'setting_key'); },
      all: function () { return t.settings.all(); },
    },
    audit: {
      insert: function (o) { return insertWithId('audit_logs', o); },
      all: function () { return t.audit_logs.all(); },
    },
    sessions: {
      byHash: function (h) { return t.user_sessions.findOne('token_hash', h); },
      insert: function (o) { return insertWithId('user_sessions', o); },
      update: function (id, p) { return t.user_sessions.update(id, p); },
      byUser: function (uid) { return t.user_sessions.findAll('user_id', uid); },
      all: function () { return t.user_sessions.all(); },
    },
    comboItems: {
      /** Thay toàn bộ thành phần của một combo (bảng liên kết, không phải dữ liệu giao dịch). Người gọi giữ lock. */
      replace: function (comboId, rows) {
        var tb = t.combo_items;
        var sh = tb._require();
        tb.all().filter(function (x) { return x.combo_id === comboId; }).map(function (x) { return x._row; })
          .sort(function (a, b) { return b - a; }).forEach(function (row) { sh.deleteRow(row); });
        tb._cache = null;
        rows.forEach(function (x) { tb.insert(x); });
      },
    },
    events: {
      byKey: function (k) { return t.payment_events.findOne('event_key', k); },
      insert: function (o) { return insertWithId('payment_events', o); },
      update: function (id, p) { return t.payment_events.update(id, p); },
    },
    refunds: {
      get: function (id) { return t.refunds.get(id); },
      byOrder: function (orderId) { return t.refunds.findAll('order_id', orderId); },
      insert: function (o) { return insertWithId('refunds', o); },
      update: function (id, p) { return t.refunds.update(id, p); },
      all: function () { return t.refunds.all(); },
    },
  };
}


// ===== 12_adapters.js =====
// ---------- Adapter dịch vụ Google: gom mọi lời gọi Utilities/Lock/Cache/Mail/UrlFetch vào một chỗ ----------

function bytesToHex(bytes) {
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

var Crypto = {
  hmacHex: function (text, key) {
    return bytesToHex(Utilities.computeHmacSha256Signature(String(text), String(key), Utilities.Charset.UTF_8));
  },
  sha256Hex: function (text) {
    return bytesToHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8));
  },
  /** 2 UUID v4 ghép lại (~244 bit ngẫu nhiên). */
  token: function () { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); },
  b64: function (s) { return Utilities.base64Encode(String(s)); },
  /** So sánh không rò rỉ thời gian. */
  safeEqual: function (a, b) {
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    var x = 0;
    for (var i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return x === 0;
  },
};

function prop(key) { return PropertiesService.getScriptProperties().getProperty(key); }
function need(key) {
  var v = prop(key);
  if (!v) throw new Error('Thiếu Script Property: ' + key);
  return v;
}

/** Chạy fn trong LockService.getScriptLock(). Giữ khoá NGẮN: không gọi mạng/gửi mail bên trong. */
function withLock(fn, waitMs) {
  var lock = LockService.getScriptLock();
  lock.waitLock(waitMs || 20000);
  try { return fn(); } finally {
    // Đẩy mọi thay đổi xuống sheet TRƯỚC khi nhả khoá, để yêu cầu kế tiếp không đọc phải dữ liệu cũ
    // (Sheets gom lần ghi tới cuối execution; đã gặp trên Staging khi execution dừng ở hộp thông báo).
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

/** Gửi mail theo MAIL_MODE: live | log | redirect. Kiểm tra hạn mức trước khi gửi. */
var Mailer = {
  send: function (m) {
    var mode = prop('MAIL_MODE') || 'live';
    if (mode === 'log') { console.log('[mail:log] tới ' + maskEmail(m.to) + ' · ' + m.subject); return { ok: true, mode: 'log' }; }
    var quota = MailApp.getRemainingDailyQuota();
    if (quota < 1) throw new Error('Hết hạn mức gửi mail hôm nay');
    var to = m.to;
    var subject = m.subject;
    if (mode === 'redirect') {
      to = need('MAIL_REDIRECT_TO');
      subject = '[STAGING → ' + m.to + '] ' + m.subject;
    }
    MailApp.sendEmail({ to: to, subject: subject, body: m.text, htmlBody: m.html, name: 'Ô Tính' });
    return { ok: true, mode: mode, remaining: quota - 1 };
  },
  quota: function () { return MailApp.getRemainingDailyQuota(); },
};

var Http = {
  /** Gọi JSON, trả {status, json}. */
  json: function (url, opt) {
    var res = UrlFetchApp.fetch(url, {
      method: opt.method || 'get',
      contentType: 'application/json',
      headers: opt.headers || {},
      payload: opt.body ? JSON.stringify(opt.body) : undefined,
      muteHttpExceptions: true,
    });
    var json = {};
    try { json = JSON.parse(res.getContentText()); } catch (e) {}
    return { status: res.getResponseCode(), json: json };
  },
};

/** Ngữ cảnh cho services: chỉ chứa adapter, không chứa SpreadsheetApp. */
function buildCtx(meta) {
  var ss = SpreadsheetApp.getActive();
  var props = PropertiesService.getScriptProperties();
  var cache = CacheService.getScriptCache();
  var repos = makeRepos(ss, props, cache);
  var ctx = {
    repos: repos,
    props: props,
    cache: cache,
    crypto: Crypto,
    mail: Mailer,
    http: Http,
    withLock: withLock,
    now: function () { return Clock.now(); },
    meta: meta || {}, // { ip_hash, ua_hash, click_id, user, session } từ gateway
  };
  ctx.setting = function (key) { return repos.settingsMap()[key]; };
  ctx.settingNum = function (key) { return Number(repos.settingsMap()[key]); };
  ctx.settingBool = function (key) { return String(repos.settingsMap()[key]) === 'true'; };
  ctx.audit = function (action, entity, entityId, before, after) {
    repos.audit.insert({
      actor_user_id: ctx.meta.user ? ctx.meta.user.id : null,
      action: action, entity: entity, entity_id: String(entityId),
      before: before || null, after: after || null, ip_hash: ctx.meta.ip_hash || null,
    });
  };
  ctx.dataMode = function () { return props.getProperty('DATA_MODE') === 'v2' ? 'v2' : 'legacy'; };
  return ctx;
}


// ===== 20_auth.js =====
// ---------- Tài khoản, mật khẩu, phiên đăng nhập ----------
// Mật khẩu KHÔNG BAO GIỜ tới Apps Script: Gateway chạy scrypt (N=32768, r=8, p=1) và chỉ gửi khoá dẫn xuất.
// Apps Script lưu HMAC-SHA256(PASSWORD_PEPPER, khoá) → lộ sheet vẫn phải chạy scrypt + biết pepper mới dò được.
// Định dạng: scrypt1$N$r$p$<salt base64>$<hmac hex> · bootstrap$<salt> (admin đầu tiên, bắt đổi mật khẩu).

var Auth = {
  _pepper: function () { return need('PASSWORD_PEPPER'); },

  _checkKdf: function (k) {
    k = k || {};
    var N = Number(k.N), r = Number(k.r), p = Number(k.p);
    if (!(N >= 16384 && N <= 1048576 && (N & (N - 1)) === 0 && r >= 8 && r <= 16 && p >= 1 && p <= 4)) {
      throw AppError('Tham số băm mật khẩu không hợp lệ.', 'BAD_KDF');
    }
    return { N: N, r: r, p: p };
  },

  _makeHash: function (salt, key, kdf) {
    if (!/^[A-Za-z0-9+/=]{16,64}$/.test(String(salt)) || !/^[A-Za-z0-9+/=]{40,100}$/.test(String(key))) {
      throw AppError('Dữ liệu mật khẩu không hợp lệ.', 'BAD_KDF');
    }
    var k = Auth._checkKdf(kdf);
    return ['scrypt1', k.N, k.r, k.p, salt, Crypto.hmacHex(key, Auth._pepper())].join('$');
  },

  /** Muối và tham số để Gateway tính khoá. Email không tồn tại → muối giả ổn định (không lộ email nào đã đăng ký). */
  salt: function (ctx, email) {
    var u = ctx.repos.users.byEmail(email);
    var h = u ? String(u.password_hash || '') : '';
    var parts = h.split('$');
    if (parts[0] === 'scrypt1') return { alg: 'scrypt', N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]), salt: parts[4] };
    if (parts[0] === 'bootstrap') return { alg: 'hmac', salt: parts[1] };
    var fake = Crypto.b64(Crypto.hmacHex('fake-salt|' + normEmail(email), Auth._pepper()).slice(0, 24));
    return { alg: 'scrypt', N: APP.KDF.N, r: APP.KDF.r, p: APP.KDF.p, salt: fake };
  },

  _verify: function (u, data) {
    var parts = String(u.password_hash || '').split('$');
    if (parts[0] === 'scrypt1') {
      return !!data.password_key && Crypto.safeEqual(Crypto.hmacHex(String(data.password_key), Auth._pepper()), parts[5]);
    }
    if (parts[0] === 'bootstrap') {
      var initial = prop('ADMIN_INITIAL_PASSWORD');
      if (!initial || !data.password_proof) return false;
      return Crypto.safeEqual(Crypto.hmacHex(initial, parts[1]), String(data.password_proof));
    }
    return false;
  },

  // ----- giới hạn đăng nhập sai: 5 lần / 15 phút theo email và theo ip_hash -----
  _failKeys: function (ctx, email) {
    var keys = ['lf:e:' + Crypto.sha256Hex(normEmail(email)).slice(0, 32)];
    if (ctx.meta.ip_hash) keys.push('lf:i:' + String(ctx.meta.ip_hash).slice(0, 32));
    return keys;
  },
  _isLocked: function (ctx, email) {
    return Auth._failKeys(ctx, email).some(function (k) { return toInt(ctx.cache.get(k), 0) >= APP.LOGIN_MAX_FAILS; });
  },
  _recordFail: function (ctx, email) {
    Auth._failKeys(ctx, email).forEach(function (k) {
      ctx.cache.put(k, String(toInt(ctx.cache.get(k), 0) + 1), APP.LOGIN_LOCK_MINUTES * 60);
    });
  },

  /** Giới hạn tần suất chung (đăng ký, đặt lại mật khẩu...). */
  rateLimit: function (ctx, bucket, id, max, seconds) {
    var k = 'rl:' + bucket + ':' + Crypto.sha256Hex(String(id)).slice(0, 24);
    var n = toInt(ctx.cache.get(k), 0);
    if (n >= max) throw AppError('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', 'RATE_LIMIT', 429);
    ctx.cache.put(k, String(n + 1), seconds);
  },

  _newSession: function (ctx, user) {
    var token = ctx.crypto.token();
    var expires = isoAddDays(isoNow(), APP.SESSION_DAYS);
    ctx.repos.sessions.insert({ user_id: user.id, token_hash: ctx.crypto.sha256Hex(token), expires_at: expires, ip_hash: ctx.meta.ip_hash || '' });
    return { session_token: token, expires_at: expires };
  },

  _revokeAll: function (ctx, userId) {
    ctx.repos.sessions.byUser(userId).forEach(function (s) {
      if (!s.revoked_at) ctx.repos.sessions.update(s.id, { revoked_at: isoNow() });
    });
  },

  register: function (ctx, d) {
    var fullName = str(d.full_name, 100);
    var email = normEmail(d.email);
    var phone = normPhone(d.phone);
    if (!fullName) throw userError('Vui lòng nhập họ và tên.');
    if (!isEmail(email)) throw userError('Email chưa đúng.');
    if (!/^0\d{9}$/.test(phone)) throw userError('Số điện thoại chưa đúng (10 số, bắt đầu bằng 0).');
    if (d.agree_terms !== true && d.agree_terms !== 'true' && d.agree_terms !== 'on') throw userError('Bạn cần đồng ý Điều khoản CTV.');
    Auth.rateLimit(ctx, 'register_ip', ctx.meta.ip_hash || 'noip', 5, 3600);
    var hash = Auth._makeHash(d.password_salt, d.password_key, d.kdf);
    return ctx.withLock(function () {
      if (ctx.repos.users.byEmail(email)) throw AppError('Email này đã được đăng ký. Bạn hãy đăng nhập hoặc đặt lại mật khẩu.', 'EMAIL_TAKEN', 409);
      var user = ctx.repos.users.insert({ email: email, password_hash: hash, role: 'affiliate', status: 'active' });
      var prof = ctx.repos.profiles.insert({
        user_id: user.id, affiliate_code: Affiliate.newCode(ctx), full_name: fullName, email: email, phone: phone,
        status: STATUS.AFF.PENDING,
      });
      ctx.meta.user = user;
      ctx.audit('affiliate.register', 'affiliate_profiles', prof.id, null, { email: email, affiliate_code: prof.affiliate_code, status: prof.status });
      return { status: prof.status, affiliate_code: prof.affiliate_code };
    });
  },

  login: function (ctx, d) {
    var email = normEmail(d.email);
    if (!isEmail(email)) throw AppError('Email hoặc mật khẩu không đúng.', 'BAD_LOGIN', 401);
    if (Auth._isLocked(ctx, email)) throw AppError('Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.', 'LOGIN_LOCKED', 429);
    var u = ctx.repos.users.byEmail(email);
    if (!u || !Auth._verify(u, d)) {
      Auth._recordFail(ctx, email);
      throw AppError('Email hoặc mật khẩu không đúng.', 'BAD_LOGIN', 401);
    }
    if (u.status !== 'active') throw AppError('Tài khoản đang bị khoá. Liên hệ Ô Tính để được hỗ trợ.', 'LOCKED', 403);
    return ctx.withLock(function () {
      ctx.repos.users.update(u.id, { last_login_at: isoNow() });
      var s = Auth._newSession(ctx, u);
      s.role = u.role;
      s.must_change_password = String(u.password_hash).indexOf('bootstrap$') === 0;
      return s;
    });
  },

  /** Xác thực token từ cookie (Gateway gửi kèm). Trả user hoặc null. */
  resolve: function (ctx, token) {
    if (!token || !/^[a-f0-9]{40,80}$/.test(String(token))) return null;
    var s = ctx.repos.sessions.byHash(ctx.crypto.sha256Hex(token));
    if (!s || s.revoked_at || msOf(s.expires_at) < ctx.now()) return null;
    var u = ctx.repos.users.get(s.user_id);
    if (!u || u.status !== 'active') return null;
    u.session_id = s.id;
    u.must_change_password = String(u.password_hash).indexOf('bootstrap$') === 0;
    return u;
  },

  logout: function (ctx) {
    if (!ctx.meta.user) return { ok: true };
    ctx.withLock(function () { ctx.repos.sessions.update(ctx.meta.user.session_id, { revoked_at: isoNow() }); });
    return { ok: true };
  },

  changePassword: function (ctx, d) {
    var u = ctx.repos.users.get(ctx.meta.user.id);
    if (!Auth._verify(u, d)) {
      Auth._recordFail(ctx, u.email);
      throw AppError('Mật khẩu hiện tại không đúng.', 'BAD_LOGIN', 401);
    }
    var hash = Auth._makeHash(d.new_password_salt, d.new_password_key, d.kdf);
    return ctx.withLock(function () {
      ctx.repos.users.update(u.id, { password_hash: hash });
      Auth._revokeAll(ctx, u.id);
      ctx.audit('auth.change_password', 'users', u.id, null, null);
      var s = Auth._newSession(ctx, u);
      s.role = u.role;
      return s;
    });
  },

  requestReset: function (ctx, d) {
    var email = normEmail(d.email);
    if (!isEmail(email)) throw userError('Email chưa đúng.');
    Auth.rateLimit(ctx, 'reset_email', email, 3, 3600);
    Auth.rateLimit(ctx, 'reset_ip', ctx.meta.ip_hash || 'noip', 10, 3600);
    var u = ctx.repos.users.byEmail(email);
    if (u && u.status === 'active') {
      var token = ctx.crypto.token();
      ctx.cache.put('rst:' + ctx.crypto.sha256Hex(token), String(u.id), 3600);
      var site = need('SITE_URL').replace(/\/$/, '');
      var link = site + (u.role === 'admin' ? '/admin/dang-nhap/' : '/ctv/quen-mat-khau/') + '?token=' + token;
      try {
        ctx.mail.send({
          to: email, subject: 'Ô Tính · Đặt lại mật khẩu',
          text: 'Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu tài khoản Ô Tính.\n\nMở link sau trong 60 phút để đặt mật khẩu mới:\n' + link +
            '\n\nNếu không phải bạn, hãy bỏ qua email này.',
          html: '<p>Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu tài khoản Ô Tính.</p><p><a href="' + link + '">Đặt mật khẩu mới</a> (hiệu lực 60 phút)</p><p>Nếu không phải bạn, hãy bỏ qua email này.</p>',
        });
      } catch (err) {
        console.error('[reset] ' + err.message);
      }
    }
    return { sent: true }; // luôn trả giống nhau, không lộ email nào đã đăng ký
  },

  reset: function (ctx, d) {
    if (!/^[a-f0-9]{40,80}$/.test(String(d.token || ''))) throw userError('Link đặt lại mật khẩu không hợp lệ.');
    var key = 'rst:' + ctx.crypto.sha256Hex(d.token);
    var uid = toInt(ctx.cache.get(key), 0);
    if (!uid) throw userError('Link đặt lại mật khẩu đã hết hạn. Hãy yêu cầu link mới.');
    var hash = Auth._makeHash(d.new_password_salt, d.new_password_key, d.kdf);
    return ctx.withLock(function () {
      ctx.repos.users.update(uid, { password_hash: hash });
      Auth._revokeAll(ctx, uid);
      ctx.cache.remove(key);
      ctx.meta.user = { id: uid };
      ctx.audit('auth.reset_password', 'users', uid, null, null);
      return { ok: true };
    });
  },

  /** Khởi tạo admin đầu tiên (chạy tay trong trình soạn thảo). */
  setupAdmin: function (ctx) {
    var email = normEmail(need('ADMIN_EMAIL'));
    var initial = need('ADMIN_INITIAL_PASSWORD');
    if (initial.length < 12) throw new Error('ADMIN_INITIAL_PASSWORD cần ít nhất 12 ký tự');
    return ctx.withLock(function () {
      var u = ctx.repos.users.byEmail(email);
      var salt = Crypto.b64(ctx.crypto.token().slice(0, 24));
      if (u) {
        if (u.role !== 'admin') throw new Error('Email này đang là tài khoản CTV');
        ctx.repos.users.update(u.id, { password_hash: 'bootstrap$' + salt, status: 'active' });
        Auth._revokeAll(ctx, u.id);
      } else {
        u = ctx.repos.users.insert({ email: email, password_hash: 'bootstrap$' + salt, role: 'admin', status: 'active' });
      }
      ctx.audit('admin.bootstrap', 'users', u.id, null, { email: email });
      return { email: email, id: u.id };
    });
  },
};


// ===== 21_catalog.js =====
// ---------- Danh mục: mẫu lẻ (products), combo (combos), thành phần combo (combo_items) ----------

var Catalog = {
  /** Sản phẩm hoặc combo theo mã. */
  byCode: function (ctx, code) {
    var c = ctx.repos.catalog();
    code = String(code || '').trim().toUpperCase();
    var p = c.products.filter(function (x) { return x.product_code === code; })[0];
    if (p) return p;
    return c.combos.filter(function (x) { return x.product_code === code; })[0] || null;
  },
  byId: function (ctx, id) {
    var c = ctx.repos.catalog();
    return c.products.concat(c.combos).filter(function (x) { return x.id === Number(id); })[0] || null;
  },
  /** Thành phần giao file theo đúng thứ tự position. Mẫu lẻ trả chính nó. */
  components: function (ctx, item) {
    if (item.product_type !== 'combo') return [item];
    var c = ctx.repos.catalog();
    return c.items
      .filter(function (i) { return i.combo_id === item.id; })
      .sort(function (a, b) { return (a.position || 0) - (b.position || 0); })
      .map(function (i) { return c.products.filter(function (p) { return p.id === i.product_id; })[0]; })
      .filter(Boolean);
  },
  /** Link /copy cho một sản phẩm/combo. Ném lỗi nếu thiếu (không giao thiếu file). */
  deliveryLinks: function (ctx, item) {
    var parts = Catalog.components(ctx, item);
    if (!parts.length) throw new Error('Combo ' + item.product_code + ' chưa có thành phần');
    return parts.map(function (p) {
      if (!p.delivery_url) throw new Error('Thiếu delivery_url cho ' + p.product_code);
      return { code: p.product_code, name: p.name, url: toCopyUrl(p.delivery_url) };
    });
  },
  /** Bản công khai cho admin (không có delivery_url, chỉ cho biết có/không). */
  adminView: function (ctx) {
    var c = ctx.repos.catalog();
    var strip = function (p) {
      return {
        id: p.id, product_code: p.product_code, slug: p.slug, name: p.name, product_type: p.product_type,
        price: p.price, original_price: p.original_price, status: p.status,
        commission_rate_override: p.commission_rate_override, has_delivery_url: !!p.delivery_url,
        items: p.product_type === 'combo' ? Catalog.components(ctx, p).map(function (x) { return x.product_code; }) : [],
      };
    };
    return c.products.map(strip).concat(c.combos.map(strip));
  },
  /** So giá/trạng thái với catalog.json công khai của website. Trả danh sách lệch. */
  diffWithSite: function (ctx, site) {
    var diffs = [];
    var map = {};
    (site.items || []).forEach(function (s) { map[s.code] = s; });
    Catalog.adminView(ctx).forEach(function (p) {
      var s = map[p.product_code];
      if (!s) { diffs.push({ code: p.product_code, field: 'missing_on_site', sheet: p.price, site: null }); return; }
      if (Number(s.price) !== Number(p.price)) diffs.push({ code: p.product_code, field: 'price', sheet: p.price, site: s.price });
      delete map[p.product_code];
    });
    Object.keys(map).forEach(function (k) { diffs.push({ code: k, field: 'missing_in_sheet', sheet: null, site: map[k].price }); });
    return diffs;
  },
};


// ===== 22_orders.js =====
// ---------- Đơn hàng v2: tạo đơn, ghi nhận thanh toán, giao file, đối soát ----------
// Nguyên tắc: giá từ catalog phía server · ghi trong lock ngắn · gọi payOS/gửi mail NGOÀI lock · mọi bước chạy lại an toàn.

var Orders = {
  create: function (ctx, input) {
    var name = str(input.name, 100);
    var email = normEmail(input.email);
    var phone = normPhone(input.phone);
    var promo = !!input.promo && input.promo !== 'false';
    if (!name) throw userError('Vui lòng nhập họ tên.');
    if (!isEmail(email)) throw userError('Email chưa đúng, bạn kiểm tra lại nhé.');

    var product = Catalog.byCode(ctx, input.code);
    if (!product || product.status !== 'selling') throw userError('Sản phẩm không tồn tại hoặc chưa mở bán.');
    // Kiểm tra cấu hình TRƯỚC khi ghi đơn
    var siteUrl = need('SITE_URL').replace(/\/$/, '');
    need('PAYOS_CLIENT_ID'); need('PAYOS_API_KEY'); need('PAYOS_CHECKSUM_KEY');

    var attr = Affiliate.resolveForOrder(ctx, { email: email, phone: phone, product: product });
    var amount = Number(product.price);
    var order = ctx.withLock(function () {
      var code;
      do { code = String(Clock.now()) + String(Math.floor(Math.random() * 10)); } while (ctx.repos.orders.byCode(code));
      return ctx.repos.orders.insert({
        order_code: code, product_id: product.id, product_code: product.product_code, product_name: product.name,
        product_type: product.product_type, unit_price: amount, subtotal: amount, discount_amount: 0, total_amount: amount,
        buyer_name: name, buyer_email: email, buyer_phone: phone, marketing_opt_in: promo,
        payment_status: STATUS.PAY.PENDING, order_status: STATUS.ORDER.NEW,
        affiliate_id: attr.affiliate_id, affiliate_click_id: attr.click_row_id, attribution_type: attr.attribution_type,
        match_email: attr.match_email, match_phone: attr.match_phone, commission_rate_snapshot: attr.rate,
        ip_hash: ctx.meta.ip_hash || null, is_test: false, source: 'web', delivery_attempts: 0,
      });
    });

    var res = payosCreateLink({
      orderCode: Number(order.order_code), amount: amount,
      description: (product.product_code + ' ' + order.order_code).slice(0, 25),
      buyerName: name, buyerEmail: email, buyerPhone: phone || undefined,
      items: [{ name: product.name, quantity: 1, price: amount }],
      cancelUrl: siteUrl + '/thanh-toan-huy/', returnUrl: siteUrl + '/cam-on/',
    });
    if (!res.ok) {
      ctx.withLock(function () {
        ctx.repos.orders.update(order.id, {
          payment_status: STATUS.PAY.FAILED, order_status: STATUS.ORDER.CANCELLED,
          last_error: ('payOS: ' + (res.code || res.status) + ' ' + (res.desc || '')).slice(0, 500),
        });
      });
      throw userError('Không tạo được link thanh toán. Vui lòng thử lại sau ít phút.');
    }
    ctx.withLock(function () {
      ctx.repos.orders.update(order.id, { payment_link_id: res.data.paymentLinkId ? String(res.data.paymentLinkId) : '' });
    });
    return { checkoutUrl: res.data.checkoutUrl, orderCode: order.order_code };
  },

  /**
   * Ghi nhận thanh toán từ dữ liệu đã xác thực (webhook có chữ ký đúng, hoặc payOS GET khi đối soát).
   * d: { orderCode, amount, reference, paymentLinkId, counterAccountNumber, code }
   * Trả { result, orderId, deliver }. result 'not_found' → đơn không ở tab orders (có thể ở tab cũ).
   */
  processPaid: function (ctx, d, origin) {
    var code = String(d.orderCode || '');
    var eventKey = ctx.crypto.sha256Hex(['v', d.paymentLinkId || '', d.reference || '', d.code || '00', code, d.amount].join('|'));
    return ctx.withLock(function () {
      var R = ctx.repos;
      if (R.events.byKey(eventKey)) {
        var o0 = R.orders.byCode(code);
        return { result: 'duplicate', orderId: o0 ? o0.id : null, deliver: !!(o0 && o0.payment_status === STATUS.PAY.PAID && !o0.delivered_at) };
      }
      var ev = R.events.insert({
        event_key: eventKey, order_code: code, signature_valid: true, payload: { origin: origin || 'webhook', data: d },
        result: 'processing', received_at: isoNow(),
      });
      var done = function (result, orderId, deliver) {
        R.events.update(ev.id, { result: result, processed_at: isoNow() });
        return { result: result, orderId: orderId || null, deliver: !!deliver };
      };
      var order = R.orders.byCode(code);
      if (!order) return done('not_found');
      if (order.payment_status === STATUS.PAY.PAID) return done('already_paid', order.id, !order.delivered_at);
      if (Number(order.total_amount) !== Number(d.amount)) {
        R.orders.update(order.id, { last_error: ('Số tiền không khớp: nhận ' + d.amount + ', cần ' + order.total_amount).slice(0, 500) });
        return done('amount_mismatch', order.id);
      }
      var paid = R.orders.update(order.id, {
        payment_status: STATUS.PAY.PAID, paid_at: isoNow(),
        transaction_reference: d.reference ? String(d.reference).slice(0, 100) : '',
        payment_link_id: d.paymentLinkId ? String(d.paymentLinkId) : order.payment_link_id,
        counter_account_masked: maskAccount(d.counterAccountNumber), last_error: '',
      });
      Commissions.createForOrder(ctx, paid);
      Risk.checkOrder(ctx, paid);
      return done('paid', order.id, true);
    }, 30000);
  },

  /** Giao file. Chỉ một tiến trình được gửi cho một đơn (khoá giao 2 phút). force = admin gửi lại. */
  deliver: function (ctx, orderId, force) {
    var R = ctx.repos;
    var claimed = ctx.withLock(function () {
      var o = R.orders.get(orderId);
      if (!o || o.payment_status !== STATUS.PAY.PAID) return null;
      if (o.delivered_at && !force) return null;
      if (o.delivery_locked_at && ctx.now() - msOf(o.delivery_locked_at) < 120000) return null;
      return R.orders.update(o.id, { delivery_locked_at: isoNow(), delivery_attempts: (o.delivery_attempts || 0) + 1 });
    });
    if (!claimed) return { ok: false, skipped: true };
    try {
      var item = Catalog.byId(ctx, claimed.product_id) || Catalog.byCode(ctx, claimed.product_code);
      if (!item) throw new Error('Không tìm thấy sản phẩm ' + claimed.product_code);
      var links = Catalog.deliveryLinks(ctx, item);
      var mail = buildDeliveryEmail({ customer: claimed.buyer_name, name: claimed.product_name, orderCode: claimed.order_code, amount: claimed.total_amount }, links);
      ctx.mail.send({ to: claimed.buyer_email, subject: mail.subject, text: mail.text, html: mail.html });
      ctx.withLock(function () {
        R.orders.update(claimed.id, { order_status: STATUS.ORDER.DELIVERED, delivered_at: isoNow(), delivery_locked_at: '', last_error: force ? 'Đã gửi lại bằng tay' : '' });
      });
      return { ok: true, links: links.length };
    } catch (err) {
      ctx.withLock(function () {
        R.orders.update(claimed.id, {
          order_status: claimed.delivered_at ? STATUS.ORDER.DELIVERED : STATUS.ORDER.DELIVERY_FAILED,
          delivery_locked_at: '', last_error: ('Lỗi gửi mail: ' + err.message).slice(0, 500),
        });
      });
      return { ok: false, error: err.message };
    }
  },

  /** Đối soát với payOS: đơn pending trong 24 giờ, và đơn đã trả mà chưa giao. Bù cho việc Apps Script luôn trả 200. */
  reconcile: function (ctx) {
    var now = ctx.now();
    var out = { checked: 0, paid: 0, cancelled: 0, delivered: 0, errors: 0 };
    ctx.repos.orders.all().forEach(function (o) {
      var age = now - msOf(o.created_at);
      try {
        if (o.payment_status === STATUS.PAY.PENDING && o.source === 'web' && age > 2 * 60000 && age < 24 * 3600000) {
          out.checked++;
          var info = payosGetInfo(o.order_code);
          if (!info) return;
          if (info.status === 'PAID') {
            var tx = (info.transactions || [])[0] || {};
            var r = Orders.processPaid(ctx, {
              orderCode: o.order_code, amount: info.amountPaid, reference: tx.reference || '',
              paymentLinkId: info.id || '', counterAccountNumber: tx.counterAccountNumber || '', code: '00',
            }, 'reconcile');
            if (r.result === 'paid') out.paid++;
            if (r.deliver && Orders.deliver(ctx, r.orderId).ok) out.delivered++;
          } else if (info.status === 'CANCELLED' || info.status === 'EXPIRED') {
            ctx.withLock(function () {
              ctx.repos.orders.update(o.id, {
                payment_status: info.status === 'CANCELLED' ? STATUS.PAY.CANCELLED : STATUS.PAY.EXPIRED, order_status: STATUS.ORDER.CANCELLED,
              });
            });
            out.cancelled++;
          }
        } else if (o.payment_status === STATUS.PAY.PAID && !o.delivered_at && (o.delivery_attempts || 0) < 5 && age < 7 * 86400000) {
          if (Orders.deliver(ctx, o.id).ok) out.delivered++;
        }
      } catch (err) {
        out.errors++;
        console.error('[reconcile] ' + o.order_code + ': ' + err.message);
      }
    });
    return out;
  },

  /** Đơn pending quá 24 giờ → expired (không có tiền vào). */
  expirePending: function (ctx) {
    var now = ctx.now(), n = 0;
    ctx.withLock(function () {
      ctx.repos.orders.all().forEach(function (o) {
        if (o.payment_status === STATUS.PAY.PENDING && now - msOf(o.created_at) > 24 * 3600000) {
          ctx.repos.orders.update(o.id, { payment_status: STATUS.PAY.EXPIRED, order_status: STATUS.ORDER.CANCELLED });
          n++;
        }
      });
    });
    return { expired: n };
  },
};


// ===== 23_payos.js =====
// ---------- payOS: ký, xác thực, tạo link, hỏi trạng thái (giữ nguyên thuật toán phiên bản 5) ----------

function payosSignRequest(p) {
  return Crypto.hmacHex(
    'amount=' + p.amount + '&cancelUrl=' + p.cancelUrl + '&description=' + p.description +
    '&orderCode=' + p.orderCode + '&returnUrl=' + p.returnUrl,
    need('PAYOS_CHECKSUM_KEY')
  );
}

/** Ký dữ liệu webhook: khoá A–Z, null → rỗng, object → JSON. */
function payosSignData(data) {
  var text = Object.keys(data).sort().map(function (k) {
    var v = data[k];
    if (v === null || v === undefined || v === 'null' || v === 'undefined') v = '';
    else if (typeof v === 'object') v = JSON.stringify(v);
    return k + '=' + v;
  }).join('&');
  return Crypto.hmacHex(text, need('PAYOS_CHECKSUM_KEY'));
}

function payosVerify(data, signature) {
  if (!data || typeof data !== 'object' || typeof signature !== 'string') return false;
  return Crypto.safeEqual(payosSignData(data), signature.toLowerCase());
}

function payosHeaders() {
  return { 'x-client-id': need('PAYOS_CLIENT_ID'), 'x-api-key': need('PAYOS_API_KEY') };
}

/** Tạo link thanh toán. Gọi NGOÀI lock. Trả { ok, data, code, desc, status }. */
function payosCreateLink(p) {
  var body = {};
  Object.keys(p).forEach(function (k) { if (p[k] !== undefined && p[k] !== '') body[k] = p[k]; });
  body.signature = payosSignRequest(p);
  var r = Http.json(APP.PAYOS_HOST + '/v2/payment-requests', { method: 'post', headers: payosHeaders(), body: body });
  var ok = r.json.code === '00' && r.json.data && r.json.data.checkoutUrl;
  return { ok: !!ok, data: r.json.data, code: r.json.code, desc: r.json.desc, status: r.status };
}

/** Hỏi trạng thái đơn (chỉ đọc). Trả data của payOS hoặc null. */
function payosGetInfo(orderCode) {
  var r = Http.json(APP.PAYOS_HOST + '/v2/payment-requests/' + encodeURIComponent(String(orderCode)), { method: 'get', headers: payosHeaders() });
  return r.json && r.json.code === '00' ? r.json.data : null;
}

/** Đăng ký webhook (CHỈ dùng khi chủ shop chủ động chạy; không tự gọi). */
function payosConfirmWebhook(url) {
  return Http.json(APP.PAYOS_HOST + '/confirm-webhook', { method: 'post', headers: payosHeaders(), body: { webhookUrl: url } });
}


// ===== 24_affiliate.js =====
// ---------- Affiliate: ghi nhận click, xác định người giới thiệu, dữ liệu cho dashboard CTV ----------

var CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // bỏ I, L, O, 0, 1 dễ nhầm

var Affiliate = {
  enabled: function (ctx) { return ctx.settingBool('AFFILIATE_ENABLED'); },

  newCode: function (ctx) {
    for (var t = 0; t < 20; t++) {
      var hex = ctx.crypto.token();
      var code = 'OTIN';
      for (var i = 0; i < 4; i++) code += CODE_ALPHABET[parseInt(hex.substr(i * 2, 2), 16) % CODE_ALPHABET.length];
      if (!ctx.repos.profiles.byCode(code)) return code;
    }
    throw new Error('Không sinh được mã CTV');
  },

  /**
   * Ghi nhận click từ link ?ref=MA. Chống trùng: cùng CTV + ip_hash + trang trong 30 phút thì dùng lại click cũ.
   * Trả { tracked, click_id, cookie_days }.
   */
  click: function (ctx, data) {
    if (!Affiliate.enabled(ctx)) return { tracked: false, reason: 'disabled' };
    var code = str(data.code, 20).toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(code)) return { tracked: false, reason: 'invalid' };
    var prof = ctx.repos.profiles.byCode(code);
    if (!prof || prof.status !== STATUS.AFF.APPROVED) return { tracked: false, reason: 'inactive' };
    var page = str(data.landing_page, 300).replace(/[?#].*$/, '') || '/';
    if (page.charAt(0) !== '/') page = '/';
    var productCode = str(data.product_code, 10).toUpperCase();
    var ipHash = ctx.meta.ip_hash || '';
    var now = ctx.now();
    var days = ctx.settingNum('COOKIE_DAYS') || 30;
    return ctx.withLock(function () {
      if (ipHash) {
        var recent = ctx.repos.clicks.byAffiliate(prof.id).filter(function (c) {
          return c.ip_hash === ipHash && c.landing_page === page && now - msOf(c.clicked_at) < APP.CLICK_DEDUPE_MINUTES * 60000;
        })[0];
        if (recent) return { tracked: true, click_id: recent.click_id, cookie_days: days, deduped: true };
      }
      var row = ctx.repos.clicks.insert({
        click_id: ctx.crypto.token().slice(0, 26), affiliate_id: prof.id, landing_page: page,
        product_code: /^[A-Z0-9]{2,10}$/.test(productCode) ? productCode : '',
        referrer: str(data.referrer, 300).replace(/[?#].*$/, ''), ip_hash: ipHash, ua_hash: ctx.meta.ua_hash || '',
        clicked_at: isoNow(),
      });
      return { tracked: true, click_id: row.click_id, cookie_days: days };
    });
  },

  /**
   * Xác định CTV cho đơn. click_id chỉ được tin khi đến từ Gateway (đã ký). Kiểm tra click còn hạn, CTV approved.
   * Trả { affiliate_id, click_row_id, attribution_type, match_email, match_phone, rate }.
   */
  resolveForOrder: function (ctx, o) {
    var none = { affiliate_id: null, click_row_id: null, attribution_type: 'none', match_email: false, match_phone: false, rate: null };
    if (!Affiliate.enabled(ctx) || !ctx.meta.click_id) return none;
    var click = ctx.repos.clicks.byClickId(String(ctx.meta.click_id));
    if (!click) return none;
    var days = ctx.settingNum('COOKIE_DAYS') || 30;
    if (ctx.now() - msOf(click.clicked_at) > days * 86400000) return none;
    var prof = ctx.repos.profiles.get(click.affiliate_id);
    if (!prof || prof.status !== STATUS.AFF.APPROVED) return none;
    var mEmail = !!o.email && normEmail(prof.email) === o.email;
    var mPhone = !!o.phone && !!prof.phone && normPhone(prof.phone) === o.phone;
    return {
      affiliate_id: prof.id, click_row_id: click.id,
      attribution_type: mEmail || mPhone ? 'self_purchase' : 'external_referral',
      match_email: mEmail, match_phone: mPhone,
      rate: Commissions.rateFor(ctx, prof, o.product),
    };
  },

  /** Hồ sơ của phiên hiện tại (CTV). */
  myProfile: function (ctx) {
    var p = ctx.repos.profiles.byUser(ctx.meta.user.id);
    if (!p) throw AppError('Tài khoản chưa có hồ sơ CTV.', 'FORBIDDEN', 403);
    return p;
  },

  /** Hồ sơ an toàn để trả về trình duyệt: không có số tài khoản đầy đủ. */
  publicProfile: function (p) {
    return {
      affiliate_code: p.affiliate_code, full_name: p.full_name, email: p.email, phone: p.phone, status: p.status,
      bank_name: p.bank_name, bank_owner: p.bank_owner, bank_account_last4: p.bank_account_last4,
      rate_single_override: p.rate_single_override, rate_combo_override: p.rate_combo_override,
      approved_at: p.approved_at, created_at: p.created_at, reject_reason: p.status === STATUS.AFF.REJECTED ? p.reject_reason : '',
    };
  },

  /** Đơn của CTV, đã bỏ mọi thông tin cá nhân của khách. */
  safeOrder: function (o, com) {
    return {
      order_code: maskOrderCode(o.order_code), product_code: o.product_code, product_name: o.product_name,
      total_amount: o.total_amount, payment_status: o.payment_status, order_status: o.order_status,
      attribution_type: o.attribution_type, created_at: o.created_at, paid_at: o.paid_at,
      commission_amount: com ? com.commission_amount : null, commission_status: com ? com.status : null,
    };
  },

  updateBank: function (ctx, data) {
    var p = Affiliate.myProfile(ctx);
    var acc = str(data.bank_account, 30).replace(/\s+/g, '');
    if (!/^[0-9]{6,20}$/.test(acc)) throw userError('Số tài khoản chỉ gồm 6–20 chữ số.');
    var bankName = str(data.bank_name, 100), owner = str(data.bank_owner, 100).toUpperCase();
    if (!bankName || !owner) throw userError('Vui lòng nhập tên ngân hàng và chủ tài khoản.');
    ctx.withLock(function () {
      ctx.repos.profiles.update(p.id, { bank_name: bankName, bank_account: acc, bank_account_last4: last4(acc), bank_owner: owner });
      // Không ghi số tài khoản đầy đủ vào nhật ký
      ctx.audit('affiliate.update_bank', 'affiliate_profiles', p.id,
        { bank_name: p.bank_name, bank_account_last4: p.bank_account_last4, bank_owner: p.bank_owner },
        { bank_name: bankName, bank_account_last4: last4(acc), bank_owner: owner });
    });
    return { bank_name: bankName, bank_owner: owner, bank_account_last4: last4(acc) };
  },
};


// ===== 25_commissions.js =====
// ---------- Hoa hồng: chốt tỷ lệ, tạo một lần mỗi đơn, thời gian giữ, đảo, thu hồi khi hoàn tiền ----------

var Commissions = {
  /** Thứ tự ưu tiên: CTV override → sản phẩm override → mặc định trong settings. */
  rateFor: function (ctx, prof, product) {
    var isCombo = product.product_type === 'combo';
    var own = isCombo ? prof.rate_combo_override : prof.rate_single_override;
    if (own !== null && own !== undefined && own !== '') return Number(own);
    if (product.commission_rate_override !== null && product.commission_rate_override !== undefined && product.commission_rate_override !== '') {
      return Number(product.commission_rate_override);
    }
    return ctx.settingNum(isCombo ? 'COMBO_COMMISSION' : 'PRODUCT_COMMISSION');
  },

  /**
   * Gọi TRONG lock ngay sau khi đơn chuyển paid. Idempotent: đã có hoa hồng cho order_id thì bỏ qua.
   * Không tạo khi: không có CTV, đơn thử, chưa chốt tỷ lệ (tức AFFILIATE_ENABLED=false lúc tạo đơn).
   */
  createForOrder: function (ctx, order) {
    if (!order.affiliate_id || order.is_test || order.payment_status !== STATUS.PAY.PAID) return null;
    if (order.commission_rate_snapshot === null || order.commission_rate_snapshot === undefined) return null;
    if (ctx.repos.commissions.byOrder(order.id)) return null;
    var rate = Number(order.commission_rate_snapshot);
    var amount = round0(Number(order.total_amount) * rate);
    var hold = ctx.settingNum('COMMISSION_HOLD_DAYS');
    return ctx.repos.commissions.insert({
      affiliate_id: order.affiliate_id, order_id: order.id, attribution_type: order.attribution_type,
      order_amount: order.total_amount, commission_rate: rate, commission_amount: amount,
      status: STATUS.COM.PENDING, available_at: isoAddDays(order.paid_at || isoNow(), isNaN(hold) ? 7 : hold),
    });
  },

  /** Cron: pending quá thời gian giữ và đơn chưa hoàn tiền → approved. */
  approveDue: function (ctx) {
    var now = ctx.now(), n = 0;
    ctx.withLock(function () {
      ctx.repos.commissions.all().forEach(function (c) {
        if (c.status !== STATUS.COM.PENDING || msOf(c.available_at) > now) return;
        var o = ctx.repos.orders.get(c.order_id);
        if (!o || o.payment_status !== STATUS.PAY.PAID) return; // đã hoàn tiền/chưa paid: giữ nguyên chờ admin
        ctx.repos.commissions.update(c.id, { status: STATUS.COM.APPROVED, approved_at: isoNow() });
        n++;
      });
    });
    return { approved: n };
  },

  /** Admin đảo hoa hồng (chưa chi). Đã chi thì phải đi qua hoàn tiền → điều chỉnh. */
  reverse: function (ctx, commissionId, reason) {
    reason = str(reason, 500);
    if (!reason) throw userError('Cần ghi lý do đảo hoa hồng.');
    return ctx.withLock(function () {
      var c = ctx.repos.commissions.get(commissionId);
      if (!c) throw userError('Không tìm thấy hoa hồng.');
      if (c.status === STATUS.COM.REVERSED) throw userError('Hoa hồng đã bị đảo.');
      if (c.status === STATUS.COM.PAID || c.payout_id) throw userError('Hoa hồng đã nằm trong kỳ chi. Hãy huỷ kỳ chi hoặc ghi nhận hoàn tiền để tạo điều chỉnh.');
      var next = ctx.repos.commissions.update(c.id, { status: STATUS.COM.REVERSED, reversed_at: isoNow(), reversal_reason: reason });
      ctx.audit('commission.reverse', 'commissions', c.id, pick(c, ['status']), { status: next.status, reason: reason });
      return next;
    });
  },

  /**
   * Hoàn tiền đã thực hiện (status=done) → điều chỉnh hoa hồng. Gọi TRONG lock.
   * - Hoàn toàn bộ, hoa hồng chưa chi (không thuộc kỳ chi) → reversed
   * - Còn lại (hoàn một phần, hoặc đã chi) → commission_adjustments âm = số tiền hoàn × tỷ lệ đã chốt,
   *   không vượt phần hoa hồng còn lại; mỗi refund chỉ một điều chỉnh (refund_id duy nhất).
   */
  applyRefund: function (ctx, order, refund, fullyRefunded) {
    var c = ctx.repos.commissions.byOrder(order.id);
    if (!c || c.status === STATUS.COM.REVERSED) return { kind: 'none' };
    if (ctx.repos.adjustments.byRefund(refund.id)) return { kind: 'exists' };
    var adjusted = ctx.repos.adjustments.byCommission(c.id).reduce(function (s, a) { return s + Number(a.amount); }, 0); // âm
    var paidOut = c.status === STATUS.COM.PAID;
    if (fullyRefunded && !paidOut && !c.payout_id && adjusted === 0) {
      ctx.repos.commissions.update(c.id, { status: STATUS.COM.REVERSED, reversed_at: isoNow(), reversal_reason: 'Hoàn tiền đơn #' + order.order_code });
      return { kind: 'reversed', commission_id: c.id };
    }
    var remaining = Number(c.commission_amount) + adjusted;
    var claw = Math.min(round0(Number(refund.amount) * Number(c.commission_rate)), remaining);
    if (claw <= 0) return { kind: 'none' };
    var adj = ctx.repos.adjustments.insert({
      commission_id: c.id, refund_id: refund.id, amount: -claw,
      reason: 'Hoàn ' + money(refund.amount) + ' đơn #' + order.order_code,
    });
    return { kind: 'adjustment', adjustment_id: adj.id, amount: -claw };
  },
};


// ===== 26_payouts.js =====
// ---------- Chi trả hoa hồng: xem trước → nháp → duyệt → chuyển khoản thủ công → đã chi. KHÔNG tự chuyển tiền. ----------

var Payouts = {
  /** Số dư từng CTV: hoa hồng approved chưa vào kỳ chi + điều chỉnh âm chưa trừ. */
  balances: function (ctx) {
    var R = ctx.repos, map = {};
    var get = function (aid) { return map[aid] || (map[aid] = { affiliate_id: aid, commission_ids: [], adjustment_ids: [], approved: 0, adjustments: 0 }); };
    R.commissions.all().forEach(function (c) {
      if (c.status === STATUS.COM.APPROVED && !c.payout_id) { var b = get(c.affiliate_id); b.approved += Number(c.commission_amount); b.commission_ids.push(c.id); }
    });
    var comById = {};
    R.commissions.all().forEach(function (c) { comById[c.id] = c; });
    R.adjustments.all().forEach(function (a) {
      var c = comById[a.commission_id];
      // Trừ khi hoa hồng gốc đã chi hoặc đang chờ chi (approved). Hoa hồng còn pending thì chờ tới khi được duyệt.
      if (!a.payout_id && c && (c.status === STATUS.COM.PAID || c.status === STATUS.COM.APPROVED)) {
        var b = get(c.affiliate_id); b.adjustments += Number(a.amount); b.adjustment_ids.push(a.id);
      }
    });
    return Object.keys(map).map(function (k) { var b = map[k]; b.net = b.approved + b.adjustments; return b; });
  },

  preview: function (ctx) {
    var min = ctx.settingNum('MIN_PAYOUT') || 0;
    var R = ctx.repos;
    return Payouts.balances(ctx).map(function (b) {
      var p = R.profiles.get(b.affiliate_id) || {};
      var hasBank = !!(p.bank_name && p.bank_account && p.bank_owner);
      return {
        affiliate_id: b.affiliate_id, affiliate_code: p.affiliate_code, full_name: p.full_name,
        approved: b.approved, adjustments: b.adjustments, net: b.net,
        eligible: b.net >= min && b.net > 0 && hasBank && p.status !== STATUS.AFF.REJECTED,
        reason: !hasBank ? 'Chưa có thông tin ngân hàng' : b.net < min ? 'Dưới mức tối thiểu ' + money(min) : '',
        bank_name: p.bank_name || '', bank_owner: p.bank_owner || '', bank_account: p.bank_account || '', // admin cần số đầy đủ để chuyển khoản
      };
    });
  },

  /** Tạo nháp cho các CTV đủ điều kiện (hoặc danh sách affiliate_ids được chọn). Không chi trùng: gắn payout_id ngay. */
  create: function (ctx, ids) {
    var period = vnDate(isoNow()).slice(0, 7).replace('-', '');
    return ctx.withLock(function () {
      var R = ctx.repos;
      var pre = Payouts.preview(ctx).filter(function (x) { return x.eligible && (!ids || !ids.length || ids.indexOf(x.affiliate_id) >= 0); });
      var balances = {};
      Payouts.balances(ctx).forEach(function (b) { balances[b.affiliate_id] = b; });
      var created = [];
      var seq = R.payouts.all().filter(function (p) { return String(p.payout_code).indexOf('PO-' + period) === 0; }).length;
      pre.forEach(function (x) {
        var b = balances[x.affiliate_id];
        var p = R.profiles.get(x.affiliate_id);
        seq++;
        var po = R.payouts.insert({
          payout_code: 'PO-' + period + '-' + String(seq).padStart(4, '0'), affiliate_id: x.affiliate_id, amount: b.net, tax_withheld: 0,
          bank_name: p.bank_name, bank_account: p.bank_account, bank_owner: p.bank_owner, status: STATUS.PAYOUT.DRAFT,
          created_by_id: ctx.meta.user.id,
        });
        b.commission_ids.forEach(function (cid) { R.commissions.update(cid, { payout_id: po.id }); });
        b.adjustment_ids.forEach(function (aid) { R.adjustments.update(aid, { payout_id: po.id }); });
        ctx.audit('payout.create', 'payouts', po.id, null, { payout_code: po.payout_code, affiliate_id: x.affiliate_id, amount: b.net,
          commission_ids: b.commission_ids, adjustment_ids: b.adjustment_ids, bank_account_last4: last4(p.bank_account) });
        created.push({ id: po.id, payout_code: po.payout_code, amount: po.amount });
      });
      return { created: created };
    });
  },

  _transition: function (ctx, id, from, to, extra, action) {
    return ctx.withLock(function () {
      var R = ctx.repos;
      var po = R.payouts.get(id);
      if (!po) throw userError('Không tìm thấy kỳ chi.');
      if (from.indexOf(po.status) < 0) throw userError('Kỳ chi đang ở trạng thái "' + po.status + '", không thể chuyển sang "' + to + '".');
      var patch = { status: to };
      for (var k in extra) patch[k] = extra[k];
      var next = R.payouts.update(id, patch);
      if (to === STATUS.PAYOUT.PAID) {
        R.commissions.all().forEach(function (c) { if (c.payout_id === po.id) R.commissions.update(c.id, { status: STATUS.COM.PAID, paid_at: next.paid_at }); });
      }
      if (to === STATUS.PAYOUT.CANCELLED) { // nhả hoa hồng và điều chỉnh để chi kỳ sau
        R.commissions.all().forEach(function (c) { if (c.payout_id === po.id) R.commissions.update(c.id, { payout_id: '' }); });
        R.adjustments.all().forEach(function (a) { if (a.payout_id === po.id) R.adjustments.update(a.id, { payout_id: '' }); });
      }
      ctx.audit(action, 'payouts', id, { status: po.status }, { status: to, transaction_reference: next.transaction_reference || '', note: next.note || '' });
      return next;
    });
  },

  approve: function (ctx, id) { return Payouts._transition(ctx, id, [STATUS.PAYOUT.DRAFT], STATUS.PAYOUT.APPROVED, { approved_at: isoNow() }, 'payout.approve'); },

  markPaid: function (ctx, id, ref, note) {
    ref = str(ref, 100);
    if (!ref) throw userError('Cần nhập mã giao dịch ngân hàng.');
    return Payouts._transition(ctx, id, [STATUS.PAYOUT.APPROVED], STATUS.PAYOUT.PAID, { transaction_reference: ref, note: str(note, 500), paid_at: isoNow() }, 'payout.mark_paid');
  },

  cancel: function (ctx, id, note) {
    return Payouts._transition(ctx, id, [STATUS.PAYOUT.DRAFT, STATUS.PAYOUT.APPROVED], STATUS.PAYOUT.CANCELLED, { note: str(note, 500) }, 'payout.cancel');
  },
};


// ===== 27_risk.js =====
// ---------- Cảnh báo rủi ro: CHỈ cảnh báo, không tự huỷ đơn, huỷ/giữ hoa hồng hay khoá CTV ----------

var Risk = {
  RULE_SAME_IP: 'SAME_IP_MULTI_ORDER',

  /** Gọi TRONG lock sau khi đơn chuyển paid. Đếm đơn đã trả của cùng CTV + ip_hash trong RISK_WINDOW_HOURS. */
  checkOrder: function (ctx, order) {
    if (!order.affiliate_id || !order.ip_hash) return null;
    var max = ctx.settingNum('RISK_SAME_IP_MAX_ORDERS') || 3;
    var hours = ctx.settingNum('RISK_WINDOW_HOURS') || 24;
    var since = msOf(order.paid_at) - hours * 3600000;
    var related = ctx.repos.orders.byAffiliate(order.affiliate_id).filter(function (o) {
      return o.ip_hash === order.ip_hash && o.payment_status === STATUS.PAY.PAID && msOf(o.paid_at) >= since && msOf(o.paid_at) <= msOf(order.paid_at);
    });
    if (related.length < max) return null;
    var ids = related.map(function (o) { return o.id; });
    var key = [order.affiliate_id, Risk.RULE_SAME_IP, order.ip_hash, vnDate(order.paid_at)].join('|');
    var cur = ctx.repos.risks.byKey(key);
    if (cur) {
      var merged = (cur.order_ids || []).concat(ids).filter(function (v, i, a) { return a.indexOf(v) === i; });
      return ctx.repos.risks.update(cur.id, { order_ids: merged, order_count: merged.length });
    }
    return ctx.repos.risks.insert({
      dedupe_key: key, affiliate_id: order.affiliate_id, rule_code: Risk.RULE_SAME_IP, ip_hash: order.ip_hash,
      window_date: vnDate(order.paid_at), order_count: ids.length, order_ids: ids, status: 'open',
    });
  },

  /** Cron: quét lại đơn đã trả trong 48 giờ (bù trường hợp bị bỏ sót). */
  scan: function (ctx) {
    var since = ctx.now() - 48 * 3600000, n = 0;
    ctx.withLock(function () {
      ctx.repos.orders.all().forEach(function (o) {
        if (o.payment_status === STATUS.PAY.PAID && o.affiliate_id && o.ip_hash && msOf(o.paid_at) >= since) {
          if (Risk.checkOrder(ctx, o)) n++;
        }
      });
    });
    return { touched: n };
  },

  review: function (ctx, id, status, note) {
    if (STATUS.RISK.indexOf(status) < 0 || status === 'open') throw userError('Trạng thái xem xét không hợp lệ.');
    return ctx.withLock(function () {
      var r = ctx.repos.risks.get(id);
      if (!r) throw userError('Không tìm thấy cảnh báo.');
      var next = ctx.repos.risks.update(id, { status: status, review_note: str(note, 1000), reviewed_by_id: ctx.meta.user.id, reviewed_at: isoNow() });
      ctx.audit('risk.review', 'risk_alerts', id, { status: r.status }, { status: status, note: next.review_note });
      return next;
    });
  },
};


// ===== 28_admin.js =====
// ---------- Quản trị: CTV, danh mục, đơn hàng, hoàn tiền, cấu hình, nhật ký ----------

var Admin = {
  // ----- CTV -----
  affiliateRow: function (ctx, p, stats) {
    var s = stats[p.id] || {};
    return {
      id: p.id, affiliate_code: p.affiliate_code, full_name: p.full_name, email: p.email, phone: p.phone, status: p.status,
      created_at: p.created_at, approved_at: p.approved_at, reject_reason: p.reject_reason,
      rate_single_override: p.rate_single_override, rate_combo_override: p.rate_combo_override,
      bank_name: p.bank_name, bank_owner: p.bank_owner, bank_account_last4: p.bank_account_last4,
      clicks: s.clicks || 0, orders: s.orders || 0, revenue: s.revenue || 0, commission: s.commission || 0,
    };
  },

  affiliateStats: function (ctx) {
    var st = {};
    var get = function (id) { return st[id] || (st[id] = { clicks: 0, orders: 0, revenue: 0, commission: 0 }); };
    ctx.repos.clicks.all().forEach(function (c) { get(c.affiliate_id).clicks++; });
    ctx.repos.orders.all().forEach(function (o) {
      if (o.affiliate_id && o.payment_status === STATUS.PAY.PAID && !o.is_test) { var s = get(o.affiliate_id); s.orders++; s.revenue += Number(o.total_amount); }
    });
    ctx.repos.commissions.all().forEach(function (c) { if (c.status !== STATUS.COM.REVERSED) get(c.affiliate_id).commission += Number(c.commission_amount); });
    return st;
  },

  listAffiliates: function (ctx, d) {
    var stats = Admin.affiliateStats(ctx);
    var q = str(d.q, 100).toLowerCase();
    var rows = ctx.repos.profiles.all()
      .filter(function (p) { return !d.status || p.status === d.status; })
      .filter(function (p) { return !q || [p.affiliate_code, p.full_name, p.email, p.phone].join(' ').toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return b.id - a.id; })
      .map(function (p) { return Admin.affiliateRow(ctx, p, stats); });
    return paginate(rows, d.page, d.size);
  },

  getAffiliate: function (ctx, id) {
    var p = ctx.repos.profiles.get(id);
    if (!p) throw userError('Không tìm thấy CTV.');
    var stats = Admin.affiliateStats(ctx);
    var coms = {};
    ctx.repos.commissions.byAffiliate(p.id).forEach(function (c) { coms[c.order_id] = c; });
    return {
      profile: Admin.affiliateRow(ctx, p, stats),
      bank_account: maskAccount(p.bank_account), // QĐ6: chỉ màn hình Chi trả hiện số đầy đủ để chuyển khoản
      orders: ctx.repos.orders.byAffiliate(p.id).sort(function (a, b) { return b.id - a.id; }).slice(0, 100).map(function (o) {
        var c = coms[o.id];
        return { id: o.id, order_code: o.order_code, product_code: o.product_code, total_amount: o.total_amount, payment_status: o.payment_status,
          attribution_type: o.attribution_type, created_at: o.created_at, commission_amount: c ? c.commission_amount : null, commission_status: c ? c.status : null };
      }),
      payouts: ctx.repos.payouts.byAffiliate(p.id).map(function (x) { return pick(x, ['id', 'payout_code', 'amount', 'status', 'transaction_reference', 'created_at', 'paid_at']); }),
      risks: ctx.repos.risks.all().filter(function (r) { return r.affiliate_id === p.id; }),
    };
  },

  setAffiliateStatus: function (ctx, id, action, reason) {
    var map = {
      approve: { from: [STATUS.AFF.PENDING, STATUS.AFF.REJECTED], to: STATUS.AFF.APPROVED },
      reject: { from: [STATUS.AFF.PENDING], to: STATUS.AFF.REJECTED },
      lock: { from: [STATUS.AFF.APPROVED, STATUS.AFF.PENDING], to: STATUS.AFF.LOCKED },
      unlock: { from: [STATUS.AFF.LOCKED], to: STATUS.AFF.APPROVED },
    };
    var m = map[action];
    reason = str(reason, 500);
    if ((action === 'reject' || action === 'lock') && !reason) throw userError('Cần ghi lý do.');
    var res = ctx.withLock(function () {
      var R = ctx.repos;
      var p = R.profiles.get(id);
      if (!p) throw userError('Không tìm thấy CTV.');
      if (m.from.indexOf(p.status) < 0) throw userError('CTV đang ở trạng thái "' + p.status + '".');
      var patch = { status: m.to };
      if (action === 'approve') { patch.approved_at = isoNow(); patch.approved_by_id = ctx.meta.user.id; patch.reject_reason = ''; }
      if (action === 'reject' || action === 'lock') patch.reject_reason = reason;
      var next = R.profiles.update(p.id, patch);
      if (action === 'lock') { R.users.update(p.user_id, { status: 'locked' }); Auth._revokeAll(ctx, p.user_id); }
      if (action === 'unlock') R.users.update(p.user_id, { status: 'active' });
      ctx.audit('affiliate.' + action, 'affiliate_profiles', p.id, { status: p.status }, { status: m.to, reason: reason });
      return { profile: next, firstApproval: action === 'approve' && !p.approved_at };
    });
    var mail = null;
    if (res.firstApproval) { // một thư duy nhất khi duyệt; gửi NGOÀI lock, lỗi mail không làm hỏng việc duyệt
      try {
        var site = need('SITE_URL').replace(/\/$/, '');
        ctx.mail.send({
          to: res.profile.email, subject: 'Ô Tính · Tài khoản CTV của bạn đã được duyệt',
          text: 'Chào ' + res.profile.full_name + ',\n\nTài khoản cộng tác viên Ô Tính của bạn đã được duyệt.\nMã giới thiệu: ' + res.profile.affiliate_code +
            '\nĐăng nhập để lấy link giới thiệu: ' + site + '/ctv/dang-nhap/\n\nÔ Tính',
          html: '<p>Chào ' + esc(res.profile.full_name) + ',</p><p>Tài khoản cộng tác viên Ô Tính của bạn đã được duyệt.<br>Mã giới thiệu: <b>' +
            esc(res.profile.affiliate_code) + '</b></p><p><a href="' + site + '/ctv/dang-nhap/">Đăng nhập để lấy link giới thiệu</a></p><p>Ô Tính</p>',
        });
        mail = 'sent';
      } catch (err) { mail = 'failed: ' + err.message; }
    }
    return { status: res.profile.status, mail: mail };
  },

  setRates: function (ctx, id, d) {
    var parse = function (v) {
      if (v === null || v === undefined || v === '') return '';
      var n = Number(v);
      if (isNaN(n) || n < 0 || n > 0.9) throw userError('Tỷ lệ phải từ 0 đến 0.9 (ví dụ 0.35 = 35%).');
      return n;
    };
    var single = parse(d.rate_single_override), combo = parse(d.rate_combo_override);
    return ctx.withLock(function () {
      var p = ctx.repos.profiles.get(id);
      if (!p) throw userError('Không tìm thấy CTV.');
      var next = ctx.repos.profiles.update(id, { rate_single_override: single, rate_combo_override: combo });
      ctx.audit('affiliate.set_rates', 'affiliate_profiles', id,
        pick(p, ['rate_single_override', 'rate_combo_override']), { rate_single_override: single, rate_combo_override: combo });
      return pick(next, ['rate_single_override', 'rate_combo_override']);
    });
  },

  // ----- danh mục -----
  updateProduct: function (ctx, d, kind) {
    var tableName = kind === 'combo' ? 'combos' : 'products';
    var table = ctx.repos.tables[tableName];
    var code = str(d.product_code, 10).toUpperCase();
    return ctx.withLock(function () {
      var cur = table.findOne('product_code', code);
      if (!cur) throw userError('Không tìm thấy ' + code + '.');
      var patch = {};
      if (d.status !== undefined) {
        if (['draft', 'selling', 'coming_soon', 'hidden'].indexOf(d.status) < 0) throw userError('Trạng thái không hợp lệ.');
        patch.status = d.status;
      }
      if (d.original_price !== undefined) {
        var op = d.original_price === '' || d.original_price === null ? '' : toInt(d.original_price, -1);
        if (op !== '' && (op < cur.price || op > 100000000)) throw userError('Giá gốc phải lớn hơn hoặc bằng giá bán.');
        patch.original_price = op;
      }
      if (d.commission_rate_override !== undefined) {
        var r = d.commission_rate_override === '' || d.commission_rate_override === null ? '' : Number(d.commission_rate_override);
        if (r !== '' && (isNaN(r) || r < 0 || r > 0.9)) throw userError('Tỷ lệ phải từ 0 đến 0.9.');
        patch.commission_rate_override = r;
      }
      if (d.price !== undefined && Number(d.price) !== Number(cur.price)) {
        throw userError('Không sửa giá bán trực tiếp. Sửa data/products.json, build lại website rồi dùng "Đồng bộ giá từ website".');
      }
      var next = table.update(cur.id, patch);
      if (kind === 'combo' && Array.isArray(d.items)) Admin._setComboItems(ctx, next, d.items);
      ctx.repos.clearCatalog();
      ctx.audit('catalog.update', tableName, cur.id, pick(cur, Object.keys(patch)), patch);
      return Catalog.adminView(ctx).filter(function (x) { return x.product_code === code; })[0];
    });
  },

  _setComboItems: function (ctx, combo, codes) {
    var c = ctx.repos.catalog();
    var ids = codes.map(function (code, i) {
      var p = c.products.filter(function (x) { return x.product_code === String(code).toUpperCase(); })[0];
      if (!p) throw userError('Thành phần ' + code + ' không phải mẫu lẻ.');
      return { combo_id: combo.id, product_id: p.id, position: i + 1 };
    });
    if (ids.length < 2) throw userError('Combo cần ít nhất 2 mẫu.');
    ctx.repos.comboItems.replace(combo.id, ids);
  },

  /** So giá với catalog.json của website; apply=true thì cập nhật giá thu tiền theo website (có audit). */
  syncPrices: function (ctx, apply) {
    var site = need('SITE_URL').replace(/\/$/, '');
    var r = ctx.http.json(site + '/catalog.json', { method: 'get' });
    if (r.status !== 200 || !r.json.items) {
      // Bản Preview của Vercel có Deployment Protection: trả trang đăng nhập (HTML) thay vì JSON.
      throw userError('Không đọc được ' + site + '/catalog.json (HTTP ' + r.status + ', không phải JSON). ' +
        'Nếu đây là bản Preview có bảo vệ đăng nhập của Vercel, chủ file sửa trực tiếp cột price trong tab products.');
    }
    var diffs = Catalog.diffWithSite(ctx, r.json);
    if (!apply) return { diffs: diffs, site_built_at: r.json.built_at };
    var changed = [];
    ctx.withLock(function () {
      diffs.filter(function (d) { return d.field === 'price'; }).forEach(function (d) {
        var item = Catalog.byCode(ctx, d.code);
        var table = ctx.repos.tables[item.product_type === 'combo' ? 'combos' : 'products'];
        table.update(item.id, { price: d.site });
        ctx.audit('catalog.sync_price', table.name, item.id, { price: d.sheet }, { price: d.site });
        changed.push(d.code);
      });
      ctx.repos.clearCatalog();
    });
    return { changed: changed, diffs: Catalog.diffWithSite(ctx, r.json) };
  },

  // ----- đơn hàng -----
  orderRow: function (o) {
    return pick(o, ['id', 'order_code', 'product_code', 'product_name', 'total_amount', 'payment_status', 'order_status', 'affiliate_id',
      'attribution_type', 'is_test', 'transaction_reference', 'created_at', 'paid_at', 'delivered_at', 'last_error', 'source']);
  },

  listOrders: function (ctx, d) {
    var q = str(d.q, 100).toLowerCase();
    var rg = d.range ? rangeOf(d.range, ctx.now()) : null;
    var rows = ctx.repos.orders.all()
      .filter(function (o) { return !d.payment_status || o.payment_status === d.payment_status; })
      .filter(function (o) { return !d.attribution_type || o.attribution_type === d.attribution_type; })
      .filter(function (o) { return !d.affiliate_id || o.affiliate_id === Number(d.affiliate_id); })
      .filter(function (o) { return d.include_test || !o.is_test; })
      .filter(function (o) { return !rg || inRange(o.created_at, rg); })
      .filter(function (o) { return !q || [o.order_code, o.buyer_email, o.buyer_name, o.product_code, o.transaction_reference].join(' ').toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return b.id - a.id; })
      .map(Admin.orderRow);
    return paginate(rows, d.page, d.size);
  },

  getOrder: function (ctx, id) {
    var o = ctx.repos.orders.get(id);
    if (!o) throw userError('Không tìm thấy đơn.');
    var full = Admin.orderRow(o);
    ['buyer_name', 'buyer_email', 'buyer_phone', 'marketing_opt_in', 'payment_link_id', 'counter_account_masked', 'delivery_attempts',
      'match_email', 'match_phone', 'commission_rate_snapshot', 'affiliate_click_id', 'unit_price', 'discount_amount'].forEach(function (k) { full[k] = o[k]; });
    return {
      order: full,
      commission: ctx.repos.commissions.byOrder(o.id),
      refunds: ctx.repos.refunds.byOrder(o.id),
      events: ctx.repos.tables.payment_events.findAll('order_code', o.order_code).map(function (e) { return pick(e, ['id', 'result', 'signature_valid', 'received_at']); }),
    };
  },

  /**
   * Hoàn tiền: tạo yêu cầu (requested) hoặc ghi nhận đã hoàn (done); cập nhật refund_id: requested → done/rejected.
   * Tổng hoàn (requested + done) không vượt quá số tiền đã thu.
   */
  refund: function (ctx, d) {
    var status = d.status || 'requested';
    if (STATUS.REFUND.indexOf(status) < 0) throw userError('Trạng thái hoàn tiền không hợp lệ.');
    var res = ctx.withLock(function () {
      var R = ctx.repos;
      var refund, order;
      if (d.refund_id) {
        refund = R.refunds.get(d.refund_id);
        if (!refund) throw userError('Không tìm thấy yêu cầu hoàn tiền.');
        if (refund.status !== 'requested') throw userError('Yêu cầu này đã ở trạng thái "' + refund.status + '".');
        if (status === 'requested') throw userError('Chọn done hoặc rejected.');
        order = R.orders.get(refund.order_id);
        refund = R.refunds.update(refund.id, { status: status, bank_reference: str(d.bank_reference, 100) || refund.bank_reference, done_at: status === 'done' ? isoNow() : '' });
      } else {
        order = R.orders.get(d.order_id);
        if (!order) throw userError('Không tìm thấy đơn.');
        if ([STATUS.PAY.PAID, STATUS.PAY.PARTIAL].indexOf(order.payment_status) < 0) throw userError('Chỉ hoàn tiền cho đơn đã thanh toán.');
        var amount = toInt(d.amount, 0);
        if (amount <= 0) throw userError('Số tiền hoàn phải lớn hơn 0.');
        var used = R.refunds.byOrder(order.id).filter(function (x) { return x.status !== 'rejected'; }).reduce(function (s, x) { return s + Number(x.amount); }, 0);
        if (used + amount > Number(order.total_amount)) throw userError('Tổng hoàn (' + money(used + amount) + ') vượt quá số tiền đã thu (' + money(order.total_amount) + ').');
        if (!str(d.reason, 500)) throw userError('Cần ghi lý do hoàn tiền.');
        refund = R.refunds.insert({
          order_id: order.id, amount: amount, reason: str(d.reason, 500), status: status,
          bank_reference: str(d.bank_reference, 100), created_by_id: ctx.meta.user.id, done_at: status === 'done' ? isoNow() : '',
        });
      }
      var adj = null;
      if (refund.status === 'done') {
        var doneTotal = R.refunds.byOrder(order.id).filter(function (x) { return x.status === 'done'; }).reduce(function (s, x) { return s + Number(x.amount); }, 0);
        var full = doneTotal >= Number(order.total_amount);
        R.orders.update(order.id, { payment_status: full ? STATUS.PAY.REFUNDED : STATUS.PAY.PARTIAL });
        adj = Commissions.applyRefund(ctx, order, refund, full);
      }
      ctx.audit('order.refund.' + refund.status, 'refunds', refund.id, null, { order_id: order.id, amount: refund.amount, status: refund.status, commission: adj });
      return { refund: refund, commission: adj };
    });
    return res;
  },

  resendMail: function (ctx, id) {
    var o = ctx.repos.orders.get(id);
    if (!o || o.payment_status !== STATUS.PAY.PAID) throw userError('Chỉ gửi lại cho đơn đã thanh toán.');
    var r = Orders.deliver(ctx, id, true);
    ctx.withLock(function () { ctx.audit('order.resend_mail', 'orders', id, null, { ok: r.ok, error: r.error || '' }); });
    if (!r.ok) throw userError(r.skipped ? 'Đơn đang được gửi, thử lại sau 2 phút.' : 'Gửi thất bại: ' + r.error);
    return r;
  },

  // ----- hoa hồng -----
  listCommissions: function (ctx, d) {
    var R = ctx.repos;
    var profs = {};
    R.profiles.all().forEach(function (p) { profs[p.id] = p; });
    var adjByCom = {};
    R.adjustments.all().forEach(function (a) { (adjByCom[a.commission_id] = adjByCom[a.commission_id] || []).push(a); });
    var rows = R.commissions.all()
      .filter(function (c) { return !d.status || c.status === d.status; })
      .filter(function (c) { return !d.affiliate_id || c.affiliate_id === Number(d.affiliate_id); })
      .sort(function (a, b) { return b.id - a.id; })
      .map(function (c) {
        var o = R.orders.get(c.order_id) || {};
        var adj = adjByCom[c.id] || [];
        return {
          id: c.id, affiliate_id: c.affiliate_id, affiliate_code: (profs[c.affiliate_id] || {}).affiliate_code, order_id: c.order_id,
          order_code: o.order_code, attribution_type: c.attribution_type, order_amount: c.order_amount, commission_rate: c.commission_rate,
          commission_amount: c.commission_amount, adjustments: adj.reduce(function (s, a) { return s + Number(a.amount); }, 0),
          status: c.status, available_at: c.available_at, payout_id: c.payout_id, created_at: c.created_at, reversal_reason: c.reversal_reason,
        };
      });
    return paginate(rows, d.page, d.size);
  },

  // ----- cấu hình -----
  getSettings: function (ctx) {
    var map = ctx.repos.settingsMap();
    return DEFAULT_SETTINGS.map(function (d) { return { key: d[0], value: map[d[0]], type: d[2], description: d[3], rule: SETTING_RULES[d[0]] }; });
  },

  updateSettings: function (ctx, values) {
    var clean = {};
    Object.keys(values || {}).forEach(function (k) {
      var rule = SETTING_RULES[k];
      if (!rule) throw userError('Không có cấu hình ' + k + '.');
      var v = values[k];
      if (rule.type === 'boolean') {
        if (v !== true && v !== false && v !== 'true' && v !== 'false') throw userError(k + ' phải là bật/tắt.');
        clean[k] = String(v === true || v === 'true');
      } else {
        var n = Number(v);
        if (isNaN(n) || n < rule.min || n > rule.max || (rule.type === 'integer' && Math.floor(n) !== n)) {
          throw userError(k + ' phải trong khoảng ' + rule.min + '–' + rule.max + (rule.type === 'integer' ? ' (số nguyên)' : '') + '.');
        }
        clean[k] = String(n);
      }
    });
    return ctx.withLock(function () {
      var before = ctx.repos.settingsMap();
      Object.keys(clean).forEach(function (k) {
        var row = ctx.repos.settings.get(k);
        var def = DEFAULT_SETTINGS.filter(function (x) { return x[0] === k; })[0];
        if (row) ctx.repos.settings.update(k, { setting_value: clean[k], updated_by_id: ctx.meta.user.id });
        else ctx.repos.settings.insert({ setting_key: k, setting_value: clean[k], value_type: def[2], description: def[3], updated_by_id: ctx.meta.user.id });
        ctx.audit('settings.update', 'settings', k, { value: before[k] }, { value: clean[k] });
      });
      ctx.repos.clearSettings();
      return Admin.getSettings(ctx);
    });
  },

  listAudit: function (ctx, d) {
    var users = {};
    ctx.repos.users.all().forEach(function (u) { users[u.id] = u.email; });
    var rows = ctx.repos.audit.all()
      .filter(function (a) { return !d.entity || a.entity === d.entity; })
      .filter(function (a) { return !d.action || String(a.action).indexOf(d.action) === 0; })
      .sort(function (a, b) { return b.id - a.id; })
      .map(function (a) { var r = pick(a, ['id', 'action', 'entity', 'entity_id', 'before', 'after', 'ip_hash', 'created_at']); r.actor = users[a.actor_user_id] || (a.actor_user_id ? '#' + a.actor_user_id : 'hệ thống'); return r; });
    return paginate(rows, d.page, d.size);
  },

  listRisks: function (ctx, d) {
    var profs = {};
    ctx.repos.profiles.all().forEach(function (p) { profs[p.id] = p; });
    var rows = ctx.repos.risks.all()
      .filter(function (r) { return !d.status || r.status === d.status; })
      .sort(function (a, b) { return b.id - a.id; })
      .map(function (r) {
        var x = pick(r, ['id', 'affiliate_id', 'rule_code', 'window_date', 'order_count', 'status', 'review_note', 'reviewed_at', 'created_at', 'updated_at']);
        x.ip_hash = String(r.ip_hash || '').slice(0, 12) + '…';
        x.affiliate_code = (profs[r.affiliate_id] || {}).affiliate_code;
        x.order_codes = (r.order_ids || []).map(function (id) { var o = ctx.repos.orders.get(id); return o ? o.order_code : '#' + id; });
        return x;
      });
    return paginate(rows, d.page, d.size);
  },
};


// ===== 29_reports.js =====
// ---------- Báo cáo và dữ liệu tổng hợp cho dashboard (mỗi dashboard một lần gọi) ----------

var Reports = {
  /** Dashboard CTV: chỉ dữ liệu của chính CTV, không có thông tin cá nhân của khách. */
  ctvDashboard: function (ctx) {
    var p = Affiliate.myProfile(ctx);
    var R = ctx.repos;
    var site = (prop('SITE_URL') || '').replace(/\/$/, '');
    var out = { profile: Affiliate.publicProfile(p), env: prop('ENV_NAME') || 'production', affiliate_enabled: Affiliate.enabled(ctx) };
    if (p.status !== STATUS.AFF.APPROVED) return out;

    var orders = R.orders.byAffiliate(p.id).filter(function (o) { return !o.is_test; });
    var coms = R.commissions.byAffiliate(p.id);
    var comByOrder = {};
    coms.forEach(function (c) { comByOrder[c.order_id] = c; });
    var adjSum = 0;
    coms.forEach(function (c) { R.adjustments.byCommission(c.id).forEach(function (a) { if (!a.payout_id) adjSum += Number(a.amount); }); });
    var paidOrders = orders.filter(function (o) { return [STATUS.PAY.PAID, STATUS.PAY.PARTIAL, STATUS.PAY.REFUNDED].indexOf(o.payment_status) >= 0; });
    var ext = paidOrders.filter(function (o) { return o.attribution_type === 'external_referral'; });
    var self = paidOrders.filter(function (o) { return o.attribution_type === 'self_purchase'; });
    var sum = function (list, f) { return list.reduce(function (s, x) { return s + Number(f(x) || 0); }, 0); };
    var byStatus = function (st) { return sum(coms.filter(function (c) { return c.status === st; }), function (c) { return c.commission_amount; }); };
    var approvedOpen = sum(coms.filter(function (c) { return c.status === STATUS.COM.APPROVED && !c.payout_id; }), function (c) { return c.commission_amount; });
    var clicks = R.clicks.byAffiliate(p.id);

    out.summary = {
      clicks: clicks.length,
      external_orders: ext.length, self_orders: self.length,
      external_revenue: sum(ext, function (o) { return o.total_amount; }), self_revenue: sum(self, function (o) { return o.total_amount; }),
      external_customers: ext.map(function (o) { return o.buyer_email; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).length,
      commission_pending: byStatus(STATUS.COM.PENDING), commission_approved: byStatus(STATUS.COM.APPROVED),
      commission_paid: byStatus(STATUS.COM.PAID), commission_reversed: byStatus(STATUS.COM.REVERSED),
      adjustments_open: adjSum, next_payout_estimate: Math.max(0, approvedOpen + adjSum),
      min_payout: ctx.settingNum('MIN_PAYOUT'), payout_day: ctx.settingNum('PAYOUT_DAY'), hold_days: ctx.settingNum('COMMISSION_HOLD_DAYS'),
      cookie_days: ctx.settingNum('COOKIE_DAYS'),
    };
    out.links = { home: site + '/?ref=' + p.affiliate_code, products: CATALOG_META.products.concat(CATALOG_META.bundles).map(function (x) {
      return { code: x.code, name: x.name, url: site + (x.kind === 'combo' ? '/mua/' + x.slug + '/' : '/san-pham/' + x.slug + '/') + '?ref=' + p.affiliate_code };
    }) };
    out.recent_orders = orders.sort(function (a, b) { return b.id - a.id; }).slice(0, 10).map(function (o) { return Affiliate.safeOrder(o, comByOrder[o.id]); });
    out.clicks_by_day = Reports._byDay(clicks, 'clicked_at', 30, ctx.now());
    return out;
  },

  ctvList: function (ctx, kind, d) {
    var p = Affiliate.myProfile(ctx);
    if (p.status !== STATUS.AFF.APPROVED) throw AppError('Tài khoản CTV chưa được duyệt.', 'FORBIDDEN', 403);
    var R = ctx.repos;
    var rg = d.range ? rangeOf(d.range, ctx.now()) : null;
    if (kind === 'orders') {
      var coms = {};
      R.commissions.byAffiliate(p.id).forEach(function (c) { coms[c.order_id] = c; });
      var rows = R.orders.byAffiliate(p.id)
        .filter(function (o) { return !o.is_test && (!d.attribution_type || o.attribution_type === d.attribution_type) && (!rg || inRange(o.created_at, rg)); })
        .sort(function (a, b) { return b.id - a.id; }).map(function (o) { return Affiliate.safeOrder(o, coms[o.id]); });
      return paginate(rows, d.page, d.size);
    }
    if (kind === 'commissions') {
      var rows2 = R.commissions.byAffiliate(p.id)
        .filter(function (c) { return !d.status || c.status === d.status; })
        .sort(function (a, b) { return b.id - a.id; })
        .map(function (c) {
          var o = R.orders.get(c.order_id) || {};
          var adj = R.adjustments.byCommission(c.id).reduce(function (s, a) { return s + Number(a.amount); }, 0);
          return { order_code: maskOrderCode(o.order_code), product_code: o.product_code, attribution_type: c.attribution_type,
            order_amount: c.order_amount, commission_rate: c.commission_rate, commission_amount: c.commission_amount, adjustments: adj,
            net_amount: c.status === STATUS.COM.REVERSED ? 0 : Number(c.commission_amount) + adj, status: c.status,
            available_at: c.available_at, paid_at: c.paid_at, created_at: c.created_at };
        });
      return paginate(rows2, d.page, d.size);
    }
    if (kind === 'payouts') {
      var rows3 = R.payouts.byAffiliate(p.id).sort(function (a, b) { return b.id - a.id; }).map(function (x) {
        return { payout_code: x.payout_code, amount: x.amount, tax_withheld: x.tax_withheld, status: x.status,
          transaction_reference: x.status === STATUS.PAYOUT.PAID ? x.transaction_reference : '', created_at: x.created_at, paid_at: x.paid_at,
          bank_account_last4: last4(x.bank_account) };
      });
      return paginate(rows3, d.page, d.size);
    }
    if (kind === 'clicks') {
      var clicks = R.clicks.byAffiliate(p.id).filter(function (c) { return !rg || inRange(c.clicked_at, rg); });
      var byPage = {};
      clicks.forEach(function (c) { byPage[c.landing_page] = (byPage[c.landing_page] || 0) + 1; });
      return {
        total: clicks.length,
        by_day: Reports._byDay(clicks, 'clicked_at', rg ? Math.min(366, Math.ceil((rg.to - rg.from) / 86400000)) : 30, rg ? rg.to - 1 : ctx.now()),
        by_page: Object.keys(byPage).map(function (k) { return { page: k, clicks: byPage[k] }; }).sort(function (a, b) { return b.clicks - a.clicks; }),
      };
    }
    throw userError('Loại dữ liệu không hợp lệ.');
  },

  _byDay: function (rows, field, days, endMs) {
    var map = {};
    rows.forEach(function (r) { var k = vnDate(r[field]); map[k] = (map[k] || 0) + 1; });
    var out = [];
    for (var i = days - 1; i >= 0; i--) { var k = vnDate(new Date(endMs - i * 86400000).toISOString()); out.push({ date: k, count: map[k] || 0 }); }
    return out;
  },

  /** Tổng quan admin trong khoảng thời gian. Tách doanh thu: external_referral / self_purchase / không có affiliate. */
  adminDashboard: function (ctx, d) {
    var R = ctx.repos;
    var rg = rangeOf(d.range || '30d', ctx.now());
    var monthRg = rangeOf('month', ctx.now());
    var orders = R.orders.all().filter(function (o) { return !o.is_test; });
    var paid = function (o) { return [STATUS.PAY.PAID, STATUS.PAY.PARTIAL].indexOf(o.payment_status) >= 0; };
    var refundsDone = {};
    R.refunds.all().forEach(function (f) { if (f.status === 'done') refundsDone[f.order_id] = (refundsDone[f.order_id] || 0) + Number(f.amount); });
    var net = function (o) { return Number(o.total_amount) - (refundsDone[o.id] || 0); };
    var inR = orders.filter(function (o) { return inRange(o.created_at, rg); });
    var paidR = inR.filter(paid);
    var sumBy = function (list, attr) { return list.filter(function (o) { return o.attribution_type === attr; }).reduce(function (s, o) { return s + net(o); }, 0); };
    var coms = R.commissions.all();
    var comsR = coms.filter(function (c) { return inRange(c.created_at, rg) && c.status !== STATUS.COM.REVERSED; });
    var profs = R.profiles.all();
    var balances = Payouts.balances(ctx);
    return {
      env: prop('ENV_NAME') || 'production', data_mode: ctx.dataMode(), affiliate_enabled: Affiliate.enabled(ctx), mail_quota: ctx.mail.quota(),
      range: { from: new Date(rg.from).toISOString(), to: new Date(rg.to).toISOString() },
      revenue_total: orders.filter(paid).reduce(function (s, o) { return s + net(o); }, 0),
      revenue_month: orders.filter(function (o) { return paid(o) && inRange(o.paid_at, monthRg); }).reduce(function (s, o) { return s + net(o); }, 0),
      revenue_range: paidR.reduce(function (s, o) { return s + net(o); }, 0),
      revenue_external: sumBy(paidR, 'external_referral'), revenue_self: sumBy(paidR, 'self_purchase'), revenue_none: sumBy(paidR, 'none'),
      orders_total: inR.length, orders_paid: paidR.length,
      orders_pending: inR.filter(function (o) { return o.payment_status === STATUS.PAY.PENDING; }).length,
      orders_delivery_failed: orders.filter(function (o) { return o.order_status === STATUS.ORDER.DELIVERY_FAILED; }).length,
      affiliates_active: profs.filter(function (p) { return p.status === STATUS.AFF.APPROVED; }).length,
      affiliates_pending: profs.filter(function (p) { return p.status === STATUS.AFF.PENDING; }).length,
      clicks: R.clicks.all().filter(function (c) { return inRange(c.clicked_at, rg); }).length,
      commission_total: comsR.reduce(function (s, c) { return s + Number(c.commission_amount); }, 0),
      commission_pending: coms.filter(function (c) { return c.status === STATUS.COM.PENDING; }).reduce(function (s, c) { return s + Number(c.commission_amount); }, 0),
      commission_paid: coms.filter(function (c) { return c.status === STATUS.COM.PAID; }).reduce(function (s, c) { return s + Number(c.commission_amount); }, 0),
      payable: balances.reduce(function (s, b) { return s + Math.max(0, b.net); }, 0),
      risks_open: R.risks.all().filter(function (r) { return r.status === 'open'; }).length,
      orders_by_day: Reports._byDay(paidR, 'paid_at', Math.min(90, Math.max(1, Math.ceil((rg.to - rg.from) / 86400000))), rg.to - 1),
    };
  },

  /** Báo cáo theo CTV / sản phẩm / attribution trong khoảng thời gian. Dùng để xuất CSV ở trình duyệt. */
  summary: function (ctx, d) {
    var R = ctx.repos;
    var rg = rangeOf(d.range || '30d', ctx.now());
    var group = d.group_by || 'affiliate';
    var orders = R.orders.all().filter(function (o) { return !o.is_test && inRange(o.created_at, rg); });
    var clicks = R.clicks.all().filter(function (c) { return inRange(c.clicked_at, rg); });
    var coms = {};
    R.commissions.all().forEach(function (c) { coms[c.order_id] = c; });
    var adjByCom = {};
    R.adjustments.all().forEach(function (a) { adjByCom[a.commission_id] = (adjByCom[a.commission_id] || 0) + Number(a.amount); });
    var refunds = {};
    R.refunds.all().forEach(function (f) { if (f.status === 'done') refunds[f.order_id] = (refunds[f.order_id] || 0) + Number(f.amount); });
    var profs = {};
    R.profiles.all().forEach(function (p) { profs[p.id] = p; });
    var keyOf = function (o) {
      if (group === 'product') return o.product_code;
      if (group === 'attribution') return o.attribution_type;
      return o.affiliate_id ? (profs[o.affiliate_id] || {}).affiliate_code || '#' + o.affiliate_id : '(không CTV)';
    };
    var rows = {};
    var row = function (k) { return rows[k] || (rows[k] = { key: k, clicks: 0, orders: 0, orders_external: 0, orders_self: 0, revenue: 0, revenue_external: 0, revenue_self: 0, commission: 0 }); };
    if (group === 'affiliate') clicks.forEach(function (c) { row((profs[c.affiliate_id] || {}).affiliate_code || '#' + c.affiliate_id).clicks++; });
    if (group === 'product') clicks.forEach(function (c) { if (c.product_code) row(c.product_code).clicks++; });
    orders.forEach(function (o) {
      if ([STATUS.PAY.PAID, STATUS.PAY.PARTIAL, STATUS.PAY.REFUNDED].indexOf(o.payment_status) < 0) return;
      var r = row(keyOf(o));
      var rev = Number(o.total_amount) - (refunds[o.id] || 0);
      r.orders++; r.revenue += rev;
      if (o.attribution_type === 'external_referral') { r.orders_external++; r.revenue_external += rev; }
      if (o.attribution_type === 'self_purchase') { r.orders_self++; r.revenue_self += rev; }
      var c = coms[o.id];
      if (c && c.status !== STATUS.COM.REVERSED) r.commission += Number(c.commission_amount) + (adjByCom[c.id] || 0);
    });
    var list = Object.keys(rows).map(function (k) {
      var r = rows[k];
      r.conversion_rate = r.clicks ? Math.round((r.orders_external / r.clicks) * 10000) / 100 : null; // % (chỉ tính đơn giới thiệu bên ngoài)
      r.gross_profit = r.revenue - r.commission; // lợi nhuận trước các chi phí khác
      return r;
    }).sort(function (a, b) { return b.revenue - a.revenue; });
    return { group_by: group, range: { from: new Date(rg.from).toISOString(), to: new Date(rg.to).toISOString() }, rows: list };
  },
};


// ===== 30_router.js =====
// ---------- Điểm vào Web App: tương thích ngược + API mới qua Gateway ----------
// Nhận dạng gói tin (theo thứ tự):
//   gw=1 + sig            → API mới, CHỈ nhận từ Vercel Gateway (HMAC + timestamp + nonce)
//   payload + sig         → handleSendMail (giữ nguyên)
//   data + signature      → webhook payOS (giữ nguyên cách xác thực)
//   còn lại               → tạo đơn kiểu cũ {code,name,email,phone,promo}

function json(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

function doGet() {
  return json({ ok: true, service: 'Ô Tính' });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (_) {
    return json({ error: 'Dữ liệu không hợp lệ.' });
  }
  try {
    if (body && body.gw === 1) return json(handleGateway(body));
    if (body && body.payload && body.sig) return json(handleSendMail(body));
    if (body && body.data && body.signature) return json(handleWebhook(body));
    return json(handleLegacyOrder(body || {}));
  } catch (err) {
    console.error(err && err.stack || err);
    return json({ error: err.userMessage || 'Hệ thống đang bận, vui lòng thử lại.' });
  }
}

/** Đơn gửi thẳng tới /exec (website cũ, chưa qua Gateway). Không có click_id, ip_hash. */
function handleLegacyOrder(body) {
  if (prop('DATA_MODE') !== 'v2') return legacyCreateOrder(body);
  var r = Orders.create(buildCtx({}), body);
  return { checkoutUrl: r.checkoutUrl };
}

/** Webhook payOS: xác thực như cũ → tab orders (v2) → không thấy thì tab "Đơn hàng" cũ. */
function handleWebhook(b) {
  if (!payosVerify(b.data, b.signature)) {
    logBadWebhook(b);
    return { success: false, error: 'Sai chữ ký' };
  }
  if (String(b.code) !== '00' || b.success === false) return { success: true }; // chỉ xử lý giao dịch thành công
  var d = b.data;
  var ctx = buildCtx({});
  if (ctx.repos.orders.exists()) {
    var r = Orders.processPaid(ctx, {
      orderCode: d.orderCode, amount: d.amount, reference: d.reference, paymentLinkId: d.paymentLinkId,
      counterAccountNumber: d.counterAccountNumber, code: d.code || '00',
    }, 'webhook');
    if (r.result !== 'not_found') {
      if (r.deliver) Orders.deliver(ctx, r.orderId); // ngoài lock
      return { success: true };
    }
  }
  legacyHandleWebhookVerified(b);
  return { success: true };
}

function logBadWebhook(b) {
  try {
    var ctx = buildCtx({});
    if (!ctx.repos.tables.payment_events.exists()) return;
    var n = toInt(ctx.cache.get('badwh'), 0);
    if (n > 100) return; // chống ghi tràn khi bị dội gói tin rác
    ctx.cache.put('badwh', String(n + 1), 3600);
    var raw = JSON.stringify(b).slice(0, 4000);
    ctx.withLock(function () {
      var key = Crypto.sha256Hex('x|' + raw);
      if (ctx.repos.events.byKey(key)) return;
      ctx.repos.events.insert({ event_key: key, order_code: String((b.data || {}).orderCode || ''), signature_valid: false,
        payload: { raw: raw }, result: 'bad_signature', received_at: isoNow(), processed_at: isoNow() });
    });
  } catch (e) { console.error('[badwh] ' + e.message); }
}

// ----- Gateway -----

function verifyGateway(g) {
  var secret = prop('GATEWAY_SECRET');
  if (!secret) throw AppError('Gateway chưa được cấu hình.', 'NOT_READY', 503);
  var base = [g.v, g.action, g.ts, g.nonce, g.ip_hash || '', g.ua_hash || '', g.click_id || '', g.token || '', g.body || ''].join('\n');
  if (!Crypto.safeEqual(Crypto.hmacHex(base, secret), String(g.sig || ''))) throw AppError('Yêu cầu không hợp lệ.', 'BAD_GATEWAY_SIG', 401);
  if (Math.abs(Clock.now() - Number(g.ts)) > APP.GATEWAY_MAX_SKEW_MS) throw AppError('Yêu cầu đã hết hạn.', 'STALE', 401);
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(String(g.nonce))) throw AppError('Yêu cầu không hợp lệ.', 'BAD_NONCE', 401);
  var cache = CacheService.getScriptCache();
  var key = 'gwn:' + g.nonce;
  if (cache.get(key)) throw AppError('Yêu cầu bị gửi lặp.', 'REPLAY', 401);
  cache.put(key, '1', 600);
}

// quyền: public | gateway (nội bộ Gateway) | session (đã đăng nhập) | affiliate | admin
var ROUTES = {
  'order.create': ['public', function (ctx, d) {
    if (ctx.dataMode() !== 'v2') return legacyCreateOrder(d);
    return Orders.create(ctx, d);
  }],
  'lead.custom': ['public', function (ctx, d) {
    if (String(d.website || '').trim()) return { ok: true };
    var name = String(d.name || '').trim().slice(0, 100);
    var phone = String(d.phone || '').trim().slice(0, 20);
    var need = String(d.need || '').trim().slice(0, 1000);
    if (!name || !phone || !need) throw AppError('Bạn điền đủ họ tên, số điện thoại và nhu cầu nhé.', 'VALIDATION', 400);
    var ss = SpreadsheetApp.getActive();
    var sheet = ss.getSheetByName('Khách thiết kế riêng');
    if (!sheet) {
      sheet = ss.insertSheet('Khách thiết kế riêng');
      sheet.appendRow(['Thời gian', 'Họ tên', 'SĐT / Zalo', 'Nhu cầu', 'Nguồn', 'Trạng thái xử lý']);
      sheet.setFrozenRows(1);
    }
    sheet.appendRow([new Date(), '', '', '', 'Trang chủ Ô Tính', 'Chưa liên hệ']);
    sheet.getRange(sheet.getLastRow(), 2, 1, 3).setNumberFormat('@').setValues([[name, phone, need]]);
    return { ok: true };
  }],
  'aff.click': ['public', function (ctx, d) { return ctx.dataMode() === 'v2' ? Affiliate.click(ctx, d) : { tracked: false, reason: 'not_ready' }; }],
  'aff.register': ['public', function (ctx, d) { return Auth.register(ctx, d); }],
  'auth.salt': ['gateway', function (ctx, d) { return Auth.salt(ctx, d.email); }],
  'auth.login': ['public', function (ctx, d) { return Auth.login(ctx, d); }],
  'auth.logout': ['public', function (ctx) { return Auth.logout(ctx); }],
  'auth.requestReset': ['public', function (ctx, d) { return Auth.requestReset(ctx, d); }],
  'auth.reset': ['public', function (ctx, d) { return Auth.reset(ctx, d); }],
  'auth.me': ['session', function (ctx) {
    var u = ctx.meta.user;
    var out = { email: u.email, role: u.role, must_change_password: !!u.must_change_password, env: prop('ENV_NAME') || 'production' };
    if (u.role === 'affiliate') { var p = ctx.repos.profiles.byUser(u.id); out.profile = p ? Affiliate.publicProfile(p) : null; }
    return out;
  }],
  'auth.changePassword': ['session', function (ctx, d) { return Auth.changePassword(ctx, d); }],

  'ctv.dashboard': ['affiliate', function (ctx) { return Reports.ctvDashboard(ctx); }],
  'ctv.orders': ['affiliate', function (ctx, d) { return Reports.ctvList(ctx, 'orders', d); }],
  'ctv.commissions': ['affiliate', function (ctx, d) { return Reports.ctvList(ctx, 'commissions', d); }],
  'ctv.payouts': ['affiliate', function (ctx, d) { return Reports.ctvList(ctx, 'payouts', d); }],
  'ctv.clicks': ['affiliate', function (ctx, d) { return Reports.ctvList(ctx, 'clicks', d); }],
  'ctv.updateBank': ['affiliate', function (ctx, d) { return Affiliate.updateBank(ctx, d); }],

  'admin.dashboard': ['admin', function (ctx, d) { return Reports.adminDashboard(ctx, d); }],
  'admin.affiliates.list': ['admin', function (ctx, d) { return Admin.listAffiliates(ctx, d); }],
  'admin.affiliates.get': ['admin', function (ctx, d) { return Admin.getAffiliate(ctx, d.id); }],
  'admin.affiliates.approve': ['admin', function (ctx, d) { return Admin.setAffiliateStatus(ctx, d.id, 'approve'); }],
  'admin.affiliates.reject': ['admin', function (ctx, d) { return Admin.setAffiliateStatus(ctx, d.id, 'reject', d.reason); }],
  'admin.affiliates.lock': ['admin', function (ctx, d) { return Admin.setAffiliateStatus(ctx, d.id, 'lock', d.reason); }],
  'admin.affiliates.unlock': ['admin', function (ctx, d) { return Admin.setAffiliateStatus(ctx, d.id, 'unlock'); }],
  'admin.affiliates.setRates': ['admin', function (ctx, d) { return Admin.setRates(ctx, d.id, d); }],
  'admin.products.list': ['admin', function (ctx) { return Catalog.adminView(ctx); }],
  'admin.products.update': ['admin', function (ctx, d) { return Admin.updateProduct(ctx, d, 'single'); }],
  'admin.products.syncPrices': ['admin', function (ctx, d) { return Admin.syncPrices(ctx, d.apply === true); }],
  'admin.combos.update': ['admin', function (ctx, d) { return Admin.updateProduct(ctx, d, 'combo'); }],
  'admin.orders.list': ['admin', function (ctx, d) { return Admin.listOrders(ctx, d); }],
  'admin.orders.get': ['admin', function (ctx, d) { return Admin.getOrder(ctx, d.id); }],
  'admin.orders.resendMail': ['admin', function (ctx, d) { return Admin.resendMail(ctx, d.id); }],
  'admin.orders.refund': ['admin', function (ctx, d) { return Admin.refund(ctx, d); }],
  'admin.commissions.list': ['admin', function (ctx, d) { return Admin.listCommissions(ctx, d); }],
  'admin.commissions.reverse': ['admin', function (ctx, d) { return Commissions.reverse(ctx, d.id, d.reason); }],
  'admin.payouts.preview': ['admin', function (ctx) { return { rows: Payouts.preview(ctx), min_payout: ctx.settingNum('MIN_PAYOUT'), payout_day: ctx.settingNum('PAYOUT_DAY') }; }],
  'admin.payouts.list': ['admin', function (ctx, d) {
    var profs = {};
    ctx.repos.profiles.all().forEach(function (p) { profs[p.id] = p; });
    return paginate(ctx.repos.payouts.all().filter(function (p) { return !d.status || p.status === d.status; }).sort(function (a, b) { return b.id - a.id; })
      .map(function (p) { var x = pick(p, ['id', 'payout_code', 'affiliate_id', 'amount', 'tax_withheld', 'bank_name', 'bank_account', 'bank_owner', 'status', 'transaction_reference', 'note', 'created_at', 'approved_at', 'paid_at']); x.affiliate_code = (profs[p.affiliate_id] || {}).affiliate_code; return x; }), d.page, d.size);
  }],
  'admin.payouts.create': ['admin', function (ctx, d) { return Payouts.create(ctx, d.affiliate_ids); }],
  'admin.payouts.approve': ['admin', function (ctx, d) { return Payouts.approve(ctx, d.id); }],
  'admin.payouts.markPaid': ['admin', function (ctx, d) { return Payouts.markPaid(ctx, d.id, d.transaction_reference, d.note); }],
  'admin.payouts.cancel': ['admin', function (ctx, d) { return Payouts.cancel(ctx, d.id, d.note); }],
  'admin.reports.summary': ['admin', function (ctx, d) { return Reports.summary(ctx, d); }],
  'admin.risk.list': ['admin', function (ctx, d) { return Admin.listRisks(ctx, d); }],
  'admin.risk.review': ['admin', function (ctx, d) { return Risk.review(ctx, d.id, d.status, d.note); }],
  'admin.settings.get': ['admin', function (ctx) { return Admin.getSettings(ctx); }],
  'admin.settings.update': ['admin', function (ctx, d) { return Admin.updateSettings(ctx, d.values); }],
  'admin.audit.list': ['admin', function (ctx, d) { return Admin.listAudit(ctx, d); }],
};

var AUTH_WHILE_MUST_CHANGE = ['auth.me', 'auth.changePassword', 'auth.logout'];

function handleGateway(g) {
  try {
    verifyGateway(g);
    var route = ROUTES[g.action];
    if (!route) throw AppError('Không có chức năng này.', 'NOT_FOUND', 404);
    var data = {};
    try { data = g.body ? JSON.parse(g.body) : {}; } catch (e) { throw AppError('Dữ liệu không hợp lệ.', 'BAD_JSON'); }
    var ctx = buildCtx({ ip_hash: g.ip_hash || '', ua_hash: g.ua_hash || '', click_id: g.click_id || '' });
    var need = route[0];
    if (need !== 'public' && need !== 'gateway' && ctx.dataMode() !== 'v2') throw AppError('Hệ thống Affiliate chưa được bật.', 'NOT_READY', 503);
    if (g.token) ctx.meta.user = Auth.resolve(ctx, g.token);
    if (need === 'session' || need === 'affiliate' || need === 'admin') {
      if (!ctx.meta.user) throw AppError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'UNAUTHORIZED', 401);
      if (ctx.meta.user.must_change_password && AUTH_WHILE_MUST_CHANGE.indexOf(g.action) < 0) throw AppError('Bạn cần đổi mật khẩu trước.', 'MUST_CHANGE_PASSWORD', 403);
      if (need === 'admin' && ctx.meta.user.role !== 'admin') throw AppError('Bạn không có quyền.', 'FORBIDDEN', 403);
      if (need === 'affiliate' && ctx.meta.user.role !== 'affiliate') throw AppError('Bạn không có quyền.', 'FORBIDDEN', 403);
    }
    return { ok: true, data: route[1](ctx, data || {}) };
  } catch (err) {
    if (!err.userMessage) console.error('[gw ' + g.action + '] ' + (err && err.stack || err));
    return { ok: false, error: err.userMessage || 'Hệ thống đang bận, vui lòng thử lại.', code: err.code || 'INTERNAL', status: err.status || 500 };
  }
}


// ===== 40_triggers.js =====
// ---------- Tác vụ định kỳ (trigger theo thời gian). Mỗi hàm ghi thời gian chạy vào nhật ký thực thi. ----------

function runJob_(name, fn) {
  var t0 = Date.now();
  var ctx = buildCtx({});
  if (!ctx.repos.orders.exists()) { console.log('[' + name + '] bỏ qua: chưa chạy setupSchema()'); return null; }
  try {
    var out = fn(ctx);
    console.log('[' + name + '] ' + JSON.stringify(out) + ' · ' + (Date.now() - t0) + 'ms');
    ctx.cache.put('job:' + name, JSON.stringify({ at: isoNow(), ms: Date.now() - t0, out: out }), 21600);
    return out;
  } catch (err) {
    console.error('[' + name + '] lỗi: ' + (err && err.stack || err));
    throw err;
  }
}

/** 15 phút: hỏi payOS các đơn pending, giao lại đơn đã trả mà chưa giao. */
function reconcilePendingOrders() { return runJob_('reconcilePendingOrders', function (ctx) { return Orders.reconcile(ctx); }); }
/** Hằng ngày: hoa hồng qua thời gian giữ → approved. */
function approveDueCommissions() { return runJob_('approveDueCommissions', function (ctx) { return Commissions.approveDue(ctx); }); }
/** Hằng ngày: đơn pending quá 24 giờ → expired. */
function expirePendingOrders() { return runJob_('expirePendingOrders', function (ctx) { return Orders.expirePending(ctx); }); }
/** Hằng ngày: quét lại cảnh báo IP. */
function riskScan() { return runJob_('riskScan', function (ctx) { return Risk.scan(ctx); }); }

/** Hằng ngày: thu hồi phiên đã hết hạn (đánh dấu revoked_at, không xoá dòng). */
function purgeSessions() {
  return runJob_('purgeSessions', function (ctx) {
    var now = ctx.now(), n = 0;
    ctx.withLock(function () {
      ctx.repos.sessions.all().forEach(function (s) {
        if (!s.revoked_at && msOf(s.expires_at) < now) { ctx.repos.sessions.update(s.id, { revoked_at: isoNow() }); n++; }
      });
    });
    return { revoked: n };
  });
}

/**
 * Hằng tháng: chuyển click quá 90 ngày sang spreadsheet lưu trữ (ARCHIVE_SPREADSHEET_ID).
 * Chép trước, kiểm tra số dòng đã chép khớp, rồi mới xoá ở bản chính. Không có ID lưu trữ thì không làm gì.
 */
function archiveClicks() {
  return runJob_('archiveClicks', function (ctx) {
    var archiveId = prop('ARCHIVE_SPREADSHEET_ID');
    if (!archiveId) return { skipped: 'Chưa đặt ARCHIVE_SPREADSHEET_ID' };
    var cutoff = ctx.now() - 90 * 86400000;
    return ctx.withLock(function () {
      var tb = ctx.repos.tables.affiliate_clicks;
      var sh = tb._require();
      var old = tb.all().filter(function (c) { return msOf(c.clicked_at) < cutoff; });
      if (!old.length) return { moved: 0 };
      var arch = SpreadsheetApp.openById(archiveId);
      var dst = arch.getSheetByName('affiliate_clicks') || arch.insertSheet('affiliate_clicks');
      if (dst.getLastRow() === 0) dst.appendRow(tb._header);
      var before = dst.getLastRow();
      var rows = old.map(function (c) { return tb._toRow(c); });
      dst.getRange(before + 1, 1, rows.length, rows[0].length).setValues(rows);
      if (dst.getLastRow() - before !== rows.length) throw new Error('Số dòng lưu trữ không khớp, dừng không xoá');
      old.map(function (c) { return c._row; }).sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
      tb._cache = null;
      return { moved: rows.length };
    }, 60000);
  });
}

/** Cài trigger (chạy tay 1 lần sau setupSchema). Xoá trigger cũ cùng tên trước khi tạo, không tạo trùng. */
function installTriggers() {
  var want = {
    reconcilePendingOrders: function (b) { return b.everyMinutes(15); },
    approveDueCommissions: function (b) { return b.everyDays(1).atHour(2); },
    expirePendingOrders: function (b) { return b.everyDays(1).atHour(3); },
    riskScan: function (b) { return b.everyDays(1).atHour(4); },
    purgeSessions: function (b) { return b.everyDays(1).atHour(5); },
    archiveClicks: function (b) { return b.onMonthDay(1).atHour(6); },
  };
  ScriptApp.getProjectTriggers().forEach(function (t) { if (want[t.getHandlerFunction()]) ScriptApp.deleteTrigger(t); });
  Object.keys(want).forEach(function (fn) { want[fn](ScriptApp.newTrigger(fn).timeBased()).create(); });
  return Object.keys(want);
}


// ===== 50_setup_menu.js =====
// ---------- Khởi tạo, chuyển dữ liệu, menu trong Google Sheet ----------
// Các hàm ở đây chủ shop chạy tay trong trình soạn thảo (hoặc qua menu "Ô Tính"). KHÔNG tự chạy khi deploy.

/** Tạo 16 tab (nếu chưa có) với tiêu đề, định dạng cột, cố định hàng 1, bảo vệ. Chạy lại an toàn. */
function setupSchema() {
  var ss = SpreadsheetApp.getActive();
  var created = [];
  Object.keys(SCHEMA).forEach(function (name) {
    var cols = SCHEMA[name].cols;
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      created.push(name);
    }
    if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c[0]; })]);
    else {
      var head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
      cols.forEach(function (c) { if (head.indexOf(c[0]) < 0) throw new Error('Tab ' + name + ' đã có nhưng thiếu cột ' + c[0] + '. Kiểm tra tay trước khi chạy tiếp.'); });
    }
    sh.setFrozenRows(1);
    cols.forEach(function (c, i) {
      var fmt = ['text', 'iso', 'json'].indexOf(c[1]) >= 0 ? '@' : c[1] === 'rate' ? '0.0000' : c[1] === 'bool' ? '' : '0';
      if (fmt) sh.getRange(2, i + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat(fmt);
    });
    protectSheet_(sh);
  });
  var settings = seedSettings_();
  return { created: created, settings_added: settings };
}

/** Bảo vệ tab: chỉ chủ sở hữu sửa (Apps Script chạy bằng tài khoản chủ shop nên vẫn ghi được). */
function protectSheet_(sh) {
  var p = sh.protect().setDescription('Ô Tính: chỉ sửa qua Dashboard');
  var me = Session.getEffectiveUser();
  p.addEditor(me);
  p.removeEditors(p.getEditors().filter(function (u) { return u.getEmail() !== me.getEmail(); }));
  if (p.canDomainEdit()) p.setDomainEdit(false);
}

function seedSettings_() {
  var ctx = buildCtx({});
  var added = [];
  ctx.withLock(function () {
    DEFAULT_SETTINGS.forEach(function (d) {
      if (!ctx.repos.settings.get(d[0])) {
        ctx.repos.settings.insert({ setting_key: d[0], setting_value: d[1], value_type: d[2], description: d[3] });
        added.push(d[0]);
      }
    });
    ctx.repos.clearSettings();
  });
  return added;
}

/**
 * Chuyển "Kho sản phẩm" → products / combos / combo_items. Giá và trạng thái lấy từ sheet cũ,
 * slug / giá gốc / thứ tự combo lấy từ CATALOG_META (sinh từ data/products.json). Lệch giá giữa 2 nguồn → dừng.
 * Chạy lại an toàn: mã đã có thì bỏ qua.
 */
function migrateCatalog() {
  var ctx = buildCtx({});
  var meta = {};
  CATALOG_META.products.concat(CATALOG_META.bundles).forEach(function (m) { meta[m.code] = m; });
  var legacy = {};
  var sh = SpreadsheetApp.getActive().getSheetByName(APP.LEGACY_STORE);
  if (!sh) throw new Error('Không có tab ' + APP.LEGACY_STORE);
  sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 7).getValues().forEach(function (r) {
    var code = String(r[0]).trim().toUpperCase();
    if (code) legacy[code] = { name: String(r[1]), price: Number(r[2]), status: String(r[3]).trim(), deliveryUrl: String(r[4] || '').trim(),
      items: String(r[6] || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean) };
  });
  var errors = [];
  Object.keys(meta).forEach(function (code) {
    var l = legacy[code], m = meta[code];
    if (!l) { errors.push(code + ': không có trong ' + APP.LEGACY_STORE); return; }
    if (l.price !== m.price) errors.push(code + ': giá lệch (sheet ' + l.price + ', website ' + m.price + ')');
    if (m.kind === 'single' && !l.deliveryUrl) errors.push(code + ': thiếu deliveryUrl');
    if (m.kind === 'combo' && l.items.join(',') !== m.items.join(',')) errors.push(code + ': thành phần combo lệch');
  });
  if (errors.length) throw new Error('Dừng chuyển danh mục:\n- ' + errors.join('\n- '));

  var out = { added: [], skipped: [] };
  ctx.withLock(function () {
    var R = ctx.repos;
    var mapStatus = function (s) { return ['selling', 'draft', 'hidden', 'coming_soon'].indexOf(s) >= 0 ? s : 'draft'; };
    CATALOG_META.products.forEach(function (m) {
      if (R.tables.products.findOne('product_code', m.code)) { out.skipped.push(m.code); return; }
      var l = legacy[m.code];
      R.insert('products', { product_code: m.code, slug: m.slug, name: l.name, product_type: 'single', price: l.price,
        original_price: m.original_price || '', status: mapStatus(l.status), delivery_url: l.deliveryUrl });
      out.added.push(m.code);
    });
    R.clearCatalog();
    CATALOG_META.bundles.forEach(function (m) {
      if (R.tables.combos.findOne('product_code', m.code)) { out.skipped.push(m.code); return; }
      var l = legacy[m.code];
      var combo = R.insert('combos', { product_code: m.code, slug: m.slug, name: l.name, product_type: 'combo', price: l.price,
        original_price: m.original_price || '', status: mapStatus(l.status) });
      R.clearCatalog();
      var rows = m.items.map(function (code, i) {
        return { combo_id: combo.id, product_id: R.tables.products.findOne('product_code', code).id, position: i + 1 };
      });
      R.comboItems.replace(combo.id, rows);
      out.added.push(m.code);
    });
    R.clearCatalog();
    ctx.audit('catalog.migrate', 'products', 'all', null, out);
  });
  return out;
}

/** Chép đơn ở tab "Đơn hàng" sang tab orders (source=legacy_sheet). markTest=true đánh dấu là đơn thử. Bỏ qua đơn đã chép. */
function migrateLegacyOrders(markTest) {
  var ctx = buildCtx({});
  var sh = legacyOrdersSheet();
  var last = sh.getLastRow();
  if (last < 2) return { copied: 0 };
  var rows = sh.getRange(2, 1, last - 1, 12).getValues();
  var out = { copied: 0, skipped: 0 };
  ctx.withLock(function () {
    rows.forEach(function (r) {
      var code = String(r[1]).trim();
      if (!code) return;
      if (ctx.repos.orders.byCode(code)) { out.skipped++; return; }
      var item = Catalog.byCode(ctx, r[2]);
      var st = String(r[8]);
      var paid = st === ST_PAID;
      var t = r[0] instanceof Date ? r[0].toISOString() : isoNow();
      var sent = r[9] instanceof Date ? r[9].toISOString() : '';
      ctx.repos.orders.insert({
        order_code: code, product_id: item ? item.id : '', product_code: String(r[2]), product_name: String(r[3]),
        product_type: item ? item.product_type : '', unit_price: Number(r[4]), subtotal: Number(r[4]), discount_amount: 0, total_amount: Number(r[4]),
        buyer_name: String(r[5]), buyer_email: normEmail(r[6]), buyer_phone: normPhone(r[7]), marketing_opt_in: String(r[11]) === 'Có',
        payment_status: paid ? STATUS.PAY.PAID : st === ST_ERROR ? STATUS.PAY.FAILED : STATUS.PAY.EXPIRED,
        order_status: paid && sent ? STATUS.ORDER.DELIVERED : paid ? STATUS.ORDER.DELIVERY_FAILED : STATUS.ORDER.CANCELLED,
        attribution_type: 'none', match_email: false, match_phone: false, is_test: !!markTest, source: 'legacy_sheet',
        paid_at: paid ? sent || t : '', delivered_at: sent, delivery_attempts: sent ? 1 : 0, last_error: String(r[10] || ''),
        created_at: t,
      });
      out.copied++;
    });
    ctx.audit('orders.migrate_legacy', 'orders', 'legacy', null, out);
  });
  return out;
}

function setupAdmin() { var r = Auth.setupAdmin(buildCtx({})); console.log('Đã tạo/đặt lại admin ' + r.email + '. Đăng nhập /admin/dang-nhap/ và đổi mật khẩu.'); return r; }

/** Đo tốc độ PBKDF2 trên Apps Script (tham khảo cho quyết định KDF; mật khẩu thật băm bằng scrypt ở Gateway). */
function benchmarkKdf() {
  var t0 = Date.now(), n = 0, key = 'pepper', v = 'password';
  while (Date.now() - t0 < 2000) { v = Crypto.hmacHex(v, key); n++; }
  var perSec = Math.round(n / ((Date.now() - t0) / 1000));
  console.log('HMAC-SHA256 trên Apps Script: ~' + perSec + ' lần/giây → PBKDF2 100.000 vòng mất ~' + Math.round(100000 / perSec) + ' giây');
  return perSec;
}

function checkConfig() {
  var keys = ['PAYOS_CLIENT_ID', 'PAYOS_API_KEY', 'PAYOS_CHECKSUM_KEY', 'SITE_URL', 'GATEWAY_SECRET', 'PASSWORD_PEPPER'];
  var missing = keys.filter(function (k) { return !prop(k); });
  var msg = (missing.length ? 'Thiếu Script Properties: ' + missing.join(', ') : 'Đủ cấu hình.') +
    '\nDATA_MODE=' + (prop('DATA_MODE') || 'legacy') + ' · MAIL_MODE=' + (prop('MAIL_MODE') || 'live') + ' · ENV_NAME=' + (prop('ENV_NAME') || 'production') +
    '\nHạn mức mail còn lại hôm nay: ' + MailApp.getRemainingDailyQuota() +
    (prop('ADMIN_INITIAL_PASSWORD') ? '\nCẢNH BÁO: còn ADMIN_INITIAL_PASSWORD, hãy xoá sau khi admin đổi mật khẩu.' : '');
  try { SpreadsheetApp.getUi().alert(msg); } catch (_) { console.log(msg); }
  return msg;
}

/** Kiểm tra giá trong sheet khớp website (CATALOG_META lúc build). */
function checkCatalog() {
  var ctx = buildCtx({});
  var site = { items: CATALOG_META.products.concat(CATALOG_META.bundles).map(function (m) { return { code: m.code, price: m.price }; }) };
  var diffs = Catalog.diffWithSite(ctx, site);
  var msg = diffs.length ? 'Lệch giá/danh mục:\n' + diffs.map(function (d) { return d.code + ' ' + d.field + ': sheet ' + d.sheet + ' · website ' + d.site; }).join('\n') : 'Giá khớp website.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (_) { console.log(msg); }
  return diffs;
}

/**
 * Cài Staging trong MỘT lần chạy (chỉ khi ENV_NAME khác production):
 * tự sinh GATEWAY_SECRET / PASSWORD_PEPPER nếu chưa có (không in ra log), đặt DATA_MODE=v2 và MAIL_MODE=log nếu trống,
 * tạo 16 tab, chép danh mục, tạo admin (khi có ADMIN_EMAIL + ADMIN_INITIAL_PASSWORD), cài job định kỳ.
 * Không triển khai Web App, không đăng ký webhook payOS.
 */
function setupStaging() {
  var say = function (m) { SpreadsheetApp.flush(); try { SpreadsheetApp.getUi().alert(m); } catch (_) { console.log(m); } };
  var env = prop('ENV_NAME');
  if (!env || env === 'production') {
    say('Dừng: hãy đặt Script Property ENV_NAME=staging trước. Hàm này không chạy trên Production.');
    return { ok: false, reason: 'not_staging' };
  }
  var sp = PropertiesService.getScriptProperties();
  var generated = [];
  ['GATEWAY_SECRET', 'PASSWORD_PEPPER'].forEach(function (k) {
    if (!prop(k)) { sp.setProperty(k, Crypto.token()); generated.push(k); }
  });
  if (!prop('DATA_MODE')) sp.setProperty('DATA_MODE', 'v2');
  if (!prop('MAIL_MODE')) sp.setProperty('MAIL_MODE', 'log');
  setupSchema();
  var cat = migrateCatalog();
  var admin = prop('ADMIN_EMAIL') && prop('ADMIN_INITIAL_PASSWORD') ? setupAdmin() : null;
  var triggers = installTriggers();
  var missing = ['PAYOS_CLIENT_ID', 'PAYOS_API_KEY', 'PAYOS_CHECKSUM_KEY', 'SITE_URL'].filter(function (k) { return !prop(k); });
  var NL = '\n';
  say('Staging đã cài (' + env + ').' + NL +
    (generated.length ? '• Đã tự sinh: ' + generated.join(', ') + ' (xem trong Cài đặt dự án → Thuộc tính tập lệnh).' + NL : '') +
    '• DATA_MODE=' + prop('DATA_MODE') + ', MAIL_MODE=' + prop('MAIL_MODE') + NL +
    '• Admin: ' + (admin ? 'đã tạo, đăng nhập rồi đổi mật khẩu' : 'CHƯA tạo (thiếu ADMIN_EMAIL / ADMIN_INITIAL_PASSWORD)') + NL +
    '• Job định kỳ: ' + triggers.length + NL +
    (missing.length ? '• CÒN THIẾU: ' + missing.join(', ') + NL : '') +
    'Bước tiếp: Triển khai → Triển khai mới → Ứng dụng web; chép GATEWAY_SECRET sang Vercel (Preview) bằng tay. KHÔNG bấm "Đăng ký webhook".');
  return { ok: true, generated: generated, admin: !!admin, triggers: triggers.length, missing: missing, catalog: cat };
}

// ----- menu -----
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Ô Tính')
    .addItem('Gửi lại email cho dòng đang chọn', 'resendSelected')
    .addItem('Kiểm tra cấu hình', 'checkConfig')
    .addItem('Kiểm tra giá khớp website', 'checkCatalog')
    .addSeparator()
    .addItem('Đối soát đơn chờ thanh toán ngay', 'menuReconcileNow')
    .addItem('Duyệt hoa hồng đến hạn ngay', 'menuApproveDueNow')
    .addSeparator()
    .addItem('Đăng ký webhook với payOS', 'registerWebhook')
    .addSeparator()
    .addItem('Cài Staging (chỉ dùng trên bản sao)', 'setupStaging')
    .addToUi();
}

/** Chạy ngay các job định kỳ (cùng logic với trình kích hoạt, chỉ sớm hơn lịch). */
function menuRunJob_(label, fn) {
  var out = fn();
  SpreadsheetApp.flush(); // lưu xong rồi mới hiện thông báo (hộp thoại chặn execution tới khi bấm OK)
  var msg = out === null ? label + ': bỏ qua (chưa có 16 tab, chạy setupSchema trước).' : label + ': ' + JSON.stringify(out);
  try { SpreadsheetApp.getUi().alert(msg); } catch (_) { console.log(msg); }
  return out;
}
function menuReconcileNow() { return menuRunJob_('Đối soát đơn chờ', reconcilePendingOrders); }
function menuApproveDueNow() { return menuRunJob_('Duyệt hoa hồng đến hạn', approveDueCommissions); }

/** Gửi lại email: hỗ trợ cả tab "Đơn hàng" cũ và tab orders mới. */
function resendSelected() {
  var ui = SpreadsheetApp.getUi();
  var sheet = SpreadsheetApp.getActiveSheet();
  var row = sheet.getActiveCell().getRow();
  if (row < 2) { ui.alert('Hãy chọn một dòng đơn hàng.'); return; }
  if (sheet.getName() === APP.LEGACY_ORDERS) return legacyResendRow(sheet, row);
  if (sheet.getName() !== 'orders') { ui.alert('Hãy chọn một ô trong tab "' + APP.LEGACY_ORDERS + '" hoặc "orders".'); return; }
  var ctx = buildCtx({});
  var id = sheet.getRange(row, 1).getValue();
  var o = ctx.repos.orders.get(id);
  if (!o || o.payment_status !== STATUS.PAY.PAID) { ui.alert('Đơn này chưa thanh toán, không gửi file.'); return; }
  if (ui.alert('Gửi lại file cho ' + o.buyer_email + '?', 'Đơn #' + o.order_code + ' · ' + o.product_name, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  var r = Orders.deliver(ctx, o.id, true);
  ui.alert(r.ok ? 'Đã gửi.' : 'Lỗi: ' + (r.error || 'đơn đang được gửi, thử lại sau 2 phút'));
}

/** Đăng ký webhook (chủ shop chủ động chạy). URL lấy từ bản triển khai hiện tại. */
function registerWebhook() {
  var envName = prop('ENV_NAME');
  if (envName && envName !== 'production') {
    // Mỗi kênh payOS chỉ có MỘT URL webhook: đăng ký từ Staging sẽ cướp webhook của Production.
    var w = 'Đang ở môi trường "' + envName + '". Không đăng ký webhook từ đây (sẽ thay webhook Production). Staging dùng job đối soát 15 phút.';
    try { SpreadsheetApp.getUi().alert(w); } catch (_) { console.log(w); }
    return { ok: false, reason: 'not_production' };
  }
  var url = ScriptApp.getService().getUrl();
  if (!url || !/\/exec$/.test(url)) {
    var m = 'Không lấy được URL /exec của bản triển khai (nhận: ' + url + '). Không đăng ký.';
    try { SpreadsheetApp.getUi().alert(m); } catch (_) { console.log(m); }
    return;
  }
  var r = payosConfirmWebhook(url);
  var msg = 'payOS trả lời (' + r.status + '): ' + JSON.stringify(r.json).slice(0, 400) + '\nWebhook URL: ' + url;
  try { SpreadsheetApp.getUi().alert(msg); } catch (_) { console.log(msg); }
}

// Tên cũ của phiên bản 5, giữ để chủ shop quen tay
function registerWebhookNow() { return registerWebhook(); }

/** Thử tạo đơn ngay trong trình soạn thảo (tạo 1 đơn chờ thanh toán + 1 link payOS thật, vô hại). */
function testCreateOrder() {
  try {
    var out = handleLegacyOrder({ code: 'OT01', name: 'Khách test', email: 'test@example.com', phone: '' });
    console.log('OK: ' + JSON.stringify(out));
  } catch (err) {
    console.log('LỖI: ' + err.message + '\n' + (err.stack || ''));
  }
}


// ===== 60_legacy.js =====
// ---------- Luồng cũ (phiên bản 5 "Payment Template"), giữ nguyên hành vi ----------
// Dùng khi DATA_MODE=legacy (mặc định) và để xử lý webhook của đơn nằm ở tab "Đơn hàng".
// Chỉ đổi tên hàm (thêm tiền tố legacy) và dùng chung buildDeliveryEmail(); nội dung email giữ nguyên.

var LEGACY_COL = { TIME: 1, CODE: 2, SKU: 3, NAME: 4, AMOUNT: 5, CUSTOMER: 6, EMAIL: 7, PHONE: 8, STATUS: 9, SENT: 10, NOTE: 11, PROMO: 12 };
var LEGACY_ORDER_COLS = 11;
var ST_PENDING = 'Chờ thanh toán';
var ST_PAID = 'Đã thanh toán';
var ST_ERROR = 'Lỗi tạo link';

function legacyHmac(text) { return Crypto.hmacHex(text, need('PAYOS_CHECKSUM_KEY')); }

// Ký dữ liệu webhook: sắp xếp khóa theo A–Z, ghép key=value bằng &, null → rỗng
function legacyVerifySignature(data, signature) {
  var text = Object.keys(data).sort().map(function (k) {
    var v = data[k];
    if (v === null || v === undefined || v === 'null' || v === 'undefined') v = '';
    else if (typeof v === 'object') v = JSON.stringify(v);
    return k + '=' + v;
  }).join('&');
  return Crypto.safeEqual(legacyHmac(text), String(signature).toLowerCase());
}

function legacyOrdersSheet() {
  var s = SpreadsheetApp.getActive().getSheetByName(APP.LEGACY_ORDERS);
  if (!s) throw new Error('Thiếu tab ' + APP.LEGACY_ORDERS);
  return s;
}

function legacyGetProduct(sku) {
  var s = SpreadsheetApp.getActive().getSheetByName(APP.LEGACY_STORE);
  if (!s || s.getLastRow() < 2) return null;
  var rows = s.getRange(2, 1, s.getLastRow() - 1, 7).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === sku) {
      var r = rows[i];
      var items = String(r[6] || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
      return {
        sku: sku, name: String(r[1]), price: Number(r[2]), status: String(r[3]).trim(),
        deliveryUrl: String(r[4] || '').trim(), items: items.length ? items : [sku],
      };
    }
  }
  return null;
}

function legacyFindOrderRow(sheet, orderCode) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var vals = sheet.getRange(2, LEGACY_COL.CODE, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) if (Number(vals[i][0]) === Number(orderCode)) return i + 2;
  return 0;
}

function legacyRowToOrder(r) {
  return {
    orderCode: r[LEGACY_COL.CODE - 1], sku: String(r[LEGACY_COL.SKU - 1]), name: String(r[LEGACY_COL.NAME - 1]),
    amount: Number(r[LEGACY_COL.AMOUNT - 1]), customer: String(r[LEGACY_COL.CUSTOMER - 1]), email: String(r[LEGACY_COL.EMAIL - 1]),
  };
}

// ---------- tạo đơn (phiên bản 5) ----------
function legacyCreateOrder(b) {
  var sku = String(b.code || '').trim().toUpperCase();
  var name = String(b.name || '').trim().slice(0, 100);
  var email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  var phone = String(b.phone || '').trim().slice(0, 20);
  var promo = b.promo ? 'Có' : 'Không';

  if (!name) throw userError('Vui lòng nhập họ tên.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw userError('Email chưa đúng, bạn kiểm tra lại nhé.');

  var product = legacyGetProduct(sku);
  if (!product || product.status !== 'selling') throw userError('Sản phẩm không tồn tại hoặc chưa mở bán.');
  var amount = product.price;
  var siteUrl = need('SITE_URL').replace(/\/$/, '');
  need('PAYOS_CLIENT_ID'); need('PAYOS_API_KEY'); need('PAYOS_CHECKSUM_KEY');

  var orderCode = Number(String(Date.now()) + Math.floor(Math.random() * 10));
  var sheet = legacyOrdersSheet();
  var row;
  withLock(function () {
    sheet.appendRow([new Date(), orderCode, sku, product.name, amount, '', '', '', ST_PENDING, '', '', promo]);
    row = sheet.getLastRow();
    sheet.getRange(row, LEGACY_COL.CUSTOMER, 1, 3).setNumberFormat('@').setValues([[name, email, phone]]);
  });

  var out = payosCreateLink({
    orderCode: orderCode, amount: amount, description: (sku + ' ' + orderCode).slice(0, 25),
    buyerName: name, buyerEmail: email, buyerPhone: phone || undefined,
    items: [{ name: product.name, quantity: 1, price: amount }],
    cancelUrl: siteUrl + '/thanh-toan-huy/', returnUrl: siteUrl + '/cam-on/',
  });
  if (!out.ok) {
    sheet.getRange(row, LEGACY_COL.STATUS).setValue(ST_ERROR);
    sheet.getRange(row, LEGACY_COL.NOTE).setValue('payOS: ' + (out.code || out.status) + ' ' + (out.desc || ''));
    throw userError('Không tạo được link thanh toán. Vui lòng thử lại sau ít phút.');
  }
  return { checkoutUrl: out.data.checkoutUrl };
}

// ---------- webhook cho đơn ở tab "Đơn hàng" (phiên bản 5) ----------
function legacyHandleWebhookVerified(b) {
  var d = b.data;
  return withLock(function () {
    var sheet = legacyOrdersSheet();
    var row = legacyFindOrderRow(sheet, d.orderCode);
    if (!row) return { success: true, legacyFound: false };
    var r = sheet.getRange(row, 1, 1, LEGACY_ORDER_COLS).getValues()[0];
    if (r[LEGACY_COL.SENT - 1]) return { success: true, legacyFound: true };
    if (Number(r[LEGACY_COL.AMOUNT - 1]) !== Number(d.amount)) {
      sheet.getRange(row, LEGACY_COL.NOTE).setValue('Số tiền không khớp: nhận ' + d.amount + ', cần ' + r[LEGACY_COL.AMOUNT - 1]);
      return { success: true, legacyFound: true };
    }
    sheet.getRange(row, LEGACY_COL.STATUS).setValue(ST_PAID);
    try {
      legacySendDelivery(legacyRowToOrder(r));
      sheet.getRange(row, LEGACY_COL.SENT).setValue(new Date());
      sheet.getRange(row, LEGACY_COL.NOTE).setValue('');
    } catch (err) {
      sheet.getRange(row, LEGACY_COL.NOTE).setValue('Lỗi gửi mail: ' + err.message + ' — dùng menu Ô Tính → Gửi lại email');
    }
    return { success: true, legacyFound: true };
  }, 30000);
}

function legacySendDelivery(o) {
  var product = legacyGetProduct(o.sku);
  if (!product) throw new Error('Không tìm thấy sản phẩm ' + o.sku);
  var links = product.items.map(function (id) {
    var p = legacyGetProduct(id);
    if (!p || !p.deliveryUrl) throw new Error('Thiếu deliveryUrl cho ' + id);
    return { name: p.name, url: toCopyUrl(p.deliveryUrl) };
  });
  var mail = buildDeliveryEmail({ customer: o.customer, name: o.name, orderCode: o.orderCode, amount: o.amount }, links);
  Mailer.send({ to: o.email, subject: mail.subject, text: mail.text, html: mail.html });
}

// ---------- gửi mail hộ backend khác (giữ nguyên) ----------
// Chỉ gửi khi gói tin được ký đúng bằng MAIL_SHARED_SECRET và không quá 5 phút tuổi.
// Gói tin đã gửi được nhớ 10 phút: nhận lại thì trả ok mà không gửi lần hai.
function handleSendMail(b) {
  var secret = prop('MAIL_SHARED_SECRET');
  if (!secret) return { ok: false, error: 'Chưa bật gửi mail' };
  var sig = Crypto.hmacHex(String(b.payload), secret);
  if (sig !== String(b.sig)) return { ok: false, error: 'Sai chữ ký' };
  var p = JSON.parse(b.payload);
  if (p.action !== 'sendMail' || !(Math.abs(Date.now() - Number(p.ts)) <= 5 * 60 * 1000)) return { ok: false, error: 'Gói tin hết hạn' };
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(p.to)) || !p.subject || !p.text) return { ok: false, error: 'Thiếu nội dung' };
  return withLock(function () {
    var cache = CacheService.getScriptCache();
    if (cache.get(sig)) return { ok: true, id: String(p.orderCode), duplicate: true };
    MailApp.sendEmail({ to: p.to, subject: p.subject, body: p.text, htmlBody: p.html, name: 'Ô Tính' });
    cache.put(sig, '1', 600);
    return { ok: true, id: String(p.orderCode) };
  });
}

// ---------- email giao file (dùng chung cho luồng cũ và mới) ----------
// o: { customer, name (tên sản phẩm), orderCode, amount } · links: [{ name, url }]
function buildDeliveryEmail(o, links) {
  var siteUrl = (prop('SITE_URL') || '').replace(/\/$/, '');
  var zalo = prop('SUPPORT_ZALO');
  var refundUrl = siteUrl ? siteUrl + '/chinh-sach-hoan-tien/' : '';
  var supportText = zalo ? 'Trả lời email này hoặc nhắn Zalo ' + zalo : 'Trả lời email này';
  var isCombo = links.length > 1;

  var linkText = links.map(function (l) { return (isCombo ? l.name + ':\n' : '') + l.url; }).join('\n\n');
  var text =
    'Chào ' + o.customer + ',\n\n' +
    'Cảm ơn bạn đã chọn Ô Tính. Đơn hàng của bạn đã được xác nhận.\n\n' +
    '  Sản phẩm: ' + o.name + '\n' +
    '  Mã đơn:   #' + o.orderCode + '\n' +
    '  Số tiền:  ' + money(o.amount) + '\n\n' +
    'Bắt đầu trong 2 bước:\n' +
    '1. Bấm link bên dưới, chọn "Tạo bản sao". File sẽ nằm trong Google Drive của bạn.\n' +
    '2. Mở tab "Bắt đầu" trong file và làm theo hướng dẫn 3–4 bước.\n\n' +
    linkText + '\n\n' +
    'Lưu ý:\n' +
    '- Bạn dùng được mãi, không phí tháng. Hãy lưu email này để tạo lại bản sao khi cần.\n' +
    '- Link dành riêng cho bạn, vui lòng không chia sẻ công khai.\n\n' +
    'Cần hỗ trợ? ' + supportText + '. Ô Tính phản hồi trong vòng 24 giờ.\n' +
    (refundUrl ? 'Chính sách hoàn tiền: ' + refundUrl + '\n' : '') +
    '\nÔ Tính · Mẫu Google Sheets làm sẵn, mở ra là dùng' + (siteUrl ? '\n' + siteUrl : '');

  var INK = '#2B2D42', CREAM = '#FFFBF5', YELLOW = '#FFD66B';
  var buttons = links.map(function (l) {
    return '<tr><td style="padding:6px 0">' +
      '<a href="' + l.url + '" style="display:inline-block;background:' + YELLOW + ';color:' + INK + ';font-weight:bold;font-size:16px;' +
      'text-decoration:none;padding:14px 28px;border-radius:12px;border:2px solid ' + INK + '">' +
      (isCombo ? 'Tạo bản sao: ' + esc(l.name) : 'Tạo bản sao của tôi') + '</a></td></tr>';
  }).join('');

  var html =
    '<div style="background:' + CREAM + ';padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:' + INK + '">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:2px solid ' + INK + ';border-radius:16px">' +
    '<tr><td style="padding:24px 28px 8px;font-size:22px;font-weight:bold">Ô Tính</td></tr>' +
    '<tr><td style="padding:0 28px 16px;font-size:15px;line-height:1.6">' +
      'Chào ' + esc(o.customer) + ',<br>Cảm ơn bạn đã chọn Ô Tính. Đơn hàng của bạn đã được xác nhận.</td></tr>' +
    '<tr><td style="padding:0 28px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F1EA;border-radius:10px;font-size:14px">' +
      '<tr><td style="padding:12px 16px;color:#6b6d7c">Sản phẩm</td><td style="padding:12px 16px;text-align:right;font-weight:bold">' + esc(o.name) + '</td></tr>' +
      '<tr><td style="padding:0 16px 12px;color:#6b6d7c">Mã đơn</td><td style="padding:0 16px 12px;text-align:right">#' + esc(o.orderCode) + '</td></tr>' +
      '<tr><td style="padding:0 16px 12px;color:#6b6d7c">Số tiền</td><td style="padding:0 16px 12px;text-align:right">' + money(o.amount) + '</td></tr>' +
    '</table></td></tr>' +
    '<tr><td style="padding:0 28px 8px;font-size:15px;font-weight:bold">Bắt đầu trong 2 bước</td></tr>' +
    '<tr><td style="padding:0 28px 12px;font-size:14px;line-height:1.7">' +
      '1. Bấm nút bên dưới, chọn <b>Tạo bản sao</b>. File sẽ nằm trong Google Drive của bạn.<br>' +
      '2. Mở tab <b>Bắt đầu</b> trong file và làm theo hướng dẫn 3–4 bước.</td></tr>' +
    '<tr><td style="padding:4px 28px 20px"><table role="presentation" cellpadding="0" cellspacing="0">' + buttons + '</table></td></tr>' +
    '<tr><td style="padding:0 28px 16px;font-size:13px;line-height:1.7;color:#4a4c5e">' +
      '• Bạn dùng được mãi, không phí tháng. Hãy lưu email này để tạo lại bản sao khi cần.<br>' +
      '• Link dành riêng cho bạn, vui lòng không chia sẻ công khai.</td></tr>' +
    '<tr><td style="padding:16px 28px 24px;border-top:1px solid #E6E2D8;font-size:13px;line-height:1.7;color:#4a4c5e">' +
      'Cần hỗ trợ? ' + esc(supportText) + '. Ô Tính phản hồi trong vòng 24 giờ.<br>' +
      (refundUrl ? '<a href="' + refundUrl + '" style="color:' + INK + '">Chính sách hoàn tiền</a><br>' : '') +
      '<span style="color:#8a8c99">Ô Tính · Mẫu Google Sheets làm sẵn, mở ra là dùng' +
      (siteUrl ? ' · <a href="' + siteUrl + '" style="color:#8a8c99">' + siteUrl.replace(/^https?:\/\//, '') + '</a>' : '') + '</span></td></tr>' +
    '</table></div>';

  return { subject: 'Mẫu "' + o.name + '" của bạn đã sẵn sàng · Đơn #' + o.orderCode, text: text, html: html };
}

/** Gửi lại email cho dòng đang chọn ở tab "Đơn hàng" (menu cũ). */
function legacyResendRow(sheet, row) {
  var ui = SpreadsheetApp.getUi();
  var r = sheet.getRange(row, 1, 1, LEGACY_ORDER_COLS).getValues()[0];
  if (r[LEGACY_COL.STATUS - 1] !== ST_PAID) {
    ui.alert('Đơn này chưa ở trạng thái "' + ST_PAID + '", không gửi file.');
    return;
  }
  var o = legacyRowToOrder(r);
  if (ui.alert('Gửi lại file cho ' + o.email + '?', 'Đơn #' + o.orderCode + ' · ' + o.name, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  try {
    legacySendDelivery(o);
    sheet.getRange(row, LEGACY_COL.SENT).setValue(new Date());
    sheet.getRange(row, LEGACY_COL.NOTE).setValue('Đã gửi lại bằng tay');
    ui.alert('Đã gửi.');
  } catch (err) {
    ui.alert('Lỗi: ' + err.message);
  }
}
