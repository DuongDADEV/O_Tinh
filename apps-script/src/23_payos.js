// ---------- payOS: ký, xác thực, tạo link, hỏi trạng thái (giữ nguyên thuật toán phiên bản 5) ----------

function payosSignRequest(p) {
  return Crypto.hmacHex(
    'amount=' + p.amount + '&cancelUrl=' + p.cancelUrl + '&description=' + p.description +
    '&orderCode=' + p.orderCode + '&returnUrl=' + p.returnUrl,
    need('PAYOS_CHECKSUM_KEY')
  );
}

/** Ký dữ liệu webhook: khoá A–Z, null → rỗng, object → JSON. */
function payosSignData(data) {
  var text = Object.keys(data).sort().map(function (k) {
    var v = data[k];
    if (v === null || v === undefined || v === 'null' || v === 'undefined') v = '';
    else if (typeof v === 'object') v = JSON.stringify(v);
    return k + '=' + v;
  }).join('&');
  return Crypto.hmacHex(text, need('PAYOS_CHECKSUM_KEY'));
}

function payosVerify(data, signature) {
  if (!data || typeof data !== 'object' || typeof signature !== 'string') return false;
  return Crypto.safeEqual(payosSignData(data), signature.toLowerCase());
}

function payosHeaders() {
  return { 'x-client-id': need('PAYOS_CLIENT_ID'), 'x-api-key': need('PAYOS_API_KEY') };
}

/** Tạo link thanh toán. Gọi NGOÀI lock. Trả { ok, data, code, desc, status }. */
function payosCreateLink(p) {
  var body = {};
  Object.keys(p).forEach(function (k) { if (p[k] !== undefined && p[k] !== '') body[k] = p[k]; });
  body.signature = payosSignRequest(p);
  var r = Http.json(APP.PAYOS_HOST + '/v2/payment-requests', { method: 'post', headers: payosHeaders(), body: body });
  var ok = r.json.code === '00' && r.json.data && r.json.data.checkoutUrl;
  return { ok: !!ok, data: r.json.data, code: r.json.code, desc: r.json.desc, status: r.status };
}

/** Hỏi trạng thái đơn (chỉ đọc). Trả data của payOS hoặc null. */
function payosGetInfo(orderCode) {
  var r = Http.json(APP.PAYOS_HOST + '/v2/payment-requests/' + encodeURIComponent(String(orderCode)), { method: 'get', headers: payosHeaders() });
  return r.json && r.json.code === '00' ? r.json.data : null;
}

/** Đăng ký webhook (CHỈ dùng khi chủ shop chủ động chạy; không tự gọi). */
function payosConfirmWebhook(url) {
  return Http.json(APP.PAYOS_HOST + '/confirm-webhook', { method: 'post', headers: payosHeaders(), body: { webhookUrl: url } });
}
