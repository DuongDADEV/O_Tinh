// Email giao file: chép nguyên nội dung và giao diện từ sendDelivery() của Apps Script phiên bản 5,
// để khách nhận email giống hệt khi chuyển backend.
import { esc, money } from './util.mjs';

/**
 * @param {{customer:string, productName:string, orderCode:string|bigint, amount:number|string,
 *          links:{name:string,url:string}[], siteUrl?:string, zalo?:string}} o
 * @returns {{subject:string, text:string, html:string}}
 */
export function deliveryEmail(o) {
  const siteUrl = (o.siteUrl || '').replace(/\/$/, '');
  const refundUrl = siteUrl ? siteUrl + '/chinh-sach-hoan-tien/' : '';
  const supportText = o.zalo ? 'Trả lời email này hoặc nhắn Zalo ' + o.zalo : 'Trả lời email này';
  const isCombo = o.links.length > 1;
  const code = String(o.orderCode);

  const linkText = o.links.map((l) => (isCombo ? l.name + ':\n' : '') + l.url).join('\n\n');
  const text =
    'Chào ' + o.customer + ',\n\n' +
    'Cảm ơn bạn đã chọn Ô Tính. Đơn hàng của bạn đã được xác nhận.\n\n' +
    '  Sản phẩm: ' + o.productName + '\n' +
    '  Mã đơn:   #' + code + '\n' +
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

  const INK = '#2B2D42', CREAM = '#FFFBF5', YELLOW = '#FFD66B';
  const buttons = o.links.map((l) =>
    '<tr><td style="padding:6px 0">' +
    '<a href="' + esc(l.url) + '" style="display:inline-block;background:' + YELLOW + ';color:' + INK + ';font-weight:bold;font-size:16px;' +
    'text-decoration:none;padding:14px 28px;border-radius:12px;border:2px solid ' + INK + '">' +
    (isCombo ? 'Tạo bản sao: ' + esc(l.name) : 'Tạo bản sao của tôi') + '</a></td></tr>'
  ).join('');

  const html =
    '<div style="background:' + CREAM + ';padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:' + INK + '">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:2px solid ' + INK + ';border-radius:16px">' +
    '<tr><td style="padding:24px 28px 8px;font-size:22px;font-weight:bold">Ô Tính</td></tr>' +
    '<tr><td style="padding:0 28px 16px;font-size:15px;line-height:1.6">' +
      'Chào ' + esc(o.customer) + ',<br>Cảm ơn bạn đã chọn Ô Tính. Đơn hàng của bạn đã được xác nhận.</td></tr>' +
    '<tr><td style="padding:0 28px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F1EA;border-radius:10px;font-size:14px">' +
      '<tr><td style="padding:12px 16px;color:#6b6d7c">Sản phẩm</td><td style="padding:12px 16px;text-align:right;font-weight:bold">' + esc(o.productName) + '</td></tr>' +
      '<tr><td style="padding:0 16px 12px;color:#6b6d7c">Mã đơn</td><td style="padding:0 16px 12px;text-align:right">#' + esc(code) + '</td></tr>' +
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

  return { subject: 'Mẫu "' + o.productName + '" của bạn đã sẵn sàng · Đơn #' + code, text, html };
}
