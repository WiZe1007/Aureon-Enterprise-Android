const sessionChangeKey = 'aureon.crm.auth-change';

export function sameSessionIdentity(previous, next) {
  return Boolean(previous?.id && next?.id && previous?.role && next?.role
    && previous.id === next.id && previous.role === next.role);
}

export function publishSessionChange(target = typeof window === 'undefined' ? null : window) {
  try {
    // A notification only: never put identities, cookies, tokens or credentials
    // in storage. Other tabs retrieve their current session from the API.
    target.localStorage.setItem(sessionChangeKey, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  } catch { /* Dashboard identity checks also cover storage-restricted tabs. */ }
}

export function subscribeSessionChanges(listener, target = typeof window === 'undefined' ? null : window) {
  if (!target) return () => {};
  const changed = event => { if (event.key === sessionChangeKey && event.newValue) listener(); };
  target.addEventListener('storage', changed);
  return () => target.removeEventListener('storage', changed);
}
