import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, invalidateSessionRequests } from './api.js';
import Auth from './Auth.jsx';
import Avatar from './Avatar.jsx';
import Dashboard, { ConsoleTable, ActivityList } from './Dashboard.jsx';
import ConsoleDetail from './ConsoleDetail.jsx';
import WorkspaceSettings from './WorkspaceSettings.jsx';
import { SubmitConsoleForm, PaymentForm, ProfileForm } from './RecordForms.jsx';
import { Icon, BrandMark } from './icons.jsx';
import { useI18n, LanguageSelect } from './i18n.jsx';
import { ThemeToggle } from './Theme.jsx';
import { sameSessionIdentity, subscribeSessionChanges } from './session-sync.js';
import { formatDate, dateToday } from './utils.js';
import { ApplicationsView, PaymentsView, ClientsView, ClientDetail, CalendarView, NotificationsView } from './workspace-tools.jsx';
import './workspace-tools.css';

const views = {
  overview: ['Overview', 'Partnership overview', 'All your consoles, publishing milestones and payouts, together.'],
  consoles: ['Consoles', 'Your console workspace', 'Submit, review and manage every Google Play console.'],
  applications: ['Applications', 'Publication pipeline', 'Follow preparation, moderation, releases and updates.'],
  payments: ['Payments', 'Payouts & agreements', 'Your agreed payments, methods and transaction history.'],
  clients: ['Clients', 'Your partners', 'A clear view of every client and their consoles.'],
  calendar: ['Calendar', 'Partnership calendar', 'Recorded application milestones and payment due dates.'],
  notifications: ['Notifications', 'Your updates', 'Stay informed and keep track of unread partnership updates.'],
  activity: ['Activity', 'Workspace activity', 'Every milestone, decision and update in one timeline.'],
  settings: ['Settings', 'Account settings', 'Manage your profile, appearance and security.']
};
const nav = [['overview', 'home'], ['consoles', 'layers'], ['applications', 'grid'], ['payments', 'wallet'], ['clients', 'users'], ['calendar', 'calendar'], ['activity', 'activity']];
const detailTabs = ['overview', 'applications', 'payments', 'history', 'attachments'];
const plainNavigation = event => !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
function readRoute() {
  const [route, parameters = ''] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(parameters);
  return {
    view: Object.hasOwn(views, route) ? route : 'overview',
    record: params.get('console') ? { id: params.get('console'), initialTab: detailTabs.includes(params.get('tab')) ? params.get('tab') : 'overview' } : null
  };
}

export default function App() {
  const { t } = useI18n();
  const [user, setUserState] = useState(null);
  const userRef = useRef(null);
  const setUser = useCallback(next => { userRef.current = next; setUserState(next); }, []);
  const [data, setData] = useState(null);
  const [boot, setBoot] = useState(true);
  const [demo, setDemo] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState(() => readRoute().view);
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null);
  const [record, setRecord] = useState(() => readRoute().record);
  const [clientId, setClientId] = useState('');
  const [listPreset, setListPreset] = useState({ view: '', status: 'all' });
  const [clientDetailId, setClientDetailId] = useState(null);
  const [toast, setToast] = useState('');
  const [mobile, setMobile] = useState(false);
  const requestId = useRef(0);
  const sessionRequestId = useRef(0);
  const sessionController = useRef(null);
  const lastRefresh = useRef(0);
  const toastTimer = useRef(null);
  const sidebar = useRef(null);
  const menuButton = useRef(null);
  const searchInput = useRef(null);
  const searchModifier = /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘' : 'Ctrl';

  const notify = useCallback(message => {
    setToast(message); clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4500);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const clearWorkspace = useCallback(() => {
    invalidateSessionRequests();
    requestId.current++;
    setData(null); setRecord(null); setModal(null); setClientDetailId(null);
    setQuery(''); setClientId(''); setListPreset({view: '', status: 'all'});
    setMobile(false); setView('overview'); setRefreshing(false); setLoadError('');
    clearTimeout(toastTimer.current); setToast('');
    history.replaceState(history.state, '', `${location.pathname}${location.search}#overview`);
  }, []);
  const checkSession = useCallback(async (resetWorkspace = false) => {
    const id = ++sessionRequestId.current;
    sessionController.current?.abort();
    const controller = new AbortController(); sessionController.current = controller;
    if (resetWorkspace) { clearWorkspace(); setUser(null); }
    setBoot(true);
    try {
      const session = await api('/auth/session', {signal: controller.signal});
      if (id === sessionRequestId.current && !controller.signal.aborted) {
        setUser(session.user || null); setDemo(Boolean(session.demo)); setLoadError('');
      }
    } catch (error) {
      if (id === sessionRequestId.current && !controller.signal.aborted) { setUser(null); setLoadError(error.message); }
    } finally {
      if (id === sessionRequestId.current && !controller.signal.aborted) setBoot(false);
    }
  }, [clearWorkspace, setUser]);
  useEffect(() => {
    checkSession();
    return () => { sessionRequestId.current++; sessionController.current?.abort(); };
  }, [checkSession]);
  useEffect(() => subscribeSessionChanges(() => checkSession(true)), [checkSession]);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    lastRefresh.current = Date.now(); setRefreshing(true);
    try {
      const result = await api('/dashboard');
      if (requestId.current === id) {
        if (!result.user?.id || !result.user?.role) throw new Error('Something went wrong. Please try again.');
        if (!sameSessionIdentity(userRef.current, result.user)) {
          await checkSession(true);
          return;
        }
        setUser(result.user); setData(result); setLoadError('');
      }
    } catch (error) { if (error.name !== 'AbortError' && requestId.current === id) setLoadError(error.message); }
    finally { if (requestId.current === id) setRefreshing(false); }
  }, [checkSession, setUser]);
  const clientAccessSaved = useCallback(async result => {
    if (result?.client) {
      // Invalidate an older dashboard request before merging the confirmed user.
      requestId.current++;
      setData(current => current ? { ...current, clients: (current.clients || []).map(client => client.id === result.client.id ? result.client : client) } : current);
    }
    await load();
  }, [load]);

  useEffect(() => {
    if (!user) return;
    load();
    const refreshVisible = () => { if (!document.hidden && Date.now() - lastRefresh.current > 1000) load(); };
    const poll = setInterval(refreshVisible, 30000);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      clearInterval(poll); window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible); requestId.current++;
    };
  }, [user?.id, load]);
  useEffect(() => {
    const expired = () => {
      sessionRequestId.current++; sessionController.current?.abort();
      clearWorkspace(); setUser(null); setBoot(false);
      notify(t('Your session expired. Please sign in again.'));
    };
    window.addEventListener('aureon:sessionexpired', expired);
    return () => window.removeEventListener('aureon:sessionexpired', expired);
  }, [clearWorkspace, setUser, notify, t]);
  useEffect(() => {
    const changed = () => { const route = readRoute(); setView(route.view); setRecord(route.record); setMobile(false); };
    window.addEventListener('hashchange', changed); window.addEventListener('popstate', changed);
    return () => { window.removeEventListener('hashchange', changed); window.removeEventListener('popstate', changed); };
  }, []);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 680px)');
    const changed = () => { if (!media.matches) setMobile(false); };
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    if (!user || mobile) return;
    const shortcut = event => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || !(event.key.toLowerCase() === 'k' || event.code === 'KeyK')
        || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      searchInput.current?.focus({preventScroll: true});
      searchInput.current?.select();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [user?.id, mobile]);
  useEffect(() => {
    if (!mobile) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focus = requestAnimationFrame(() => sidebar.current?.querySelector('a, button')?.focus());
    const handleKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); setMobile(false); return; }
      if (event.key !== 'Tab') return;
      const controls = Array.from(sidebar.current?.querySelectorAll('a[href], button:not([disabled])') || []).filter(node => node.getClientRects().length);
      const first = controls[0], last = controls[controls.length - 1];
      if (!first) return;
      if (event.shiftKey && (document.activeElement === first || !sidebar.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !sidebar.current.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      cancelAnimationFrame(focus); document.body.style.overflow = overflow;
      document.removeEventListener('keydown', handleKey);
      requestAnimationFrame(() => { if (previous?.isConnected) previous.focus(); else menuButton.current?.focus(); });
    };
  }, [mobile]);

  const clearQuery = useCallback(() => setQuery(''), []);

  function navigate(next, status = 'all') {
    if (!Object.hasOwn(views, next)) return;
    if (next !== view) window.scrollTo(0, 0);
    if (view === 'overview' && next === 'consoles') setClientId('');
    setListPreset({ view: next, status });
    location.hash = next; setView(next); setRecord(null); setMobile(false);
  }
  function openRecord(id, initialTab = 'overview') {
    if (!id) return;
    setClientDetailId(null); setRecord({ id, initialTab }); setMobile(false);
    const params = new URLSearchParams({ console: id, tab: initialTab });
    history.pushState(null, '', `#${view}?${params}`);
  }
  function closeRecord() { setRecord(null); history.replaceState(null, '', `#${view}`); }
  function viewClientConsoles(id) { setClientId(id); setQuery(''); setClientDetailId(null); navigate('consoles'); }
  function addPayment(consoleRecord) {
    closeRecord(); setModal({ type: 'payment', consoleId: consoleRecord?.id || '' });
  }
  function closeSearch() {
    if (window.matchMedia('(max-width: 680px)').matches) menuButton.current?.focus();
    else document.activeElement?.blur();
  }
  async function signOut() {
    try {
      await api('/auth/logout', { method: 'POST' });
      clearWorkspace(); setUser(null);
    } catch (error) { notify(t(error.message)); }
  }

  if (boot) return <div className="app-loading"><BrandMark /><span>{t('Opening your workspace…')}</span></div>;
  if (!user) return <>
    <Auth onAuth={next => { setUser(next); setLoadError(''); }} demo={demo} />
    {loadError && <div className="connection-error" role="alert">{t(loadError)} <button onClick={() => location.reload()}>{t('Try again')}</button></div>}
    {toast && <div className="toast" role="status">{toast}<button className="icon-button" onClick={() => setToast('')} aria-label={t('Dismiss')}><Icon name="close" size={14} /></button></div>}
  </>;

  const team = user.role === 'team';
  const activeView = view === 'clients' && !team ? 'overview' : view;
  const title = views[activeView] || views.overview;
  const unread = data?.unreadCount ?? (data?.notifications || []).filter(item => !item.readAt).length;
  const currentClient = data?.clients?.find(client => client.id === clientDetailId);
  const canAdd = ['overview', 'consoles', 'applications', 'payments', 'clients'].includes(activeView);

  return <div className={`workspace ${mobile ? 'mobile-open' : ''}`}>
    <a className="skip-link" href="#workspace-content" onClick={event => { event.preventDefault(); document.getElementById('workspace-content')?.focus(); }}>{t('Skip to content')}</a>
    {mobile && <button tabIndex={-1} className="sidebar-scrim" onClick={() => setMobile(false)} aria-label={t('Close menu')} />}
    <aside className="sidebar" ref={sidebar} role={mobile ? 'dialog' : undefined} aria-modal={mobile || undefined} aria-label={mobile ? t('Main navigation') : undefined}>
      <a className="brand" href="#overview" onClick={event => { if (!plainNavigation(event)) return; event.preventDefault(); navigate('overview'); }} aria-label="Aureon Platform"><BrandMark /><span>AUREON<small>PLATFORM</small></span></a>
      {mobile && <button className="icon-button sidebar-close" onClick={() => setMobile(false)} aria-label={t('Close menu')}><Icon name="close" /></button>}
      <nav className="main-nav" aria-label={t('Main navigation')}>{nav.filter(([key]) => team || key !== 'clients').map(([key, icon]) =>
        <a key={key} href={`#${key}`} className={activeView === key ? 'active' : ''} onClick={event => { if (!plainNavigation(event)) return; event.preventDefault(); setQuery(''); setClientId(''); navigate(key); }} aria-current={activeView === key ? 'page' : undefined}>
          <Icon name={icon} size={21} /><span>{t(views[key][0])}</span>
          {key === 'consoles' && data?.consoles.some(item => !item.archivedAt && item.status === 'account_review') && <small>{data.consoles.filter(item => !item.archivedAt && item.status === 'account_review').length}</small>}
        </a>)}</nav>
      <div className="sidebar-bottom">
        <a href="#settings" onClick={event => { if (!plainNavigation(event)) return; event.preventDefault(); navigate('settings'); }} className={`sidebar-link${activeView === 'settings' ? ' active' : ''}`} aria-current={activeView === 'settings' ? 'page' : undefined}><Icon name="settings" size={21} /><span>{t('Settings')}</span></a>
        <a className="sidebar-link" href="https://t.me/AureonEnterprise" target="_blank" rel="noreferrer"><Icon name="help" size={21} /><span>{t('Support')}</span><Icon className="sidebar-link-trailing" name="arrow-up-right" size={14} /></a>
        <button className="profile-control" onClick={() => { setMobile(false); setModal('profile'); }}><Avatar user={data?.user || user}/><span><strong>{data?.user.name || user.name}</strong><small>{t(team ? 'Aureon team' : 'Partner account')}</small></span><Icon name="chevron-down" size={15} /></button>
        <button className="logout-control" onClick={signOut}><Icon name="logout" size={21} /><span>{t('Sign out')}</span></button>
      </div>
    </aside>
    <div className="workspace-body" inert={mobile || undefined}>
      <header className="topbar">
        <button ref={menuButton} className="icon-button mobile-menu" onClick={() => setMobile(!mobile)} aria-label={t('Open menu')} aria-expanded={mobile}><Icon name="menu" size={22} /></button>
        <div className="breadcrumb"><strong>{t(title[0])}</strong></div>
        <div className={`global-search${query ? ' has-query' : ''}`} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeSearch(); } }}>
          <button type="button" className="global-search-trigger" onClick={() => searchInput.current?.focus()} aria-label={t('Search workspace')} title={query || t('Search workspace')}><Icon name="search" size={17} /></button>
          <input ref={searchInput} aria-label={t('Search workspace')} aria-keyshortcuts="Control+K Meta+K" placeholder={t('Search…')} value={query} onChange={event => { setQuery(event.target.value); if (!['overview', 'consoles', 'applications', 'payments', 'clients', 'calendar'].includes(activeView)) navigate('consoles'); }} />
          {query ? <button type="button" className="search-clear" onClick={() => { setQuery(''); searchInput.current?.focus(); }} aria-label={t('Clear search')}><Icon name="close" size={15} /></button> : <kbd className="search-shortcut" aria-hidden="true">{searchModifier} K</kbd>}
          <button type="button" className="mobile-search-close" onClick={closeSearch} aria-label={t('Close search')}>{t('Close')}</button>
        </div>
        <div className="topbar-actions">
          <ThemeToggle />
          <LanguageSelect />
          <button className="icon-button notification-button" onClick={() => navigate('notifications')} aria-label={`${t('Notifications')}${unread ? ` · ${t('{count} unread', { count: unread })}` : ''}`} title={t('Notifications')}><Icon name="bell" size={19} />{unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}</button>
          <span className="topbar-divider" aria-hidden="true" />
          <button className="profile-avatar" onClick={() => { setMobile(false); setModal('profile'); }} aria-label={t('Open profile')} title={data?.user.name || user.name}><Avatar user={data?.user || user}/></button>
        </div>
      </header>
      <main className="main-content" id="workspace-content" tabIndex={-1}>
        <div className="page-heading" key={`heading-${activeView}`}><div><h1>{t(title[1])}</h1><p>{t(title[2])}</p></div><div className="page-actions">
          {(demo || data?.demo) && <span className="demo-badge">{t('Demo data')}</span>}
          <span className="today"><Icon name="calendar" size={16} />{formatDate(dateToday())}</span>
          {canAdd && <button className="btn btn-primary" disabled={!data} onClick={() => setModal(activeView === 'payments' && team ? { type: 'payment' } : 'submit')}><Icon name="plus" size={17} />{t(activeView === 'payments' && team ? 'Add payment' : team ? 'Add console' : 'Submit console')}</button>}
        </div></div>
        {loadError && <div className="inline-error" role="alert">{t(loadError)} <button onClick={load}>{t('Try again')}</button></div>}
        {!data ? <div className="loading-panel" role="status">{t('Loading your workspace…')}</div> : <div className="workspace-view" key={activeView}>
          {activeView === 'overview' && <Dashboard data={data} query={query} onClearQuery={clearQuery} onOpen={openRecord} onNavigate={navigate} />}
          {activeView === 'consoles' && <ConsoleTable data={data} query={query} onClearQuery={clearQuery} clientId={clientId} initialStatus={listPreset.view === 'consoles' ? listPreset.status : 'all'} onClearClient={() => setClientId('')} onOpen={openRecord} />}
          {activeView === 'applications' && <ApplicationsView initialStatus={listPreset.view === 'applications' ? listPreset.status : 'all'} data={data} query={query} onClearQuery={clearQuery} onOpen={openRecord} />}
          {activeView === 'payments' && <PaymentsView data={data} query={query} onClearQuery={clearQuery} onOpen={openRecord} initialStatus={listPreset.view === 'payments' ? listPreset.status : 'all'} />}
          {activeView === 'clients' && team && <ClientsView data={data} query={query} onClearQuery={clearQuery} onOpenClient={setClientDetailId} onViewConsoles={viewClientConsoles} />}
          {activeView === 'calendar' && <CalendarView data={data} query={query} onClearQuery={clearQuery} onOpen={openRecord} />}
          {activeView === 'notifications' && <NotificationsView data={data} onOpen={openRecord} onSaved={load} />}
          {activeView === 'activity' && <section className="panel full-activity"><div className="section-toolbar"><h2>{t('Activity history')}</h2><span className="count-label">{data.activity.length}</span></div><ActivityList activity={data.activity} consoles={data.consoles} onOpen={openRecord} limit={data.activity.length} /></section>}
          {activeView === 'settings' && <WorkspaceSettings user={data.user} onEditProfile={() => setModal('profile')} onSaved={next => { if (next) { setUser(next); setData(current => current ? {...current, user: next} : current); } load(); }} notify={notify} />}
        </div>}
        <footer className="workspace-footer"><span>© {new Date().getFullYear()} Aureon Enterprise</span><button onClick={load} disabled={refreshing}><span className={`connection-dot ${loadError ? 'offline' : ''}`} />{t(refreshing ? 'Refreshing…' : 'Refresh workspace')}<Icon name="refresh" size={13} /></button></footer>
      </main>
    </div>
    {modal === 'submit' && <SubmitConsoleForm user={data?.user || user} clients={data?.clients || []} onClose={() => setModal(null)} onSaved={load} notify={notify} />}
    {modal?.type === 'payment' && team && <PaymentForm consoles={(data?.consoles || []).filter(item => !item.archivedAt)} clients={data?.clients || []} initialConsoleId={modal.consoleId} onClose={() => setModal(null)} onSaved={load} notify={notify} />}
    {modal === 'profile' && <ProfileForm user={data?.user || user} onClose={() => setModal(null)} onSaved={load} notify={notify} />}
    {record && <ConsoleDetail recordId={record.id} initialTab={record.initialTab} user={data?.user || user} onClose={closeRecord} onSaved={load} onAddPayment={addPayment} notify={notify} />}
    {currentClient && team && <ClientDetail client={currentClient} data={data} user={data?.user || user} onSaved={clientAccessSaved} notify={notify} onClose={() => setClientDetailId(null)} onViewConsoles={viewClientConsoles} onOpen={openRecord} />}
    {toast && <div className="toast" role="status"><Icon name="check" size={17} />{toast}<button className="icon-button" onClick={() => setToast('')} aria-label={t('Dismiss')}><Icon name="close" size={14} /></button></div>}
  </div>;
}
