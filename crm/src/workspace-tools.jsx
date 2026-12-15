import { ConsoleMark, MethodLabel, StageStrip } from './RecordVisuals.jsx';
import glassStack from '../../aureon-tiles.webp';
import Avatar from './Avatar.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import { Select } from './Select.jsx';
import { Icon } from './icons.jsx';
import { useI18n } from './i18n.jsx';
import { ModalFrame } from './RecordForms.jsx';
import { api } from './api.js';
import ClientAccess from './ClientAccess.jsx';
import { paymentTotals, isOverdue, statusLabel, statusTone, formatDate, downloadCsv, dateToday, activityLabel } from './utils.js';

export const ACCOUNT_STATUSES = ['account_review', 'account_approved', 'account_rejected'];
export const APP_STATUSES = ['app_preparing', 'app_moderation', 'app_live', 'app_rejected', 'app_banned'];
export const archiveMatches = (record, filter) => filter === 'all' || (filter === 'archived' ? Boolean(record?.archivedAt) : !record?.archivedAt);
export function matchesSearch(values, query = '') {
  const text = (Array.isArray(values) ? values : [values]).filter(value => value != null).join(' ').toLocaleLowerCase();
  return query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean).every(term => text.includes(term));
}
export const formatPayment = (amount, currency = 'USD', locale = 'en') => currency === 'USDT'
  ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(Number(amount) || 0)} USDT`
  : new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount) || 0);

export function useRecordTable(rows, accessors, initialSort = { key: 'name', direction: 'asc' }, resetKey = '') {
  const { locale } = useI18n();
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  useEffect(() => { setPage(1); }, [resetKey]);
  const sorted = useMemo(() => rows.slice().sort((a, b) => {
    const get = accessors[sort.key] || (() => '');
    const left = get(a), right = get(b);
    if (left == null || left === '') return right == null || right === '' ? 0 : 1;
    if (right == null || right === '') return -1;
    const result = typeof left === 'number' && typeof right === 'number' ? left - right
      : String(left).localeCompare(String(right), locale, { numeric: true, sensitivity: 'base' });
    return result * (sort.direction === 'asc' ? 1 : -1);
  }), [rows, sort, locale, accessors]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, pages);
  const changeSort = key => {
    setSort(current => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }));
    setPage(1);
  };
  return { sorted, visible: sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize), sort,
    changeSort, page: currentPage, pages, setPage, pageSize,
    setPageSize: value => { setPageSize(Number(value)); setPage(1); } };
}

export function SortHeader({ label, field, table }) {
  const { t } = useI18n();
  const active = table.sort.key === field;
  return <th scope="col" aria-sort={active ? table.sort.direction === 'asc' ? 'ascending' : 'descending' : undefined}>
    <button type="button" className={`sort-header${active ? ' is-sorted' : ''}`} onClick={() => table.changeSort(field)}>
      {t(label)}<span aria-hidden="true">{active ? table.sort.direction === 'asc' ? '↑' : '↓' : '↕'}</span>
    </button>
  </th>;
}

export function Pagination({ table }) {
  const { t } = useI18n();
  const total = table.sorted.length;
  return <div className="record-pagination">
    <p aria-live="polite">{t('Showing {start}–{end} of {total}', { start: total ? (table.page - 1) * table.pageSize + 1 : 0, end: Math.min(table.page * table.pageSize, total), total })}</p>
    <label className="rows-per-page">{t('Rows per page')}<Select aria-label={t('Rows per page')} menuMinWidth={100} value={table.pageSize} onChange={event => table.setPageSize(event.target.value)}>{[10, 25, 50, 100].map(value => <option key={value} value={value}>{value}</option>)}</Select></label>
    <div className="pagination-buttons">
      <button type="button" className="icon-button" disabled={table.page === 1} onClick={() => table.setPage(table.page - 1)} aria-label={t('Previous page')}><Icon className="icon-reverse" name="chevron-right" /></button>
      <span>{t('Page {page} of {pages}', { page: table.page, pages: table.pages })}</span>
      <button type="button" className="icon-button" disabled={table.page === table.pages} onClick={() => table.setPage(table.page + 1)} aria-label={t('Next page')}><Icon name="chevron-right" /></button>
    </div>
  </div>;
}

export function ArchiveFilter({ value, onChange }) {
  const { t } = useI18n();
  return <label className="filter-select archive-filter"><span className="sr-only">{t('Record visibility')}</span><Select aria-label={t('Record visibility')} value={value} onChange={event => onChange(event.target.value)}>
    <option value="active">{t('Active records')}</option><option value="archived">{t('Archived records')}</option><option value="all">{t('All records')}</option>
  </Select></label>;
}

export function CsvExport({ filename, columns, rows }) {
  const { t } = useI18n();
  return <button type="button" className="btn btn-secondary small-btn export-button" disabled={!rows.length}
    onClick={() => downloadCsv(filename, columns.map(label => t(label)), rows)}><Icon name="download" size={16} />{t('Export CSV')}</button>;
}

export function StatusBadge({ status }) {
  const { t } = useI18n();
  const icon = ['pending', 'account_review', 'app_moderation'].includes(status) ? 'clock' : ['paid', 'account_approved', 'app_live'].includes(status) ? 'check-circle' : null;
  return <span className={`status-badge ${statusTone(status)}`}>{icon ? <Icon name={icon} size={14} /> : <span aria-hidden="true" />}{t(statusLabel(status))}</span>;
}

export function EmptyState({ icon = 'file', title = 'No results', description, children }) {
  const { t } = useI18n();
  return <div className="empty-state"><Icon name={icon} size={30} /><h3>{t(title)}</h3>{description && <p>{t(description)}</p>}{children}</div>;
}

function useWorkspaceMaps(data) {
  return useMemo(() => ({ consoles: new Map(data.consoles.map(record => [record.id, record])), clients: new Map((data.clients || []).map(client => [client.id, client])) }), [data.consoles, data.clients]);
}

export function ApplicationsView({ data, query = '', onClearQuery, onOpen, initialStatus = 'all' }) {
  const { t } = useI18n();
  const maps = useWorkspaceMaps(data);
  const [status, setStatus] = useState(initialStatus);
  useEffect(() => { setStatus(initialStatus); }, [initialStatus]);
  const [archive, setArchive] = useState('active');
  const [mode, setMode] = useState('list');
  const resetFilters = () => { setStatus('all'); setArchive('all'); onClearQuery?.(); };
  const matching = data.applications.filter(app => {
    const record = maps.consoles.get(app.consoleId), client = maps.clients.get(record?.clientId);
    return record && archiveMatches(record, archive)
      && matchesSearch([app.name, app.packageName, app.version, app.storeUrl, record.name, record.googlePlayId, record.consoleUrl, record.accountEmail, client?.name, client?.email], query);
  });
  const rows = matching.filter(app => status === 'all' || app.status === status);
  const table = useRecordTable(rows, { name: app => app.name, console: app => maps.consoles.get(app.consoleId)?.name,
    status: app => t(statusLabel(app.status)), reviewDate: app => app.reviewDate, liveDate: app => app.liveDate,
    updateDate: app => app.updateDate, bannedDate: app => app.bannedDate }, { key: 'name', direction: 'asc' }, `${query}|${status}|${archive}`);
  return <>
    <StageStrip rows={matching} stages={APP_STATUSES} selected={status} onChange={setStatus} />
    <section className="panel applications-panel record-panel">
    <div className="panel-toolbar"><h2>{t('Applications')}<span className="count-label">{rows.length}</span></h2>
      <div className="segment-control view-toggle" aria-label={t('Application view')}><button aria-pressed={mode === 'list'} className={mode === 'list' ? 'active' : ''} onClick={() => setMode('list')}><Icon name="file" size={15} />{t('List')}</button><button aria-pressed={mode === 'board'} className={mode === 'board' ? 'active' : ''} onClick={() => setMode('board')}><Icon name="grid" size={15} />{t('Board')}</button></div>
      <label className="filter-select"><span className="sr-only">{t('Filter by status')}</span><Select aria-label={t('Filter by status')} value={status} onChange={event => setStatus(event.target.value)}><option value="all">{t('All statuses')}</option>{APP_STATUSES.map(value => <option key={value} value={value}>{t(statusLabel(value))}</option>)}</Select></label>
      <ArchiveFilter value={archive} onChange={setArchive} />
      <CsvExport filename="aureon-applications.csv" columns={['Application', 'Package name', 'Console', 'Status', 'Version', 'Review date', 'Live date', 'Last update', 'Ban date']}
        rows={table.sorted.map(app => [app.name, app.packageName, maps.consoles.get(app.consoleId)?.name, t(statusLabel(app.status)), app.version, app.reviewDate, app.liveDate, app.updateDate, app.bannedDate])} />
    </div>
    {mode === 'list' ? <>
      <div className="table-scroll" role="region" aria-label={t('Applications')} tabIndex={0}><table className="records-table apps-table"><thead><tr>
        <SortHeader label="Application" field="name" table={table} /><SortHeader label="Console" field="console" table={table} /><SortHeader label="Status" field="status" table={table} />
        <SortHeader label="Review date" field="reviewDate" table={table} /><SortHeader label="Live date" field="liveDate" table={table} /><SortHeader label="Last update" field="updateDate" table={table} /><SortHeader label="Ban date" field="bannedDate" table={table} />
      </tr></thead><tbody>{table.visible.map(app => <tr key={app.id}>
        <td className="record-name-cell"><button className="record-link" title={app.name} onClick={() => onOpen(app.consoleId, 'applications')}><ConsoleMark name={app.name} /><span className="record-link-copy"><strong className="record-name" title={app.name}>{app.name}</strong><small className="record-identifier" title={`${app.packageName || t('Package not assigned')} · ${app.version || '—'}`}>{app.packageName || t('Package not assigned')} · {app.version || '—'}</small></span></button></td>
        <td className="record-console-cell"><span className="record-console-name" title={maps.consoles.get(app.consoleId)?.name}>{maps.consoles.get(app.consoleId)?.name}</span></td><td><StatusBadge status={app.status} /></td><td data-label={t('Review date')}>{formatDate(app.reviewDate)}</td><td data-label={t('Live date')}>{formatDate(app.liveDate)}</td><td data-label={t('Last update')}>{formatDate(app.updateDate)}</td><td data-label={t('Ban date')}>{formatDate(app.bannedDate)}</td>
      </tr>)}</tbody></table></div><Pagination table={table} />
    </> : <div className="application-board">{APP_STATUSES.filter(value => status === 'all' || status === value).map(value => {
      const grouped = table.sorted.filter(app => app.status === value);
      return <section key={value} className="board-column" aria-label={t(statusLabel(value))}><header><StatusBadge status={value} /><span className="count-label">{grouped.length}</span></header>
        <div>{grouped.map(app => <button className="board-record" key={app.id} onClick={() => onOpen(app.consoleId, 'applications')}><strong><ConsoleMark name={app.name} />{app.name}</strong><small title={maps.consoles.get(app.consoleId)?.name}>{maps.consoles.get(app.consoleId)?.name}</small><span>{app.packageName || t('Package not assigned')}</span><span className="board-record-footer">{app.version || '—'}<Icon name="arrow-up-right" size={15} /></span></button>)}{!grouped.length && <p className="board-empty">{t('No applications in this stage.')}</p>}</div>
      </section>;
    })}</div>}
    {!rows.length && <EmptyState icon="grid" title={data.applications.length ? 'No matching applications' : 'No applications yet.'}
      description={data.applications.length ? 'Try a different search or clear your filters.' : 'Applications appear after a console is approved.'}>
      {(data.applications.length > 0 || query.trim() || status !== 'all') && <button type="button" className="text-link empty-state-reset" onClick={resetFilters}>{t('Clear filters')}</button>}
    </EmptyState>}
  </section></>;
}

function PaymentTotals({ payments, status, onChange, today }) {
  const { t, locale } = useI18n();
  const totals = paymentTotals(payments, today);
  return <div className="payment-totals" role="group" aria-label={t('Filter by status')}>
    {[['pending', 'Pending', 'wallet'], ['paid', 'Paid', 'check-circle'], ['overdue', 'Overdue', 'clock']].map(([key, label, icon]) =>
      <button type="button" key={key} aria-pressed={key === status} onClick={() => onChange(key === status ? 'all' : key)}>
        <span><Icon name={icon} size={22}/>{t(label)}</span>
        <strong>{formatPayment(totals[key].USDT, 'USDT', locale)}</strong>
        <small>{formatPayment(totals[key].USD, 'USD', locale)}</small>
        {key === 'pending' && <img src={glassStack} alt="" />}
      </button>)}
  </div>;
}

export function PaymentsView({ data, query = '', onClearQuery, onOpen, initialStatus = 'all' }) {
  const { t, locale } = useI18n();
  const maps = useWorkspaceMaps(data);
  const [status, setStatus] = useState(initialStatus);
  useEffect(() => { setStatus(initialStatus); }, [initialStatus]);
  const [archive, setArchive] = useState('active');
  const resetFilters = () => { setStatus('all'); setArchive('all'); onClearQuery?.(); };
  const today = dateToday();
  const matching = data.payments.filter(payment => {
    const record = maps.consoles.get(payment.consoleId), client = maps.clients.get(payment.clientId);
    return record && archiveMatches(record, archive)
      && matchesSearch([record.name, record.googlePlayId, record.consoleUrl, record.accountEmail, client?.name, client?.email, payment.method, payment.currency, payment.amount, payment.recipient, payment.reference, payment.note], query);
  });
  const rows = matching.filter(payment => status === 'overdue' ? isOverdue(payment, today)
    : status === 'all' || payment.status === status);
  const table = useRecordTable(rows, { console: payment => maps.consoles.get(payment.consoleId)?.name, amount: payment => payment.amount,
    method: payment => payment.method, reference: payment => payment.reference, status: payment => payment.status, dueDate: payment => payment.dueDate,
    paidDate: payment => payment.paidDate }, { key: 'dueDate', direction: 'asc' }, `${query}|${status}|${archive}`);
  return <>
    <PaymentTotals payments={matching} status={status} onChange={setStatus} today={today} />
    <section className="panel payments-panel record-panel"><div className="panel-toolbar"><h2>{t('Payments')}<span className="count-label">{rows.length}</span></h2>
    <label className="filter-select"><span className="sr-only">{t('Filter by status')}</span><Select aria-label={t('Filter by status')} value={status} onChange={event => setStatus(event.target.value)}>{[['all', 'All payments'], ['pending', 'Pending'], ['paid', 'Paid'], ['cancelled', 'Cancelled'], ['overdue', 'Overdue']].map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</Select></label>
    <ArchiveFilter value={archive} onChange={setArchive} />
    <CsvExport filename="aureon-payments.csv" columns={['Console', 'Client', 'Amount', 'Currency', 'Method', 'Status', 'Due date', 'Paid date', 'Recipient', 'Reference']}
      rows={table.sorted.map(payment => [maps.consoles.get(payment.consoleId)?.name, maps.clients.get(payment.clientId)?.name || data.user.name, payment.amount, payment.currency, payment.method === 'paypal' ? 'PayPal' : 'USDT TRC20', t(statusLabel(payment.status)), payment.dueDate, payment.paidDate, payment.recipient, payment.reference])} />
    </div><div className="table-scroll" role="region" aria-label={t('Payments')} tabIndex={0}><table className="records-table"><thead><tr>
      <SortHeader label="Console" field="console" table={table} /><SortHeader label="Amount" field="amount" table={table} /><SortHeader label="Method" field="method" table={table} /><SortHeader label="Status" field="status" table={table} /><SortHeader label="Due date" field="dueDate" table={table} /><SortHeader label="Paid date" field="paidDate" table={table} /><SortHeader label="Reference" field="reference" table={table} /><th scope="col">{t('Action')}</th>
    </tr></thead><tbody>{table.visible.map(payment => {
      const record = maps.consoles.get(payment.consoleId);
      const open = () => onOpen(payment.consoleId, 'payments');
      return <tr key={payment.id}>
        <td className="record-name-cell"><button className="record-link" title={record.name} onClick={open}>
          <ConsoleMark name={record.name} /><span className="record-link-copy"><strong className="record-name">{record.name}</strong>
            <small className="record-identifier">ID: {record.googlePlayId || record.id.slice(0, 8)}</small></span>
        </button></td>
        <td className="amount-cell">{formatPayment(payment.amount, payment.currency, locale)}</td>
        <td><MethodLabel method={payment.method} /></td>
        <td><StatusBadge status={payment.status} />{isOverdue(payment, today) && <small className="overdue-label">{t('Overdue')}</small>}</td>
        <td data-label={t('Due date')}>{formatDate(payment.dueDate)}</td>
        <td data-label={t('Paid date')}>{formatDate(payment.paidDate)}</td>
        <td data-label={t('Reference')} className="reference-cell" title={payment.reference}>{payment.reference || '—'}</td>
        <td><button className="icon-button" onClick={open} aria-label={t(data.user.role === 'team' ? 'View payments' : 'View details') + ': ' + record.name}><Icon name="chevron-right" size={17} /></button></td>
      </tr>;
    })}</tbody></table></div>
    {!rows.length && <EmptyState icon="wallet" title={data.payments.length ? 'No matching payments' : 'No payments yet'}
      description={data.payments.length ? 'Try a different search or clear your filters.' : 'Agreed and completed payments will appear here.'}>
      {(data.payments.length > 0 || query.trim() || status !== 'all') && <button type="button" className="text-link empty-state-reset" onClick={resetFilters}>{t('Clear filters')}</button>}
    </EmptyState>}
    <Pagination table={table} /><p className="ledger-note"><Icon name="file" size={15} />{t('Payment records track your agreements. Transfers are completed separately.')}</p>
  </section></>;
}

export function ClientsView({ data, query = '', onClearQuery, onOpenClient, onViewConsoles }) {
  const { t } = useI18n();
  const accounts = useMemo(() => {
    const grouped = new Map();
    for (const record of data.consoles) {
      if (!grouped.has(record.clientId)) grouped.set(record.clientId, { names: [], active: 0 });
      const group = grouped.get(record.clientId);
      group.names.push(record.name);
      if (!record.archivedAt) group.active++;
    }
    return grouped;
  }, [data.consoles]);
  const count = client => accounts.get(client.id)?.active || 0;
  const rows = (data.clients || []).filter(client => matchesSearch([client.name, client.email, client.paypalEmail, client.usdtAddress,
    ...(accounts.get(client.id)?.names || [])], query));
  const table = useRecordTable(rows, { name: client => client.name, email: client => client.email,
    consoles: count,
    joined: client => client.createdAt }, { key: 'name', direction: 'asc' }, query);
  return <section className="panel clients-panel record-panel"><div className="panel-toolbar"><h2>{t('Clients')}<span className="count-label">{rows.length}</span></h2>
    <CsvExport filename="aureon-clients.csv" columns={['Client', 'Email', 'Active consoles', 'Payment method', 'Joined']}
      rows={table.sorted.map(client => [client.name, client.email, count(client), client.paymentMethod === 'paypal' ? 'PayPal' : client.paymentMethod ? 'USDT TRC20' : '', client.createdAt])} />
    </div><div className="table-scroll" role="region" aria-label={t('Clients')} tabIndex={0}><table className="records-table"><thead><tr>
      <SortHeader label="Client" field="name" table={table} /><SortHeader label="Email" field="email" table={table} /><SortHeader label="Active consoles" field="consoles" table={table} /><th scope="col">{t('Payment method')}</th><SortHeader label="Joined" field="joined" table={table} /><th scope="col">{t('Actions')}</th>
    </tr></thead><tbody>{table.visible.map(client => <tr key={client.id}>
      <td className="record-client-cell"><button className="person client-record-link" title={client.name} onClick={() => onOpenClient(client.id)}><Avatar user={client}/><strong className="record-client-name" title={client.name}>{client.name}</strong></button></td><td className="record-email-cell"><span className="record-email" title={client.email}>{client.email}</span></td><td data-label={t('Active consoles')}><button className="client-count" onClick={() => onViewConsoles(client.id)} aria-label={t('View consoles') + ': ' + client.name}><Icon name="layers" size={16}/>{count(client)}</button></td>
      <td data-label={t('Payment method')}><MethodLabel method={client.paymentMethod} /></td><td data-label={t('Joined')}>{formatDate(client.createdAt)}</td>
      <td><div className="table-row-actions"><button className="text-link" onClick={() => onOpenClient(client.id)}>{t('Client details')}</button><button className="text-link" onClick={() => onViewConsoles(client.id)}>{t('View consoles')}<Icon name="arrow-right" size={15} /></button></div></td>
    </tr>)}</tbody></table></div>{!rows.length && <EmptyState icon="users" title={data.clients?.length ? 'No clients found.' : 'No clients yet'}
      description={data.clients?.length ? 'Try a different search or clear your filters.' : 'Clients appear here after registration.'}>
      {query.trim() && <button type="button" className="text-link empty-state-reset" onClick={() => onClearQuery?.()}>{t('Clear search')}</button>}
    </EmptyState>}<Pagination table={table} />
  </section>;
}

export function ClientDetail({ client, data, user, onClose, onViewConsoles, onOpen, onSaved, notify }) {
  const [accessBusy, setAccessBusy] = useState(false);
  const [accessDirty, setAccessDirty] = useState(false);
  const { t, locale } = useI18n();
  const records = data.consoles.filter(record => record.clientId === client.id);
  const payments = data.payments.filter(payment => payment.clientId === client.id);
  const totals = (status, currency) => payments.filter(payment => payment.status === status && payment.currency === currency).reduce((sum, payment) => sum + payment.amount, 0);
  return <ModalFrame title={client.name} onClose={onClose} drawer busy={accessBusy} dirty={accessDirty}>
    <div className="client-summary"><Avatar user={client} className="large"/><div><p>{client.email}</p><small>{t('Joined')}: {formatDate(client.createdAt)}</small></div></div>
    <ClientAccess key={client.id} client={client} user={user} onSaved={onSaved} notify={notify} onBusyChange={setAccessBusy} onDirtyChange={setAccessDirty} />
    <section className="detail-section"><h3>{t('Payment details')}</h3><dl className="detail-grid"><div><dt>{t('Preferred payout method')}</dt><dd>{client.paymentMethod === 'paypal' ? 'PayPal' : client.paymentMethod ? 'USDT TRC20' : t('Not set')}</dd></div><div><dt>{t('PayPal email')}</dt><dd>{client.paypalEmail || '—'}</dd></div><div><dt>{t('USDT TRC20 address')}</dt><dd>{client.usdtAddress || '—'}</dd></div></dl></section>
    <section className="client-payment-summary"><div><span>{t('Total paid')}</span><strong>{formatPayment(totals('paid', 'USDT'), 'USDT', locale)}</strong><small>{formatPayment(totals('paid', 'USD'), 'USD', locale)} PayPal</small></div><div><span>{t('Scheduled payouts')}</span><strong>{formatPayment(totals('pending', 'USDT'), 'USDT', locale)}</strong><small>{formatPayment(totals('pending', 'USD'), 'USD', locale)} PayPal</small></div></section>
    <section className="detail-section"><div className="detail-section-heading"><h3>{t('Consoles')} <span className="count-label">{records.length}</span></h3><button className="text-link" disabled={accessBusy || accessDirty} title={accessDirty ? t('Save or cancel access changes before leaving this client.') : undefined} onClick={() => onViewConsoles(client.id)}>{t('View consoles')}<Icon name="arrow-right" size={15} /></button></div>
      {accessDirty && <p className="muted client-navigation-hint" role="status">{t('Save or cancel access changes before leaving this client.')}</p>}
      <div className="client-console-list">{records.map(record => <button key={record.id} disabled={accessBusy || accessDirty} title={accessDirty ? t('Save or cancel access changes before leaving this client.') : undefined} onClick={() => onOpen(record.id)}><span><strong>{record.name}</strong><small>{record.googlePlayId || record.accountEmail || record.id.slice(0, 8)}{record.archivedAt ? ` · ${t('Archived')}` : ''}</small></span><StatusBadge status={record.status} /><Icon name="chevron-right" size={17} /></button>)}{!records.length && <p className="muted">{t('No consoles yet')}</p>}</div>
    </section>
  </ModalFrame>;
}

export function CalendarView({ data, query = '', onClearQuery, onOpen }) {
  const { t, locale } = useI18n();
  const maps = useWorkspaceMaps(data);
  const [month, setMonth] = useState(() => dateToday().slice(0, 7));
  const [kind, setKind] = useState('all');
  const [archive, setArchive] = useState('active');
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(year, monthNumber - 1, 1, 12);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year, monthNumber, 0).getDate();
  const slots = Math.ceil((offset + days) / 7) * 7;
  const events = [];
  for (const app of data.applications) {
    const record = maps.consoles.get(app.consoleId);
    if (!record) continue;
    const search = [app.name, app.packageName, record.name, record.accountEmail, maps.clients.get(record.clientId)?.name];
    for (const [field, label] of [['reviewDate', 'Application review'], ['liveDate', 'App publication'], ['updateDate', 'App update'], ['bannedDate', 'App ban']]) {
      if (app[field]) events.push({ id: `${app.id}-${field}`, date: app[field], name: app.name, consoleId: app.consoleId, label, type: 'applications', consoleName: record.name, record, search });
    }
  }
  for (const payment of data.payments) {
    const record = maps.consoles.get(payment.consoleId);
    if (payment.status === 'cancelled' || !payment.dueDate || !record) continue;
    const search = [record.name, record.accountEmail, payment.reference, payment.recipient, maps.clients.get(record.clientId)?.name];
    events.push({ id: payment.id, date: payment.dueDate, name: formatPayment(payment.amount, payment.currency, locale), consoleId: payment.consoleId, label: 'Payment due', type: 'payments', consoleName: record.name, status: payment.status, record, search });
  }
  const recordedMonthEvents = events.filter(event => event.date.startsWith(month));
  const monthEvents = recordedMonthEvents.filter(event => (kind === 'all' || kind === event.type)
    && archiveMatches(event.record, archive) && matchesSearch(event.search, query))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const resetFilters = () => { setKind('all'); setArchive('all'); onClearQuery?.(); };
  const eventsByDate = new Map();
  for (const event of monthEvents) eventsByDate.set(event.date, [...(eventsByDate.get(event.date) || []), event]);
  const changeMonth = difference => {
    const next = new Date(year, monthNumber - 1 + difference, 1, 12);
    setMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  };
  const eventButton = event => <button key={event.id} className={`calendar-event ${event.type}`} onClick={() => onOpen(event.consoleId, event.type)} title={`${t(event.label)} · ${event.name} · ${event.consoleName}`}><span><Icon name={event.type === 'payments' ? 'wallet' : 'grid'} size={13}/>{t(event.label)}{event.status ? ` · ${t(statusLabel(event.status))}` : ''}</span><strong>{event.name}</strong><small>{event.consoleName}</small></button>;
  return <section className="panel calendar-panel"><div className="panel-toolbar"><h2>{t('Calendar')}<span className="count-label">{monthEvents.length}</span></h2><label className="filter-select"><span className="sr-only">{t('Event type')}</span><Select aria-label={t('Event type')} value={kind} onChange={event => setKind(event.target.value)}><option value="all">{t('All events')}</option><option value="applications">{t('Applications')}</option><option value="payments">{t('Payments')}</option></Select></label><ArchiveFilter value={archive} onChange={setArchive} /></div>
    <div className="calendar-month-toolbar"><h3 aria-live="polite">{new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(first)}</h3><div><button className="btn btn-secondary small-btn" onClick={() => setMonth(dateToday().slice(0, 7))}>{t('Today')}</button><button className="icon-button" onClick={() => changeMonth(-1)} aria-label={t('Previous month')}><Icon className="icon-reverse" name="chevron-right" /></button><button className="icon-button" onClick={() => changeMonth(1)} aria-label={t('Next month')}><Icon name="chevron-right" /></button></div></div>
    <div className="calendar-grid" role="table" aria-label={new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(first)}><div className="calendar-week" role="row">{Array.from({ length: 7 }, (_, index) => <div role="columnheader" key={index}>{new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(2026, 10, 30 + index, 12))}</div>)}</div>
      {Array.from({ length: slots / 7 }, (_, week) => <div className="calendar-week" role="row" key={week}>{Array.from({ length: 7 }, (_, column) => {
        const day = week * 7 + column - offset + 1;
        if (day < 1 || day > days) return <div role="cell" className="calendar-day is-empty" key={column} />;
        const date = `${month}-${String(day).padStart(2, '0')}`;
        return <div role="cell" className={`calendar-day${date === dateToday() ? ' is-today' : ''}`} key={column}><time dateTime={date}>{day}</time>{(eventsByDate.get(date) || []).map(eventButton)}</div>;
      })}</div>)}
    </div>
    <div className="calendar-agenda">{Array.from(eventsByDate, ([date, items]) => <section key={date}><h4>{formatDate(date)}</h4>{items.map(eventButton)}</section>)}</div>
    {!monthEvents.length && <EmptyState icon="calendar" title={recordedMonthEvents.length ? 'No matching calendar events' : 'No recorded milestones or payment due dates this month.'}
      description={recordedMonthEvents.length ? 'Try a different search or clear your filters.' : undefined}>
      {(recordedMonthEvents.length > 0 || query.trim() || kind !== 'all') && <button type="button" className="text-link empty-state-reset" onClick={resetFilters}>{t('Clear filters')}</button>}
    </EmptyState>}
    <p className="ledger-note"><Icon name="calendar" size={16} />{t('Only recorded application dates and payment due dates are shown.')}</p>
  </section>;
}

export function NotificationsView({ data, onOpen, onSaved }) {
  const { t } = useI18n();
  const maps = useWorkspaceMaps(data);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const notifications = data.notifications || [];
  const visibleUnread = notifications.filter(item => !item.readAt).length;
  const unreadCount = data.unreadCount ?? visibleUnread;
  const rows = notifications.filter(item => !onlyUnread || !item.readAt);
  const olderUnread = onlyUnread && !rows.length && unreadCount > visibleUnread;
  const table = useRecordTable(rows, { date: item => item.createdAt }, { key: 'date', direction: 'desc' }, String(onlyUnread));
  async function markRead(ids, all = false) {
    if (busy) return false;
    setBusy(true); setError('');
    try { await api('/notifications/read', { method: 'PATCH', body: all ? { all: true } : { ids } }); await onSaved(); return true; }
    catch (failure) { setError(failure.message); return false; }
    finally { setBusy(false); }
  }
  return <section className="panel notifications-panel"><div className="panel-toolbar"><h2>{t('Notifications')}<span className="count-label">{unreadCount}</span></h2>
    <div className="segment-control"><button className={!onlyUnread ? 'active' : ''} aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>{t('All')}</button><button className={onlyUnread ? 'active' : ''} aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>{t('Unread')}</button></div>
    <button className="btn btn-secondary small-btn" disabled={busy || unreadCount === 0} onClick={() => markRead([], true)}><Icon name="check" size={16} />{t('Mark all as read')}</button></div>
    {error && <p className="form-error" role="alert">{t(error)}</p>}
    <div className="notification-list">{table.visible.map(item => {
      const Content = item.consoleId ? 'button' : 'div';
      return <article key={item.id} className={`notification-row${!item.readAt ? ' is-unread' : ''}`}>
      <span className="activity-marker" data-kind={item.kind?.includes('payment') ? 'Payments' : item.kind?.includes('application') ? 'Applications' : 'Consoles'}>
        <Icon name={item.kind?.includes('payment') ? 'wallet' : item.kind?.includes('application') ? 'grid' : 'layers'} size={17} />
      </span>
      <Content className={`notification-open${item.consoleId ? '' : ' notification-static'}`} type={item.consoleId ? 'button' : undefined} disabled={item.consoleId ? busy : undefined} onClick={item.consoleId ? async () => { if (!item.readAt && !await markRead([item.id])) return; onOpen(item.consoleId, 'history'); } : undefined}><strong>{maps.consoles.get(item.consoleId)?.name || t('Workspace update')}</strong><span>{t(activityLabel(item))}</span><small>{formatDate(item.createdAt, true)} · {item.actorName}</small></Content>
      {!item.readAt && <button className="icon-button" disabled={busy} onClick={() => markRead([item.id])} aria-label={t('Mark as read')}><Icon name="check" size={18} /></button>}
    </article>;
    })}</div>{!rows.length && <EmptyState icon="bell" title={olderUnread ? 'Earlier updates are still unread.' : onlyUnread ? 'You’re all caught up.' : 'No notifications yet.'}
      description={olderUnread ? 'Unread updates are outside the recent list. Use Mark all as read to clear them.' : 'New partnership updates will appear here.'} />}<Pagination table={table} />
  </section>;
}
