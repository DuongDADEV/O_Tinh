// ---------- Tài khoản, mật khẩu, phiên đăng nhập ----------
// Mật khẩu KHÔNG BAO GIỜ tới Apps Script: Gateway chạy scrypt (N=32768, r=8, p=1) và chỉ gửi khoá dẫn xuất.
// Apps Script lưu HMAC-SHA256(PASSWORD_PEPPER, khoá) → lộ sheet vẫn phải chạy scrypt + biết pepper mới dò được.
// Định dạng: scrypt1$N$r$p$<salt base64>$<hmac hex> · bootstrap$<salt> (admin đầu tiên, bắt đổi mật khẩu).

var Auth = {
  _pepper: function () { return need('PASSWORD_PEPPER'); },

  _checkKdf: function (k) {
    k = k || {};
    var N = Number(k.N), r = Number(k.r), p = Number(k.p);
    if (!(N >= 16384 && N <= 1048576 && (N & (N - 1)) === 0 && r >= 8 && r <= 16 && p >= 1 && p <= 4)) {
      throw AppError('Tham số băm mật khẩu không hợp lệ.', 'BAD_KDF');
    }
    return { N: N, r: r, p: p };
  },

  _makeHash: function (salt, key, kdf) {
    if (!/^[A-Za-z0-9+/=]{16,64}$/.test(String(salt)) || !/^[A-Za-z0-9+/=]{40,100}$/.test(String(key))) {
      throw AppError('Dữ liệu mật khẩu không hợp lệ.', 'BAD_KDF');
    }
    var k = Auth._checkKdf(kdf);
    return ['scrypt1', k.N, k.r, k.p, salt, Crypto.hmacHex(key, Auth._pepper())].join('$');
  },

  /** Muối và tham số để Gateway tính khoá. Email không tồn tại → muối giả ổn định (không lộ email nào đã đăng ký). */
  salt: function (ctx, email) {
    var u = ctx.repos.users.byEmail(email);
    var h = u ? String(u.password_hash || '') : '';
    var parts = h.split('$');
    if (parts[0] === 'scrypt1') return { alg: 'scrypt', N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]), salt: parts[4] };
    if (parts[0] === 'bootstrap') return { alg: 'hmac', salt: parts[1] };
    var fake = Crypto.b64(Crypto.hmacHex('fake-salt|' + normEmail(email), Auth._pepper()).slice(0, 24));
    return { alg: 'scrypt', N: APP.KDF.N, r: APP.KDF.r, p: APP.KDF.p, salt: fake };
  },

  _verify: function (u, data) {
    var parts = String(u.password_hash || '').split('$');
    if (parts[0] === 'scrypt1') {
      return !!data.password_key && Crypto.safeEqual(Crypto.hmacHex(String(data.password_key), Auth._pepper()), parts[5]);
    }
    if (parts[0] === 'bootstrap') {
      var initial = prop('ADMIN_INITIAL_PASSWORD');
      if (!initial || !data.password_proof) return false;
      return Crypto.safeEqual(Crypto.hmacHex(initial, parts[1]), String(data.password_proof));
    }
    return false;
  },

  // ----- giới hạn đăng nhập sai: 5 lần / 15 phút theo email và theo ip_hash -----
  _failKeys: function (ctx, email) {
    var keys = ['lf:e:' + Crypto.sha256Hex(normEmail(email)).slice(0, 32)];
    if (ctx.meta.ip_hash) keys.push('lf:i:' + String(ctx.meta.ip_hash).slice(0, 32));
    return keys;
  },
  _isLocked: function (ctx, email) {
    return Auth._failKeys(ctx, email).some(function (k) { return toInt(ctx.cache.get(k), 0) >= APP.LOGIN_MAX_FAILS; });
  },
  _recordFail: function (ctx, email) {
    Auth._failKeys(ctx, email).forEach(function (k) {
      ctx.cache.put(k, String(toInt(ctx.cache.get(k), 0) + 1), APP.LOGIN_LOCK_MINUTES * 60);
    });
  },

  /** Giới hạn tần suất chung (đăng ký, đặt lại mật khẩu...). */
  rateLimit: function (ctx, bucket, id, max, seconds) {
    var k = 'rl:' + bucket + ':' + Crypto.sha256Hex(String(id)).slice(0, 24);
    var n = toInt(ctx.cache.get(k), 0);
    if (n >= max) throw AppError('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', 'RATE_LIMIT', 429);
    ctx.cache.put(k, String(n + 1), seconds);
  },

  _newSession: function (ctx, user) {
    var token = ctx.crypto.token();
    var expires = isoAddDays(isoNow(), APP.SESSION_DAYS);
    ctx.repos.sessions.insert({ user_id: user.id, token_hash: ctx.crypto.sha256Hex(token), expires_at: expires, ip_hash: ctx.meta.ip_hash || '' });
    return { session_token: token, expires_at: expires };
  },

  _revokeAll: function (ctx, userId) {
    ctx.repos.sessions.byUser(userId).forEach(function (s) {
      if (!s.revoked_at) ctx.repos.sessions.update(s.id, { revoked_at: isoNow() });
    });
  },

  register: function (ctx, d) {
    var fullName = str(d.full_name, 100);
    var email = normEmail(d.email);
    var phone = normPhone(d.phone);
    if (!fullName) throw userError('Vui lòng nhập họ và tên.');
    if (!isEmail(email)) throw userError('Email chưa đúng.');
    if (!/^0\d{9}$/.test(phone)) throw userError('Số điện thoại chưa đúng (10 số, bắt đầu bằng 0).');
    if (d.agree_terms !== true && d.agree_terms !== 'true' && d.agree_terms !== 'on') throw userError('Bạn cần đồng ý Điều khoản CTV.');
    Auth.rateLimit(ctx, 'register_ip', ctx.meta.ip_hash || 'noip', 5, 3600);
    var hash = Auth._makeHash(d.password_salt, d.password_key, d.kdf);
    return ctx.withLock(function () {
      if (ctx.repos.users.byEmail(email)) throw AppError('Email này đã được đăng ký. Bạn hãy đăng nhập hoặc đặt lại mật khẩu.', 'EMAIL_TAKEN', 409);
      var user = ctx.repos.users.insert({ email: email, password_hash: hash, role: 'affiliate', status: 'active' });
      var prof = ctx.repos.profiles.insert({
        user_id: user.id, affiliate_code: Affiliate.newCode(ctx), full_name: fullName, email: email, phone: phone,
        status: STATUS.AFF.PENDING,
      });
      ctx.meta.user = user;
      ctx.audit('affiliate.register', 'affiliate_profiles', prof.id, null, { email: email, affiliate_code: prof.affiliate_code, status: prof.status });
      return { status: prof.status, affiliate_code: prof.affiliate_code };
    });
  },

  login: function (ctx, d) {
    var email = normEmail(d.email);
    if (!isEmail(email)) throw AppError('Email hoặc mật khẩu không đúng.', 'BAD_LOGIN', 401);
    if (Auth._isLocked(ctx, email)) throw AppError('Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.', 'LOGIN_LOCKED', 429);
    var u = ctx.repos.users.byEmail(email);
    if (!u || !Auth._verify(u, d)) {
      Auth._recordFail(ctx, email);
      throw AppError('Email hoặc mật khẩu không đúng.', 'BAD_LOGIN', 401);
    }
    if (u.status !== 'active') throw AppError('Tài khoản đang bị khoá. Liên hệ Ô Tính để được hỗ trợ.', 'LOCKED', 403);
    return ctx.withLock(function () {
      ctx.repos.users.update(u.id, { last_login_at: isoNow() });
      var s = Auth._newSession(ctx, u);
      s.role = u.role;
      s.must_change_password = String(u.password_hash).indexOf('bootstrap$') === 0;
      return s;
    });
  },

  /** Xác thực token từ cookie (Gateway gửi kèm). Trả user hoặc null. */
  resolve: function (ctx, token) {
    if (!token || !/^[a-f0-9]{40,80}$/.test(String(token))) return null;
    var s = ctx.repos.sessions.byHash(ctx.crypto.sha256Hex(token));
    if (!s || s.revoked_at || msOf(s.expires_at) < ctx.now()) return null;
    var u = ctx.repos.users.get(s.user_id);
    if (!u || u.status !== 'active') return null;
    u.session_id = s.id;
    u.must_change_password = String(u.password_hash).indexOf('bootstrap$') === 0;
    return u;
  },

  logout: function (ctx) {
    if (!ctx.meta.user) return { ok: true };
    ctx.withLock(function () { ctx.repos.sessions.update(ctx.meta.user.session_id, { revoked_at: isoNow() }); });
    return { ok: true };
  },

  changePassword: function (ctx, d) {
    var u = ctx.repos.users.get(ctx.meta.user.id);
    if (!Auth._verify(u, d)) {
      Auth._recordFail(ctx, u.email);
      throw AppError('Mật khẩu hiện tại không đúng.', 'BAD_LOGIN', 401);
    }
    var hash = Auth._makeHash(d.new_password_salt, d.new_password_key, d.kdf);
    return ctx.withLock(function () {
      ctx.repos.users.update(u.id, { password_hash: hash });
      Auth._revokeAll(ctx, u.id);
      ctx.audit('auth.change_password', 'users', u.id, null, null);
      var s = Auth._newSession(ctx, u);
      s.role = u.role;
      return s;
    });
  },

  requestReset: function (ctx, d) {
    var email = normEmail(d.email);
    if (!isEmail(email)) throw userError('Email chưa đúng.');
    Auth.rateLimit(ctx, 'reset_email', email, 3, 3600);
    Auth.rateLimit(ctx, 'reset_ip', ctx.meta.ip_hash || 'noip', 10, 3600);
    var u = ctx.repos.users.byEmail(email);
    if (u && u.status === 'active') {
      var token = ctx.crypto.token();
      ctx.cache.put('rst:' + ctx.crypto.sha256Hex(token), String(u.id), 3600);
      var site = need('SITE_URL').replace(/\/$/, '');
      var link = site + (u.role === 'admin' ? '/admin/dang-nhap/' : '/ctv/quen-mat-khau/') + '?token=' + token;
      try {
        ctx.mail.send({
          to: email, subject: 'Ô Tính · Đặt lại mật khẩu',
          text: 'Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu tài khoản Ô Tính.\n\nMở link sau trong 60 phút để đặt mật khẩu mới:\n' + link +
            '\n\nNếu không phải bạn, hãy bỏ qua email này.',
          html: '<p>Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu tài khoản Ô Tính.</p><p><a href="' + link + '">Đặt mật khẩu mới</a> (hiệu lực 60 phút)</p><p>Nếu không phải bạn, hãy bỏ qua email này.</p>',
        });
      } catch (err) {
        console.error('[reset] ' + err.message);
      }
    }
    return { sent: true }; // luôn trả giống nhau, không lộ email nào đã đăng ký
  },

  reset: function (ctx, d) {
    if (!/^[a-f0-9]{40,80}$/.test(String(d.token || ''))) throw userError('Link đặt lại mật khẩu không hợp lệ.');
    var key = 'rst:' + ctx.crypto.sha256Hex(d.token);
    var uid = toInt(ctx.cache.get(key), 0);
    if (!uid) throw userError('Link đặt lại mật khẩu đã hết hạn. Hãy yêu cầu link mới.');
    var hash = Auth._makeHash(d.new_password_salt, d.new_password_key, d.kdf);
    return ctx.withLock(function () {
      ctx.repos.users.update(uid, { password_hash: hash });
      Auth._revokeAll(ctx, uid);
      ctx.cache.remove(key);
      ctx.meta.user = { id: uid };
      ctx.audit('auth.reset_password', 'users', uid, null, null);
      return { ok: true };
    });
  },

  /** Khởi tạo admin đầu tiên (chạy tay trong trình soạn thảo). */
  setupAdmin: function (ctx) {
    var email = normEmail(need('ADMIN_EMAIL'));
    var initial = need('ADMIN_INITIAL_PASSWORD');
    if (initial.length < 12) throw new Error('ADMIN_INITIAL_PASSWORD cần ít nhất 12 ký tự');
    return ctx.withLock(function () {
      var u = ctx.repos.users.byEmail(email);
      var salt = Crypto.b64(ctx.crypto.token().slice(0, 24));
      if (u) {
        if (u.role !== 'admin') throw new Error('Email này đang là tài khoản CTV');
        ctx.repos.users.update(u.id, { password_hash: 'bootstrap$' + salt, status: 'active' });
        Auth._revokeAll(ctx, u.id);
      } else {
        u = ctx.repos.users.insert({ email: email, password_hash: 'bootstrap$' + salt, role: 'admin', status: 'active' });
      }
      ctx.audit('admin.bootstrap', 'users', u.id, null, { email: email });
      return { email: email, id: u.id };
    });
  },
};
