// Ô Tính — lọc sản phẩm và form mua hàng. Không thư viện.
(function () {
  'use strict';

  // 1) Bộ lọc theo đối tượng (trang chủ)
  var filters = document.querySelectorAll('[data-filter]');
  if (filters.length) {
    filters.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var f = btn.getAttribute('data-filter');
        filters.forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
        document.querySelectorAll('[data-audience]').forEach(function (card) {
          card.hidden = !(f === 'all' || card.getAttribute('data-audience') === f);
        });
      });
    });
  }

  // 1b) Chiến dịch (Giáng Sinh...): đếm ngược theo ngày kết thúc thật, tuyết rơi.
  // Quá hạn thì tự gỡ trang trí ở trình duyệt (giá hiển thị đổi sau lần build kế tiếp).
  var count = document.querySelector('.campaign-count');
  if (count) {
    var end = new Date(count.getAttribute('data-ends')).getTime();
    if (!isNaN(end)) {
      var left = end - Date.now();
      if (left <= 0) {
        var bar = document.querySelector('.campaign-bar');
        if (bar) bar.hidden = true;
        document.body.className = document.body.className.replace(/\bcampaign(-\w+)?\b/g, '').trim();
        document.querySelectorAll('.lights, .santa-hat, .sale-tag').forEach(function (el) { el.hidden = true; });
      } else {
        var days = Math.ceil(left / 86400000);
        count.textContent = days > 1 ? 'còn ' + days + ' ngày' : 'hôm nay là ngày cuối';
      }
    }
  }
  if (document.body.classList.contains('campaign-noel') &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var snow = document.createElement('div');
    snow.className = 'snow';
    snow.setAttribute('aria-hidden', 'true');
    var n = window.innerWidth < 600 ? 22 : 36;
    for (var i = 0; i < n; i++) {
      var f = document.createElement('i');
      var s = 4 + Math.random() * 6;
      f.style.cssText = 'left:' + (Math.random() * 100).toFixed(1) + '%;width:' + s.toFixed(1) + 'px;height:' + s.toFixed(1) +
        'px;animation-duration:' + (9 + Math.random() * 10).toFixed(1) + 's;animation-delay:-' + (Math.random() * 18).toFixed(1) +
        's;--dx:' + (Math.random() * 60 - 30).toFixed(0) + 'px;opacity:' + (0.55 + Math.random() * 0.45).toFixed(2);
      snow.appendChild(f);
    }
    document.body.appendChild(snow);
  }

  // 1c) Video giới thiệu: chỉ phát khi nằm trong khung nhìn, tạm dừng khi ra ngoài.
  // Người bật "giảm chuyển động" chỉ thấy ảnh poster, không phát.
  var vids = document.querySelectorAll('video.intro-video');
  if (vids.length) {
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) {
      vids.forEach(function (v) { v.removeAttribute('autoplay'); v.pause(); });
    } else {
      var seen = {};
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          var v = en.target;
          if (en.isIntersecting) {
            var p = v.play();
            if (p && p.catch) p.catch(function () {});
            var id = v.getAttribute('data-product');
            if (!seen[id]) {
              seen[id] = true;
              if (typeof window.gtag === 'function') window.gtag('event', 'view_product_video', { product_id: id });
            }
          } else {
            v.pause();
          }
        });
      }, { threshold: 0.35 });
      vids.forEach(function (v) { io.observe(v); });
    }
  }

  // 1d) Bấm / chạm vào linh vật: phản ứng vui trong ~1,2 giây
  document.querySelectorAll('.mascot-wrap, .mascot-small').forEach(function (el) {
    var t;
    el.addEventListener('click', function () {
      el.classList.add('is-cheer');
      clearTimeout(t);
      t = setTimeout(function () { el.classList.remove('is-cheer'); }, 1200);
    });
  });

  // 1e) Affiliate: nút menu theo vai trò (cookie ot_role chỉ là gợi ý giao diện; quyền thật kiểm tra ở backend)
  var gwMeta = document.querySelector('meta[name="ot-gw"]');
  var GW = gwMeta ? gwMeta.getAttribute('content') : '';
  var role = (document.cookie.match(/(?:^|;\s*)ot_role=(affiliate|admin)/) || [])[1];
  var cta = document.querySelector('[data-aff-cta]');
  if (cta && role === 'affiliate') { cta.textContent = 'Dashboard CTV'; cta.setAttribute('href', '/ctv/'); }
  else if (cta && role === 'admin') { cta.textContent = 'Quản trị'; cta.setAttribute('href', '/admin/'); }

  // 1f) Link giới thiệu ?ref=MÃ: ghi nhận lượt bấm qua Gateway (cookie HttpOnly do máy chủ đặt), rồi bỏ ?ref khỏi thanh địa chỉ
  if (GW && window.URLSearchParams && window.fetch) {
    var url = new URL(window.location.href);
    var ref = url.searchParams.get('ref');
    if (ref) {
      url.searchParams.delete('ref');
      try { history.replaceState(null, '', url.pathname + url.search + url.hash); } catch (e) {}
      if (/^[A-Za-z0-9]{4,20}$/.test(ref)) {
        var pe = document.querySelector('[data-product]'); var pc = url.pathname.indexOf('/san-pham/') === 0 && pe ? pe.getAttribute('data-product') : '';
        fetch(GW, {
          method: 'POST', credentials: 'same-origin', keepalive: true,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'aff.click', data: { code: ref, landing_page: url.pathname, product_code: pc } })
        }).catch(function () {});
      }
    }
  }

  // 2) Form mua hàng: gửi mã sản phẩm + thông tin khách tới Apps Script, nhận checkoutUrl rồi chuyển sang payOS.
  // Giá KHÔNG gửi từ trình duyệt: server tự tra theo mã.
  var form = document.getElementById('checkout-form');
  if (!form) return;

  var msg = document.getElementById('checkout-msg');
  var btn = form.querySelector('button[type="submit"]');
  var cfg = window.OT_CONFIG || {};

  function show(text, kind) {
    msg.textContent = text;
    msg.className = 'msg ' + (kind || '');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!form.reportValidity()) return;

    if (!cfg.orderEndpoint) {
      show('Cổng thanh toán đang được cấu hình. Vui lòng quay lại sau.', 'err');
      return;
    }

    var payload = {};
    new FormData(form).forEach(function (v, k) { payload[k] = String(v).trim(); });

    btn.disabled = true;
    show('Đang tạo đơn, vui lòng chờ...', '');

    // Đường cũ: gọi thẳng Apps Script (text/plain tránh preflight CORS)
    function legacy() {
      return fetch(cfg.orderEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      }).then(function (r) { return r.json(); });
    }
    // Đường mới: qua Gateway (gắn đơn với CTV qua cookie giới thiệu). Chỉ quay về đường cũ khi
    // Gateway CHƯA sẵn sàng (không tồn tại / chưa cấu hình) — lúc đó chắc chắn chưa có đơn nào được tạo.
    function viaGateway() {
      return fetch(cfg.gatewayEndpoint, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'order.create', data: payload })
      }).then(function (r) {
        if (r.status === 404 || r.status === 405) return legacy();
        return r.json().then(function (j) {
          if (j && j.ok) return j.data;
          if (j && j.code === 'NOT_READY') return legacy();
          return { error: (j && j.error) || 'Không tạo được đơn.' };
        }, function () { return r.status >= 500 ? { error: 'Máy chủ đang bận.' } : legacy(); });
      }, function () { return legacy(); });
    }

    (cfg.gatewayEndpoint ? viaGateway() : legacy())
      .then(function (json) {
        if (!json || !json.checkoutUrl) throw new Error((json && json.error) || 'Không tạo được đơn.');
        window.location.href = json.checkoutUrl;
      })
      .catch(function (err) {
        show('Có lỗi: ' + err.message + ' Bạn thử lại hoặc nhắn Zalo để được hỗ trợ.', 'err');
        btn.disabled = false;
      });
  });

  // 3) Form thiết kế riêng: soạn sẵn nội dung, sao chép rồi mở Zalo để khách dán gửi.
  var customForm = document.getElementById('custom-form');
  if (customForm) {
    customForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!customForm.reportValidity()) return;
      var fd = new FormData(customForm);
      var text = 'Chào Ô Tính, tôi muốn trao đổi thiết kế riêng.\n' +
        '- Họ tên: ' + String(fd.get('name') || '').trim() + '\n' +
        '- SĐT/Zalo: ' + String(fd.get('phone') || '').trim() + '\n' +
        '- Nhu cầu: ' + String(fd.get('need') || '').trim();
      var msg = document.getElementById('custom-msg');
      var zalo = customForm.getAttribute('data-zalo');
      // Lưu nhu cầu vào Google Sheet của shop (qua Gateway nếu đã bật, không thì gửi thẳng Apps Script).
      var lead = { name: String(fd.get('name') || '').trim(), phone: String(fd.get('phone') || '').trim(),
        need: String(fd.get('need') || '').trim(), website: String(fd.get('website') || '') };
      var endpoint = customForm.getAttribute('data-endpoint');
      var gwMeta = document.querySelector('meta[name="ot-gw"]');
      var saveDirect = function () {
        if (!endpoint) return;
        fetch(endpoint, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(Object.assign({ action: 'customLead' }, lead)) }).catch(function () {});
      };
      if (gwMeta && gwMeta.content) {
        fetch(gwMeta.content, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'lead.custom', data: lead }) })
          .then(function (r) { return r.json().catch(function () { return null; }); })
          .then(function (j) { if (!j || !j.ok) saveDirect(); }, saveDirect);
      } else saveDirect();
      var open = function () { if (zalo) window.open('https://zalo.me/' + zalo, '_blank', 'noopener'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          if (msg) { msg.textContent = 'Đã ghi nhận nhu cầu của bạn. Bạn dán nội dung vào Zalo vừa mở để trao đổi ngay nhé.'; msg.className = 'msg ok'; }
          open();
        }, open);
      } else open();
    });
  }
})();
