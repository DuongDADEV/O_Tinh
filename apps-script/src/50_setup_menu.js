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
