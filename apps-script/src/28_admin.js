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
