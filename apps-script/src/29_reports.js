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
