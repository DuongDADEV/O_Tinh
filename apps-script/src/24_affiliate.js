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
