// Ô Tính · các trang Affiliate: /ctv/*, /admin/*, /dieu-khoan-ctv/.
// Không có script nội tuyến trên các trang này (CSP script-src 'self' trong vercel.json).
// Dữ liệu động do otgw.js + ctv.js/admin.js tải qua /api/gw và hiển thị bằng textContent.

export function affiliatePages({ layout, esc, money, fmtDate, data, brand, siteUrl }) {
  const S = data.affiliate || {};
  const rate = (v, d) => Math.round((v ?? d) * 100) + '%';
  const single = rate(S.productCommission, 0.35);
  const combo = rate(S.comboCommission, 0.4);
  const cookieDays = S.cookieDays ?? 30;
  const holdDays = S.holdDays ?? 7;
  const minPayout = money(S.minPayout ?? 100000);
  const payoutDay = S.payoutDay ?? 5;

  const dashHead = '<link rel="stylesheet" href="/assets/dashboard.css">';
  const scripts = (...names) => ['otgw', ...names].map((n) => `<script src="/assets/${n}.js" defer></script>`).join('\n  ');

  const pw = (name, label, auto, extra = '') =>
    `<label>${esc(label)} <span class="req">*</span>
      <input name="${name}" type="password" required minlength="10" maxlength="128" autocomplete="${auto}" ${extra}>
    </label>`;

  const authShell = ({ title, desc, path, h1, lead, form, after = '', script = 'account' }) =>
    layout({
      title,
      desc,
      path,
      noindex: true,
      bodyClass: 'page-account',
      extraHead: dashHead,
      extraScript: scripts(script),
      body: `
<section class="section">
  <div class="wrap narrow auth-wrap">
    <h1>${esc(h1)}</h1>
    ${lead ? `<p class="muted">${lead}</p>` : ''}
    ${form}
    ${after}
  </div>
</section>`,
    });

  const resetBlock = `
    <div data-show-on="reset" hidden>
      ${pw('new_password', 'Mật khẩu mới (ít nhất 10 ký tự)', 'new-password', 'disabled')}
      ${pw('new_password_confirm', 'Nhập lại mật khẩu mới', 'new-password', 'disabled')}
      <button class="btn btn-primary btn-block" type="submit">Lưu mật khẩu mới</button>
    </div>`;

  const register = authShell({
    title: 'Đăng ký Cộng tác viên | Ô Tính',
    desc: 'Đăng ký làm Cộng tác viên (Affiliate) của Ô Tính.',
    path: '/ctv/dang-ky/',
    h1: 'Đăng ký Cộng tác viên',
    lead: `Giới thiệu mẫu Google Sheets của Ô Tính và nhận <strong>${single}</strong> giá trị mỗi mẫu lẻ, <strong>${combo}</strong> mỗi combo. Đăng ký miễn phí, Ô Tính duyệt trong 1–2 ngày làm việc.`,
    form: `
  <form class="card form" data-form="register" novalidate>
    <label>Họ và tên <span class="req">*</span>
      <input name="full_name" type="text" required maxlength="100" autocomplete="name">
    </label>
    <label>Email <span class="req">*</span>
      <input name="email" type="email" required maxlength="120" autocomplete="email" inputmode="email">
    </label>
    <label>Số điện thoại / Zalo <span class="req">*</span>
      <input name="phone" type="tel" required maxlength="20" autocomplete="tel" inputmode="tel" pattern="[0-9+ .\\-]{9,20}">
    </label>
    ${pw('password', 'Mật khẩu (ít nhất 10 ký tự)', 'new-password')}
    ${pw('password_confirm', 'Nhập lại mật khẩu', 'new-password')}
    <label class="check"><input name="agree_terms" type="checkbox" value="1" required>
      <span>Tôi đã đọc và đồng ý <a href="/dieu-khoan-ctv/" target="_blank" rel="noopener">Điều khoản Cộng tác viên</a> và <a href="/chinh-sach-bao-mat/" target="_blank" rel="noopener">Chính sách bảo mật</a>.</span>
    </label>
    <button class="btn btn-primary btn-block" type="submit">Gửi đăng ký</button>
    <p class="msg" role="status" aria-live="polite"></p>
    <p class="hint">Đã có tài khoản? <a href="/ctv/dang-nhap/">Đăng nhập</a></p>
  </form>`,
    after: `
  <div id="register-done" class="card done-card" hidden>
    <h2>Đã gửi đăng ký</h2>
    <p>Mã CTV tạm của bạn: <strong class="code-pill" data-code></strong></p>
    <p>Ô Tính sẽ xem và duyệt trong 1–2 ngày làm việc. Bạn có thể đăng nhập để theo dõi trạng thái; link giới thiệu chỉ bắt đầu tính khi tài khoản đã được duyệt.</p>
    <a class="btn btn-primary" href="/ctv/dang-nhap/">Đăng nhập</a>
  </div>`,
  });

  const login = authShell({
    title: 'Đăng nhập Cộng tác viên | Ô Tính',
    desc: 'Đăng nhập Dashboard Cộng tác viên Ô Tính.',
    path: '/ctv/dang-nhap/',
    h1: 'Đăng nhập Cộng tác viên',
    form: `
  <form class="card form" data-form="login" novalidate>
    <label>Email <span class="req">*</span>
      <input name="email" type="email" required maxlength="120" autocomplete="username" inputmode="email">
    </label>
    <label>Mật khẩu <span class="req">*</span>
      <input name="password" type="password" required maxlength="128" autocomplete="current-password">
    </label>
    <button class="btn btn-primary btn-block" type="submit">Đăng nhập</button>
    <p class="msg" role="status" aria-live="polite"></p>
    <p class="hint"><a href="/ctv/quen-mat-khau/">Quên mật khẩu?</a> · Chưa có tài khoản? <a href="/ctv/dang-ky/">Đăng ký CTV</a></p>
  </form>`,
  });

  const forgot = authShell({
    title: 'Quên mật khẩu | Ô Tính',
    desc: 'Đặt lại mật khẩu tài khoản Cộng tác viên Ô Tính.',
    path: '/ctv/quen-mat-khau/',
    h1: 'Quên mật khẩu',
    form: `
  <form class="card form" data-form="forgot" novalidate>
    <div data-show-on="request">
      <p class="muted">Nhập email đã đăng ký. Nếu email có trong hệ thống, bạn sẽ nhận link đặt lại mật khẩu (hiệu lực 60 phút).</p>
      <label>Email <span class="req">*</span>
        <input name="email" type="email" required maxlength="120" autocomplete="email" inputmode="email">
      </label>
      <button class="btn btn-primary btn-block" type="submit">Gửi link đặt lại</button>
    </div>
    ${resetBlock}
    <p class="msg" role="status" aria-live="polite"></p>
    <p class="hint"><a href="/ctv/dang-nhap/">← Quay lại đăng nhập</a></p>
  </form>`,
  });

  const adminLogin = authShell({
    title: 'Quản trị | Ô Tính',
    desc: 'Đăng nhập quản trị Ô Tính.',
    path: '/admin/dang-nhap/',
    h1: 'Đăng nhập quản trị',
    form: `
  <form class="card form" data-form="admin-login" novalidate>
    <div data-show-on="request">
      <label>Email <span class="req">*</span>
        <input name="email" type="email" required maxlength="120" autocomplete="username" inputmode="email">
      </label>
      <label>Mật khẩu <span class="req">*</span>
        <input name="password" type="password" required maxlength="128" autocomplete="current-password">
      </label>
      <button class="btn btn-primary btn-block" type="submit">Đăng nhập</button>
    </div>
    ${resetBlock}
    <p class="msg" role="status" aria-live="polite"></p>
  </form>`,
  });

  const dash = ({ title, path, script, label }) =>
    layout({
      title,
      desc: label,
      path,
      noindex: true,
      bodyClass: 'page-dash',
      extraHead: dashHead,
      extraScript: scripts(script),
      body: `
<div class="wrap dash-layout">
  <nav id="dash-nav" class="dash-nav" aria-label="${esc(label)}"></nav>
  <div id="dash" class="dash-main" tabindex="-1">
    <noscript><p class="alert bad">Trang này cần bật JavaScript.</p></noscript>
  </div>
</div>`,
    });

  const ctvDash = dash({ title: 'Dashboard Cộng tác viên | Ô Tính', path: '/ctv/', script: 'ctv', label: 'Menu Dashboard CTV' });
  const adminDash = dash({ title: 'Quản trị | Ô Tính', path: '/admin/', script: 'admin', label: 'Menu quản trị' });

  // ---------- Điều khoản CTV (công khai, được index) ----------
  const reach = [brand.email && `email ${brand.email}`, brand.zalo && `Zalo ${brand.zalo}`].filter(Boolean).join(' hoặc ') || 'nút Zalo nổi trên trang';
  const date = fmtDate(S.termsUpdatedAt || data.updatedAt);
  const sections = [
    ['1. Ai có thể tham gia', [
      'Cá nhân từ 18 tuổi, có tài khoản ngân hàng đứng tên chính mình tại Việt Nam.',
      'Đăng ký trên trang này và được Ô Tính duyệt. Ô Tính có thể từ chối đăng ký mà không cần nêu lý do.',
      'Mỗi người chỉ có một tài khoản Cộng tác viên (CTV).',
    ]],
    ['2. Cách tính đơn cho bạn', [
      `Mỗi CTV có một link giới thiệu dạng ${siteUrl.replace('https://', '').replace('http://', '')}/?ref=MÃ-CTV. Khi khách bấm link, trình duyệt của khách lưu mã của bạn trong ${cookieDays} ngày.`,
      `Khách mua trong vòng ${cookieDays} ngày kể từ lần bấm link (trên cùng trình duyệt) thì đơn được tính cho bạn.`,
      'Nếu khách bấm link của nhiều CTV, đơn tính cho người có link được bấm sau cùng.',
      'Khách mở bằng trình duyệt khác, chế độ ẩn danh, xoá dữ liệu trình duyệt hoặc chặn cookie thì hệ thống không nhận ra được, và đơn không được tính.',
    ]],
    ['3. Mức hoa hồng', [
      `Mẫu lẻ: ${single} giá trị đơn thực thu. Combo: ${combo} giá trị đơn thực thu.`,
      'Tỷ lệ được chốt tại thời điểm khách tạo đơn. Nếu Ô Tính đổi tỷ lệ sau đó, đơn đã tạo vẫn giữ tỷ lệ cũ.',
      'Ô Tính có thể áp tỷ lệ riêng cho một số CTV hoặc sản phẩm và sẽ hiển thị trong Dashboard CTV.',
      'Bạn tự mua qua link của mình (cùng email hoặc số điện thoại với tài khoản CTV) vẫn được hoa hồng. Đơn này được ghi riêng là "Tự mua" để minh bạch.',
    ]],
    ['4. Thời gian giữ và hoàn tiền', [
      `Hoa hồng ở trạng thái "Đang chờ" trong ${holdDays} ngày kể từ khi khách thanh toán, sau đó tự chuyển "Được duyệt".`,
      'Nếu đơn được hoàn tiền toàn phần trong thời gian chờ, hoa hồng bị thu hồi. Hoàn tiền một phần thì hoa hồng giảm tương ứng.',
      'Nếu đơn được hoàn tiền sau khi hoa hồng đã duyệt hoặc đã chi, phần tương ứng được trừ vào kỳ chi tiếp theo của bạn.',
    ]],
    ['5. Chi trả', [
      `Ô Tính chi trả vào ngày ${payoutDay} hằng tháng, bằng chuyển khoản tới tài khoản ngân hàng bạn khai trong Dashboard.`,
      `Số dư được duyệt tối thiểu để chi là ${minPayout}. Chưa đủ thì cộng dồn sang kỳ sau.`,
      'Tên chủ tài khoản phải khớp họ tên CTV. Sai thông tin ngân hàng khiến chuyển khoản lỗi thì kỳ chi được dời sang tháng sau.',
      'Mỗi lần chi đều có mã giao dịch ngân hàng hiển thị trong Dashboard.',
    ]],
    ['6. Thuế', [
      'Hoa hồng là thu nhập của bạn. Bạn tự chịu trách nhiệm kê khai và nộp thuế thu nhập cá nhân theo quy định.',
      'Khi pháp luật yêu cầu Ô Tính khấu trừ thuế tại nguồn, Ô Tính sẽ khấu trừ trước khi chi và cung cấp chứng từ khi bạn yêu cầu.',
    ]],
    ['7. Hành vi bị cấm', [
      'Tạo đơn giả, dùng thông tin hoặc thẻ của người khác, tự bấm link hàng loạt hoặc dùng công cụ tự động.',
      'Chạy quảng cáo trả tiền với từ khoá "Ô Tính" hoặc giả danh Ô Tính, dùng logo khi chưa được phép.',
      'Hứa giảm giá, quà tặng hoặc cam kết mà Ô Tính không đưa ra; spam tin nhắn, bình luận.',
      'Chia sẻ công khai file mẫu hoặc link giao file.',
    ]],
    ['8. Kiểm tra và xử lý vi phạm', [
      'Hệ thống tự gắn cảnh báo khi có dấu hiệu bất thường (ví dụ nhiều đơn từ cùng một mạng trong thời gian ngắn). Cảnh báo chỉ để Ô Tính kiểm tra, không tự động trừ tiền hay khoá tài khoản. IP dùng chung (văn phòng, trường học, mạng di động) không bị coi là gian lận.',
      'Khi xác định có vi phạm, Ô Tính có thể thu hồi hoa hồng của các đơn liên quan và khoá tài khoản. Bạn được thông báo lý do và có 7 ngày để phản hồi.',
    ]],
    ['9. Dữ liệu của bạn', [
      'Ô Tính lưu họ tên, email, số điện thoại, thông tin ngân hàng và lịch sử hoa hồng để vận hành chương trình. Số tài khoản chỉ hiện 4 số cuối trong Dashboard.',
      'Bạn không xem được thông tin cá nhân của khách mua; Dashboard chỉ hiện mã đơn, sản phẩm, số tiền và trạng thái.',
      'Chi tiết ở Chính sách bảo mật.',
    ]],
    ['10. Thay đổi và chấm dứt', [
      'Ô Tính có thể sửa điều khoản này, đổi tỷ lệ hoặc dừng chương trình. Thay đổi được báo trước ít nhất 7 ngày trên trang này và qua email, trừ khi cần sửa ngay vì lý do pháp lý hoặc an toàn.',
      'Bạn có thể ngừng tham gia bất cứ lúc nào. Hoa hồng hợp lệ đã được duyệt vẫn được chi ở kỳ tiếp theo nếu đạt mức tối thiểu; nếu chưa đạt, Ô Tính chi một lần khi chương trình kết thúc hoặc theo thoả thuận.',
    ]],
    ['11. Liên hệ', [`Mọi thắc mắc về chương trình CTV, liên hệ qua ${reach}.`]],
  ];
  const terms = layout({
    title: 'Điều khoản Cộng tác viên | Ô Tính',
    desc: `Điều khoản chương trình Cộng tác viên Ô Tính: hoa hồng ${single} mẫu lẻ, ${combo} combo, cookie ${cookieDays} ngày, chi trả hằng tháng.`,
    path: '/dieu-khoan-ctv/',
    body: `
<section class="section">
  <div class="wrap narrow">
    <h1>Điều khoản Cộng tác viên — Ô Tính</h1>
    <p class="muted">${date ? `Cập nhật: ${esc(date)}. ` : ''}Áp dụng cho mọi người tham gia chương trình giới thiệu của Ô Tính.</p>
    <div class="card policy">${sections
      .map(([h, list]) => `
      <section class="policy-sec">
        <h2>${esc(h)}</h2>
        <ul class="ticks">${list.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      </section>`)
      .join('')}
    </div>
    <p class="hint">Bản điều khoản tiêu chuẩn, không phải tư vấn pháp lý. Chủ shop cần đọc lại trước khi mở chương trình.</p>
    <div class="actions"><a class="btn btn-primary" href="/ctv/dang-ky/">Đăng ký Cộng tác viên</a> <a class="btn btn-ghost" href="/">Về trang chủ</a></div>
  </div>
</section>`,
  });

  return {
    'ctv/dang-ky/index.html': register,
    'ctv/dang-nhap/index.html': login,
    'ctv/quen-mat-khau/index.html': forgot,
    'ctv/index.html': ctvDash,
    'admin/dang-nhap/index.html': adminLogin,
    'admin/index.html': adminDash,
    'dieu-khoan-ctv/index.html': terms,
  };
}
