// Tiện ích dùng chung cho backend.
import { createHash, randomInt } from 'node:crypto';

/** Lỗi hiển thị được cho khách (thông điệp thân thiện, mã HTTP 4xx). */
export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.userMessage = message;
    this.status = status;
  }
}

export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

/** Băm IP có muối (IP_HASH_SALT). Không có muối thì không lưu gì, tránh lưu băm dễ dò ngược. */
export function hashIp(ip, salt = process.env.IP_HASH_SALT) {
  if (!ip || !salt) return null;
  return sha256(`${salt}|${String(ip).trim()}`);
}

/** Chuẩn hoá SĐT Việt Nam về dạng 0xxxxxxxxx (docs/audit/08). Giữ nguyên nếu không nhận ra. */
export function normalizePhone(raw) {
  let s = String(raw || '').replace(/[\s.\-()]/g, '');
  if (!s) return null;
  if (s.startsWith('+84')) s = '0' + s.slice(3);
  else if (/^84\d{9}$/.test(s)) s = '0' + s.slice(2);
  return s.slice(0, 20);
}

export const normalizeEmail = (raw) => String(raw || '').trim().toLowerCase().slice(0, 254);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s) => EMAIL_RE.test(s);

/** orderCode giữ định dạng hiện tại của Apps Script: Date.now() + 1 chữ số ngẫu nhiên (14 chữ số). */
export function newOrderCode(now = Date.now()) {
  return BigInt(String(now) + String(randomInt(10)));
}

export const money = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Link giao file luôn ở dạng /copy (giống toCopyUrl trong Apps Script). */
export function toCopyUrl(url) {
  const m = String(url || '').match(/\/d\/([A-Za-z0-9_-]+)/);
  return m ? `https://docs.google.com/spreadsheets/d/${m[1]}/copy` : null;
}

export const siteUrl = (env = process.env) => String(env.SITE_URL || '').replace(/\/$/, '');
