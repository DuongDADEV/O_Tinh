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
