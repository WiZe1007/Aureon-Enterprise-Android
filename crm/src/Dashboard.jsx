import Avatar from './Avatar.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import paypalMark from '../../paypal-mark.svg';
import tetherMark from '../../tether-mark.svg';
import { Select } from './Select.jsx';
import { Icon } from './icons.jsx';
import glassStack from '../../aureon-tiles.webp';
import { useI18n } from './i18n.jsx';
import { ConsoleMark, StageStrip } from './RecordVisuals.jsx';
import { isOverdue, statusLabel, formatDate, money, activityLabel, dateToday } from './utils.js';
import {
  ACCOUNT_STATUSES, APP_STATUSES, ArchiveFilter, CsvExport, EmptyState,
  Pagination, SortHeader, StatusBadge, archiveMatches, formatPayment,
  matchesSearch, useRecordTable
} from './workspace-tools.jsx';

export { StatusBadge };

function Metric({ icon, title, value, caption, onClick, feature = false }) {
  return <button type="button" className={feature ? 'metric metric-feature' : 'metric'} onClick={onClick}>
    {feature && <img src={glassStack} alt="" width="720" height="720" />}
    <span><Icon name={icon} size={23}/>{title}</span>
    <strong>{value}</strong>
    <small className={feature ? 'sr-only' : undefined}>{caption}</small>
  </button>;
}

export function ConsoleTable({ data, query = '', onClearQuery, onOpen, compact = false, clientId = '', onClearClient, onViewAll, initialStatus = 'all' }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(initialStatus);
  useEffect(() => { setStatus(initialStatus); }, [initialStatus]);
  const [archive, setArchive] = useState('active');
  const [search, setSearch] = useState('');
  const team = data.user.role === 'team';
  const clients = useMemo(() => new Map((data.clients || []).map(client => [client.id, client])), [data.clients]);
  const appsByConsole = useMemo(() => {
    const grouped = new Map();
    for (const app of data.applications) grouped.set(app.consoleId, [...(grouped.get(app.consoleId) || []), app]);
    return grouped;
  }, [data.applications]);
  const matching = useMemo(() => {
    const byConsole = new Map();
    for (const payment of data.payments) {
      if (!byConsole.has(payment.consoleId)) byConsole.set(payment.consoleId, []);
      byConsole.get(payment.consoleId).push(payment);
    }
    return data.consoles.filter(record => {
      const owner = clients.get(record.clientId);
      const apps = appsByConsole.get(record.id) || [];
      const payments = byConsole.get(record.id) || [];
      const text = [record.name, record.id, record.googlePlayId, record.consoleUrl, record.accountEmail, record.country,
        record.dealType, owner?.name, owner?.email, ...apps.flatMap(app => [app.name, app.packageName]),
        ...payments.flatMap(payment => [payment.reference, payment.recipient])];
      return (!clientId || record.clientId === clientId)
        && archiveMatches(record, archive)
        && matchesSearch(text, query) && matchesSearch(text, search);
    });
  }, [data, clients, appsByConsole, query, search, archive, clientId]);
  const rows = matching.filter(record => status === 'all' || record.status === status
    || appsByConsole.get(record.id)?.some(app => app.status === status));
  const table = useRecordTable(rows, {
    name: record => record.name,
    client: record => clients.get(record.clientId)?.name || record.accountEmail,
    status: record => t(statusLabel(record.status)),
    price: record => record.price,
    updated: record => record.updatedAt
  }, { key: 'updated', direction: 'desc' }, [query, search, status, archive, clientId].join('|'));
  const displayed = compact ? table.sorted.slice(0, 5) : table.visible;
  const selectedClient = clients.get(clientId);
  const resetFilters = () => {
    setSearch(''); setStatus('all'); setArchive('all');
    onClearClient?.(); onClearQuery?.();
  };

  return <>
    {!compact && <StageStrip rows={matching} stages={ACCOUNT_STATUSES} selected={status} onChange={setStatus} />}
    <section className={`panel console-panel${compact ? ' console-summary' : ''}${team ? ' team-consoles' : ''}`}>
    <div className="panel-toolbar">
      <div className="console-heading">
        <h2>{t(team ? 'Consoles' : 'My consoles')}<span className="count-label">{rows.length}</span></h2>
        {compact && <button className="text-link" onClick={onViewAll}>{t('View all')}<Icon name="arrow-right" size={15} /></button>}
      </div>
      {compact && <div className="segment-control" aria-label={t('Account status')}>
        {[['all', 'All'], ['account_review', 'In review'], ['account_approved', 'Approved']].map(([value, label]) =>
          <button key={value} className={status === value ? 'active' : ''} aria-pressed={status === value} onClick={() => setStatus(value)}>{t(label)}</button>)}
      </div>}
      <label className="table-search"><Icon name="search" size={17} />
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Search consoles…')} aria-label={t('Search consoles')} />
      </label>
      {!compact && <>
        <label className="filter-select"><span className="sr-only">{t('Filter by status')}</span>
          <Select aria-label={t('Filter by status')} value={status} onChange={event => setStatus(event.target.value)}>
            <option value="all">{t('All statuses')}</option>
            <optgroup label={t('Account status')}>{ACCOUNT_STATUSES.map(value => <option key={value} value={value}>{t(statusLabel(value))}</option>)}</optgroup>
            <optgroup label={t('Application status')}>{APP_STATUSES.map(value => <option key={value} value={value}>{t(statusLabel(value))}</option>)}</optgroup>
          </Select>
        </label>
        <ArchiveFilter value={archive} onChange={setArchive} />
        <CsvExport filename="aureon-consoles.csv" columns={['Console', 'Google Play ID', 'Client', 'Account status', 'Application statuses', 'Agreed price (USD)', 'Price period', 'Archived', 'Submitted', 'Updated']}
          rows={table.sorted.map(record => [record.name, record.googlePlayId, clients.get(record.clientId)?.name || record.accountEmail,
            t(statusLabel(record.status)), (appsByConsole.get(record.id) || []).map(app => t(statusLabel(app.status))).join('; '),
            record.price, t(record.pricePeriod === 'once' ? 'One-time' : record.pricePeriod === 'monthly' ? 'Monthly' : 'Weekly'),
            record.archivedAt ? t('Yes') : t('No'), record.submittedAt, record.updatedAt])} />
      </>}
    </div>
    {clientId && <div className="active-filter"><Icon name="users" size={16} /><span>{t('Client')}: <strong>{selectedClient?.name || clientId}</strong></span>
      <button type="button" className="text-link" onClick={onClearClient}>{t('Clear client filter')}<Icon name="close" size={14} /></button></div>}
    <div className="table-scroll" role="region" aria-label={t('Consoles')} tabIndex={0}>
      <table className="records-table"><thead><tr>
        <SortHeader label="Console" field="name" table={table} />
        {team && <SortHeader label="Client" field="client" table={table} />}
        <SortHeader label="Account status" field="status" table={table} />
        {!compact && <th className="apps-heading" scope="col">{t('Applications')}</th>}
        <SortHeader label="Terms" field="price" table={table} />
        <SortHeader label="Updated" field="updated" table={table} />
        <th scope="col"><span className="sr-only">{t('Open console')}</span></th>
      </tr></thead><tbody>{displayed.map(record => {
        const client = clients.get(record.clientId);
        const appStatuses = [...new Set((appsByConsole.get(record.id) || []).map(app => app.status))];
        return <tr key={record.id}>
          <td className="record-name-cell"><button className="record-link" title={record.name} onClick={() => onOpen(record.id)}>
            <ConsoleMark name={record.name} /><span className="record-link-copy"><strong className="record-name" title={record.name}>{record.name}</strong>
              <small className="record-identifier" title={record.googlePlayId || record.id}>ID: {record.googlePlayId || record.id.slice(0, 8)}{record.archivedAt ? ` · ${t('Archived')}` : ''}</small></span>
          </button></td>
          {team && <td className="record-client-cell"><span className="person"><Avatar user={client} className="small"/><span className="record-client-name" title={client?.name || record.accountEmail}>{client?.name || record.accountEmail}</span></span></td>}
          <td className="console-status"><StatusBadge status={record.status} /></td>
          {!compact && <td className="console-apps"><span className="apps-caption">{t('Applications')}</span><div className="status-stack">{appStatuses.length ? appStatuses.map(value => <StatusBadge key={value} status={value} />) : <span className="muted">—</span>}</div></td>}
          <td className="console-terms"><span className="terms">{record.price == null ? t('Not agreed yet') : money(record.price)}
            <small>{record.price != null && t(record.pricePeriod === 'once' ? 'One-time' : record.pricePeriod === 'monthly' ? 'Monthly' : 'Weekly')}</small></span></td>
          <td className="date-cell">{formatDate(record.updatedAt)}</td>
          <td><button className="icon-button" onClick={() => onOpen(record.id)} aria-label={`${t('Open console')}: ${record.name}`}><Icon name="chevron-right" /></button></td>
        </tr>;
      })}</tbody></table>
    </div>
    {!rows.length && <EmptyState icon="layers" title={data.consoles.length ? 'No matching consoles' : 'Your next partnership starts here.'}
      description={data.consoles.length ? 'Try a different search or filter.' : 'Submit a Google Play console to start the review.'}>
      {(data.consoles.length > 0 || query.trim() || search || status !== 'all' || clientId) && <button type="button" className="text-link empty-state-reset" onClick={resetFilters}>{t('Clear filters')}</button>}
    </EmptyState>}
    {!compact && <Pagination table={table} />}
    {compact && rows.length > 5 && <div className="table-foot workspace-table-foot">{t('Showing {count} of {total} consoles', { count: 5, total: rows.length })}</div>}
  </section></>;
}

function eventType(event) {
  if (event.kind?.startsWith('payment')) return 'Payments';
  if (event.kind?.startsWith('application')) return 'Applications';
  return 'Consoles';
}

export function ActivityHistory({ data, onOpen }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState('All');
  const activity = filter === 'All' ? data.activity : data.activity.filter(item => eventType(item) === filter);
  return <section className="panel full-activity">
    <div className="panel-toolbar">
      <h2>{t('Activity history')}<span className="count-label">{activity.length}</span></h2>
      <div className="segment-control">
        {['All','Consoles','Applications','Payments'].map(key =>
          <button type="button" key={key} aria-pressed={key === filter} className={key === filter ? 'active' : ''}
            onClick={() => setFilter(key)}>{t(key)}</button>)}
      </div>
    </div>
    <ActivityList activity={activity} consoles={data.consoles} onOpen={onOpen} history />
  </section>;
}

export function ActivityList({ activity, consoles, onOpen, history = false, limit = 3 }) {
  const { t, locale } = useI18n();
  const names = useMemo(() => new Map(consoles.map(record => [record.id, record.name])), [consoles]);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const rows = history ? activity : activity.slice(0, limit);
  return <div className="activity-list">{rows.map((event, index) => {
    const Row = event.consoleId ? 'button' : 'div';
    const type = eventType(event);
    const day = history && formatDate(event.createdAt);
    return <React.Fragment key={event.id}>
      {history && (!index || day !== formatDate(rows[index - 1].createdAt)) && <h3 className="timeline-day">{day}</h3>}
      <Row className={`activity-row${event.consoleId ? '' : ' activity-row-static'}`} type={event.consoleId ? 'button' : undefined} onClick={event.consoleId ? () => onOpen(event.consoleId, 'history') : undefined}>
        <span className={`activity-marker ${index === 0 ? 'lime' : ''}`} data-kind={type}><Icon name={type === 'Payments' ? 'wallet' : type === 'Applications' ? 'grid' : 'check'} size={history ? 17 : 14} /></span>
        <span className="activity-content"><strong>{names.get(event.consoleId) || t('Workspace update')}</strong>
          <span>{t(activityLabel(event))}</span><small>{history ? event.actorName : formatDate(event.createdAt, true) + ' · ' + event.actorName}</small></span>
        {history && <time dateTime={event.createdAt}>{time.format(new Date(event.createdAt))}</time>}
        {event.consoleId && <Icon name="chevron-right" size={16} />}
      </Row>
    </React.Fragment>;
  })}{!rows.length && <p className="empty-inline">{t('New activity will appear here.')}</p>}</div>;
}

export default function Dashboard({ data, query, onClearQuery, onOpen, onNavigate }) {
  const { t, locale } = useI18n();
  const consoles = data.consoles.filter(record => !record.archivedAt);
  const activeIds = new Set(consoles.map(record => record.id));
  const applications = data.applications.filter(app => activeIds.has(app.consoleId));
  const pending = data.payments.filter(payment => payment.status === 'pending' && activeIds.has(payment.consoleId));
  const today = dateToday();
  const overdue = pending.filter(payment => isOverdue(payment, today));
  const total = currency => pending.filter(payment => payment.currency === currency).reduce((sum, payment) => sum + payment.amount, 0);
  const reviewCount = consoles.filter(record => record.status === 'account_review').length;
  const number = value => new Intl.NumberFormat(locale).format(value);

  function openMetric(view, status) {
    onClearQuery();
    onNavigate(view, status);
  }

  return <>
    <section className="overview-metrics">
      <Metric feature icon="layers" title={t('Active consoles')} value={number(consoles.length)}
        caption={t('Archived records excluded')} onClick={() => openMetric('consoles')} />
      <Metric icon="clock" title={t('In review')} value={number(reviewCount)}
        caption={t('Awaiting a decision')} onClick={() => openMetric('consoles', 'account_review')} />
      <Metric icon="grid" title={t('Apps live')} value={number(applications.filter(app => app.status === 'app_live').length)}
        caption={t('Published on Google Play')} onClick={() => openMetric('applications', 'app_live')} />
      <Metric icon="wallet" title={t('Scheduled payouts')} value={formatPayment(total('USDT'), 'USDT', locale)}
        caption={formatPayment(total('USD'), 'USD', locale) + ' PayPal'} onClick={() => openMetric('payments', 'pending')} />
    </section>
    {(reviewCount > 0 || overdue.length > 0) && <div className="attention-strip" role="status">
      <Icon name="clock" size={19} /><span>{t('Needs attention')}</span>
      {reviewCount > 0 && <button onClick={() => openMetric('consoles', 'account_review')}>{t(reviewCount === 1 ? '{count} account in review' : '{count} accounts in review', { count: reviewCount })}<Icon name="arrow-right" size={14} /></button>}
      {overdue.length > 0 && <button onClick={() => openMetric('payments', 'overdue')}>{t(overdue.length === 1 ? '{count} overdue payment' : '{count} overdue payments', { count: overdue.length })}<Icon name="arrow-right" size={14} /></button>}
    </div>}
    <div className="overview-grid">
      <ConsoleTable data={data} query={query} onClearQuery={onClearQuery} onOpen={onOpen} compact onViewAll={() => onNavigate('consoles')} />
      <div className="overview-feed">
        <section className="panel"><div className="section-toolbar"><h2>{t('Upcoming payouts')}</h2><button className="text-link" onClick={() => openMetric('payments')} aria-label={t('View payments')}><Icon name="arrow-right" size={17} /></button></div>
          <div className="payout-list">{pending.slice().sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 3).map(payment =>
            <button key={payment.id} onClick={() => onOpen(payment.consoleId, 'payments')} className="payout-row">
              <span className={`payment-icon ${payment.method === 'paypal' ? 'paypal' : ''}`} aria-hidden="true"><img src={payment.method === 'paypal' ? paypalMark : tetherMark} alt="" width="24" height="24" /></span>
              <span><strong>{formatPayment(payment.amount, payment.currency, locale)}</strong><small>{payment.method === 'paypal' ? 'PayPal' : 'USDT TRC20'}</small></span>
              <span className="payout-date">{formatDate(payment.dueDate)}<small>{data.consoles.find(record => record.id === payment.consoleId)?.name}</small></span>
            </button>)}{!pending.length && <p className="empty-inline">{t('No scheduled payouts yet.')}</p>}</div>
        </section>
        <section className="panel"><div className="section-toolbar"><h2>{t('Recent activity')}</h2><button className="text-link" onClick={() => onNavigate('activity')}>{t('View all')}<Icon name="arrow-right" size={16} /></button></div>
          <ActivityList activity={data.activity} consoles={data.consoles} onOpen={onOpen} limit={3} /></section>
      </div>
    </div>
  </>;
}
