import {publishSessionChange} from './session-sync.js';

let csrfToken = '';
let sessionRevision = 0;
const sessionMutations = new Set(['/auth/login', '/auth/register', '/auth/logout', '/auth/password', '/auth/setup-team']);
export function invalidateSessionRequests() { sessionRevision++; csrfToken = ''; }
export async function api(path, options = {}) {
  const requestRevision = sessionRevision;
  const { timeoutMs = 15000, signal: externalSignal, ...requestOptions } = options;
  const method = (requestOptions.method || 'GET').toUpperCase();
  const controller = new AbortController();
  const checkCurrentSession = () => {
    if (controller.signal.aborted) throw controller.signal.reason || new DOMException('Aborted', 'AbortError');
    if (requestRevision !== sessionRevision) throw new DOMException('The session changed.', 'AbortError');
  };
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const abortExternal = () => controller.abort(externalSignal.reason);
  if (externalSignal?.aborted) abortExternal();
  else externalSignal?.addEventListener('abort', abortExternal, { once: true });
  try {
    const response = await fetch(`/api${path}`, {
      ...requestOptions, method, credentials: 'same-origin', signal: controller.signal,
      headers: { Accept: 'application/json', ...(requestOptions.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' ? { 'X-CSRF-Token': csrfToken } : {}), ...requestOptions.headers },
      body: requestOptions.body !== undefined ? JSON.stringify(requestOptions.body) : undefined
    });
    checkCurrentSession();
    // A gateway or host fallback can return HTML with HTTP 200. It must never
    // look like a successful save and close the editor with no saved record.
    const data = await response.json().catch(() => null);
    checkCurrentSession();
    if (!response.ok) {
      const error = new Error(data?.error?.message || 'Something went wrong. Please try again.');
      error.code = data?.error?.code; error.fields = data?.error?.fields || {}; error.status = response.status;
      if (response.status === 401 && !['/auth/login', '/auth/register', '/auth/session'].includes(path)) window.dispatchEvent(new Event('aureon:sessionexpired'));
      throw error;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      const error = new Error('Something went wrong. Please try again.');
      error.code = 'invalid_response'; error.fields = {}; error.status = response.status;
      throw error;
    }
    if (sessionMutations.has(path)) sessionRevision++;
    if (data.csrfToken) csrfToken = data.csrfToken;
    if (path === '/auth/logout') csrfToken = '';
    if (sessionMutations.has(path)) publishSessionChange();
    return data;
  } catch (error) {
    if (timedOut) throw new Error('The request timed out. Please try again.');
    if (externalSignal?.aborted) throw error;
    if (error instanceof TypeError) throw new Error('Could not connect. Check your connection and try again.');
    throw error;
  } finally { clearTimeout(timeout); externalSignal?.removeEventListener('abort', abortExternal); }
}
