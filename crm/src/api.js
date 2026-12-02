let csrfToken = '';
export async function api(path, options = {}) {
  const { timeoutMs = 15000, signal: externalSignal, ...requestOptions } = options;
  const method = (requestOptions.method || 'GET').toUpperCase();
  const controller = new AbortController();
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
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error?.message || 'Something went wrong. Please try again.');
      error.code = data.error?.code; error.fields = data.error?.fields || {}; error.status = response.status;
      if (response.status === 401 && !['/auth/login', '/auth/register', '/auth/session'].includes(path)) window.dispatchEvent(new Event('aureon:sessionexpired'));
      throw error;
    }
    if (data.csrfToken) csrfToken = data.csrfToken;
    if (path === '/auth/logout') csrfToken = '';
    return data;
  } catch (error) {
    if (timedOut) throw new Error('The request timed out. Please try again.');
    if (externalSignal?.aborted) throw error;
    if (error instanceof TypeError) throw new Error('Could not connect. Check your connection and try again.');
    throw error;
  } finally { clearTimeout(timeout); externalSignal?.removeEventListener('abort', abortExternal); }
}
