// Ô Tính · Admin Dashboard (/admin/). Mọi quyền được kiểm tra ở backend; trang này chỉ hiển thị.
(function () {
  'use strict';
  var OT = window.OT;
  var h = OT.h;
  var root = document.getElementById('dash');
  var nav = document.getElementById('dash-nav');
  var me = null;
  var SECTIONS = [
    ['tong-quan', 'Tổng quan'], ['ctv', 'Cộng tác viên'], ['san-pham', 'Sản phẩm & combo'], ['don-hang', 'Đơn hàng'],
    ['hoa-hong', 'Hoa hồng'], ['chi-tra', 'Chi trả'], ['bao-cao', 'Báo cáo'], ['canh-bao', 'Cảnh báo'], ['cau-hinh', 'Cấu hình'], ['nhat-ky', 'Nhật ký'],
  ];
  var RANGES = [['today', 'Hôm nay'], ['7d', '7 ngày'], ['30d', '30 ngày'], ['month', 'Tháng này'], ['all', 'Toàn bộ'], ['custom', 'Tuỳ chọn…']];

  function current() { var id = location.hash.slice(1).split('/')[0]; return SECTIONS.some(function (s) { return s[0] === id; }) ? id : 'tong-quan'; }
  function needLogin(err) {
    if (err && (err.code === 'UNAUTHORIZED' || err.code === 'FORBIDDEN')) { location.href = '/admin/dang-nhap/?next=/admin/'; return true; }
    if (err && err.code === 'MUST_CHANGE_PASSWORD') { mustChange(); return true; }
    return false;
  }
  function head(title, sub, extra) { return h('div', { class: 'dash-head' }, h('div', null, h('h1', { text: title }), sub ? h('p', { class: 'muted', text: sub }) : null), extra || null); }
  function card(title) { var c = h('div', { class: 'card' }); if (title) c.appendChild(h('h2', { text: title })); for (var i = 1; i < arguments.length; i++) { var x = arguments[i]; if (x) c.appendChild(x); } return c; }

  function buildNav() {
    OT.clear(nav);
    SECTIONS.forEach(function (s) {
      nav.appendChild(h('a', { href: '#' + s[0], class: current() === s[0] ? 'active' : '', 'aria-current': current() === s[0] ? 'page' : null, text: s[1] }));
    });
    nav.appendChild(h('button', { class: 'nav-logout', type: 'button', text: 'Đăng xuất', onclick: function () { OT.api('auth.logout').finally(function () { location.href = '/'; }); } }));
  }

  /** Khung dữ liệu: gọi API, hiện loading / lỗi / kết quả. */
  function loader(box, fn) {
    function run() {
      OT.clear(box).appendChild(OT.loading());
      fn().then(function (node) { OT.clear(box).appendChild(node); }, function (err) { if (!needLogin(err)) OT.clear(box).appendChild(OT.errorBox(err, run)); });
    }
    run();
    return run;
  }

  function rangePicker(state, onChange) {
    var sel = h('select', { 'aria-label': 'Khoảng thời gian' }, RANGES.map(function (r) { return h('option', { value: r[0], text: r[1] }); }));
    sel.value = typeof state.range === 'string' ? state.range : 'custom';
    var from = h('input', { type: 'date', 'aria-label': 'Từ ngày', hidden: sel.value !== 'custom' });
    var to = h('input', { type: 'date', 'aria-label': 'Đến ngày', hidden: sel.value !== 'custom' });
    var apply = function () {
      if (sel.value === 'custom') { if (from.value && to.value) { state.range = { kind: 'custom', from: from.value, to: to.value }; onChange(); } }
      else { state.range = sel.value; onChange(); }
    };
    sel.addEventListener('change', function () { from.hidden = to.hidden = sel.value !== 'custom'; apply(); });
    from.addEventListener('change', apply);
    to.addEventListener('change', apply);
    return h('div', { class: 'filters-row' }, h('label', { class: 'inline' }, 'Thời gian ', sel), from, to);
  }

  function act(promise, okText, after) {
    return promise.then(function (r) { OT.toast(okText); if (after) after(r); return r; }, function (err) { if (!needLogin(err)) OT.toast(err.message, 'bad'); });
  }

  // ===================== Tổng quan =====================
  function overview() {
    var state = { range: '30d' };
    var box = h('div');
    var reload;
    var wrap = h('div', null, head('Tổng quan', null, rangePicker(state, function () { reload(); })), box);
    reload = loader(box, function () {
      return OT.api('admin.dashboard', { range: state.range }).then(function (d) {
        return h('div', null,
          d.env !== 'production' ? h('div', { class: 'alert warn', text: 'Môi trường: ' + d.env.toUpperCase() + ' · DATA_MODE=' + d.data_mode }) : null,
          !d.affiliate_enabled ? h('div', { class: 'alert info', text: 'Affiliate đang TẮT: click và đơn mới không được tính cho CTV (bật ở mục Cấu hình).' }) : null,
          h('div', { class: 'stats' },
            OT.stat('Tổng doanh thu', OT.money(d.revenue_total), 'đã trừ hoàn tiền', 'accent'),
            OT.stat('Doanh thu tháng này', OT.money(d.revenue_month)),
            OT.stat('Doanh thu trong kỳ', OT.money(d.revenue_range)),
            OT.stat('Đơn trong kỳ', String(d.orders_total), d.orders_paid + ' đã trả · ' + d.orders_pending + ' chờ'),
            OT.stat('Giao file lỗi', String(d.orders_delivery_failed), 'cần gửi lại', d.orders_delivery_failed ? 'bad' : ''),
            OT.stat('CTV hoạt động', String(d.affiliates_active), d.affiliates_pending + ' chờ duyệt', d.affiliates_pending ? 'warn' : ''),
            OT.stat('Lượt click', String(d.clicks)),
            OT.stat('Hoa hồng phát sinh', OT.money(d.commission_total)),
            OT.stat('Hoa hồng chờ duyệt', OT.money(d.commission_pending), null, 'warn'),
            OT.stat('Hoa hồng đã chi', OT.money(d.commission_paid)),
            OT.stat('Cần thanh toán', OT.money(d.payable), 'số dư CTV đã duyệt'),
            OT.stat('Cảnh báo mở', String(d.risks_open), null, d.risks_open ? 'bad' : ''),
            OT.stat('Hạn mức mail còn', String(d.mail_quota), 'hôm nay')),
          card('Doanh thu theo nguồn (trong kỳ)', h('div', { class: 'stats' },
            OT.stat('Giới thiệu bên ngoài', OT.money(d.revenue_external), null, 'ok'),
            OT.stat('CTV tự mua', OT.money(d.revenue_self), null, 'info'),
            OT.stat('Không qua Affiliate', OT.money(d.revenue_none)))),
          card('Đơn đã trả theo ngày', OT.bars(d.orders_by_day, 'Đơn đã thanh toán theo ngày')));
      });
    });
    return wrap;
  }

  // ===================== Cộng tác viên =====================
  function affiliates() {
    var state = { page: 1, status: '', q: '' };
    var box = h('div');
    var reload;
    var sel = h('select', { 'aria-label': 'Trạng thái' }, [['', 'Tất cả'], ['pending', 'Chờ duyệt'], ['approved', 'Đang hoạt động'], ['locked', 'Đã khoá'], ['rejected', 'Từ chối']]
      .map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    var q = h('input', { type: 'search', placeholder: 'Tìm mã, tên, email, SĐT', 'aria-label': 'Tìm CTV' });
    sel.addEventListener('change', function () { state.status = sel.value; state.page = 1; reload(); });
    q.addEventListener('change', function () { state.q = q.value; state.page = 1; reload(); });
    reload = loader(box, function () {
      return OT.api('admin.affiliates.list', state).then(function (res) {
        return h('div', null, OT.table([
          { label: 'Mã CTV', get: function (r) { return r.affiliate_code; } },
          { label: 'Họ tên', get: function (r) { return r.full_name; } },
          { label: 'Email', get: function (r) { return r.email; } },
          { label: 'SĐT', get: function (r) { return r.phone; } },
          { label: 'Đăng ký', get: function (r) { return OT.date(r.created_at); } },
          { label: 'Trạng thái', get: function (r) { return OT.badge(r.status); } },
          { label: 'Click', get: function (r) { return String(r.clicks); }, cls: 'num' },
          { label: 'Đơn', get: function (r) { return String(r.orders); }, cls: 'num' },
          { label: 'Doanh thu', get: function (r) { return OT.money(r.revenue); }, cls: 'num' },
          { label: 'Hoa hồng', get: function (r) { return OT.money(r.commission); }, cls: 'num' },
          { label: '', get: function (r) { return h('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Chi tiết', onclick: function () { affiliateDetail(r.id, reload); } }); } },
        ], res.items, 'Chưa có CTV nào.'), OT.pager(res, function (n) { state.page = n; reload(); }));
      });
    });
    return h('div', null, head('Cộng tác viên'), h('div', { class: 'filters-row' }, h('label', { class: 'inline' }, 'Trạng thái ', sel), q), card(null, box));
  }

  function affiliateDetail(id, reloadList) {
    var panel = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
    var inner = h('div', { class: 'modal-card wide' });
    panel.appendChild(inner);
    panel.addEventListener('click', function (e) { if (e.target === panel) panel.remove(); });
    document.body.appendChild(panel);
    var refresh = function () { reloadList(); render(); };
    function render() {
      loader(inner, function () {
        return OT.api('admin.affiliates.get', { id: id }).then(function (d) {
          var p = d.profile;
          var actions = h('div', { class: 'actions' });
          var doAct = function (action, title, needReason, okText) {
            return function () {
              OT.confirmBox(title, 'CTV ' + p.affiliate_code + ' · ' + p.full_name, needReason ? [{ name: 'reason', label: 'Lý do', type: 'textarea', required: true }] : [], okText)
                .then(function (v) { if (v) act(OT.api(action, { id: p.id, reason: v.reason }), 'Đã cập nhật', refresh); });
            };
          };
          if (p.status === 'pending' || p.status === 'rejected') actions.appendChild(h('button', { class: 'btn btn-primary', type: 'button', text: 'Duyệt', onclick: doAct('admin.affiliates.approve', 'Duyệt CTV?', false, 'Duyệt') }));
          if (p.status === 'pending') actions.appendChild(h('button', { class: 'btn btn-ghost', type: 'button', text: 'Từ chối', onclick: doAct('admin.affiliates.reject', 'Từ chối đăng ký?', true, 'Từ chối') }));
          if (p.status === 'approved' || p.status === 'pending') actions.appendChild(h('button', { class: 'btn btn-ghost danger', type: 'button', text: 'Khoá', onclick: doAct('admin.affiliates.lock', 'Khoá CTV? Mọi phiên đăng nhập sẽ bị thu hồi.', true, 'Khoá') }));
          if (p.status === 'locked') actions.appendChild(h('button', { class: 'btn btn-ghost', type: 'button', text: 'Mở khoá', onclick: doAct('admin.affiliates.unlock', 'Mở khoá CTV?', false, 'Mở khoá') }));
          actions.appendChild(h('button', { class: 'btn btn-ghost', type: 'button', text: 'Tỷ lệ riêng', onclick: function () {
            OT.confirmBox('Tỷ lệ hoa hồng riêng', 'Để trống = dùng mặc định. Nhập dạng thập phân, ví dụ 0.35 = 35%.', [
              { name: 'rate_single_override', label: 'Mẫu lẻ', type: 'number', step: '0.01', min: '0', value: p.rate_single_override === null ? '' : p.rate_single_override },
              { name: 'rate_combo_override', label: 'Combo', type: 'number', step: '0.01', min: '0', value: p.rate_combo_override === null ? '' : p.rate_combo_override },
            ], 'Lưu').then(function (v) { if (v) act(OT.api('admin.affiliates.setRates', { id: p.id, rate_single_override: v.rate_single_override, rate_combo_override: v.rate_combo_override }), 'Đã lưu tỷ lệ', refresh); });
          } }));
          actions.appendChild(h('button', { class: 'btn btn-ghost', type: 'button', text: 'Đóng', onclick: function () { panel.remove(); } }));
          return h('div', null,
            h('h2', null, p.full_name + ' ', OT.badge(p.status)),
            h('dl', { class: 'kv' },
              h('dt', { text: 'Mã CTV' }), h('dd', { text: p.affiliate_code }), h('dt', { text: 'Email' }), h('dd', { text: p.email }),
              h('dt', { text: 'SĐT' }), h('dd', { text: p.phone }), h('dt', { text: 'Đăng ký' }), h('dd', { text: OT.date(p.created_at, true) }),
              h('dt', { text: 'Ngân hàng' }), h('dd', { text: [p.bank_name, d.bank_account, p.bank_owner].filter(Boolean).join(' · ') || 'Chưa có' }),
              h('dt', { text: 'Tỷ lệ riêng' }), h('dd', { text: 'Lẻ ' + OT.pct(p.rate_single_override) + ' · Combo ' + OT.pct(p.rate_combo_override) }),
              p.reject_reason ? h('dt', { text: 'Lý do' }) : null, p.reject_reason ? h('dd', { text: p.reject_reason }) : null),
            actions,
            h('h3', { text: 'Đơn hàng' }),
            OT.table([
              { label: 'Mã đơn', get: function (o) { return o.order_code; } }, { label: 'SP', get: function (o) { return o.product_code; } },
              { label: 'Giá trị', get: function (o) { return OT.money(o.total_amount); }, cls: 'num' }, { label: 'Loại', get: function (o) { return OT.badge(o.attribution_type); } },
              { label: 'Thanh toán', get: function (o) { return OT.badge(o.payment_status); } },
              { label: 'Hoa hồng', get: function (o) { return o.commission_amount === null ? '—' : OT.money(o.commission_amount); }, cls: 'num' },
              { label: 'HH', get: function (o) { return o.commission_status ? OT.badge(o.commission_status) : '—'; } },
            ], d.orders, 'Chưa có đơn.'),
            h('h3', { text: 'Chi trả' }),
            OT.table([{ label: 'Kỳ', get: function (x) { return x.payout_code; } }, { label: 'Số tiền', get: function (x) { return OT.money(x.amount); }, cls: 'num' },
              { label: 'Trạng thái', get: function (x) { return OT.badge(x.status); } }, { label: 'Mã GD', get: function (x) { return x.transaction_reference; } }], d.payouts, 'Chưa có.'),
            h('h3', { text: 'Cảnh báo' }),
            OT.table([{ label: 'Ngày', get: function (x) { return x.window_date; } }, { label: 'Luật', get: function (x) { return x.rule_code; } },
              { label: 'Số đơn', get: function (x) { return String(x.order_count); } }, { label: 'Trạng thái', get: function (x) { return OT.badge(x.status); } }], d.risks, 'Không có cảnh báo.'));
        });
      });
    }
    render();
  }

  // ===================== Sản phẩm & combo =====================
  function products() {
    var box = h('div');
    var reload = loader(box, function () {
      return Promise.all([OT.api('admin.products.list'), fetch('/catalog.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return { items: [] }; })])
        .then(function (res) {
          var list = res[0], site = {};
          (res[1].items || []).forEach(function (x) { site[x.code] = x; });
          var diffs = list.filter(function (p) { return site[p.product_code] && Number(site[p.product_code].price) !== Number(p.price); });
          return h('div', null,
            diffs.length ? h('div', { class: 'alert bad' }, 'Lệch giá giữa website và giá thu tiền: ' + diffs.map(function (p) { return p.product_code + ' (web ' + OT.money(site[p.product_code].price) + ' · thu ' + OT.money(p.price) + ')'; }).join(', ') +
              '. Khách đang thấy một giá nhưng trả giá khác. Dùng "Đồng bộ giá từ website" sau khi đã build website với giá đúng.') : h('div', { class: 'alert ok', text: 'Giá thu tiền khớp giá trên website.' }),
            OT.table([
              { label: 'Mã', get: function (p) { return p.product_code; } }, { label: 'Tên', get: function (p) { return p.name; } },
              { label: 'Loại', get: function (p) { return p.product_type === 'combo' ? 'Combo' : 'Mẫu lẻ'; } },
              { label: 'Giá bán', get: function (p) { return OT.money(p.price); }, cls: 'num' }, { label: 'Giá gốc', get: function (p) { return OT.money(p.original_price); }, cls: 'num' },
              { label: 'Trạng thái', get: function (p) { return OT.badge(p.status); } }, { label: 'Hoa hồng riêng', get: function (p) { return OT.pct(p.commission_rate_override); } },
              { label: 'Thành phần', get: function (p) { return p.items.join(', ') || (p.has_delivery_url ? 'Có link giao' : 'THIẾU link giao'); } },
              { label: '', get: function (p) { return h('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Sửa', onclick: function () { editProduct(p, reload); } }); } },
            ], list),
            h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', type: 'button', text: 'Đồng bộ giá từ website', onclick: function () { syncPrices(reload); } })));
        });
    });
    return h('div', null, head('Sản phẩm & combo', 'Giá bán chỉ đổi qua data/products.json + build website, rồi bấm "Đồng bộ giá từ website". Không sửa giá thu tiền riêng lẻ.'), card(null, box));
  }

  function editProduct(p, reload) {
    var fields = [
      { name: 'status', label: 'Trạng thái', type: 'select', options: [['selling', 'Đang bán'], ['coming_soon', 'Sắp có'], ['draft', 'Nháp'], ['hidden', 'Ẩn']], value: p.status },
      { name: 'original_price', label: 'Giá gốc (giá gạch, VNĐ)', type: 'number', min: '0', value: p.original_price === null ? '' : p.original_price },
      { name: 'commission_rate_override', label: 'Tỷ lệ hoa hồng riêng (để trống = mặc định)', type: 'number', step: '0.01', min: '0', value: p.commission_rate_override === null ? '' : p.commission_rate_override },
    ];
    if (p.product_type === 'combo') fields.push({ name: 'items', label: 'Thành phần, đúng thứ tự giao (mã cách nhau dấu phẩy)', value: p.items.join(',') });
    OT.confirmBox('Sửa ' + p.product_code, p.name + ' · giá bán ' + OT.money(p.price), fields, 'Lưu').then(function (v) {
      if (!v) return;
      var data = { product_code: p.product_code, status: v.status, original_price: v.original_price, commission_rate_override: v.commission_rate_override };
      if (p.product_type === 'combo') data.items = v.items.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      act(OT.api(p.product_type === 'combo' ? 'admin.combos.update' : 'admin.products.update', data), 'Đã lưu ' + p.product_code, reload);
    });
  }

  function syncPrices(reload) {
    OT.api('admin.products.syncPrices', { apply: false }).then(function (r) {
      var prices = r.diffs.filter(function (d) { return d.field === 'price'; });
      if (!prices.length) { OT.toast('Giá đã khớp website.'); return; }
      OT.confirmBox('Áp dụng giá từ website?', prices.map(function (d) { return d.code + ': ' + OT.money(d.sheet) + ' → ' + OT.money(d.site); }).join(' · '), [], 'Áp dụng')
        .then(function (v) { if (v) act(OT.api('admin.products.syncPrices', { apply: true }), 'Đã đồng bộ giá', reload); });
    }, function (err) { if (!needLogin(err)) OT.toast(err.message, 'bad'); });
  }

  // ===================== Đơn hàng =====================
  function orders() {
    var state = { page: 1, range: '30d', payment_status: '', attribution_type: '', q: '', include_test: false };
    var box = h('div');
    var reload;
    var ps = h('select', { 'aria-label': 'Thanh toán' }, [['', 'Mọi trạng thái'], ['paid', 'Đã trả'], ['pending', 'Chờ trả'], ['refunded', 'Đã hoàn'], ['partially_refunded', 'Hoàn một phần'], ['expired', 'Hết hạn'], ['cancelled', 'Đã huỷ'], ['failed', 'Lỗi']]
      .map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    var at = h('select', { 'aria-label': 'Nguồn' }, [['', 'Mọi nguồn'], ['external_referral', 'Giới thiệu'], ['self_purchase', 'Tự mua'], ['none', 'Không CTV']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    var q = h('input', { type: 'search', placeholder: 'Mã đơn, email, mã GD', 'aria-label': 'Tìm đơn' });
    var test = h('input', { type: 'checkbox', 'aria-label': 'Hiện đơn thử' });
    ps.addEventListener('change', function () { state.payment_status = ps.value; state.page = 1; reload(); });
    at.addEventListener('change', function () { state.attribution_type = at.value; state.page = 1; reload(); });
    q.addEventListener('change', function () { state.q = q.value; state.page = 1; reload(); });
    test.addEventListener('change', function () { state.include_test = test.checked; state.page = 1; reload(); });
    reload = loader(box, function () {
      return OT.api('admin.orders.list', state).then(function (res) {
        return h('div', null, OT.table([
          { label: 'Mã đơn', get: function (o) { return o.order_code; } }, { label: 'Thời gian', get: function (o) { return OT.date(o.created_at, true); } },
          { label: 'SP', get: function (o) { return o.product_code; } }, { label: 'Giá trị', get: function (o) { return OT.money(o.total_amount); }, cls: 'num' },
          { label: 'Thanh toán', get: function (o) { return OT.badge(o.payment_status); } }, { label: 'Giao file', get: function (o) { return OT.badge(o.order_status); } },
          { label: 'CTV', get: function (o) { return o.affiliate_id ? '#' + o.affiliate_id : '—'; } }, { label: 'Nguồn', get: function (o) { return OT.badge(o.attribution_type); } },
          { label: 'Mã GD', get: function (o) { return o.transaction_reference; } }, { label: 'Thử', get: function (o) { return o.is_test ? 'Có' : ''; } },
          { label: '', get: function (o) { return h('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Chi tiết', onclick: function () { orderDetail(o.id, reload); } }); } },
        ], res.items, 'Không có đơn trong khoảng này.'), OT.pager(res, function (n) { state.page = n; reload(); }));
      });
    });
    return h('div', null, head('Đơn hàng'),
      rangePicker(state, function () { state.page = 1; reload(); }),
      h('div', { class: 'filters-row' }, ps, at, q, h('label', { class: 'inline' }, test, ' Hiện đơn thử')),
      card(null, box));
  }

  function orderDetail(id, reloadList) {
    var panel = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
    var inner = h('div', { class: 'modal-card wide' });
    panel.appendChild(inner);
    panel.addEventListener('click', function (e) { if (e.target === panel) panel.remove(); });
    document.body.appendChild(panel);
    function render() {
      loader(inner, function () {
        return OT.api('admin.orders.get', { id: id }).then(function (d) {
          var o = d.order;
          var refresh = function () { reloadList(); render(); };
          var actions = h('div', { class: 'actions' });
          if (o.payment_status === 'paid' || o.payment_status === 'partially_refunded') {
            actions.appendChild(h('button', { class: 'btn btn-ghost', type: 'button', text: 'Gửi lại email giao hàng', onclick: function () {
              OT.confirmBox('Gửi lại email?', 'Tới ' + o.buyer_email, [], 'Gửi').then(function (v) { if (v) act(OT.api('admin.orders.resendMail', { id: o.id }), 'Đã gửi lại', refresh); });
            } }));
            actions.appendChild(h('button', { class: 'btn btn-ghost danger', type: 'button', text: 'Ghi nhận hoàn tiền', onclick: function () {
              OT.confirmBox('Hoàn tiền đơn #' + o.order_code, 'Ghi nhận sau khi bạn đã/ sẽ chuyển trả cho khách. Hoa hồng CTV được điều chỉnh tự động khi trạng thái là "Đã hoàn".', [
                { name: 'amount', label: 'Số tiền hoàn (VNĐ)', type: 'number', min: '1', required: true, value: o.total_amount },
                { name: 'status', label: 'Trạng thái', type: 'select', options: [['requested', 'Yêu cầu (chưa chuyển)'], ['done', 'Đã chuyển trả']] },
                { name: 'bank_reference', label: 'Mã giao dịch hoàn (nếu có)' },
                { name: 'reason', label: 'Lý do', type: 'textarea', required: true },
              ], 'Ghi nhận').then(function (v) { if (v) act(OT.api('admin.orders.refund', { order_id: o.id, amount: v.amount, status: v.status, bank_reference: v.bank_reference, reason: v.reason }), 'Đã ghi nhận hoàn tiền', refresh); });
            } }));
          }
          actions.appendChild(h('button', { class: 'btn btn-ghost', type: 'button', text: 'Đóng', onclick: function () { panel.remove(); } }));
          return h('div', null,
            h('h2', null, 'Đơn #' + o.order_code + ' ', OT.badge(o.payment_status), ' ', OT.badge(o.order_status)),
            h('dl', { class: 'kv' },
              h('dt', { text: 'Sản phẩm' }), h('dd', { text: o.product_code + ' · ' + o.product_name }),
              h('dt', { text: 'Số tiền' }), h('dd', { text: OT.money(o.total_amount) }),
              h('dt', { text: 'Khách' }), h('dd', { text: [o.buyer_name, o.buyer_email, o.buyer_phone].filter(Boolean).join(' · ') }),
              h('dt', { text: 'Nhận khuyến mãi' }), h('dd', { text: o.marketing_opt_in ? 'Có' : 'Không' }),
              h('dt', { text: 'Nguồn' }), h('dd', null, OT.badge(o.attribution_type), o.affiliate_id ? ' CTV #' + o.affiliate_id + ' · tỷ lệ chốt ' + OT.pct(o.commission_rate_snapshot) : ''),
              h('dt', { text: 'Tạo lúc' }), h('dd', { text: OT.date(o.created_at, true) }),
              h('dt', { text: 'Trả lúc' }), h('dd', { text: OT.date(o.paid_at, true) + (o.transaction_reference ? ' · mã GD ' + o.transaction_reference : '') + (o.counter_account_masked ? ' · TK ' + o.counter_account_masked : '') }),
              h('dt', { text: 'Giao file' }), h('dd', { text: OT.date(o.delivered_at, true) + ' · ' + o.delivery_attempts + ' lần' }),
              o.last_error ? h('dt', { text: 'Ghi chú' }) : null, o.last_error ? h('dd', { text: o.last_error }) : null),
            actions,
            d.commission ? h('div', null, h('h3', { text: 'Hoa hồng' }), h('p', null, OT.money(d.commission.commission_amount) + ' · ', OT.badge(d.commission.status), ' · duyệt từ ' + OT.date(d.commission.available_at))) : null,
            h('h3', { text: 'Hoàn tiền' }),
            OT.table([
              { label: 'Số tiền', get: function (r) { return OT.money(r.amount); }, cls: 'num' }, { label: 'Trạng thái', get: function (r) { return OT.badge(r.status); } },
              { label: 'Lý do', get: function (r) { return r.reason; } }, { label: 'Ngày', get: function (r) { return OT.date(r.created_at, true); } },
              { label: '', get: function (r) {
                if (r.status !== 'requested') return '';
                return h('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Cập nhật', onclick: function () {
                  OT.confirmBox('Cập nhật hoàn tiền', OT.money(r.amount), [{ name: 'status', label: 'Kết quả', type: 'select', options: [['done', 'Đã chuyển trả'], ['rejected', 'Từ chối']] }, { name: 'bank_reference', label: 'Mã giao dịch hoàn' }], 'Lưu')
                    .then(function (v) { if (v) act(OT.api('admin.orders.refund', { refund_id: r.id, status: v.status, bank_reference: v.bank_reference }), 'Đã cập nhật', refresh); });
                } });
              } },
            ], d.refunds, 'Chưa có.'),
            h('h3', { text: 'Lịch sử thanh toán (webhook/đối soát)' }),
            OT.table([{ label: 'Kết quả', get: function (e) { return e.result; } }, { label: 'Chữ ký', get: function (e) { return e.signature_valid ? 'Hợp lệ' : 'SAI'; } },
              { label: 'Lúc', get: function (e) { return OT.date(e.received_at, true); } }], d.events, 'Chưa có.'));
        });
      });
    }
    render();
  }

  // ===================== Hoa hồng =====================
  function commissions() {
    var state = { page: 1, status: '' };
    var box = h('div');
    var reload;
    var sel = h('select', { 'aria-label': 'Trạng thái' }, [['', 'Tất cả'], ['pending', 'Đang chờ'], ['approved', 'Được duyệt'], ['paid', 'Đã chi'], ['reversed', 'Bị thu hồi']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    sel.addEventListener('change', function () { state.status = sel.value; state.page = 1; reload(); });
    reload = loader(box, function () {
      return OT.api('admin.commissions.list', state).then(function (res) {
        return h('div', null, OT.table([
          { label: 'CTV', get: function (c) { return c.affiliate_code; } }, { label: 'Đơn', get: function (c) { return c.order_code; } },
          { label: 'Nguồn', get: function (c) { return OT.badge(c.attribution_type); } }, { label: 'Giá trị đơn', get: function (c) { return OT.money(c.order_amount); }, cls: 'num' },
          { label: 'Tỷ lệ', get: function (c) { return OT.pct(c.commission_rate); }, cls: 'num' }, { label: 'Hoa hồng', get: function (c) { return OT.money(c.commission_amount); }, cls: 'num' },
          { label: 'Clawback', get: function (c) { return c.adjustments ? OT.money(c.adjustments) : '—'; }, cls: 'num' },
          { label: 'Trạng thái', get: function (c) { return OT.badge(c.status); } }, { label: 'Duyệt từ', get: function (c) { return OT.date(c.available_at); } },
          { label: '', get: function (c) {
            if (c.status !== 'pending' && !(c.status === 'approved' && !c.payout_id)) return c.reversal_reason || '';
            return h('button', { class: 'btn btn-ghost btn-sm danger', type: 'button', text: 'Đảo', onclick: function () {
              OT.confirmBox('Đảo hoa hồng?', c.affiliate_code + ' · đơn ' + c.order_code + ' · ' + OT.money(c.commission_amount), [{ name: 'reason', label: 'Lý do', type: 'textarea', required: true }], 'Đảo')
                .then(function (v) { if (v) act(OT.api('admin.commissions.reverse', { id: c.id, reason: v.reason }), 'Đã đảo hoa hồng', reload); });
            } });
          } },
        ], res.items, 'Chưa có hoa hồng.'), OT.pager(res, function (n) { state.page = n; reload(); }));
      });
    });
    return h('div', null, head('Hoa hồng'), h('div', { class: 'filters-row' }, h('label', { class: 'inline' }, 'Trạng thái ', sel)), card(null, box));
  }

  // ===================== Chi trả =====================
  function payouts() {
    var preBox = h('div'), listBox = h('div');
    var reloadPre, reloadList;
    var reloadAll = function () { reloadPre(); reloadList(); };
    reloadPre = loader(preBox, function () {
      return OT.api('admin.payouts.preview').then(function (d) {
        var eligible = d.rows.filter(function (r) { return r.eligible; });
        return h('div', null,
          h('p', { class: 'muted', text: 'Kỳ chi ngày ' + d.payout_day + ' hằng tháng · tối thiểu ' + OT.money(d.min_payout) + '. Hệ thống KHÔNG tự chuyển tiền: bạn chuyển khoản thủ công rồi nhập mã giao dịch.' }),
          OT.table([
            { label: 'CTV', get: function (r) { return r.affiliate_code + ' · ' + r.full_name; } },
            { label: 'Hoa hồng duyệt', get: function (r) { return OT.money(r.approved); }, cls: 'num' }, { label: 'Clawback', get: function (r) { return OT.money(r.adjustments); }, cls: 'num' },
            { label: 'Thực chi', get: function (r) { return OT.money(r.net); }, cls: 'num strong' },
            { label: 'Ngân hàng', get: function (r) { return [r.bank_name, r.bank_account, r.bank_owner].filter(Boolean).join(' · ') || '—'; } },
            { label: 'Đủ điều kiện', get: function (r) { return r.eligible ? OT.badge('approved') : h('span', { class: 'muted', text: r.reason }); } },
          ], d.rows, 'Không có số dư nào cần chi.'),
          eligible.length ? h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', text: 'Tạo nháp kỳ chi (' + eligible.length + ' CTV)', onclick: function () {
            OT.confirmBox('Tạo nháp kỳ chi?', 'Tổng ' + OT.money(eligible.reduce(function (s, r) { return s + r.net; }, 0)) + ' cho ' + eligible.length + ' CTV. Các hoa hồng sẽ bị khoá vào kỳ chi này.', [], 'Tạo nháp')
              .then(function (v) { if (v) act(OT.api('admin.payouts.create', {}), 'Đã tạo nháp', reloadAll); });
          } })) : null);
      });
    });
    reloadList = loader(listBox, function () {
      return OT.api('admin.payouts.list', { page: 1, size: 50 }).then(function (res) {
        return OT.table([
          { label: 'Kỳ chi', get: function (p) { return p.payout_code; } }, { label: 'CTV', get: function (p) { return p.affiliate_code; } },
          { label: 'Số tiền', get: function (p) { return OT.money(p.amount); }, cls: 'num' },
          { label: 'Chuyển tới', get: function (p) { return [p.bank_name, p.bank_account, p.bank_owner].filter(Boolean).join(' · '); } },
          { label: 'Trạng thái', get: function (p) { return OT.badge(p.status); } }, { label: 'Mã GD', get: function (p) { return p.transaction_reference; } },
          { label: '', get: function (p) {
            var box = h('div', { class: 'btn-group' });
            if (p.status === 'draft') box.appendChild(h('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Duyệt', onclick: function () {
              OT.confirmBox('Duyệt kỳ chi ' + p.payout_code + '?', OT.money(p.amount), [], 'Duyệt').then(function (v) { if (v) act(OT.api('admin.payouts.approve', { id: p.id }), 'Đã duyệt', reloadAll); });
            } }));
            if (p.status === 'approved') box.appendChild(h('button', { class: 'btn btn-primary btn-sm', type: 'button', text: 'Đã chuyển khoản', onclick: function () {
              OT.confirmBox('Xác nhận đã chuyển ' + OT.money(p.amount) + '?', 'Tới ' + [p.bank_name, p.bank_account, p.bank_owner].join(' · '), [
                { name: 'transaction_reference', label: 'Mã giao dịch ngân hàng', required: true }, { name: 'note', label: 'Ghi chú' }], 'Xác nhận')
                .then(function (v) { if (v) act(OT.api('admin.payouts.markPaid', { id: p.id, transaction_reference: v.transaction_reference, note: v.note }), 'Đã ghi nhận chi trả', reloadAll); });
            } }));
            if (p.status === 'draft' || p.status === 'approved') box.appendChild(h('button', { class: 'btn btn-ghost btn-sm danger', type: 'button', text: 'Huỷ', onclick: function () {
              OT.confirmBox('Huỷ kỳ chi?', 'Hoa hồng sẽ được nhả ra để chi kỳ sau.', [{ name: 'note', label: 'Lý do' }], 'Huỷ kỳ chi').then(function (v) { if (v) act(OT.api('admin.payouts.cancel', { id: p.id, note: v.note }), 'Đã huỷ', reloadAll); });
            } }));
            return box;
          } },
        ], res.items, 'Chưa có kỳ chi.');
      });
    });
    return h('div', null, head('Chi trả hoa hồng'), card('Xem trước số dư', preBox), card('Các kỳ chi', listBox));
  }

  // ===================== Báo cáo =====================
  function reports() {
    var state = { range: '30d', group_by: 'affiliate' };
    var box = h('div');
    var data = null;
    var reload;
    var g = h('select', { 'aria-label': 'Nhóm theo' }, [['affiliate', 'Theo CTV'], ['product', 'Theo sản phẩm/combo'], ['attribution', 'Theo nguồn']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    g.addEventListener('change', function () { state.group_by = g.value; reload(); });
    reload = loader(box, function () {
      return OT.api('admin.reports.summary', state).then(function (d) {
        data = d;
        var keyLabel = function (k) { return OT.LABELS[k] && state.group_by === 'attribution' ? OT.LABELS[k] : k; };
        return OT.table([
          { label: state.group_by === 'affiliate' ? 'CTV' : state.group_by === 'product' ? 'Sản phẩm' : 'Nguồn', get: function (r) { return keyLabel(r.key); } },
          { label: 'Click', get: function (r) { return String(r.clicks); }, cls: 'num' },
          { label: 'Chuyển đổi', get: function (r) { return r.conversion_rate === null ? '—' : r.conversion_rate + '%'; }, cls: 'num' },
          { label: 'Đơn', get: function (r) { return String(r.orders); }, cls: 'num' },
          { label: 'Giới thiệu', get: function (r) { return r.orders_external + ' · ' + OT.money(r.revenue_external); }, cls: 'num' },
          { label: 'Tự mua', get: function (r) { return r.orders_self + ' · ' + OT.money(r.revenue_self); }, cls: 'num' },
          { label: 'Doanh thu', get: function (r) { return OT.money(r.revenue); }, cls: 'num' },
          { label: 'Hoa hồng', get: function (r) { return OT.money(r.commission); }, cls: 'num' },
          { label: 'LN trước CP khác', get: function (r) { return OT.money(r.gross_profit); }, cls: 'num strong' },
        ], d.rows, 'Không có dữ liệu trong khoảng này.');
      });
    });
    var exportBtn = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Xuất CSV', onclick: function () {
      if (!data) return;
      OT.csv('otinh-bao-cao-' + state.group_by + '.csv',
        ['Nhóm', 'Click', 'Chuyển đổi %', 'Đơn', 'Đơn giới thiệu', 'Doanh thu giới thiệu', 'Đơn tự mua', 'Doanh thu tự mua', 'Doanh thu', 'Hoa hồng', 'LN trước chi phí khác'],
        data.rows.map(function (r) { return [r.key, r.clicks, r.conversion_rate, r.orders, r.orders_external, r.revenue_external, r.orders_self, r.revenue_self, r.revenue, r.commission, r.gross_profit]; }));
    } });
    return h('div', null, head('Báo cáo', 'Chuyển đổi chỉ tính đơn giới thiệu bên ngoài trên tổng click. Lợi nhuận = doanh thu (đã trừ hoàn) − hoa hồng, trước các chi phí khác.'),
      rangePicker(state, function () { reload(); }), h('div', { class: 'filters-row' }, h('label', { class: 'inline' }, 'Nhóm ', g), exportBtn), card(null, box));
  }

  // ===================== Cảnh báo =====================
  function risks() {
    var state = { page: 1, status: 'open' };
    var box = h('div');
    var reload;
    var sel = h('select', { 'aria-label': 'Trạng thái' }, [['open', 'Chưa xem'], ['', 'Tất cả'], ['reviewed_ok', 'Bình thường'], ['reviewed_suspicious', 'Đáng ngờ'], ['dismissed', 'Bỏ qua']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    sel.addEventListener('change', function () { state.status = sel.value; state.page = 1; reload(); });
    reload = loader(box, function () {
      return OT.api('admin.risk.list', state).then(function (res) {
        return h('div', null, OT.table([
          { label: 'CTV', get: function (r) { return r.affiliate_code; } }, { label: 'Luật', get: function (r) { return r.rule_code; } },
          { label: 'IP (băm)', get: function (r) { return r.ip_hash; } }, { label: 'Ngày', get: function (r) { return r.window_date; } },
          { label: 'Số đơn', get: function (r) { return String(r.order_count); }, cls: 'num' }, { label: 'Mã đơn', get: function (r) { return r.order_codes.join(', '); } },
          { label: 'Trạng thái', get: function (r) { return OT.badge(r.status); } }, { label: 'Ghi chú', get: function (r) { return r.review_note; } },
          { label: '', get: function (r) {
            return h('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Kết luận', onclick: function () {
              OT.confirmBox('Kết luận kiểm tra', 'IP dùng chung (văn phòng, trường học, mạng di động) KHÔNG phải bằng chứng gian lận. Hệ thống không tự khoá CTV hay huỷ hoa hồng.', [
                { name: 'status', label: 'Kết luận', type: 'select', options: [['reviewed_ok', 'Bình thường'], ['reviewed_suspicious', 'Đáng ngờ (xử lý tay)'], ['dismissed', 'Bỏ qua']] },
                { name: 'note', label: 'Ghi chú', type: 'textarea', required: true }], 'Lưu').then(function (v) { if (v) act(OT.api('admin.risk.review', { id: r.id, status: v.status, note: v.note }), 'Đã lưu kết luận', reload); });
            } });
          } },
        ], res.items, 'Không có cảnh báo.'), OT.pager(res, function (n) { state.page = n; reload(); }));
      });
    });
    return h('div', null, head('Cảnh báo rủi ro', 'Luật hiện có: nhiều đơn đã trả của cùng CTV từ cùng một IP (đã băm) trong cửa sổ thời gian.'), h('div', { class: 'filters-row' }, sel), card(null, box));
  }

  // ===================== Cấu hình =====================
  function settings() {
    var box = h('div');
    var reload = loader(box, function () {
      return OT.api('admin.settings.get').then(function (list) {
        var msg = h('p', { class: 'msg', role: 'status' });
        var inputs = {};
        var form = h('form', { class: 'form settings-form' }, list.map(function (s) {
          var inp;
          if (s.type === 'boolean') { inp = h('select', null, h('option', { value: 'true', text: 'Bật' }), h('option', { value: 'false', text: 'Tắt' })); inp.value = s.value; }
          else inp = h('input', { type: 'number', step: s.type === 'decimal' ? '0.01' : '1', min: s.rule.min, max: s.rule.max, required: true, value: s.value });
          inputs[s.key] = { el: inp, old: s.value };
          return h('label', null, h('span', { class: 'set-key', text: s.key }), h('span', { class: 'muted', text: s.description }), inp);
        }), h('button', { class: 'btn btn-primary', type: 'submit', text: 'Lưu thay đổi' }), msg);
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          if (!form.reportValidity()) return;
          var values = {};
          Object.keys(inputs).forEach(function (k) { if (String(inputs[k].el.value) !== String(inputs[k].old)) values[k] = inputs[k].el.value; });
          if (!Object.keys(values).length) return OT.setMsg(msg, 'Không có thay đổi.');
          OT.confirmBox('Lưu cấu hình?', Object.keys(values).map(function (k) { return k + ': ' + inputs[k].old + ' → ' + values[k]; }).join(' · ') +
            '. Đơn đã tạo giữ nguyên tỷ lệ đã chốt.', [], 'Lưu').then(function (v) { if (v) act(OT.api('admin.settings.update', { values: values }), 'Đã lưu cấu hình', reload); });
        });
        return form;
      });
    });
    return h('div', null, head('Cấu hình hệ thống', 'Mọi thay đổi được ghi vào nhật ký.'), card(null, box));
  }

  // ===================== Nhật ký =====================
  function audit() {
    var state = { page: 1, size: 50, entity: '' };
    var box = h('div');
    var reload;
    var sel = h('select', { 'aria-label': 'Đối tượng' }, [['', 'Tất cả'], ['affiliate_profiles', 'CTV'], ['orders', 'Đơn hàng'], ['refunds', 'Hoàn tiền'], ['commissions', 'Hoa hồng'], ['payouts', 'Chi trả'], ['settings', 'Cấu hình'], ['products', 'Sản phẩm'], ['risk_alerts', 'Cảnh báo'], ['users', 'Tài khoản']]
      .map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    sel.addEventListener('change', function () { state.entity = sel.value; state.page = 1; reload(); });
    var short = function (v) { if (v === null || v === undefined) return ''; var s = JSON.stringify(v); return s.length > 160 ? s.slice(0, 160) + '…' : s; };
    reload = loader(box, function () {
      return OT.api('admin.audit.list', state).then(function (res) {
        return h('div', null, OT.table([
          { label: 'Lúc', get: function (a) { return OT.date(a.created_at, true); } }, { label: 'Người', get: function (a) { return a.actor; } },
          { label: 'Hành động', get: function (a) { return a.action; } }, { label: 'Đối tượng', get: function (a) { return a.entity + ' #' + a.entity_id; } },
          { label: 'Trước', get: function (a) { return h('code', { text: short(a.before) }); } }, { label: 'Sau', get: function (a) { return h('code', { text: short(a.after) }); } },
        ], res.items, 'Chưa có nhật ký.'), OT.pager(res, function (n) { state.page = n; reload(); }));
      });
    });
    return h('div', null, head('Nhật ký thao tác', 'Chỉ xem. Không có chức năng xoá.'), h('div', { class: 'filters-row' }, sel), card(null, box));
  }

  // ===================== Đổi mật khẩu bắt buộc =====================
  function mustChange() {
    OT.clear(nav);
    OT.clear(root);
    var msg = h('p', { class: 'msg', role: 'status' });
    var f = h('form', { class: 'card form narrow-form' }, h('h1', { text: 'Đổi mật khẩu lần đầu' }),
      h('p', { class: 'muted', text: 'Bạn đang dùng mật khẩu khởi tạo. Đặt mật khẩu riêng (ít nhất 10 ký tự) trước khi vào trang quản trị, sau đó xoá ADMIN_INITIAL_PASSWORD trong Script Properties.' }),
      h('label', null, 'Mật khẩu hiện tại', h('input', { name: 'current_password', type: 'password', required: true, autocomplete: 'current-password' })),
      h('label', null, 'Mật khẩu mới', h('input', { name: 'new_password', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
      h('label', null, 'Nhập lại mật khẩu mới', h('input', { name: 'new_password_confirm', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
      h('button', { class: 'btn btn-primary', type: 'submit', text: 'Đổi mật khẩu' }), msg);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!f.reportValidity()) return;
      var d = OT.formData(f);
      if (d.new_password !== d.new_password_confirm) return OT.setMsg(msg, 'Hai mật khẩu mới không khớp.', 'err');
      OT.setMsg(msg, 'Đang đổi…');
      OT.api('auth.changePassword', d).then(function () { location.href = '/admin/'; }, function (err) { OT.setMsg(msg, err.message, 'err'); });
    });
    root.appendChild(f);
  }

  var VIEWS = { 'tong-quan': overview, ctv: affiliates, 'san-pham': products, 'don-hang': orders, 'hoa-hong': commissions,
    'chi-tra': payouts, 'bao-cao': reports, 'canh-bao': risks, 'cau-hinh': settings, 'nhat-ky': audit };

  function render() {
    if (!me) return;
    if (me.must_change_password) return mustChange();
    buildNav();
    OT.clear(root).appendChild(VIEWS[current()]());
    root.focus();
  }

  window.addEventListener('hashchange', render);
  OT.clear(root).appendChild(OT.loading());
  OT.api('auth.me').then(function (u) {
    if (u.role !== 'admin') { location.href = '/admin/dang-nhap/'; return; }
    me = u;
    render();
  }, function (err) { if (!needLogin(err)) OT.clear(root).appendChild(OT.errorBox(err)); });
})();
