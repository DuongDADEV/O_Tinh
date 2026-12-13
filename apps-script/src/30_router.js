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
