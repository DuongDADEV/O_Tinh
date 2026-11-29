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
