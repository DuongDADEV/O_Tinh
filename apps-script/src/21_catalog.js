// ---------- Danh mục: mẫu lẻ (products), combo (combos), thành phần combo (combo_items) ----------

var Catalog = {
  /** Sản phẩm hoặc combo theo mã. */
  byCode: function (ctx, code) {
    var c = ctx.repos.catalog();
    code = String(code || '').trim().toUpperCase();
    var p = c.products.filter(function (x) { return x.product_code === code; })[0];
    if (p) return p;
    return c.combos.filter(function (x) { return x.product_code === code; })[0] || null;
  },
  byId: function (ctx, id) {
    var c = ctx.repos.catalog();
    return c.products.concat(c.combos).filter(function (x) { return x.id === Number(id); })[0] || null;
  },
  /** Thành phần giao file theo đúng thứ tự position. Mẫu lẻ trả chính nó. */
  components: function (ctx, item) {
    if (item.product_type !== 'combo') return [item];
    var c = ctx.repos.catalog();
    return c.items
      .filter(function (i) { return i.combo_id === item.id; })
      .sort(function (a, b) { return (a.position || 0) - (b.position || 0); })
      .map(function (i) { return c.products.filter(function (p) { return p.id === i.product_id; })[0]; })
      .filter(Boolean);
  },
  /** Link /copy cho một sản phẩm/combo. Ném lỗi nếu thiếu (không giao thiếu file). */
  deliveryLinks: function (ctx, item) {
    var parts = Catalog.components(ctx, item);
    if (!parts.length) throw new Error('Combo ' + item.product_code + ' chưa có thành phần');
    return parts.map(function (p) {
      if (!p.delivery_url) throw new Error('Thiếu delivery_url cho ' + p.product_code);
      return { code: p.product_code, name: p.name, url: toCopyUrl(p.delivery_url) };
    });
  },
  /** Bản công khai cho admin (không có delivery_url, chỉ cho biết có/không). */
  adminView: function (ctx) {
    var c = ctx.repos.catalog();
    var strip = function (p) {
      return {
        id: p.id, product_code: p.product_code, slug: p.slug, name: p.name, product_type: p.product_type,
        price: p.price, original_price: p.original_price, status: p.status,
        commission_rate_override: p.commission_rate_override, has_delivery_url: !!p.delivery_url,
        items: p.product_type === 'combo' ? Catalog.components(ctx, p).map(function (x) { return x.product_code; }) : [],
      };
    };
    return c.products.map(strip).concat(c.combos.map(strip));
  },
  /** So giá/trạng thái với catalog.json công khai của website. Trả danh sách lệch. */
  diffWithSite: function (ctx, site) {
    var diffs = [];
    var map = {};
    (site.items || []).forEach(function (s) { map[s.code] = s; });
    Catalog.adminView(ctx).forEach(function (p) {
      var s = map[p.product_code];
      if (!s) { diffs.push({ code: p.product_code, field: 'missing_on_site', sheet: p.price, site: null }); return; }
      if (Number(s.price) !== Number(p.price)) diffs.push({ code: p.product_code, field: 'price', sheet: p.price, site: s.price });
      delete map[p.product_code];
    });
    Object.keys(map).forEach(function (k) { diffs.push({ code: k, field: 'missing_in_sheet', sheet: null, site: map[k].price }); });
    return diffs;
  },
};
