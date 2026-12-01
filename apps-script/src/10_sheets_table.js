// ---------- SheetsTable: đọc/ghi một tab theo TÊN CỘT, không dùng số dòng làm định danh ----------
// Chỉ lớp này (và 12_adapters, 50_setup) được gọi SpreadsheetApp.

function SheetsTable(ss, name) {
  this.ss = ss;
  this.name = name;
  this.def = SCHEMA[name];
  this.sheet = ss.getSheetByName(name);
  this._cache = null;
  if (!this.def) throw new Error('Không có schema cho tab ' + name);
}

SheetsTable.prototype.exists = function () { return !!this.sheet; };

SheetsTable.prototype._require = function () {
  if (!this.sheet) throw AppError('Hệ thống chưa khởi tạo tab "' + this.name + '". Chạy setupSchema().', 'NOT_READY', 503);
  if (!this._header) {
    var lastCol = this.sheet.getLastColumn();
    var header = lastCol ? this.sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    var idx = {};
    header.forEach(function (h, i) { if (h) idx[h] = i; });
    this.def.cols.forEach(function (c) {
      if (idx[c[0]] === undefined) throw new Error('Tab ' + this.name + ' thiếu cột ' + c[0]);
    }, this);
    this._header = header;
    this._idx = idx;
  }
  return this.sheet;
};

/** Ghi: chuỗi bắt đầu bằng = + - @ được thêm ' để Sheets không hiểu là công thức. */
function cellOut(type, v) {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'bool') return v === true || v === 'TRUE' || v === 'true';
  if (type === 'id' || type === 'int' || type === 'money') { var n = Number(v); return isNaN(n) ? '' : Math.round(n); }
  if (type === 'rate') { var r = Number(v); return isNaN(r) ? '' : r; }
  var s = type === 'json' ? JSON.stringify(v).slice(0, 45000) : String(v);
  // Dấu ' giữ nguyên văn bản: chặn công thức (= + - @) và chặn Sheets tự đổi chuỗi dạng số/ngày/TRUE thành số
  // (đã gặp trên Staging: SĐT 0943… mất số 0 đầu khi appendRow, làm sai nhận diện "tự mua" theo SĐT).
  return /^[=+\-@0-9.]/.test(s) || /^(true|false)$/i.test(s) ? "'" + s : s;
}

/** Đọc: đổi giá trị ô về kiểu JS. */
function cellIn(type, v) {
  if (type === 'bool') return v === true || String(v).toUpperCase() === 'TRUE';
  if (v === '' || v === null || v === undefined) return null;
  if (type === 'id' || type === 'int' || type === 'money') { var n = Number(v); return isNaN(n) ? null : n; }
  if (type === 'rate') { var r = Number(v); return isNaN(r) ? null : r; }
  if (type === 'json') { try { return JSON.parse(String(v)); } catch (e) { return null; } }
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

SheetsTable.prototype._toObj = function (rowValues, rowNum) {
  var o = { _row: rowNum };
  var idx = this._idx;
  this.def.cols.forEach(function (c) { o[c[0]] = cellIn(c[1], rowValues[idx[c[0]]]); });
  return o;
};

SheetsTable.prototype._toRow = function (obj) {
  var row = this._header.map(function () { return ''; });
  var idx = this._idx;
  this.def.cols.forEach(function (c) { row[idx[c[0]]] = cellOut(c[1], obj[c[0]]); });
  return row;
};

/** Toàn bộ dòng (cache trong một lần chạy, xoá khi ghi). */
SheetsTable.prototype.all = function () {
  if (this._cache) return this._cache;
  var sh = this._require();
  var last = sh.getLastRow();
  if (last < 2) return (this._cache = []);
  var values = sh.getRange(2, 1, last - 1, this._header.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    if (values[i].join('') === '') continue; // bỏ dòng trống
    out.push(this._toObj(values[i], i + 2));
  }
  return (this._cache = out);
};

/** Tìm 1 dòng theo khoá bằng TextFinder trên đúng cột, rồi kiểm tra lại giá trị trong dòng. */
SheetsTable.prototype.findOne = function (col, value) {
  if (value === null || value === undefined || value === '') return null;
  var sh = this._require();
  var last = sh.getLastRow();
  if (last < 2) return null;
  var c = this._idx[col] + 1;
  var matches = sh.getRange(2, c, last - 1, 1).createTextFinder(String(value)).matchEntireCell(true).findAll();
  for (var i = 0; i < matches.length; i++) {
    var r = matches[i].getRow();
    var obj = this._toObj(sh.getRange(r, 1, 1, this._header.length).getValues()[0], r);
    if (String(obj[col]) === String(value)) return obj;
  }
  return null;
};

SheetsTable.prototype.findAll = function (col, value) {
  return this.all().filter(function (o) { return String(o[col]) === String(value); });
};

SheetsTable.prototype.get = function (id) { return id === null || id === undefined ? null : this.findOne('id', id); };

/** Thêm dòng. Người gọi PHẢI đang giữ LockService (ctx.withLock). */
SheetsTable.prototype.insert = function (obj) {
  var sh = this._require();
  sh.appendRow(this._toRow(obj));
  this._cache = null;
  return obj;
};

/** Cập nhật theo khoá (mặc định id). Ghi lại cả dòng sau khi xác minh khoá. Người gọi PHẢI giữ lock. */
SheetsTable.prototype.update = function (keyValue, patch, keyCol) {
  var col = keyCol || 'id';
  var cur = this.findOne(col, keyValue);
  if (!cur) throw new Error('Không tìm thấy ' + this.name + ' ' + col + '=' + keyValue);
  var next = {};
  for (var k in cur) next[k] = cur[k];
  for (var p in patch) next[p] = patch[p];
  if (this._idx.updated_at !== undefined && patch.updated_at === undefined) next.updated_at = isoNow();
  this.sheet.getRange(cur._row, 1, 1, this._header.length).setValues([this._toRow(next)]);
  this._cache = null;
  next._row = cur._row;
  return next;
};
