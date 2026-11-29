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
