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
