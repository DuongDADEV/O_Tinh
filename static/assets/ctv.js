// Ô Tính · Dashboard CTV (/ctv/). Chỉ hiển thị dữ liệu của chính CTV; không có thông tin cá nhân của khách.
(function () {
  'use strict';
  var OT = window.OT;
  var h = OT.h;
  var root = document.getElementById('dash');
  var nav = document.getElementById('dash-nav');
  var state = { dash: null };
  var SECTIONS = [
    ['tong-quan', 'Tổng quan'], ['link', 'Link giới thiệu'], ['click', 'Lượt click'], ['don-hang', 'Đơn hàng'],
    ['hoa-hong', 'Hoa hồng'], ['chi-tra', 'Chi trả'], ['tai-khoan', 'Tài khoản'],
  ];

  function current() { var id = location.hash.slice(1); return SECTIONS.some(function (s) { return s[0] === id; }) ? id : 'tong-quan'; }

  function needLogin(err) {
    if (err && err.code === 'UNAUTHORIZED') { location.href = '/ctv/dang-nhap/?next=/ctv/'; return true; }
    return false;
  }

  function buildNav() {
    OT.clear(nav);
    SECTIONS.forEach(function (s) {
      nav.appendChild(h('a', { href: '#' + s[0], class: current() === s[0] ? 'active' : '', 'aria-current': current() === s[0] ? 'page' : null, text: s[1] }));
    });
    nav.appendChild(h('button', { class: 'nav-logout', type: 'button', text: 'Đăng xuất', onclick: function () {
      OT.api('auth.logout').finally(function () { location.href = '/'; });
    } }));
  }

  function head(title, sub) { return h('div', { class: 'dash-head' }, h('h1', { text: title }), sub ? h('p', { class: 'muted', text: sub }) : null); }

  function statusScreen(p) {
    var map = {
      pending: ['Đang chờ duyệt', 'Ô Tính sẽ xem đăng ký của bạn và gửi email khi tài khoản được duyệt. Trong lúc chờ, bạn có thể cập nhật thông tin nhận tiền ở mục Tài khoản.'],
      rejected: ['Đăng ký chưa được duyệt', p.reject_reason ? 'Lý do: ' + p.reject_reason : 'Liên hệ Ô Tính để biết thêm chi tiết.'],
      locked: ['Tài khoản đang tạm khoá', 'Liên hệ Ô Tính qua Zalo để được hỗ trợ.'],
    };
    var m = map[p.status] || ['Tài khoản chưa hoạt động', ''];
    return h('div', null, head('Xin chào, ' + p.full_name),
      h('div', { class: 'card status-card' }, OT.badge(p.status), h('h2', { text: m[0] }), h('p', { text: m[1] }),
        h('p', { class: 'muted' }, 'Mã CTV của bạn: ', h('strong', { text: p.affiliate_code }))));
  }

  function overview(d) {
    var s = d.summary;
    return h('div', null,
      head('Xin chào, ' + d.profile.full_name, 'Mã CTV: ' + d.profile.affiliate_code + (d.affiliate_enabled ? '' : ' · Chương trình Affiliate đang tạm dừng ghi nhận click mới')),
      h('div', { class: 'stats' },
        OT.stat('Lượt click', String(s.clicks)),
        OT.stat('Đơn giới thiệu', String(s.external_orders), OT.money(s.external_revenue) + ' doanh thu', 'ok'),
        OT.stat('Đơn tự mua', String(s.self_orders), OT.money(s.self_revenue) + ' doanh thu', 'info'),
        OT.stat('Khách mới giới thiệu', String(s.external_customers), 'không tính đơn tự mua'),
        OT.stat('Hoa hồng đang chờ', OT.money(s.commission_pending), 'giữ ' + s.hold_days + ' ngày trước khi duyệt', 'warn'),
        OT.stat('Hoa hồng khả dụng', OT.money(s.commission_approved), 'đã duyệt, chờ chi', 'ok'),
        OT.stat('Đã thanh toán', OT.money(s.commission_paid)),
        OT.stat('Dự kiến kỳ tới', OT.money(s.next_payout_estimate), 'chi ngày ' + s.payout_day + ' hằng tháng, tối thiểu ' + OT.money(s.min_payout), 'accent')),
      s.adjustments_open < 0 ? h('div', { class: 'alert warn' }, 'Có khoản thu hồi ' + OT.money(s.adjustments_open) + ' do đơn được hoàn tiền, sẽ trừ vào kỳ chi tới.') : null,
      h('div', { class: 'card' }, h('h2', { text: 'Click 30 ngày qua' }), OT.bars(d.clicks_by_day, 'Số lượt click theo ngày')),
      h('div', { class: 'card' }, h('h2', { text: 'Đơn gần đây' }), ordersTable(d.recent_orders),
        h('a', { href: '#don-hang', class: 'link-more', text: 'Xem tất cả đơn →' })));
  }

  function ordersTable(rows) {
    return OT.table([
      { label: 'Mã đơn', get: function (r) { return r.order_code; } },
      { label: 'Sản phẩm', get: function (r) { return r.product_name; } },
      { label: 'Giá trị', get: function (r) { return OT.money(r.total_amount); }, cls: 'num' },
      { label: 'Loại', get: function (r) { return OT.badge(r.attribution_type); } },
      { label: 'Thanh toán', get: function (r) { return OT.badge(r.payment_status); } },
      { label: 'Giao file', get: function (r) { return OT.badge(r.order_status); } },
      { label: 'Hoa hồng', get: function (r) { return r.commission_amount === null ? '—' : OT.money(r.commission_amount); }, cls: 'num' },
      { label: 'Ngày', get: function (r) { return OT.date(r.created_at); } },
    ], rows, 'Chưa có đơn nào. Hãy chia sẻ link giới thiệu của bạn!');
  }

  // Một link chính (đủ để tính mọi đơn trong thời hạn cookie) + ô chọn để lấy link vào thẳng một mẫu.
  // Danh sách mẫu lấy từ d.links.products nên thêm sản phẩm/combo mới không phải sửa trang này.
  function links(d) {
    var days = d.summary.cookie_days;
    var copyBtn = function (getUrl, label, cls) {
      var b = h('button', { class: 'btn ' + cls, type: 'button', text: label });
      b.addEventListener('click', function () { OT.copyText(getUrl(), b); });
      return b;
    };
    var main = h('div', { class: 'card link-main' },
      h('h2', { text: 'Link chính của bạn' }),
      h('p', { class: 'muted', text: 'Khách bấm link này rồi mua bất kỳ mẫu hay combo nào trong ' + days + ' ngày đều được tính cho bạn.' }),
      h('code', { class: 'link-url', text: d.links.home }),
      copyBtn(function () { return d.links.home; }, 'Sao chép link chính', 'btn-primary'));

    var items = d.links.products || [];
    var single = items.filter(function (p) { return p.url.indexOf('/mua/') === -1; });
    var combos = items.filter(function (p) { return p.url.indexOf('/mua/') !== -1; });
    var opt = function (p) { return h('option', { value: p.url, text: p.code + ' · ' + p.name }); };
    var select = h('select', { id: 'link-pick', class: 'link-pick' },
      single.length ? h('optgroup', { label: 'Mẫu lẻ' }, single.map(opt)) : null,
      combos.length ? h('optgroup', { label: 'Combo' }, combos.map(opt)) : null);
    var out = h('code', { class: 'link-url', text: items.length ? items[0].url : '' });
    select.addEventListener('change', function () { out.textContent = select.value; });
    var pick = items.length ? h('div', { class: 'card' },
      h('h2', { text: 'Link vào thẳng một mẫu (tuỳ chọn)' }),
      h('p', { class: 'muted', text: 'Dùng khi video hoặc bài viết chỉ nói về một mẫu: khách mở ra là thấy ngay mẫu đó. Cách tính hoa hồng giống link chính.' }),
      h('label', { class: 'link-pick-label', for: 'link-pick', text: 'Chọn mẫu' }), select,
      out,
      copyBtn(function () { return select.value; }, 'Sao chép link mẫu này', 'btn-ghost')) : null;

    return h('div', null, head('Link giới thiệu', 'Mã CTV: ' + d.profile.affiliate_code),
      main, pick,
      h('div', { class: 'card' }, h('h2', { text: 'Cách chia sẻ hiệu quả' }),
        h('ul', { class: 'ticks' },
          h('li', { text: 'Gắn link vào video TikTok, bài viết hoặc tin nhắn Zalo giới thiệu mẫu bạn đã dùng thử.' }),
          h('li', { text: 'Khách bấm link rồi mua trong vòng ' + d.summary.cookie_days + ' ngày vẫn được tính cho bạn. Nếu khách bấm link của CTV khác sau đó, đơn tính cho người giới thiệu sau cùng.' }),
          h('li', { text: 'Không spam, không chạy quảng cáo bằng tên thương hiệu Ô Tính khi chưa được đồng ý (xem Điều khoản CTV).' }))));
  }

  function listSection(title, action, filters, renderRows) {
    var box = h('div', null, head(title));
    var body = h('div', { class: 'card' });
    var state2 = { page: 1 };
    var bar = h('div', { class: 'filters-row' }, filters ? filters(function (k, v) { state2[k] = v; state2.page = 1; load(); }) : null);
    box.appendChild(bar);
    box.appendChild(body);
    function load() {
      OT.clear(body).appendChild(OT.loading());
      OT.api(action, state2).then(function (res) {
        OT.clear(body);
        body.appendChild(renderRows(res));
        if (res.size && res.page) { var p = OT.pager(res, function (n) { state2.page = n; load(); }); if (p) body.appendChild(p); }
      }, function (err) { if (!needLogin(err)) OT.clear(body).appendChild(OT.errorBox(err, load)); });
    }
    load();
    return box;
  }

  function rangeSelect(onChange) {
    var sel = h('select', { 'aria-label': 'Khoảng thời gian' },
      [['all', 'Toàn bộ'], ['7d', '7 ngày'], ['30d', '30 ngày'], ['month', 'Tháng này']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    sel.value = 'all';
    sel.addEventListener('change', function () { onChange('range', sel.value); });
    return h('label', { class: 'inline' }, 'Thời gian ', sel);
  }

  function clicksSection() {
    return listSection('Lượt click', 'ctv.clicks', rangeSelect, function (r) {
      return h('div', null, h('div', { class: 'stats' }, OT.stat('Tổng lượt click', String(r.total))),
        OT.bars(r.by_day, 'Click theo ngày'),
        h('h2', { text: 'Theo trang đích' }),
        OT.table([{ label: 'Trang', get: function (x) { return x.page; } }, { label: 'Click', get: function (x) { return String(x.clicks); }, cls: 'num' }], r.by_page, 'Chưa có lượt click.'));
    });
  }

  function ordersSection() {
    return listSection('Đơn hàng', 'ctv.orders', function (on) {
      var sel = h('select', { 'aria-label': 'Loại đơn' }, [['', 'Tất cả'], ['external_referral', 'Đơn giới thiệu'], ['self_purchase', 'Đơn tự mua']]
        .map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
      sel.addEventListener('change', function () { on('attribution_type', sel.value); });
      return [h('label', { class: 'inline' }, 'Loại ', sel), rangeSelect(on)];
    }, function (r) { return ordersTable(r.items); });
  }

  function commissionsSection() {
    return listSection('Hoa hồng', 'ctv.commissions', function (on) {
      var sel = h('select', { 'aria-label': 'Trạng thái' }, [['', 'Tất cả'], ['pending', 'Đang chờ'], ['approved', 'Được duyệt'], ['paid', 'Đã thanh toán'], ['reversed', 'Bị thu hồi']]
        .map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
      sel.addEventListener('change', function () { on('status', sel.value); });
      return h('label', { class: 'inline' }, 'Trạng thái ', sel);
    }, function (r) {
      return OT.table([
        { label: 'Mã đơn', get: function (x) { return x.order_code; } },
        { label: 'Sản phẩm', get: function (x) { return x.product_code; } },
        { label: 'Loại', get: function (x) { return OT.badge(x.attribution_type); } },
        { label: 'Giá trị đơn', get: function (x) { return OT.money(x.order_amount); }, cls: 'num' },
        { label: 'Tỷ lệ', get: function (x) { return OT.pct(x.commission_rate); }, cls: 'num' },
        { label: 'Hoa hồng', get: function (x) { return OT.money(x.commission_amount); }, cls: 'num' },
        { label: 'Điều chỉnh', get: function (x) { return x.adjustments ? OT.money(x.adjustments) : '—'; }, cls: 'num' },
        { label: 'Thực nhận', get: function (x) { return OT.money(x.net_amount); }, cls: 'num strong' },
        { label: 'Trạng thái', get: function (x) { return OT.badge(x.status); } },
        { label: 'Duyệt từ', get: function (x) { return OT.date(x.available_at); } },
      ], r.items, 'Chưa có hoa hồng.');
    });
  }

  function payoutsSection() {
    return listSection('Chi trả', 'ctv.payouts', null, function (r) {
      return OT.table([
        { label: 'Kỳ chi', get: function (x) { return x.payout_code; } },
        { label: 'Số tiền', get: function (x) { return OT.money(x.amount); }, cls: 'num' },
        { label: 'Trạng thái', get: function (x) { return OT.badge(x.status); } },
        { label: 'Mã giao dịch', get: function (x) { return x.transaction_reference || '—'; } },
        { label: 'TK nhận', get: function (x) { return x.bank_account_last4 ? '****' + x.bank_account_last4 : '—'; } },
        { label: 'Ngày chi', get: function (x) { return OT.date(x.paid_at); } },
      ], r.items, 'Chưa có kỳ chi nào.');
    });
  }

  function account(d) {
    var p = d.profile;
    var msg = h('p', { class: 'msg', role: 'status' });
    var bank = h('form', { class: 'card form', autocomplete: 'off' },
      h('h2', { text: 'Thông tin nhận tiền' }),
      h('p', { class: 'muted', text: p.bank_account_last4 ? 'Đang dùng: ' + (p.bank_name || '') + ' · ****' + p.bank_account_last4 + ' · ' + (p.bank_owner || '') : 'Chưa có thông tin nhận tiền.' }),
      h('label', null, 'Ngân hàng', h('input', { name: 'bank_name', required: true, maxlength: 100, value: p.bank_name || '', placeholder: 'Ví dụ: MB Bank' })),
      h('label', null, 'Số tài khoản', h('input', { name: 'bank_account', required: true, inputmode: 'numeric', pattern: '[0-9 ]{6,24}', placeholder: 'Nhập lại đầy đủ để cập nhật' })),
      h('label', null, 'Chủ tài khoản', h('input', { name: 'bank_owner', required: true, maxlength: 100, value: p.bank_owner || '', placeholder: 'VIẾT HOA KHÔNG DẤU' })),
      h('button', { class: 'btn btn-primary', type: 'submit', text: 'Lưu thông tin' }), msg);
    bank.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!bank.reportValidity()) return;
      OT.setMsg(msg, 'Đang lưu…');
      OT.api('ctv.updateBank', OT.formData(bank)).then(function () { OT.toast('Đã lưu thông tin nhận tiền'); load(); }, function (err) { OT.setMsg(msg, err.message, 'err'); });
    });
    return h('div', null, head('Tài khoản'),
      h('div', { class: 'card' }, h('h2', { text: 'Hồ sơ' }),
        h('dl', { class: 'kv' }, h('dt', { text: 'Họ tên' }), h('dd', { text: p.full_name }), h('dt', { text: 'Email' }), h('dd', { text: p.email }),
          h('dt', { text: 'Số điện thoại' }), h('dd', { text: p.phone }), h('dt', { text: 'Mã CTV' }), h('dd', { text: p.affiliate_code }),
          h('dt', { text: 'Trạng thái' }), h('dd', null, OT.badge(p.status))),
        h('p', { class: 'muted', text: 'Muốn đổi họ tên, email hoặc số điện thoại, bạn nhắn Ô Tính qua Zalo.' })),
      bank, passwordForm());
  }

  function passwordForm() {
    var msg = h('p', { class: 'msg', role: 'status' });
    var f = h('form', { class: 'card form' }, h('h2', { text: 'Đổi mật khẩu' }),
      h('label', null, 'Mật khẩu hiện tại', h('input', { name: 'current_password', type: 'password', required: true, autocomplete: 'current-password' })),
      h('label', null, 'Mật khẩu mới (ít nhất 10 ký tự)', h('input', { name: 'new_password', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
      h('label', null, 'Nhập lại mật khẩu mới', h('input', { name: 'new_password_confirm', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
      h('button', { class: 'btn btn-ghost', type: 'submit', text: 'Đổi mật khẩu' }), msg);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!f.reportValidity()) return;
      var d = OT.formData(f);
      if (d.new_password !== d.new_password_confirm) return OT.setMsg(msg, 'Hai mật khẩu mới không khớp.', 'err');
      OT.setMsg(msg, 'Đang đổi…');
      OT.api('auth.changePassword', d).then(function () { f.reset(); OT.setMsg(msg, 'Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.', 'ok'); }, function (err) { OT.setMsg(msg, err.message, 'err'); });
    });
    return f;
  }

  function render() {
    buildNav();
    var d = state.dash;
    OT.clear(root);
    if (!d) return;
    if (d.profile.status !== 'approved') {
      root.appendChild(current() === 'tai-khoan' ? account(d) : statusScreen(d.profile));
      return;
    }
    var id = current();
    var view = { 'tong-quan': overview, 'link': links, 'click': clicksSection, 'don-hang': ordersSection, 'hoa-hong': commissionsSection,
      'chi-tra': payoutsSection, 'tai-khoan': account }[id];
    root.appendChild(view(d));
    root.focus();
  }

  function load() {
    OT.clear(root).appendChild(OT.loading());
    OT.api('ctv.dashboard').then(function (d) { state.dash = d; render(); }, function (err) {
      if (err.code === 'FORBIDDEN') { location.href = '/admin/'; return; }
      if (!needLogin(err)) OT.clear(root).appendChild(OT.errorBox(err, load));
    });
  }

  window.addEventListener('hashchange', render);
  load();
})();
