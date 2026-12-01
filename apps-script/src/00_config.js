/**
 * Ô Tính · Backend Apps Script (Affiliate MVP)
 * File sinh tự động: KHÔNG sửa trực tiếp apps-script/dist/Code.gs, sửa trong apps-script/src/ rồi chạy `npm run gas:build`.
 *
 * Kiến trúc: router (30) → services (20–29) → repositories (11) → SheetsTable (10) → Google Sheets.
 * Services không gọi SpreadsheetApp; mọi dịch vụ Google đi qua adapter trong 12_adapters.js.
 *
 * Script Properties (Cài đặt dự án → Thuộc tính tập lệnh), KHÔNG ghi vào code:
 *   PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY   khoá payOS
 *   SITE_URL              https://otinhsheet.vercel.app (không có / cuối)
 *   SUPPORT_ZALO          (tuỳ chọn) số Zalo trong email
 *   MAIL_SHARED_SECRET    (tuỳ chọn) bí mật cho handleSendMail
 *   GATEWAY_SECRET        bí mật dùng chung với Vercel Gateway (api/gw.js)
 *   PASSWORD_PEPPER       bí mật trộn vào băm mật khẩu
 *   DATA_MODE             legacy (mặc định) | v2  → nơi lưu đơn mới
 *   MAIL_MODE             live (mặc định) | log | redirect → staging dùng log/redirect
 *   MAIL_REDIRECT_TO      email nhận mọi thư khi MAIL_MODE=redirect
 *   ENV_NAME              production | staging (hiện trong dashboard)
 *   ADMIN_EMAIL, ADMIN_INITIAL_PASSWORD   chỉ dùng một lần cho setupAdmin(); xoá sau khi đổi mật khẩu
 */

var APP = {
  VERSION: '2.0.0-affiliate-mvp',
  TZ: 'Asia/Ho_Chi_Minh',
  LEGACY_ORDERS: 'Đơn hàng',
  LEGACY_STORE: 'Kho sản phẩm',
  PAYOS_HOST: 'https://api-merchant.payos.vn',
  SESSION_DAYS: 7,
  CLICK_DEDUPE_MINUTES: 30,
  LOGIN_MAX_FAILS: 5,
  LOGIN_LOCK_MINUTES: 15,
  GATEWAY_MAX_SKEW_MS: 5 * 60 * 1000,
  MAX_PAGE_SIZE: 100,
  KDF: { N: 32768, r: 8, p: 1 }, // scrypt ở Gateway (xem docs/affiliate/05_AFFILIATE_SECURITY.md)
};

// Kiểu cột: id/int = số nguyên · money = số nguyên VNĐ · rate = thập phân · bool = TRUE/FALSE
//           iso = chuỗi ISO 8601 UTC · json = chuỗi JSON · text = chuỗi (định dạng @, chống công thức)
var SCHEMA = {
  users: {
    seq: 'users',
    cols: [['id', 'id'], ['email', 'text'], ['password_hash', 'text'], ['role', 'text'], ['status', 'text'],
      ['last_login_at', 'iso'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  affiliate_profiles: {
    seq: 'affiliate_profiles',
    cols: [['id', 'id'], ['user_id', 'int'], ['affiliate_code', 'text'], ['full_name', 'text'], ['email', 'text'],
      ['phone', 'text'], ['bank_name', 'text'], ['bank_account', 'text'], ['bank_account_last4', 'text'],
      ['bank_owner', 'text'], ['rate_single_override', 'rate'], ['rate_combo_override', 'rate'], ['status', 'text'],
      ['approved_at', 'iso'], ['approved_by_id', 'int'], ['reject_reason', 'text'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  products: {
    seq: 'products',
    cols: [['id', 'id'], ['product_code', 'text'], ['slug', 'text'], ['name', 'text'], ['product_type', 'text'],
      ['price', 'money'], ['original_price', 'money'], ['status', 'text'], ['delivery_url', 'text'],
      ['commission_rate_override', 'rate'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  combos: {
    seq: 'products', // dùng chung bộ đếm với products (cùng bảng products ở MySQL)
    cols: [['id', 'id'], ['product_code', 'text'], ['slug', 'text'], ['name', 'text'], ['product_type', 'text'],
      ['price', 'money'], ['original_price', 'money'], ['status', 'text'], ['commission_rate_override', 'rate'],
      ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  combo_items: {
    cols: [['combo_id', 'int'], ['product_id', 'int'], ['position', 'int']],
  },
  orders: {
    seq: 'orders',
    cols: [['id', 'id'], ['order_code', 'text'], ['product_id', 'int'], ['product_code', 'text'], ['product_name', 'text'],
      ['product_type', 'text'], ['unit_price', 'money'], ['subtotal', 'money'], ['discount_amount', 'money'],
      ['total_amount', 'money'], ['buyer_name', 'text'], ['buyer_email', 'text'], ['buyer_phone', 'text'],
      ['marketing_opt_in', 'bool'], ['payment_status', 'text'], ['order_status', 'text'], ['affiliate_id', 'int'],
      ['affiliate_click_id', 'int'], ['attribution_type', 'text'], ['match_email', 'bool'], ['match_phone', 'bool'],
      ['commission_rate_snapshot', 'rate'], ['ip_hash', 'text'], ['is_test', 'bool'], ['source', 'text'],
      ['payment_link_id', 'text'], ['transaction_reference', 'text'], ['counter_account_masked', 'text'],
      ['paid_at', 'iso'], ['delivered_at', 'iso'], ['delivery_attempts', 'int'], ['delivery_locked_at', 'iso'],
      ['last_error', 'text'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  affiliate_clicks: {
    seq: 'affiliate_clicks',
    cols: [['id', 'id'], ['click_id', 'text'], ['affiliate_id', 'int'], ['landing_page', 'text'], ['product_code', 'text'],
      ['referrer', 'text'], ['ip_hash', 'text'], ['ua_hash', 'text'], ['clicked_at', 'iso']],
  },
  commissions: {
    seq: 'commissions',
    cols: [['id', 'id'], ['affiliate_id', 'int'], ['order_id', 'int'], ['attribution_type', 'text'], ['order_amount', 'money'],
      ['commission_rate', 'rate'], ['commission_amount', 'money'], ['status', 'text'], ['available_at', 'iso'],
      ['payout_id', 'int'], ['created_at', 'iso'], ['approved_at', 'iso'], ['paid_at', 'iso'], ['reversed_at', 'iso'],
      ['reversal_reason', 'text']],
  },
  commission_adjustments: {
    seq: 'commission_adjustments',
    cols: [['id', 'id'], ['commission_id', 'int'], ['refund_id', 'int'], ['amount', 'money'], ['reason', 'text'],
      ['payout_id', 'int'], ['created_at', 'iso']],
  },
  payouts: {
    seq: 'payouts',
    cols: [['id', 'id'], ['payout_code', 'text'], ['affiliate_id', 'int'], ['amount', 'money'], ['tax_withheld', 'money'],
      ['bank_name', 'text'], ['bank_account', 'text'], ['bank_owner', 'text'], ['status', 'text'],
      ['transaction_reference', 'text'], ['note', 'text'], ['created_by_id', 'int'], ['created_at', 'iso'],
      ['approved_at', 'iso'], ['paid_at', 'iso']],
  },
  risk_alerts: {
    seq: 'risk_alerts',
    cols: [['id', 'id'], ['dedupe_key', 'text'], ['affiliate_id', 'int'], ['rule_code', 'text'], ['ip_hash', 'text'],
      ['window_date', 'text'], ['order_count', 'int'], ['order_ids', 'json'], ['status', 'text'], ['reviewed_by_id', 'int'],
      ['reviewed_at', 'iso'], ['review_note', 'text'], ['created_at', 'iso'], ['updated_at', 'iso']],
  },
  settings: {
    cols: [['setting_key', 'text'], ['setting_value', 'text'], ['value_type', 'text'], ['description', 'text'],
      ['updated_by_id', 'int'], ['updated_at', 'iso']],
  },
  audit_logs: {
    seq: 'audit_logs',
    cols: [['id', 'id'], ['actor_user_id', 'int'], ['action', 'text'], ['entity', 'text'], ['entity_id', 'text'],
      ['before', 'json'], ['after', 'json'], ['ip_hash', 'text'], ['created_at', 'iso']],
  },
  user_sessions: {
    seq: 'user_sessions',
    cols: [['id', 'id'], ['user_id', 'int'], ['token_hash', 'text'], ['expires_at', 'iso'], ['revoked_at', 'iso'],
      ['ip_hash', 'text'], ['created_at', 'iso']],
  },
  payment_events: {
    seq: 'payment_events',
    cols: [['id', 'id'], ['event_key', 'text'], ['order_code', 'text'], ['signature_valid', 'bool'], ['payload', 'json'],
      ['result', 'text'], ['received_at', 'iso'], ['processed_at', 'iso']],
  },
  refunds: {
    seq: 'refunds',
    cols: [['id', 'id'], ['order_id', 'int'], ['amount', 'money'], ['reason', 'text'], ['status', 'text'],
      ['bank_reference', 'text'], ['created_by_id', 'int'], ['created_at', 'iso'], ['done_at', 'iso']],
  },
};

// Cấu hình mặc định: chỉ thêm khi thiếu, không ghi đè giá trị admin đã sửa
var DEFAULT_SETTINGS = [
  ['AFFILIATE_ENABLED', 'false', 'boolean', 'Bật/tắt toàn bộ Affiliate'],
  ['PRODUCT_COMMISSION', '0.35', 'decimal', 'Tỷ lệ hoa hồng mặc định cho mẫu lẻ (0–0.9)'],
  ['COMBO_COMMISSION', '0.40', 'decimal', 'Tỷ lệ hoa hồng mặc định cho combo (0–0.9)'],
  ['COOKIE_DAYS', '30', 'integer', 'Số ngày ghi nhận người giới thiệu (1–365)'],
  ['COMMISSION_HOLD_DAYS', '7', 'integer', 'Số ngày giữ hoa hồng trước khi duyệt (0–90)'],
  ['MIN_PAYOUT', '100000', 'integer', 'Số dư tối thiểu để chi (VNĐ)'],
  ['PAYOUT_DAY', '5', 'integer', 'Ngày chi hoa hồng hằng tháng (1–28)'],
  ['RISK_SAME_IP_MAX_ORDERS', '3', 'integer', 'Số đơn đã trả cùng ip_hash của 1 CTV để tạo cảnh báo (2–100)'],
  ['RISK_WINDOW_HOURS', '24', 'integer', 'Khoảng thời gian xét cảnh báo IP (giờ, 1–720)'],
];

var SETTING_RULES = {
  AFFILIATE_ENABLED: { type: 'boolean' },
  PRODUCT_COMMISSION: { type: 'decimal', min: 0, max: 0.9 },
  COMBO_COMMISSION: { type: 'decimal', min: 0, max: 0.9 },
  COOKIE_DAYS: { type: 'integer', min: 1, max: 365 },
  COMMISSION_HOLD_DAYS: { type: 'integer', min: 0, max: 90 },
  MIN_PAYOUT: { type: 'integer', min: 0, max: 100000000 },
  PAYOUT_DAY: { type: 'integer', min: 1, max: 28 },
  RISK_SAME_IP_MAX_ORDERS: { type: 'integer', min: 2, max: 100 },
  RISK_WINDOW_HOURS: { type: 'integer', min: 1, max: 720 },
};

var STATUS = {
  PAY: { PENDING: 'pending', PAID: 'paid', FAILED: 'failed', EXPIRED: 'expired', CANCELLED: 'cancelled', REFUNDED: 'refunded', PARTIAL: 'partially_refunded' },
  ORDER: { NEW: 'new', DELIVERED: 'delivered', DELIVERY_FAILED: 'delivery_failed', CANCELLED: 'cancelled' },
  AFF: { PENDING: 'pending', APPROVED: 'approved', LOCKED: 'locked', REJECTED: 'rejected' },
  COM: { PENDING: 'pending', APPROVED: 'approved', PAID: 'paid', REVERSED: 'reversed' },
  PAYOUT: { DRAFT: 'draft', APPROVED: 'approved', PAID: 'paid', CANCELLED: 'cancelled' },
  RISK: ['open', 'reviewed_ok', 'reviewed_suspicious', 'dismissed'],
  REFUND: ['requested', 'done', 'rejected'],
};

// Thông tin công khai của danh mục (sinh từ data/products.json lúc gas:build). KHÔNG chứa link giao file.
var CATALOG_META = typeof CATALOG_META_BUILD !== 'undefined' ? CATALOG_META_BUILD : { products: [], bundles: [] };
