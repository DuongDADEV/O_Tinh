/**
 * Ô Tính — backend đơn hàng: Google Apps Script gắn với Google Sheet "Dsach KH mua Template".
 *
 * Script Properties cần có (Cài đặt dự án → Thuộc tính tập lệnh):
 *   PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY   (từ payOS)
 *   SITE_URL        địa chỉ website, ví dụ https://otinh.pages.dev (không có dấu / cuối)
 *   SUPPORT_ZALO    (tuỳ chọn) số Zalo hiện trong email
 *
 * Triển khai: Triển khai → Tuỳ chọn triển khai mới → Ứng dụng web
 *   Thực thi với tư cách: Tôi · Người có quyền truy cập: Bất kỳ ai
 *
 * Một URL /exec dùng cho cả 2 việc, phân biệt theo nội dung:
 *   - Webhook payOS: có "data" và "signature"
 *   - Tạo đơn từ website: có "code" (mã SP), "name", "email"
 */

const SHEET_ORDERS = 'Đơn hàng';
const SHEET_STORE = 'Kho sản phẩm';
const SHEET_LEADS = 'Khách thiết kế riêng';
// Cột sheet "Đơn hàng" (bắt đầu từ 1)
const COL = { TIME: 1, CODE: 2, SKU: 3, NAME: 4, AMOUNT: 5, CUSTOMER: 6, EMAIL: 7, PHONE: 8, STATUS: 9, SENT: 10, NOTE: 11, PROMO: 12 };
const ORDER_COLS = 11;
const ST_PENDING = 'Chờ thanh toán';
const ST_PAID = 'Đã thanh toán';
const ST_ERROR = 'Lỗi tạo link';
const PAYOS_HOST = 'https://api-merchant.payos.vn'; // nếu payOS đổi địa chỉ API, chỉ sửa dòng này
const PAYOS_API = PAYOS_HOST + '/v2';

// ---------- điểm vào ----------
function doGet() {
  return json({ ok: true, service: 'Ô Tính' });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (_) {
    return json({ error: 'Dữ liệu không hợp lệ.' });
  }
  try {
    if (body && body.payload && body.sig) return json(handleSendMail(body)); // backend mới nhờ gửi mail
    if (body && body.data && body.signature) return json(handleWebhook(body));
    if (body && body.action === 'customLead') return json(handleCustomLead(body));
    return json(handleCreateOrder(body || {}));
  } catch (err) {
    console.error(err && err.stack || err);
    return json({ error: err.userMessage || 'Hệ thống đang bận, vui lòng thử lại.' });
  }
}

// ---------- khách quan tâm thiết kế riêng (form trên trang chủ) ----------
function handleCustomLead(b) {
  if (String(b.website || '').trim()) return { ok: true }; // bẫy bot: trường ẩn có dữ liệu thì bỏ qua lặng lẽ
  const name = String(b.name || '').trim().slice(0, 100);
  const phone = String(b.phone || '').trim().slice(0, 20);
  const needText = String(b.need || '').trim().slice(0, 1000);
  if (!name || !phone || !needText) throw userError('Bạn điền đủ họ tên, số điện thoại và nhu cầu nhé.');
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(SHEET_LEADS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_LEADS);
    sheet.appendRow(['Thời gian', 'Họ tên', 'SĐT / Zalo', 'Nhu cầu', 'Nguồn', 'Trạng thái xử lý']);
    sheet.setFrozenRows(1);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    sheet.appendRow([new Date(), '', '', '', 'Trang chủ Ô Tính', 'Chưa liên hệ']);
    const row = sheet.getLastRow();
    // Văn bản thuần: giữ số 0 đầu SĐT, chặn công thức
    sheet.getRange(row, 2, 1, 3).setNumberFormat('@').setValues([[name, phone, needText]]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// ---------- tạo đơn ----------
function handleCreateOrder(b) {
  const sku = String(b.code || '').trim().toUpperCase();
  const name = String(b.name || '').trim().slice(0, 100);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  const phone = String(b.phone || '').trim().slice(0, 20);
  const promo = b.promo ? 'Có' : 'Không'; // khách tích đồng ý nhận khuyến mãi (mặc định không)

  if (!name) throw userError('Vui lòng nhập họ tên.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw userError('Email chưa đúng, bạn kiểm tra lại nhé.');

  // Giá luôn lấy từ sheet "Kho sản phẩm", KHÔNG tin dữ liệu từ trình duyệt
  const product = getProduct(sku);
  if (!product || product.status !== 'selling') throw userError('Sản phẩm không tồn tại hoặc chưa mở bán.');
  const amount = product.price;
  // Kiểm tra cấu hình TRƯỚC khi ghi sheet, để lỗi cấu hình không để lại dòng thừa
  const siteUrl = need('SITE_URL').replace(/\/$/, '');
  need('PAYOS_CLIENT_ID'); need('PAYOS_API_KEY'); need('PAYOS_CHECKSUM_KEY');

  const orderCode = Number(String(Date.now()) + Math.floor(Math.random() * 10));
  const sheet = ordersSheet();
  let row;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    sheet.appendRow([new Date(), orderCode, sku, product.name, amount, '', '', '', ST_PENDING, '', '', promo]);
    row = sheet.getLastRow();
    // Định dạng văn bản thuần cho thông tin khách: giữ số 0 đầu SĐT, chặn công thức
    sheet.getRange(row, COL.CUSTOMER, 1, 3).setNumberFormat('@').setValues([[name, email, phone]]);
  } finally {
    lock.releaseLock();
  }

  const returnUrl = siteUrl + '/cam-on/';
  const cancelUrl = siteUrl + '/thanh-toan-huy/';
  const description = (sku + ' ' + orderCode).slice(0, 25);
  const signature = hmac(
    'amount=' + amount + '&cancelUrl=' + cancelUrl + '&description=' + description +
    '&orderCode=' + orderCode + '&returnUrl=' + returnUrl
  );

  const payload = {
    orderCode: orderCode,
    amount: amount,
    description: description,
    buyerName: name,
    buyerEmail: email,
    items: [{ name: product.name, quantity: 1, price: amount }],
    cancelUrl: cancelUrl,
    returnUrl: returnUrl,
    signature: signature,
  };
  if (phone) payload.buyerPhone = phone;

  const res = UrlFetchApp.fetch(PAYOS_API + '/payment-requests', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-client-id': need('PAYOS_CLIENT_ID'), 'x-api-key': need('PAYOS_API_KEY') },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  let out = {};
  try { out = JSON.parse(res.getContentText()); } catch (_) {}

  if (out.code !== '00' || !out.data || !out.data.checkoutUrl) {
    sheet.getRange(row, COL.STATUS).setValue(ST_ERROR);
    sheet.getRange(row, COL.NOTE).setValue('payOS: ' + (out.code || res.getResponseCode()) + ' ' + (out.desc || ''));
    throw userError('Không tạo được link thanh toán. Vui lòng thử lại sau ít phút.');
  }
  return { checkoutUrl: out.data.checkoutUrl };
}

// ---------- webhook payOS ----------
function handleWebhook(b) {
  if (!verifySignature(b.data, b.signature)) return { success: false, error: 'Sai chữ ký' };
  if (String(b.code) !== '00' || b.success === false) return { success: true }; // chỉ xử lý giao dịch thành công

  const d = b.data;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = ordersSheet();
    const row = findOrderRow(sheet, d.orderCode);
    if (!row) return { success: true }; // webhook thử của payOS hoặc đơn lạ

    const r = sheet.getRange(row, 1, 1, ORDER_COLS).getValues()[0];
    if (r[COL.SENT - 1]) return { success: true }; // đã gửi rồi → bỏ qua (chống trùng)

    if (Number(r[COL.AMOUNT - 1]) !== Number(d.amount)) {
      sheet.getRange(row, COL.NOTE).setValue('Số tiền không khớp: nhận ' + d.amount + ', cần ' + r[COL.AMOUNT - 1]);
      return { success: true };
    }

    sheet.getRange(row, COL.STATUS).setValue(ST_PAID);
    try {
      sendDelivery(rowToOrder(r));
      sheet.getRange(row, COL.SENT).setValue(new Date());
      sheet.getRange(row, COL.NOTE).setValue('');
    } catch (err) {
      sheet.getRange(row, COL.NOTE).setValue('Lỗi gửi mail: ' + err.message + ' — dùng menu Ô Tính → Gửi lại email');
    }
  } finally {
    lock.releaseLock();
  }
  return { success: true };
}

// ---------- gửi mail hộ backend mới (Vercel) ----------
// Chỉ gửi khi gói tin được ký đúng bằng MAIL_SHARED_SECRET và không quá 5 phút tuổi.
// Gói tin đã gửi được nhớ 10 phút: nhận lại thì trả ok mà không gửi lần hai.
// Chưa đặt Script Property MAIL_SHARED_SECRET thì tính năng này tắt, luồng cũ không bị ảnh hưởng.
function handleSendMail(b) {
  const secret = PropertiesService.getScriptProperties().getProperty('MAIL_SHARED_SECRET');
  if (!secret) return { ok: false, error: 'Chưa bật gửi mail' };
  // Phải chỉ rõ UTF-8, nếu không chữ tiếng Việt làm chữ ký lệch
  const sig = Utilities.computeHmacSha256Signature(String(b.payload), secret, Utilities.Charset.UTF_8)
    .map(function (x) { return ((x + 256) % 256).toString(16).padStart(2, '0'); }).join('');
  if (sig !== String(b.sig)) return { ok: false, error: 'Sai chữ ký' };

  const p = JSON.parse(b.payload);
  if (p.action !== 'sendMail' || !(Math.abs(Date.now() - Number(p.ts)) <= 5 * 60 * 1000)) return { ok: false, error: 'Gói tin hết hạn' };
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(p.to)) || !p.subject || !p.text) return { ok: false, error: 'Thiếu nội dung' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cache = CacheService.getScriptCache();
    if (cache.get(sig)) return { ok: true, id: String(p.orderCode), duplicate: true };
    MailApp.sendEmail({ to: p.to, subject: p.subject, body: p.text, htmlBody: p.html, name: 'Ô Tính' });
    cache.put(sig, '1', 600);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, id: String(p.orderCode) };
}

// ---------- gửi email ----------
// Email giao hàng: bản HTML có nút "Tạo bản sao" + bản chữ thuần dự phòng.
// deliveryUrl trong sheet "Kho sản phẩm" phải là link dạng .../d/<ID>/copy
function sendDelivery(o) {
  const product = getProduct(o.sku);
  if (!product) throw new Error('Không tìm thấy sản phẩm ' + o.sku);
  const links = product.items.map(function (id) {
    const p = getProduct(id);
    if (!p || !p.deliveryUrl) throw new Error('Thiếu deliveryUrl cho ' + id);
    return { name: p.name, url: toCopyUrl(p.deliveryUrl) };
  });

  const props = PropertiesService.getScriptProperties();
  const siteUrl = (props.getProperty('SITE_URL') || '').replace(/\/$/, '');
  const zalo = props.getProperty('SUPPORT_ZALO');
  const refundUrl = siteUrl ? siteUrl + '/chinh-sach-hoan-tien/' : '';
  const supportText = zalo ? 'Trả lời email này hoặc nhắn Zalo ' + zalo : 'Trả lời email này';
  const isCombo = links.length > 1;

  // ----- bản chữ thuần (dự phòng cho ứng dụng mail không hiện HTML) -----
  const linkText = links.map(function (l) { return (isCombo ? l.name + ':\n' : '') + l.url; }).join('\n\n');
  const text =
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

  // ----- bản HTML -----
  const INK = '#2B2D42', CREAM = '#FFFBF5', YELLOW = '#FFD66B';
  const buttons = links.map(function (l) {
    return '<tr><td style="padding:6px 0">' +
      '<a href="' + l.url + '" style="display:inline-block;background:' + YELLOW + ';color:' + INK + ';font-weight:bold;font-size:16px;' +
      'text-decoration:none;padding:14px 28px;border-radius:12px;border:2px solid ' + INK + '">' +
      (isCombo ? 'Tạo bản sao: ' + esc(l.name) : 'Tạo bản sao của tôi') + '</a></td></tr>';
  }).join('');

  const html =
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

  MailApp.sendEmail({
    to: o.email,
    subject: 'Mẫu "' + o.name + '" của bạn đã sẵn sàng · Đơn #' + o.orderCode,
    body: text,
    htmlBody: html,
    name: 'Ô Tính',
  });
}

// Đảm bảo link giao hàng luôn là dạng /copy (khách thấy ngay hộp thoại "Tạo bản sao", không mở file gốc)
function toCopyUrl(url) {
  const m = String(url).match(/\/d\/([A-Za-z0-9_-]+)/);
  if (!m) return url;
  return 'https://docs.google.com/spreadsheets/d/' + m[1] + '/copy';
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------- menu trong Google Sheet ----------
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Ô Tính')
    .addItem('Gửi lại email cho dòng đang chọn', 'resendSelected')
    .addItem('Đăng ký webhook với payOS', 'registerWebhook')
    .addItem('Kiểm tra cấu hình', 'checkConfig')
    .addToUi();
}

function resendSelected() {
  const ui = SpreadsheetApp.getUi();
  const sheet = SpreadsheetApp.getActiveSheet();
  const row = sheet.getActiveCell().getRow();
  if (sheet.getName() !== SHEET_ORDERS || row < 2) {
    ui.alert('Hãy chọn một ô thuộc dòng đơn hàng trong tab "' + SHEET_ORDERS + '".');
    return;
  }
  const r = sheet.getRange(row, 1, 1, ORDER_COLS).getValues()[0];
  if (r[COL.STATUS - 1] !== ST_PAID) {
    ui.alert('Đơn này chưa ở trạng thái "' + ST_PAID + '", không gửi file.');
    return;
  }
  const o = rowToOrder(r);
  if (ui.alert('Gửi lại file cho ' + o.email + '?', 'Đơn #' + o.orderCode + ' · ' + o.name, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  try {
    sendDelivery(o);
    sheet.getRange(row, COL.SENT).setValue(new Date());
    sheet.getRange(row, COL.NOTE).setValue('Đã gửi lại bằng tay');
    ui.alert('Đã gửi.');
  } catch (err) {
    ui.alert('Lỗi: ' + err.message);
  }
}

function registerWebhook() {
  const ui = SpreadsheetApp.getUi();
  const url = ScriptApp.getService().getUrl();
  if (!url) {
    ui.alert('Chưa triển khai Ứng dụng web. Hãy triển khai trước rồi chạy lại.');
    return;
  }
  const res = UrlFetchApp.fetch(PAYOS_HOST + '/confirm-webhook', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-client-id': need('PAYOS_CLIENT_ID'), 'x-api-key': need('PAYOS_API_KEY') },
    payload: JSON.stringify({ webhookUrl: url }),
    muteHttpExceptions: true,
  });
  ui.alert('payOS trả lời (' + res.getResponseCode() + '):\n' + res.getContentText().slice(0, 500) + '\n\nWebhook URL: ' + url);
}

/**
 * Đăng ký webhook ngay từ trình soạn thảo (không cần menu trong sheet).
 * Chọn hàm này trong ô thả xuống → Chạy → xem kết quả trong "Nhật ký thực thi".
 * Tự lấy địa chỉ web app (/exec) của bản triển khai hiện tại, không cần sửa tay khi đổi tài khoản.
 */
function registerWebhookNow() {
  const url = ScriptApp.getService().getUrl(); // địa chỉ /exec của bản triển khai hiện tại
  const res = UrlFetchApp.fetch(PAYOS_HOST + '/confirm-webhook', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-client-id': need('PAYOS_CLIENT_ID'), 'x-api-key': need('PAYOS_API_KEY') },
    payload: JSON.stringify({ webhookUrl: url }),
    muteHttpExceptions: true,
  });
  console.log('payOS trả lời (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 600));
}

/**
 * Thử tạo đơn ngay trong trình soạn thảo để thấy lỗi thật (nếu có).
 * Sẽ tạo 1 dòng "Chờ thanh toán" trong sheet và 1 link payOS chưa thanh toán (vô hại, có thể xoá dòng đó).
 */
function testCreateOrder() {
  try {
    const out = handleCreateOrder({ code: 'OT01', name: 'Khách test', email: 'test@example.com', phone: '' });
    console.log('OK: ' + JSON.stringify(out));
  } catch (err) {
    console.log('LỖI: ' + err.message + '\n' + (err.stack || ''));
  }
}

function checkConfig() {
  const props = PropertiesService.getScriptProperties();
  const missing = ['PAYOS_CLIENT_ID', 'PAYOS_API_KEY', 'PAYOS_CHECKSUM_KEY', 'SITE_URL'].filter(function (k) { return !props.getProperty(k); });
  const msg = missing.length ? 'Thiếu Script Properties: ' + missing.join(', ') : 'Đủ cấu hình. Sẵn sàng.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (_) { console.log(msg); }
}

// ---------- tiện ích ----------
function ordersSheet() {
  const s = SpreadsheetApp.getActive().getSheetByName(SHEET_ORDERS);
  if (!s) throw new Error('Thiếu tab ' + SHEET_ORDERS);
  return s;
}

function getProduct(sku) {
  const s = SpreadsheetApp.getActive().getSheetByName(SHEET_STORE);
  if (!s || s.getLastRow() < 2) return null;
  const rows = s.getRange(2, 1, s.getLastRow() - 1, 7).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === sku) {
      const r = rows[i];
      const items = String(r[6] || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
      return {
        sku: sku, name: String(r[1]), price: Number(r[2]), status: String(r[3]).trim(),
        deliveryUrl: String(r[4] || '').trim(), items: items.length ? items : [sku],
      };
    }
  }
  return null;
}

function findOrderRow(sheet, orderCode) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const vals = sheet.getRange(2, COL.CODE, last - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) if (Number(vals[i][0]) === Number(orderCode)) return i + 2;
  return 0;
}

function rowToOrder(r) {
  return {
    orderCode: r[COL.CODE - 1], sku: String(r[COL.SKU - 1]), name: String(r[COL.NAME - 1]),
    amount: Number(r[COL.AMOUNT - 1]), customer: String(r[COL.CUSTOMER - 1]), email: String(r[COL.EMAIL - 1]),
  };
}

function hmac(text) {
  const bytes = Utilities.computeHmacSha256Signature(text, need('PAYOS_CHECKSUM_KEY'));
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

// Ký dữ liệu webhook: sắp xếp khóa theo A–Z, ghép key=value bằng &, null → rỗng
function verifySignature(data, signature) {
  const text = Object.keys(data).sort().map(function (k) {
    let v = data[k];
    if (v === null || v === undefined || v === 'null' || v === 'undefined') v = '';
    else if (typeof v === 'object') v = JSON.stringify(v);
    return k + '=' + v;
  }).join('&');
  return hmac(text) === String(signature).toLowerCase();
}

function need(key) {
  const v = PropertiesService.getScriptProperties().getProperty(key);
  if (!v) throw new Error('Thiếu Script Property: ' + key);
  return v;
}

function money(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; }
function json(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function userError(msg) { const e = new Error(msg); e.userMessage = msg; return e; }
