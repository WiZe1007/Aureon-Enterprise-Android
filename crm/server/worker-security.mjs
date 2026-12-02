import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Buffer } from 'node:buffer';

const scrypt = promisify(scryptCallback);
export const token = () => randomBytes(32).toString('base64url');
export const digest = value => createHash('sha256').update(value).digest('hex');
export const equals = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:16384:8:1:${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, n, r, p, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const key = await scrypt(password, salt, 64, { N: Number(n), r: Number(r), p: Number(p) });
  return equals(key.toString('hex'), hash);
}

export class ApiError extends Error {
  constructor(status, code, message, fields) { super(message); Object.assign(this, { status, code, fields }); }
}

export const invalid = (field, message) => { throw new ApiError(422, 'validation_error', 'Please check the form details.', { [field]: message }); };
export function allowFields(body, fields) {
  const unknown = Object.keys(body).filter(key => !fields.includes(key));
  if (unknown.length) throw new ApiError(422, 'unknown_fields', 'The request contains unsupported fields.',
    Object.fromEntries(unknown.map(field => [field, 'This field cannot be changed here.'])));
  return body;
}

export function attachmentData(body) {
  allowFields(body, ['name', 'mime', 'dataBase64']);
  const name = text(body.name, 'name', 180, true).replace(/[\x00-\x1f\x7f/\\]/g, '_');
  const mime = choice(body.mime, ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], 'mime');
  const encoded = body.dataBase64;
  if (typeof encoded !== 'string' || !encoded || encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) invalid('dataBase64', 'The attachment contains invalid Base64 data.');
  if (encoded.length > Math.ceil(5242880 / 3) * 4) throw new ApiError(413, 'attachment_too_large', 'Attachments must be 5 MiB or smaller.');
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.toString('base64') !== encoded) invalid('dataBase64', 'The attachment contains invalid Base64 data.');
  if (bytes.length > 5242880) throw new ApiError(413, 'attachment_too_large', 'Attachments must be 5 MiB or smaller.');
  const validMagic = {
    'image/png': bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/jpeg': bytes.length >= 5 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217,
    'image/webp': bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' && bytes.readUInt32LE(4) === bytes.length - 8,
    'application/pdf': bytes.length >= 14 && /^%PDF-[12]\.\d/.test(bytes.toString('ascii', 0, 8)) && bytes.subarray(Math.max(0, bytes.length - 1024)).includes(Buffer.from('%%EOF'))
  }[mime];
  if (!validMagic) invalid('mime', 'The file contents do not match the selected PDF or image type.');
  return { name, mime, bytes };
}
export const email = (value, field = 'email') => {
  const result = text(value, field, 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) invalid(field, 'Enter a valid email address.');
  return result;
};
export function text(value, field, maximum = 100, required = false) {
  if (value === undefined || value === null) { if (required) invalid(field, 'This field is required.'); return ''; }
  if (typeof value !== 'string' || value.includes('\0')) invalid(field, 'Enter text in this field.');
  const result = value.trim();
  if (result.length > maximum) invalid(field, `Use no more than ${maximum} characters.`);
  if (required && !result) invalid(field, 'This field is required.');
  return result;
}
export function choice(value, choices, field, fallback) {
  const result = value === undefined ? fallback : value;
  if (!choices.includes(result)) invalid(field, 'Choose a valid option.');
  return result;
}
export function date(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid(field, 'Use a date in YYYY-MM-DD format.');
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value < '1900-01-01') invalid(field, 'Enter a valid calendar date.');
  return value;
}
export function money(value, field, { nullable = false, positive = false, decimals = 2 } = {}) {
  if (nullable && (value === null || value === '' || value === undefined)) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e7 || (positive && value === 0)) invalid(field, 'Enter a valid amount.');
  const scale = 10 ** decimals;
  if (Math.abs(value * scale - Math.round(value * scale)) > .000001) invalid(field, `Use no more than ${decimals} decimal places.`);
  return Math.round(value * scale);
}
export function safeUrl(value, field, host, pathPrefix) {
  const result = text(value, field, 600);
  if (!result) return '';
  let url;
  try { url = new URL(result); } catch { invalid(field, 'Enter a complete HTTPS URL.'); }
  const validPath = url.pathname.startsWith(pathPrefix) && (pathPrefix.endsWith('/') || url.pathname === pathPrefix || url.pathname.startsWith(`${pathPrefix}/`));
  if (url.protocol !== 'https:' || url.hostname !== host || url.port || url.username || url.password || !validPath) invalid(field, `Use an HTTPS URL on ${host}${pathPrefix}.`);
  return url.href;
}

export function tronAddress(value) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value)) return false;
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let decoded = 0n;
  for (const char of value) decoded = decoded * 58n + BigInt(alphabet.indexOf(char));
  let hex = decoded.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const bytes = Buffer.from(hex, 'hex');
  if (bytes.length !== 25 || bytes[0] !== 0x41) return false;
  const checksum = createHash('sha256').update(createHash('sha256').update(bytes.subarray(0, 21)).digest()).digest().subarray(0, 4);
  return timingSafeEqual(checksum, bytes.subarray(21));
}

export async function readJson(request, maximum = 32768) {
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) throw new ApiError(415, 'json_required', 'Send an application/json request.');
  if (Number(request.headers.get('content-length')) > maximum) throw new ApiError(413, 'payload_too_large', 'The request is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, 'invalid_json', 'The request contains invalid JSON.');
  const decoder = new TextDecoder();
  let size = 0;
  let source = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) { await reader.cancel(); throw new ApiError(413, 'payload_too_large', 'The request is too large.'); }
      source += decoder.decode(value, { stream: true });
    }
    source += decoder.decode();
  } finally { reader.releaseLock(); }
  try {
    const value = JSON.parse(source);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new ApiError(400, 'invalid_json', 'The request contains invalid JSON.'); }
}
