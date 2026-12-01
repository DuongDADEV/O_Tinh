// ---------- Repositories: truy cập dữ liệu theo nghiệp vụ, services chỉ dùng lớp này ----------

function makeRepos(ss, props, cache) {
  var t = {};
  Object.keys(SCHEMA).forEach(function (name) { t[name] = new SheetsTable(ss, name); });

  /** Cấp ID tăng dần từ Script Properties. Người gọi PHẢI giữ lock. Lần đầu tính từ ID lớn nhất đang có. */
  function nextId(tableName) {
    var seq = SCHEMA[tableName].seq;
    var key = 'SEQ_' + seq;
    var cur = toInt(props.getProperty(key), NaN);
    if (isNaN(cur)) {
      cur = 0;
      Object.keys(SCHEMA).forEach(function (n) {
        if (SCHEMA[n].seq === seq && t[n].exists()) t[n].all().forEach(function (r) { if (r.id > cur) cur = r.id; });
      });
    }
    cur += 1;
    props.setProperty(key, String(cur));
    return cur;
  }

  function insertWithId(name, obj) {
    obj.id = nextId(name);
    var now = isoNow();
    if (SCHEMA[name].cols.some(function (c) { return c[0] === 'created_at'; }) && !obj.created_at) obj.created_at = now;
    if (SCHEMA[name].cols.some(function (c) { return c[0] === 'updated_at'; }) && !obj.updated_at) obj.updated_at = now;
    return t[name].insert(obj);
  }

  // ----- danh mục (cache 10 phút, xoá khi admin sửa) -----
  var CATALOG_KEY = 'catalog_v2';
  function catalog() {
    var hit = cache.get(CATALOG_KEY);
    if (hit) return JSON.parse(hit);
    var products = t.products.all(), combos = t.combos.all(), items = t.combo_items.all();
    var data = { products: products, combos: combos, items: items };
    try { cache.put(CATALOG_KEY, JSON.stringify(data), 600); } catch (e) {}
    return data;
  }
  function clearCatalog() { cache.remove(CATALOG_KEY); }

  // ----- cấu hình (cache 10 phút) -----
  var SETTINGS_KEY = 'settings_v2';
  function settingsMap() {
    var hit = cache.get(SETTINGS_KEY);
    if (hit) return JSON.parse(hit);
    var map = {};
    DEFAULT_SETTINGS.forEach(function (d) { map[d[0]] = d[1]; });
    if (t.settings.exists()) t.settings.all().forEach(function (r) { map[r.setting_key] = r.setting_value; });
    try { cache.put(SETTINGS_KEY, JSON.stringify(map), 600); } catch (e) {}
    return map;
  }

  return {
    tables: t,
    nextId: nextId,
    insert: insertWithId,
    catalog: catalog,
    clearCatalog: clearCatalog,
    settingsMap: settingsMap,
    clearSettings: function () { cache.remove(SETTINGS_KEY); },

    users: {
      get: function (id) { return t.users.get(id); },
      byEmail: function (email) { return t.users.findOne('email', normEmail(email)); },
      insert: function (o) { return insertWithId('users', o); },
      update: function (id, p) { return t.users.update(id, p); },
      all: function () { return t.users.all(); },
    },
    profiles: {
      get: function (id) { return t.affiliate_profiles.get(id); },
      byUser: function (userId) { return t.affiliate_profiles.findOne('user_id', userId); },
      byCode: function (code) { return t.affiliate_profiles.findOne('affiliate_code', String(code || '').toUpperCase()); },
      byEmail: function (email) { return t.affiliate_profiles.findOne('email', normEmail(email)); },
      insert: function (o) { return insertWithId('affiliate_profiles', o); },
      update: function (id, p) { return t.affiliate_profiles.update(id, p); },
      all: function () { return t.affiliate_profiles.all(); },
    },
    orders: {
      get: function (id) { return t.orders.get(id); },
      byCode: function (code) { return t.orders.findOne('order_code', String(code)); },
      insert: function (o) { return insertWithId('orders', o); },
      update: function (id, p) { return t.orders.update(id, p); },
      all: function () { return t.orders.all(); },
      byAffiliate: function (affId) { return t.orders.findAll('affiliate_id', affId); },
      exists: function () { return t.orders.exists(); },
    },
    clicks: {
      byClickId: function (cid) { return t.affiliate_clicks.findOne('click_id', cid); },
      get: function (id) { return t.affiliate_clicks.get(id); },
      insert: function (o) { return insertWithId('affiliate_clicks', o); },
      all: function () { return t.affiliate_clicks.all(); },
      byAffiliate: function (affId) { return t.affiliate_clicks.findAll('affiliate_id', affId); },
    },
    commissions: {
      get: function (id) { return t.commissions.get(id); },
      byOrder: function (orderId) { return t.commissions.findOne('order_id', orderId); },
      insert: function (o) { return insertWithId('commissions', o); },
      update: function (id, p) { return t.commissions.update(id, p); },
      all: function () { return t.commissions.all(); },
      byAffiliate: function (affId) { return t.commissions.findAll('affiliate_id', affId); },
    },
    adjustments: {
      byRefund: function (refundId) { return t.commission_adjustments.findOne('refund_id', refundId); },
      byCommission: function (cid) { return t.commission_adjustments.findAll('commission_id', cid); },
      insert: function (o) { return insertWithId('commission_adjustments', o); },
      update: function (id, p) { return t.commission_adjustments.update(id, p); },
      all: function () { return t.commission_adjustments.all(); },
    },
    payouts: {
      get: function (id) { return t.payouts.get(id); },
      insert: function (o) { return insertWithId('payouts', o); },
      update: function (id, p) { return t.payouts.update(id, p); },
      all: function () { return t.payouts.all(); },
      byAffiliate: function (affId) { return t.payouts.findAll('affiliate_id', affId); },
    },
    risks: {
      get: function (id) { return t.risk_alerts.get(id); },
      byKey: function (k) { return t.risk_alerts.findOne('dedupe_key', k); },
      insert: function (o) { return insertWithId('risk_alerts', o); },
      update: function (id, p) { return t.risk_alerts.update(id, p); },
      all: function () { return t.risk_alerts.all(); },
    },
    settings: {
      get: function (k) { return t.settings.findOne('setting_key', k); },
      insert: function (o) { o.updated_at = o.updated_at || isoNow(); return t.settings.insert(o); },
      update: function (k, p) { return t.settings.update(k, p, 'setting_key'); },
      all: function () { return t.settings.all(); },
    },
    audit: {
      insert: function (o) { return insertWithId('audit_logs', o); },
      all: function () { return t.audit_logs.all(); },
    },
    sessions: {
      byHash: function (h) { return t.user_sessions.findOne('token_hash', h); },
      insert: function (o) { return insertWithId('user_sessions', o); },
      update: function (id, p) { return t.user_sessions.update(id, p); },
      byUser: function (uid) { return t.user_sessions.findAll('user_id', uid); },
      all: function () { return t.user_sessions.all(); },
    },
    comboItems: {
      /** Thay toàn bộ thành phần của một combo (bảng liên kết, không phải dữ liệu giao dịch). Người gọi giữ lock. */
      replace: function (comboId, rows) {
        var tb = t.combo_items;
        var sh = tb._require();
        tb.all().filter(function (x) { return x.combo_id === comboId; }).map(function (x) { return x._row; })
          .sort(function (a, b) { return b - a; }).forEach(function (row) { sh.deleteRow(row); });
        tb._cache = null;
        rows.forEach(function (x) { tb.insert(x); });
      },
    },
    events: {
      byKey: function (k) { return t.payment_events.findOne('event_key', k); },
      insert: function (o) { return insertWithId('payment_events', o); },
      update: function (id, p) { return t.payment_events.update(id, p); },
    },
    refunds: {
      get: function (id) { return t.refunds.get(id); },
      byOrder: function (orderId) { return t.refunds.findAll('order_id', orderId); },
      insert: function (o) { return insertWithId('refunds', o); },
      update: function (id, p) { return t.refunds.update(id, p); },
      all: function () { return t.refunds.all(); },
    },
  };
}
