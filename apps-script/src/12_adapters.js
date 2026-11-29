// ---------- Adapter dịch vụ Google: gom mọi lời gọi Utilities/Lock/Cache/Mail/UrlFetch vào một chỗ ----------

function bytesToHex(bytes) {
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

var Crypto = {
  hmacHex: function (text, key) {
    return bytesToHex(Utilities.computeHmacSha256Signature(String(text), String(key), Utilities.Charset.UTF_8));
  },
  sha256Hex: function (text) {
    return bytesToHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8));
  },
  /** 2 UUID v4 ghép lại (~244 bit ngẫu nhiên). */
  token: function () { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); },
  b64: function (s) { return Utilities.base64Encode(String(s)); },
  /** So sánh không rò rỉ thời gian. */
  safeEqual: function (a, b) {
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    var x = 0;
    for (var i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return x === 0;
  },
};

function prop(key) { return PropertiesService.getScriptProperties().getProperty(key); }
function need(key) {
  var v = prop(key);
  if (!v) throw new Error('Thiếu Script Property: ' + key);
  return v;
}

/** Chạy fn trong LockService.getScriptLock(). Giữ khoá NGẮN: không gọi mạng/gửi mail bên trong. */
function withLock(fn, waitMs) {
  var lock = LockService.getScriptLock();
  lock.waitLock(waitMs || 20000);
  try { return fn(); } finally {
    // Đẩy mọi thay đổi xuống sheet TRƯỚC khi nhả khoá, để yêu cầu kế tiếp không đọc phải dữ liệu cũ
    // (Sheets gom lần ghi tới cuối execution; đã gặp trên Staging khi execution dừng ở hộp thông báo).
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

/** Gửi mail theo MAIL_MODE: live | log | redirect. Kiểm tra hạn mức trước khi gửi. */
var Mailer = {
  send: function (m) {
    var mode = prop('MAIL_MODE') || 'live';
    if (mode === 'log') { console.log('[mail:log] tới ' + maskEmail(m.to) + ' · ' + m.subject); return { ok: true, mode: 'log' }; }
    var quota = MailApp.getRemainingDailyQuota();
    if (quota < 1) throw new Error('Hết hạn mức gửi mail hôm nay');
    var to = m.to;
    var subject = m.subject;
    if (mode === 'redirect') {
      to = need('MAIL_REDIRECT_TO');
      subject = '[STAGING → ' + m.to + '] ' + m.subject;
    }
    MailApp.sendEmail({ to: to, subject: subject, body: m.text, htmlBody: m.html, name: 'Ô Tính' });
    return { ok: true, mode: mode, remaining: quota - 1 };
  },
  quota: function () { return MailApp.getRemainingDailyQuota(); },
};

var Http = {
  /** Gọi JSON, trả {status, json}. */
  json: function (url, opt) {
    var res = UrlFetchApp.fetch(url, {
      method: opt.method || 'get',
      contentType: 'application/json',
      headers: opt.headers || {},
      payload: opt.body ? JSON.stringify(opt.body) : undefined,
      muteHttpExceptions: true,
    });
    var json = {};
    try { json = JSON.parse(res.getContentText()); } catch (e) {}
    return { status: res.getResponseCode(), json: json };
  },
};

/** Ngữ cảnh cho services: chỉ chứa adapter, không chứa SpreadsheetApp. */
function buildCtx(meta) {
  var ss = SpreadsheetApp.getActive();
  var props = PropertiesService.getScriptProperties();
  var cache = CacheService.getScriptCache();
  var repos = makeRepos(ss, props, cache);
  var ctx = {
    repos: repos,
    props: props,
    cache: cache,
    crypto: Crypto,
    mail: Mailer,
    http: Http,
    withLock: withLock,
    now: function () { return Clock.now(); },
    meta: meta || {}, // { ip_hash, ua_hash, click_id, user, session } từ gateway
  };
  ctx.setting = function (key) { return repos.settingsMap()[key]; };
  ctx.settingNum = function (key) { return Number(repos.settingsMap()[key]); };
  ctx.settingBool = function (key) { return String(repos.settingsMap()[key]) === 'true'; };
  ctx.audit = function (action, entity, entityId, before, after) {
    repos.audit.insert({
      actor_user_id: ctx.meta.user ? ctx.meta.user.id : null,
      action: action, entity: entity, entity_id: String(entityId),
      before: before || null, after: after || null, ip_hash: ctx.meta.ip_hash || null,
    });
  };
  ctx.dataMode = function () { return props.getProperty('DATA_MODE') === 'v2' ? 'v2' : 'legacy'; };
  return ctx;
}
