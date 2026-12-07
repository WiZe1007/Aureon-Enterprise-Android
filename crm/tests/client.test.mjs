import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serializeCsv, money, consoleStatus, updateConsoleTabInAddress} from '../src/utils.js';
import {api, invalidateSessionRequests} from '../src/api.js';
import {sameSessionIdentity, subscribeSessionChanges} from '../src/session-sync.js';

test('CSV exports escape formulas including whitespace prefixes and preserve multiline notes', () => {
  const csv = serializeCsv(['Console', 'Note'], [['Studio, Inc.', 'A "quoted"\nupdate'], ['=HYPERLINK("bad")', '  +cmd'], ['@SUM(A1)', '\t=SUM(A1)']]);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes('"Studio, Inc."'));
  assert.ok(csv.includes('"A ""quoted""\nupdate"'));
  assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"'));
  assert.ok(csv.includes('"\'  +cmd"'));
  assert.ok(csv.includes('"\'\t=SUM(A1)"'));
});

test('money preserves USDT precision and currency separation', () => {
  const previous = globalThis.document;
  globalThis.document = {documentElement: {lang: 'en'}};
  try {
    assert.equal(money(0.123456, 'USDT'), '0.123456 USDT');
    assert.equal(money(1250.5, 'USD'), '$1,250.50');
    assert.equal(money(null), '—');
    assert.equal(money('invalid'), '—');
    assert.equal(consoleStatus({id: 'a', status: 'account_rejected'}, [{consoleId: 'a', status: 'app_live'}]), 'account_rejected');
  } finally { globalThis.document = previous; }
});

test('API timeout still aborts when caller also supplies a signal', async () => {
  const previous = globalThis.fetch;
  let signal;
  globalThis.fetch = (_path, options) => new Promise((_resolve, reject) => {
    signal = options.signal;
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
  });
  try {
    await assert.rejects(api('/dashboard', {signal: new AbortController().signal, timeoutMs: 10}), /request timed out/);
    assert.equal(signal.aborted, true);
  } finally { globalThis.fetch = previous; }
});

test('caller cancellation stays distinguishable from timeout', async () => {
  const previous = globalThis.fetch;
  const controller = new AbortController();
  globalThis.fetch = (_path, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
  });
  try {
    const request = api('/dashboard', {signal: controller.signal});
    controller.abort();
    await assert.rejects(request, {name: 'AbortError'});
  } finally { globalThis.fetch = previous; }
});

test('expired security sessions return the workspace to sign-in without treating a failed login as expiry', async () => {
  const previousFetch = globalThis.fetch;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  let expired = 0;
  globalThis.window.addEventListener('aureon:sessionexpired', () => expired++);
  globalThis.fetch = async () => new Response(JSON.stringify({error: {code: 'auth_required', message: 'Please sign in to continue.'}}), {status: 401});
  try {
    await assert.rejects(api('/auth/sessions'), /sign in/);
    assert.equal(expired, 1);
    await assert.rejects(api('/auth/login', {method: 'POST', body: {}}), /sign in/);
    assert.equal(expired, 1);
  } finally { globalThis.fetch = previousFetch; globalThis.window = previousWindow; }
});

test('successful HTTP fallbacks cannot masquerade as a saved API record', async () => {
  const previous = globalThis.fetch;
  try {
    for (const body of ['<!doctype html><title>Website fallback</title>', '{broken', 'null', '[]', '"ok"']) {
      globalThis.fetch = async () => new Response(body, {status: 200});
      await assert.rejects(api('/consoles', {method: 'POST', body: {name: 'QA console'}}), {code: 'invalid_response', status: 200});
    }
    globalThis.fetch = async () => new Response(JSON.stringify({console: {id: 'confirmed'}}), {status: 201});
    assert.deepEqual(await api('/consoles', {method: 'POST', body: {name: 'QA console'}}), {console: {id: 'confirmed'}});
  } finally {globalThis.fetch = previous;}
});

test('non-JSON expired-session responses still return the workspace to sign-in', async () => {
  const previousFetch = globalThis.fetch;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  let expired = 0;
  globalThis.window.addEventListener('aureon:sessionexpired', () => expired++);
  globalThis.fetch = async () => new Response('Authentication required', {status: 401});
  try {
    await assert.rejects(api('/dashboard'), {status: 401});
    assert.equal(expired, 1);
  } finally {globalThis.fetch = previousFetch; globalThis.window = previousWindow;}
});

test('changing console sections preserves the selected tab in the refreshable URL', () => {
  const changes = [];
  const state = {navigation: 'retained'};
  const browser = {
    location: {href: 'https://example.test/crm/?ref=partner#consoles?console=console-a&tab=overview&filter=rented'},
    history: {state, replaceState: (...args) => changes.push(args)}
  };
  updateConsoleTabInAddress('console-a', 'payments', browser);
  assert.deepEqual(changes, [[state, '', '/crm/?ref=partner#consoles?console=console-a&tab=payments&filter=rented']]);
  updateConsoleTabInAddress('another-console', 'history', browser);
  assert.equal(changes.length, 1, 'A stale drawer must not overwrite another record’s address');
});

test('cross-tab login notifications clear old private state and refresh the receiving tab’s CSRF', async () => {
  const previousFetch = globalThis.fetch, previousWindow = globalThis.window;
  const receivingApi = await import('../src/api.js?cross-tab-regression');
  const receivingWindow = new EventTarget();
  const notifications = [];
  const oldUser = {id: 'team-a', role: 'team'};
  const nextUser = {id: 'client-b', role: 'client'};
  let currentUser = oldUser;
  let csrf = 'old-session-csrf';
  let privateDrawer = {note: 'Only the original team can view this'};
  let visibleUser = oldUser;
  let revalidated;
  globalThis.window = {localStorage: {setItem(key, value) {
    notifications.push({key, value});
    const event = new Event('storage'); Object.assign(event, {key, newValue: value});
    receivingWindow.dispatchEvent(event);
  }}};
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/login') { currentUser = nextUser; csrf = 'new-session-csrf'; }
    if (path === '/api/consoles') {
      assert.equal(options.headers['X-CSRF-Token'], 'new-session-csrf');
      return Response.json({console: {id: 'client-console'}});
    }
    return Response.json({user: currentUser, csrfToken: csrf});
  };
  const unsubscribe = subscribeSessionChanges(() => {
    privateDrawer = null;
    receivingApi.invalidateSessionRequests();
    revalidated = receivingApi.api('/auth/session').then(session => { visibleUser = session.user; });
  }, receivingWindow);
  try {
    await receivingApi.api('/auth/session');
    await api('/auth/login', {method: 'POST', body: {email: 'qa@example.test', password: 'never-store-this'}});
    assert.equal(privateDrawer, null, 'Private cached records must clear before session revalidation finishes');
    await revalidated;
    assert.deepEqual(visibleUser, nextUser);
    assert.equal(sameSessionIdentity(oldUser, visibleUser), false);
    assert.equal(sameSessionIdentity(oldUser, {...oldUser, role: 'client'}), false);
    await receivingApi.api('/consoles', {method: 'POST', body: {name: 'New client console'}});
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].value, /^\d+-[a-z0-9]+$/);
    assert.doesNotMatch(JSON.stringify(notifications), /never-store-this|qa@example|old-session-csrf|new-session-csrf|client-b|team-a/);
    unsubscribe();
    privateDrawer = {note: 'No listener after unmount'};
    const event = new Event('storage'); Object.assign(event, {key: notifications[0].key, newValue: 'new-change'});
    receivingWindow.dispatchEvent(event);
    assert.ok(privateDrawer, 'Unmounted workspaces must remove their storage listener');
  } finally {unsubscribe(); globalThis.fetch = previousFetch; globalThis.window = previousWindow;}
});

test('an old unauthorized response cannot sign out a newly validated session', async () => {
  const previousFetch = globalThis.fetch, previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  let expired = 0, finishOld;
  globalThis.window.addEventListener('aureon:sessionexpired', () => expired++);
  globalThis.fetch = () => new Promise(resolve => { finishOld = resolve; });
  try {
    const stale = api('/dashboard');
    const rejected = assert.rejects(stale, {name: 'AbortError'});
    invalidateSessionRequests();
    globalThis.fetch = async () => Response.json({user: {id: 'new-client', role: 'client'}, csrfToken: 'fresh'});
    await api('/auth/session');
    finishOld(Response.json({error: {code: 'auth_required', message: 'Please sign in to continue.'}}, {status: 401}));
    await rejected;
    assert.equal(expired, 0);
  } finally {globalThis.fetch = previousFetch; globalThis.window = previousWindow;}
});

test('a superseded session response cannot replace the current CSRF token', async () => {
  const previousFetch = globalThis.fetch;
  let finishOld;
  globalThis.fetch = () => new Promise(resolve => { finishOld = resolve; });
  try {
    const stale = api('/auth/session');
    const rejected = assert.rejects(stale, {name: 'AbortError'});
    invalidateSessionRequests();
    globalThis.fetch = async () => Response.json({user: {id: 'current', role: 'client'}, csrfToken: 'current-csrf'});
    await api('/auth/session');
    finishOld(Response.json({user: {id: 'old', role: 'team'}, csrfToken: 'old-csrf'}));
    await rejected;
    globalThis.fetch = async (_path, options) => {
      assert.equal(options.headers['X-CSRF-Token'], 'current-csrf');
      return Response.json({ok: true});
    };
    await api('/profile', {method: 'PATCH', body: {name: 'Current client'}});
  } finally {globalThis.fetch = previousFetch;}
});
