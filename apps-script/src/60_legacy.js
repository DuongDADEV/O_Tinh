// ---------- Luồng cũ (phiên bản 5 "Payment Template"), giữ nguyên hành vi ----------
// Dùng khi DATA_MODE=legacy (mặc định) và để xử lý webhook của đơn nằm ở tab "Đơn hàng".
// Chỉ đổi tên hàm (thêm tiền tố legacy) và dùng chung buildDeliveryEmail(); nội dung email giữ nguyên.

var LEGACY_COL = { TIME: 1, CODE: 2, SKU: 3, NAME: 4, AMOUNT: 5, CUSTOMER: 6, EMAIL: 7, PHONE: 8, STATUS: 9, SENT: 10, NOTE: 11, PROMO: 12 };
var LEGACY_ORDER_COLS = 11;
var ST_PENDING = 'Chờ thanh toán';
var ST_PAID = 'Đã thanh toán';
var ST_ERROR = 'Lỗi tạo link';

function legacyHmac(text) { return Crypto.hmacHex(text, need('PAYOS_CHECKSUM_KEY')); }

// Ký dữ liệu webhook: sắp xếp khóa theo A–Z, ghép key=value bằng &, null → rỗng
function legacyVerifySignature(data, signature) {
  var text = Object.keys(data).sort().map(function (k) {
    var v = data[k];
    if (v === null || v === undefined || v === 'null' || v === 'undefined') v = '';
    else if (typeof v === 'object') v = JSON.stringify(v);
    return k + '=' + v;
  }).join('&');
  return Crypto.safeEqual(legacyHmac(text), String(signature).toLowerCase());
}

function legacyOrdersSheet() {
  var s = SpreadsheetApp.getActive().getSheetByName(APP.LEGACY_ORDERS);
  if (!s) throw new Error('Thiếu tab ' + APP.LEGACY_ORDERS);
  return s;
}

function legacyGetProduct(sku) {
  var s = SpreadsheetApp.getActive().getSheetByName(APP.LEGACY_STORE);
  if (!s || s.getLastRow() < 2) return null;
  var rows = s.getRange(2, 1, s.getLastRow() - 1, 7).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === sku) {
      var r = rows[i];
      var items = String(r[6] || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
      return {
        sku: sku, name: String(r[1]), price: Number(r[2]), status: String(r[3]).trim(),
        deliveryUrl: String(r[4] || '').trim(), items: items.length ? items : [sku],
      };
    }
  }
  return null;
}

function legacyFindOrderRow(sheet, orderCode) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var vals = sheet.getRange(2, LEGACY_COL.CODE, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) if (Number(vals[i][0]) === Number(orderCode)) return i + 2;
  return 0;
}

function legacyRowToOrder(r) {
  return {
    orderCode: r[LEGACY_COL.CODE - 1], sku: String(r[LEGACY_COL.SKU - 1]), name: String(r[LEGACY_COL.NAME - 1]),
    amount: Number(r[LEGACY_COL.AMOUNT - 1]), customer: String(r[LEGACY_COL.CUSTOMER - 1]), email: String(r[LEGACY_COL.EMAIL - 1]),
  };
}

// ---------- tạo đơn (phiên bản 5) ----------
function legacyCreateOrder(b) {
  var sku = String(b.code || '').trim().toUpperCase();
  var name = String(b.name || '').trim().slice(0, 100);
  var email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  var phone = String(b.phone || '').trim().slice(0, 20);
  var promo = b.promo ? 'Có' : 'Không';

  if (!name) throw userError('Vui lòng nhập họ tên.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw userError('Email chưa đúng, bạn kiểm tra lại nhé.');

  var product = legacyGetProduct(sku);
  if (!product || product.status !== 'selling') throw userError('Sản phẩm không tồn tại hoặc chưa mở bán.');
  var amount = product.price;
  var siteUrl = need('SITE_URL').replace(/\/$/, '');
  need('PAYOS_CLIENT_ID'); need('PAYOS_API_KEY'); need('PAYOS_CHECKSUM_KEY');

  var orderCode = Number(String(Date.now()) + Math.floor(Math.random() * 10));
  var sheet = legacyOrdersSheet();
  var row;
  withLock(function () {
    sheet.appendRow([new Date(), orderCode, sku, product.name, amount, '', '', '', ST_PENDING, '', '', promo]);
    row = sheet.getLastRow();
    sheet.getRange(row, LEGACY_COL.CUSTOMER, 1, 3).setNumberFormat('@').setValues([[name, email, phone]]);
  });

  var out = payosCreateLink({
    orderCode: orderCode, amount: amount, description: (sku + ' ' + orderCode).slice(0, 25),
    buyerName: name, buyerEmail: email, buyerPhone: phone || undefined,
    items: [{ name: product.name, quantity: 1, price: amount }],
    cancelUrl: siteUrl + '/thanh-toan-huy/', returnUrl: siteUrl + '/cam-on/',
  });
  if (!out.ok) {
    sheet.getRange(row, LEGACY_COL.STATUS).setValue(ST_ERROR);
    sheet.getRange(row, LEGACY_COL.NOTE).setValue('payOS: ' + (out.code || out.status) + ' ' + (out.desc || ''));
    throw userError('Không tạo được link thanh toán. Vui lòng thử lại sau ít phút.');
  }
  return { checkoutUrl: out.data.checkoutUrl };
}

// ---------- webhook cho đơn ở tab "Đơn hàng" (phiên bản 5) ----------
function legacyHandleWebhookVerified(b) {
  var d = b.data;
  return withLock(function () {
    var sheet = legacyOrdersSheet();
    var row = legacyFindOrderRow(sheet, d.orderCode);
    if (!row) return { success: true, legacyFound: false };
    var r = sheet.getRange(row, 1, 1, LEGACY_ORDER_COLS).getValues()[0];
    if (r[LEGACY_COL.SENT - 1]) return { success: true, legacyFound: true };
    if (Number(r[LEGACY_COL.AMOUNT - 1]) !== Number(d.amount)) {
      sheet.getRange(row, LEGACY_COL.NOTE).setValue('Số tiền không khớp: nhận ' + d.amount + ', cần ' + r[LEGACY_COL.AMOUNT - 1]);
      return { success: true, legacyFound: true };
    }
    sheet.getRange(row, LEGACY_COL.STATUS).setValue(ST_PAID);
    try {
      legacySendDelivery(legacyRowToOrder(r));
      sheet.getRange(row, LEGACY_COL.SENT).setValue(new Date());
      sheet.getRange(row, LEGACY_COL.NOTE).setValue('');
    } catch (err) {
      sheet.getRange(row, LEGACY_COL.NOTE).setValue('Lỗi gửi mail: ' + err.message + ' — dùng menu Ô Tính → Gửi lại email');
    }
    return { success: true, legacyFound: true };
  }, 30000);
}

function legacySendDelivery(o) {
  var product = legacyGetProduct(o.sku);
  if (!product) throw new Error('Không tìm thấy sản phẩm ' + o.sku);
  var links = product.items.map(function (id) {
    var p = legacyGetProduct(id);
    if (!p || !p.deliveryUrl) throw new Error('Thiếu deliveryUrl cho ' + id);
    return { name: p.name, url: toCopyUrl(p.deliveryUrl) };
  });
  var mail = buildDeliveryEmail({ customer: o.customer, name: o.name, orderCode: o.orderCode, amount: o.amount }, links);
  Mailer.send({ to: o.email, subject: mail.subject, text: mail.text, html: mail.html });
}

// ---------- gửi mail hộ backend khác (giữ nguyên) ----------
// Chỉ gửi khi gói tin được ký đúng bằng MAIL_SHARED_SECRET và không quá 5 phút tuổi.
// Gói tin đã gửi được nhớ 10 phút: nhận lại thì trả ok mà không gửi lần hai.
function handleSendMail(b) {
  var secret = prop('MAIL_SHARED_SECRET');
  if (!secret) return { ok: false, error: 'Chưa bật gửi mail' };
  var sig = Crypto.hmacHex(String(b.payload), secret);
  if (sig !== String(b.sig)) return { ok: false, error: 'Sai chữ ký' };
  var p = JSON.parse(b.payload);
  if (p.action !== 'sendMail' || !(Math.abs(Date.now() - Number(p.ts)) <= 5 * 60 * 1000)) return { ok: false, error: 'Gói tin hết hạn' };
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(p.to)) || !p.subject || !p.text) return { ok: false, error: 'Thiếu nội dung' };
  return withLock(function () {
    var cache = CacheService.getScriptCache();
    if (cache.get(sig)) return { ok: true, id: String(p.orderCode), duplicate: true };
    MailApp.sendEmail({ to: p.to, subject: p.subject, body: p.text, htmlBody: p.html, name: 'Ô Tính' });
    cache.put(sig, '1', 600);
    return { ok: true, id: String(p.orderCode) };
  });
}

// ---------- email giao file (dùng chung cho luồng cũ và mới) ----------
// o: { customer, name (tên sản phẩm), orderCode, amount } · links: [{ name, url }]
function buildDeliveryEmail(o, links) {
  var siteUrl = (prop('SITE_URL') || '').replace(/\/$/, '');
  var zalo = prop('SUPPORT_ZALO');
  var refundUrl = siteUrl ? siteUrl + '/chinh-sach-hoan-tien/' : '';
  var supportText = zalo ? 'Trả lời email này hoặc nhắn Zalo ' + zalo : 'Trả lời email này';
  var isCombo = links.length > 1;

  var linkText = links.map(function (l) { return (isCombo ? l.name + ':\n' : '') + l.url; }).join('\n\n');
  var text =
    'Chào ' + o.customer + ',\n\n' +
    'Cảm ơn bạn đã chọn Ô Tính. Đơn hàng của bạn đã được xác nhận.\n\n' +
    '  Sản phẩm: ' + o.name + '\n' +
    '  Mã đơn:   #' + o.orderCode + '\n' +
    '  Số tiền:  ' + money(o.amount) + '\n\n' +
    'Bắt đầu trong 2 bước:\n' +
    '1. Bấm link bên dưới, chọn "Tạo bản sao". File sẽ nằm trong Google Drive của bạn.\n' +
    '2. Mở tab "Bắt đầu" trong file và làm theo hướng dẫn 3–4 bước.\n\n' +
    linkText + '\n\n' +
    'Lưu ý:\n' +
    '- Bạn dùng được mãi, không phí tháng. Hãy lưu email này để tạo lại bản sao khi cần.\n' +
    '- Link dành riêng cho bạn, vui lòng không chia sẻ công khai.\n\n' +
    'Cần hỗ trợ? ' + supportText + '. Ô Tính phản hồi trong vòng 24 giờ.\n' +
    (refundUrl ? 'Chính sách hoàn tiền: ' + refundUrl + '\n' : '') +
    '\nÔ Tính · Mẫu Google Sheets làm sẵn, mở ra là dùng' + (siteUrl ? '\n' + siteUrl : '');

  var INK = '#2B2D42', CREAM = '#FFFBF5', YELLOW = '#FFD66B';
  var buttons = links.map(function (l) {
    return '<tr><td style="padding:6px 0">' +
      '<a href="' + l.url + '" style="display:inline-block;background:' + YELLOW + ';color:' + INK + ';font-weight:bold;font-size:16px;' +
      'text-decoration:none;padding:14px 28px;border-radius:12px;border:2px solid ' + INK + '">' +
      (isCombo ? 'Tạo bản sao: ' + esc(l.name) : 'Tạo bản sao của tôi') + '</a></td></tr>';
  }).join('');

  var html =
    '<div style="background:' + CREAM + ';padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:' + INK + '">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:2px solid ' + INK + ';border-radius:16px">' +
    '<tr><td style="padding:24px 28px 8px;font-size:22px;font-weight:bold">Ô Tính</td></tr>' +
    '<tr><td style="padding:0 28px 16px;font-size:15px;line-height:1.6">' +
      'Chào ' + esc(o.customer) + ',<br>Cảm ơn bạn đã chọn Ô Tính. Đơn hàng của bạn đã được xác nhận.</td></tr>' +
    '<tr><td style="padding:0 28px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F1EA;border-radius:10px;font-size:14px">' +
      '<tr><td style="padding:12px 16px;color:#6b6d7c">Sản phẩm</td><td style="padding:12px 16px;text-align:right;font-weight:bold">' + esc(o.name) + '</td></tr>' +
      '<tr><td style="padding:0 16px 12px;color:#6b6d7c">Mã đơn</td><td style="padding:0 16px 12px;text-align:right">#' + esc(o.orderCode) + '</td></tr>' +
      '<tr><td style="padding:0 16px 12px;color:#6b6d7c">Số tiền</td><td style="padding:0 16px 12px;text-align:right">' + money(o.amount) + '</td></tr>' +
    '</table></td></tr>' +
    '<tr><td style="padding:0 28px 8px;font-size:15px;font-weight:bold">Bắt đầu trong 2 bước</td></tr>' +
    '<tr><td style="padding:0 28px 12px;font-size:14px;line-height:1.7">' +
      '1. Bấm nút bên dưới, chọn <b>Tạo bản sao</b>. File sẽ nằm trong Google Drive của bạn.<br>' +
      '2. Mở tab <b>Bắt đầu</b> trong file và làm theo hướng dẫn 3–4 bước.</td></tr>' +
    '<tr><td style="padding:4px 28px 20px"><table role="presentation" cellpadding="0" cellspacing="0">' + buttons + '</table></td></tr>' +
    '<tr><td style="padding:0 28px 16px;font-size:13px;line-height:1.7;color:#4a4c5e">' +
      '• Bạn dùng được mãi, không phí tháng. Hãy lưu email này để tạo lại bản sao khi cần.<br>' +
      '• Link dành riêng cho bạn, vui lòng không chia sẻ công khai.</td></tr>' +
    '<tr><td style="padding:16px 28px 24px;border-top:1px solid #E6E2D8;font-size:13px;line-height:1.7;color:#4a4c5e">' +
      'Cần hỗ trợ? ' + esc(supportText) + '. Ô Tính phản hồi trong vòng 24 giờ.<br>' +
      (refundUrl ? '<a href="' + refundUrl + '" style="color:' + INK + '">Chính sách hoàn tiền</a><br>' : '') +
      '<span style="color:#8a8c99">Ô Tính · Mẫu Google Sheets làm sẵn, mở ra là dùng' +
      (siteUrl ? ' · <a href="' + siteUrl + '" style="color:#8a8c99">' + siteUrl.replace(/^https?:\/\//, '') + '</a>' : '') + '</span></td></tr>' +
    '</table></div>';

  return { subject: 'Mẫu "' + o.name + '" của bạn đã sẵn sàng · Đơn #' + o.orderCode, text: text, html: html };
}

/** Gửi lại email cho dòng đang chọn ở tab "Đơn hàng" (menu cũ). */
function legacyResendRow(sheet, row) {
  var ui = SpreadsheetApp.getUi();
  var r = sheet.getRange(row, 1, 1, LEGACY_ORDER_COLS).getValues()[0];
  if (r[LEGACY_COL.STATUS - 1] !== ST_PAID) {
    ui.alert('Đơn này chưa ở trạng thái "' + ST_PAID + '", không gửi file.');
    return;
  }
  var o = legacyRowToOrder(r);
  if (ui.alert('Gửi lại file cho ' + o.email + '?', 'Đơn #' + o.orderCode + ' · ' + o.name, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  try {
    legacySendDelivery(o);
    sheet.getRange(row, LEGACY_COL.SENT).setValue(new Date());
    sheet.getRange(row, LEGACY_COL.NOTE).setValue('Đã gửi lại bằng tay');
    ui.alert('Đã gửi.');
  } catch (err) {
    ui.alert('Lỗi: ' + err.message);
  }
}
