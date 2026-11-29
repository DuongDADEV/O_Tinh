// ---------- Đơn hàng v2: tạo đơn, ghi nhận thanh toán, giao file, đối soát ----------
// Nguyên tắc: giá từ catalog phía server · ghi trong lock ngắn · gọi payOS/gửi mail NGOÀI lock · mọi bước chạy lại an toàn.

var Orders = {
  create: function (ctx, input) {
    var name = str(input.name, 100);
    var email = normEmail(input.email);
    var phone = normPhone(input.phone);
    var promo = !!input.promo && input.promo !== 'false';
    if (!name) throw userError('Vui lòng nhập họ tên.');
    if (!isEmail(email)) throw userError('Email chưa đúng, bạn kiểm tra lại nhé.');

    var product = Catalog.byCode(ctx, input.code);
    if (!product || product.status !== 'selling') throw userError('Sản phẩm không tồn tại hoặc chưa mở bán.');
    // Kiểm tra cấu hình TRƯỚC khi ghi đơn
    var siteUrl = need('SITE_URL').replace(/\/$/, '');
    need('PAYOS_CLIENT_ID'); need('PAYOS_API_KEY'); need('PAYOS_CHECKSUM_KEY');

    var attr = Affiliate.resolveForOrder(ctx, { email: email, phone: phone, product: product });
    var amount = Number(product.price);
    var order = ctx.withLock(function () {
      var code;
      do { code = String(Clock.now()) + String(Math.floor(Math.random() * 10)); } while (ctx.repos.orders.byCode(code));
      return ctx.repos.orders.insert({
        order_code: code, product_id: product.id, product_code: product.product_code, product_name: product.name,
        product_type: product.product_type, unit_price: amount, subtotal: amount, discount_amount: 0, total_amount: amount,
        buyer_name: name, buyer_email: email, buyer_phone: phone, marketing_opt_in: promo,
        payment_status: STATUS.PAY.PENDING, order_status: STATUS.ORDER.NEW,
        affiliate_id: attr.affiliate_id, affiliate_click_id: attr.click_row_id, attribution_type: attr.attribution_type,
        match_email: attr.match_email, match_phone: attr.match_phone, commission_rate_snapshot: attr.rate,
        ip_hash: ctx.meta.ip_hash || null, is_test: false, source: 'web', delivery_attempts: 0,
      });
    });

    var res = payosCreateLink({
      orderCode: Number(order.order_code), amount: amount,
      description: (product.product_code + ' ' + order.order_code).slice(0, 25),
      buyerName: name, buyerEmail: email, buyerPhone: phone || undefined,
      items: [{ name: product.name, quantity: 1, price: amount }],
      cancelUrl: siteUrl + '/thanh-toan-huy/', returnUrl: siteUrl + '/cam-on/',
    });
    if (!res.ok) {
      ctx.withLock(function () {
        ctx.repos.orders.update(order.id, {
          payment_status: STATUS.PAY.FAILED, order_status: STATUS.ORDER.CANCELLED,
          last_error: ('payOS: ' + (res.code || res.status) + ' ' + (res.desc || '')).slice(0, 500),
        });
      });
      throw userError('Không tạo được link thanh toán. Vui lòng thử lại sau ít phút.');
    }
    ctx.withLock(function () {
      ctx.repos.orders.update(order.id, { payment_link_id: res.data.paymentLinkId ? String(res.data.paymentLinkId) : '' });
    });
    return { checkoutUrl: res.data.checkoutUrl, orderCode: order.order_code };
  },

  /**
   * Ghi nhận thanh toán từ dữ liệu đã xác thực (webhook có chữ ký đúng, hoặc payOS GET khi đối soát).
   * d: { orderCode, amount, reference, paymentLinkId, counterAccountNumber, code }
   * Trả { result, orderId, deliver }. result 'not_found' → đơn không ở tab orders (có thể ở tab cũ).
   */
  processPaid: function (ctx, d, origin) {
    var code = String(d.orderCode || '');
    var eventKey = ctx.crypto.sha256Hex(['v', d.paymentLinkId || '', d.reference || '', d.code || '00', code, d.amount].join('|'));
    return ctx.withLock(function () {
      var R = ctx.repos;
      if (R.events.byKey(eventKey)) {
        var o0 = R.orders.byCode(code);
        return { result: 'duplicate', orderId: o0 ? o0.id : null, deliver: !!(o0 && o0.payment_status === STATUS.PAY.PAID && !o0.delivered_at) };
      }
      var ev = R.events.insert({
        event_key: eventKey, order_code: code, signature_valid: true, payload: { origin: origin || 'webhook', data: d },
        result: 'processing', received_at: isoNow(),
      });
      var done = function (result, orderId, deliver) {
        R.events.update(ev.id, { result: result, processed_at: isoNow() });
        return { result: result, orderId: orderId || null, deliver: !!deliver };
      };
      var order = R.orders.byCode(code);
      if (!order) return done('not_found');
      if (order.payment_status === STATUS.PAY.PAID) return done('already_paid', order.id, !order.delivered_at);
      if (Number(order.total_amount) !== Number(d.amount)) {
        R.orders.update(order.id, { last_error: ('Số tiền không khớp: nhận ' + d.amount + ', cần ' + order.total_amount).slice(0, 500) });
        return done('amount_mismatch', order.id);
      }
      var paid = R.orders.update(order.id, {
        payment_status: STATUS.PAY.PAID, paid_at: isoNow(),
        transaction_reference: d.reference ? String(d.reference).slice(0, 100) : '',
        payment_link_id: d.paymentLinkId ? String(d.paymentLinkId) : order.payment_link_id,
        counter_account_masked: maskAccount(d.counterAccountNumber), last_error: '',
      });
      Commissions.createForOrder(ctx, paid);
      Risk.checkOrder(ctx, paid);
      return done('paid', order.id, true);
    }, 30000);
  },

  /** Giao file. Chỉ một tiến trình được gửi cho một đơn (khoá giao 2 phút). force = admin gửi lại. */
  deliver: function (ctx, orderId, force) {
    var R = ctx.repos;
    var claimed = ctx.withLock(function () {
      var o = R.orders.get(orderId);
      if (!o || o.payment_status !== STATUS.PAY.PAID) return null;
      if (o.delivered_at && !force) return null;
      if (o.delivery_locked_at && ctx.now() - msOf(o.delivery_locked_at) < 120000) return null;
      return R.orders.update(o.id, { delivery_locked_at: isoNow(), delivery_attempts: (o.delivery_attempts || 0) + 1 });
    });
    if (!claimed) return { ok: false, skipped: true };
    try {
      var item = Catalog.byId(ctx, claimed.product_id) || Catalog.byCode(ctx, claimed.product_code);
      if (!item) throw new Error('Không tìm thấy sản phẩm ' + claimed.product_code);
      var links = Catalog.deliveryLinks(ctx, item);
      var mail = buildDeliveryEmail({ customer: claimed.buyer_name, name: claimed.product_name, orderCode: claimed.order_code, amount: claimed.total_amount }, links);
      ctx.mail.send({ to: claimed.buyer_email, subject: mail.subject, text: mail.text, html: mail.html });
      ctx.withLock(function () {
        R.orders.update(claimed.id, { order_status: STATUS.ORDER.DELIVERED, delivered_at: isoNow(), delivery_locked_at: '', last_error: force ? 'Đã gửi lại bằng tay' : '' });
      });
      return { ok: true, links: links.length };
    } catch (err) {
      ctx.withLock(function () {
        R.orders.update(claimed.id, {
          order_status: claimed.delivered_at ? STATUS.ORDER.DELIVERED : STATUS.ORDER.DELIVERY_FAILED,
          delivery_locked_at: '', last_error: ('Lỗi gửi mail: ' + err.message).slice(0, 500),
        });
      });
      return { ok: false, error: err.message };
    }
  },

  /** Đối soát với payOS: đơn pending trong 24 giờ, và đơn đã trả mà chưa giao. Bù cho việc Apps Script luôn trả 200. */
  reconcile: function (ctx) {
    var now = ctx.now();
    var out = { checked: 0, paid: 0, cancelled: 0, delivered: 0, errors: 0 };
    ctx.repos.orders.all().forEach(function (o) {
      var age = now - msOf(o.created_at);
      try {
        if (o.payment_status === STATUS.PAY.PENDING && o.source === 'web' && age > 2 * 60000 && age < 24 * 3600000) {
          out.checked++;
          var info = payosGetInfo(o.order_code);
          if (!info) return;
          if (info.status === 'PAID') {
            var tx = (info.transactions || [])[0] || {};
            var r = Orders.processPaid(ctx, {
              orderCode: o.order_code, amount: info.amountPaid, reference: tx.reference || '',
              paymentLinkId: info.id || '', counterAccountNumber: tx.counterAccountNumber || '', code: '00',
            }, 'reconcile');
            if (r.result === 'paid') out.paid++;
            if (r.deliver && Orders.deliver(ctx, r.orderId).ok) out.delivered++;
          } else if (info.status === 'CANCELLED' || info.status === 'EXPIRED') {
            ctx.withLock(function () {
              ctx.repos.orders.update(o.id, {
                payment_status: info.status === 'CANCELLED' ? STATUS.PAY.CANCELLED : STATUS.PAY.EXPIRED, order_status: STATUS.ORDER.CANCELLED,
              });
            });
            out.cancelled++;
          }
        } else if (o.payment_status === STATUS.PAY.PAID && !o.delivered_at && (o.delivery_attempts || 0) < 5 && age < 7 * 86400000) {
          if (Orders.deliver(ctx, o.id).ok) out.delivered++;
        }
      } catch (err) {
        out.errors++;
        console.error('[reconcile] ' + o.order_code + ': ' + err.message);
      }
    });
    return out;
  },

  /** Đơn pending quá 24 giờ → expired (không có tiền vào). */
  expirePending: function (ctx) {
    var now = ctx.now(), n = 0;
    ctx.withLock(function () {
      ctx.repos.orders.all().forEach(function (o) {
        if (o.payment_status === STATUS.PAY.PENDING && now - msOf(o.created_at) > 24 * 3600000) {
          ctx.repos.orders.update(o.id, { payment_status: STATUS.PAY.EXPIRED, order_status: STATUS.ORDER.CANCELLED });
          n++;
        }
      });
    });
    return { expired: n };
  },
};
