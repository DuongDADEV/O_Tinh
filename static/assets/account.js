// Ô Tính · đăng ký, đăng nhập, quên/đặt lại mật khẩu, đổi mật khẩu bắt buộc (CTV và Admin).
(function () {
  'use strict';
  var OT = window.OT;
  if (!OT) return;
  var form = document.querySelector('form[data-form]');
  if (!form) return;
  var kind = form.getAttribute('data-form');
  var msg = form.querySelector('.msg');
  var btn = form.querySelector('button[type="submit"]:not([disabled])');
  var params = new URLSearchParams(location.search);
  var token = params.get('token');

  function busy(on, text) { btn.disabled = on; if (text) OT.setMsg(msg, text); }
  function fail(err) { busy(false); OT.setMsg(msg, err.message, 'err'); }

  // Trang quên mật khẩu / đăng nhập admin có ?token= → chuyển sang form đặt mật khẩu mới
  if (token && (kind === 'forgot' || kind === 'admin-login')) {
    // Ô ẩn phải bị disabled, nếu không trình duyệt chặn gửi form vì ô "required" không nhìn thấy
    var toggle = function (sel, show) {
      document.querySelectorAll(sel).forEach(function (el) {
        el.hidden = !show;
        el.querySelectorAll('input,button').forEach(function (i) { i.disabled = !show; });
      });
    };
    toggle('[data-show-on="request"]', false);
    toggle('[data-show-on="reset"]', true);
    btn = form.querySelector('[data-show-on="reset"] button[type="submit"]');
    history.replaceState(null, '', location.pathname); // không để token nằm trong lịch sử/Referer
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!form.reportValidity()) return;
    var d = OT.formData(form);

    if (token && (kind === 'forgot' || kind === 'admin-login')) {
      if (d.new_password !== d.new_password_confirm) return OT.setMsg(msg, 'Hai mật khẩu không khớp.', 'err');
      busy(true, 'Đang lưu mật khẩu mới…');
      return OT.api('auth.reset', { token: token, new_password: d.new_password, new_password_confirm: d.new_password_confirm })
        .then(function () {
          token = null;
          form.reset();
          busy(false);
          OT.setMsg(msg, 'Đã đặt mật khẩu mới. Bạn có thể đăng nhập.', 'ok');
          setTimeout(function () { location.href = kind === 'admin-login' ? '/admin/dang-nhap/' : '/ctv/dang-nhap/'; }, 1500);
        }, fail);
    }

    if (kind === 'register') {
      if (d.password !== d.password_confirm) return OT.setMsg(msg, 'Hai mật khẩu không khớp.', 'err');
      if (!form.querySelector('[name="agree_terms"]').checked) return OT.setMsg(msg, 'Bạn cần đồng ý Điều khoản CTV.', 'err');
      busy(true, 'Đang gửi đăng ký…');
      return OT.api('aff.register', {
        full_name: d.full_name, email: d.email, phone: d.phone, password: d.password, password_confirm: d.password_confirm, agree_terms: true,
      }).then(function (r) {
        form.hidden = true;
        var done = document.getElementById('register-done');
        done.hidden = false;
        done.querySelector('[data-code]').textContent = r.affiliate_code;
      }, fail);
    }

    if (kind === 'login' || kind === 'admin-login') {
      busy(true, 'Đang đăng nhập…');
      return OT.api('auth.login', { email: d.email, password: d.password }).then(function (r) {
        if (kind === 'admin-login' && r.role !== 'admin') { OT.api('auth.logout'); return fail(new Error('Tài khoản này không phải quản trị viên.')); }
        if (kind === 'login' && r.role !== 'affiliate') { location.href = '/admin/'; return; }
        if (r.must_change_password) { location.href = '/admin/?doi-mat-khau=1'; return; }
        var next = params.get('next');
        location.href = next && /^\/(ctv|admin)\//.test(next) ? next : kind === 'admin-login' ? '/admin/' : '/ctv/';
      }, fail);
    }

    if (kind === 'forgot') {
      busy(true, 'Đang gửi…');
      return OT.api('auth.requestReset', { email: d.email }).then(function () {
        busy(false);
        OT.setMsg(msg, 'Nếu email đã đăng ký, bạn sẽ nhận link đặt lại mật khẩu trong vài phút (kiểm tra cả mục Spam).', 'ok');
      }, fail);
    }
  });
})();
