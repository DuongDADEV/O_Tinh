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
