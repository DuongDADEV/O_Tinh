// Ô Tính · thư viện dùng chung cho trang CTV / Admin (không thư viện ngoài).
// An toàn: dữ liệu luôn gán bằng textContent; KHÔNG đưa dữ liệu người dùng vào innerHTML.
(function () {
  'use strict';
  var GW = '/api/gw';

  /** Gọi Gateway. Cookie phiên HttpOnly tự gửi kèm (cùng domain). Trả data hoặc ném Error(message, code). */
  function api(action, data) {
    return fetch(GW, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, data: data || {} }),
    })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Máy chủ đang bận.' }; }); })
      .then(function (j) {
        if (j && j.ok) return j.data;
        var e = new Error((j && j.error) || 'Có lỗi xảy ra.');
        e.code = j && j.code;
        throw e;
      });
  }

  /** Tạo phần tử: h('div', {class:'x', onclick: fn}, 'chữ', child...) — chuỗi luôn là textContent. */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
      else el.setAttribute(k, v === true ? '' : String(v));
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  var money = function (n) {
    if (n === null || n === undefined || n === '') return '—';
    var v = Math.round(Number(n));
    return (v < 0 ? '-' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
  };
  var pct = function (r) { return r === null || r === undefined || r === '' ? '—' : (Math.round(Number(r) * 1000) / 10) + '%'; };
  var date = function (iso, withTime) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return '—';
    var o = { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' };
    if (withTime) { o.hour = '2-digit'; o.minute = '2-digit'; }
    return d.toLocaleString('vi-VN', o);
  };

  var LABELS = {
    pending: 'Đang chờ', approved: 'Được duyệt', paid: 'Đã trả', reversed: 'Bị thu hồi', locked: 'Đã khoá', rejected: 'Từ chối',
    failed: 'Lỗi', expired: 'Hết hạn', cancelled: 'Đã huỷ', refunded: 'Đã hoàn', partially_refunded: 'Hoàn một phần',
    new: 'Mới', delivered: 'Đã giao', delivery_failed: 'Giao lỗi', draft: 'Nháp',
    external_referral: 'Giới thiệu', self_purchase: 'Tự mua', none: 'Không CTV',
    open: 'Chưa xem', reviewed_ok: 'Bình thường', reviewed_suspicious: 'Đáng ngờ', dismissed: 'Bỏ qua',
    requested: 'Yêu cầu', done: 'Đã hoàn tiền', selling: 'Đang bán', coming_soon: 'Sắp có', hidden: 'Ẩn',
  };
  var TONE = { paid: 'ok', approved: 'ok', delivered: 'ok', reviewed_ok: 'ok', selling: 'ok', done: 'ok',
    pending: 'warn', new: 'warn', open: 'warn', draft: 'warn', requested: 'warn', coming_soon: 'warn',
    reversed: 'bad', failed: 'bad', delivery_failed: 'bad', locked: 'bad', rejected: 'bad', reviewed_suspicious: 'bad', refunded: 'bad', partially_refunded: 'bad',
    self_purchase: 'info', external_referral: 'ok' };
  function badge(v) { return h('span', { class: 'badge ' + (TONE[v] || ''), text: LABELS[v] || v || '—' }); }

  /** Bảng: cols = [{label, get(row) → string|Node, cls}]. Trên điện thoại mỗi dòng thành thẻ (data-label). */
  function table(cols, rows, emptyText) {
    if (!rows || !rows.length) return empty(emptyText || 'Chưa có dữ liệu.');
    return h('div', { class: 'table-wrap' },
      h('table', { class: 'dt' },
        h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { class: c.cls, text: c.label }); }))),
        h('tbody', null, rows.map(function (r) {
          return h('tr', null, cols.map(function (c) {
            var v = c.get(r);
            return h('td', { class: c.cls, 'data-label': c.label }, v === null || v === undefined || v === '' ? '—' : v);
          }));
        }))));
  }
  function empty(text) { return h('div', { class: 'empty' }, h('p', { text: text })); }
  function loading() { return h('div', { class: 'loading', 'aria-busy': 'true' }, h('span', { class: 'spinner' }), 'Đang tải…'); }
  function errorBox(err, retry) {
    return h('div', { class: 'alert bad', role: 'alert' }, h('p', { text: err.message || String(err) }),
      retry ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: retry, text: 'Thử lại' }) : null);
  }

  function toast(text, tone) {
    var t = h('div', { class: 'toast ' + (tone || 'ok'), role: 'status', text: text });
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('show'); }, 10);
    setTimeout(function () { t.classList.remove('show'); setTimeout(function () { t.remove(); }, 300); }, 3500);
  }

  /** Hộp xác nhận cho thao tác quan trọng. fields: [{name,label,type,required,placeholder,value}]. Trả Promise<values|null>. */
  function confirmBox(title, message, fields, okText) {
    return new Promise(function (resolve) {
      var inputs = {};
      var form = h('form', { class: 'modal-card form', method: 'dialog' },
        h('h2', { text: title }),
        message ? h('p', { class: 'muted', text: message }) : null,
        (fields || []).map(function (f) {
          var inp = f.type === 'textarea' ? h('textarea', { name: f.name, rows: 3, placeholder: f.placeholder || '', required: f.required })
            : f.type === 'select' ? h('select', { name: f.name }, f.options.map(function (o) { return h('option', { value: o[0], text: o[1] }); }))
            : h('input', { name: f.name, type: f.type || 'text', placeholder: f.placeholder || '', required: f.required, step: f.step, min: f.min });
          if (f.value !== undefined && f.value !== null) inp.value = f.value;
          inputs[f.name] = inp;
          return h('label', null, f.label, inp);
        }),
        h('div', { class: 'actions' },
          h('button', { class: 'btn btn-ghost', type: 'button', text: 'Huỷ', onclick: function () { close(null); } }),
          h('button', { class: 'btn btn-primary', type: 'submit', text: okText || 'Xác nhận' })));
      var wrap = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, form);
      function close(v) { wrap.remove(); resolve(v); }
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!form.reportValidity()) return;
        var out = {};
        Object.keys(inputs).forEach(function (k) { out[k] = inputs[k].value; });
        close(out);
      });
      wrap.addEventListener('click', function (e) { if (e.target === wrap) close(null); });
      document.body.appendChild(wrap);
      var first = form.querySelector('input,textarea,select,button.btn-primary');
      if (first) first.focus();
    });
  }

  function copyText(text, btn) {
    var done = function () { if (btn) { var t = btn.textContent; btn.textContent = 'Đã chép'; setTimeout(function () { btn.textContent = t; }, 1500); } };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    else fallback();
    function fallback() { var ta = h('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) {} ta.remove(); }
  }

  /** Ô thống kê. */
  function stat(label, value, note, tone) {
    return h('div', { class: 'stat ' + (tone || '') }, h('span', { class: 'stat-label', text: label }), h('strong', { class: 'stat-value', text: value }), note ? h('span', { class: 'stat-note', text: note }) : null);
  }

  /** Biểu đồ cột nhỏ (theo ngày). */
  function bars(series, label) {
    var max = Math.max.apply(null, series.map(function (s) { return s.count; }).concat([1]));
    return h('div', { class: 'bars', role: 'img', 'aria-label': label },
      series.map(function (s) {
        var fill = h('span');
        fill.style.height = Math.round((s.count / max) * 100) + '%'; // gán qua CSSOM, không dùng thuộc tính style (CSP)
        return h('div', { class: 'bar', title: s.date + ': ' + s.count }, fill);
      }));
  }

  function pager(res, onPage) {
    var pages = Math.max(1, Math.ceil(res.total / res.size));
    if (pages <= 1) return null;
    return h('div', { class: 'pager' },
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: res.page <= 1, text: '‹ Trước', onclick: function () { onPage(res.page - 1); } }),
      h('span', { class: 'muted', text: 'Trang ' + res.page + '/' + pages + ' · ' + res.total + ' dòng' }),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: res.page >= pages, text: 'Sau ›', onclick: function () { onPage(res.page + 1); } }));
  }

  /** Xuất CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt). */
  function csv(filename, headers, rows) {
    var q = function (v) { var s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    var text = '﻿' + [headers.map(q).join(',')].concat(rows.map(function (r) { return r.map(q).join(','); })).join('\r\n');
    var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: filename });
    document.body.appendChild(a); a.click(); a.remove();
  }

  function formData(form) { var o = {}; new FormData(form).forEach(function (v, k) { o[k] = typeof v === 'string' ? v.trim() : v; }); return o; }
  function setMsg(el, text, tone) { el.textContent = text || ''; el.className = 'msg ' + (tone || ''); }

  window.OT = { api: api, h: h, clear: clear, money: money, pct: pct, date: date, badge: badge, LABELS: LABELS, table: table, empty: empty,
    loading: loading, errorBox: errorBox, toast: toast, confirmBox: confirmBox, copyText: copyText, stat: stat, bars: bars, pager: pager,
    csv: csv, formData: formData, setMsg: setMsg };
})();
