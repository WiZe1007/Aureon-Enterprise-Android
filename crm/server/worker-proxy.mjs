import { createHmac } from 'node:crypto';
import { equals } from './worker-security.mjs';

// Only a proxy which holds the server-side secret may supply the visitor IP.
// Origin and CSRF are still checked independently by the API.
export function verifiedProxyIp(request, secret, now = Date.now()) {
  if (typeof secret !== 'string' || secret.length < 32) return null;
  const ip = request.headers.get('x-aureon-proxy-ip');
  const stamp = request.headers.get('x-aureon-proxy-time');
  const signature = request.headers.get('x-aureon-proxy-signature');
  if (!ip || !/^[0-9a-fA-F:.]{3,64}$/.test(ip) || !/^\d{13}$/.test(stamp || '') || !/^[a-f0-9]{64}$/.test(signature || '')) return null;
  if (Math.abs(now - Number(stamp)) > 60000) return null;
  const url = new URL(request.url);
  const message = `${stamp}\n${ip}\n${request.method}\n${url.pathname}${url.search}`;
  const expected = createHmac('sha256', secret).update(message).digest('hex');
  return equals(expected, signature) ? ip : null;
}
