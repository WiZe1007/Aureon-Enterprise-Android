import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';
import { activityLabel, dateToday, formatDate, money, statusLabel, statusTone, updateConsoleTabInAddress } from './utils.js';
import { EditSubmissionForm, Field, ModalFrame } from './RecordForms.jsx';
import { useI18n } from './i18n.jsx';
import { Select } from './Select.jsx';
import DatePicker from './DatePicker.jsx';
import './detail-workflows.css';

const accountStatuses = ['account_review', 'account_approved', 'account_rejected'];
const appStatuses = ['app_preparing', 'app_moderation', 'app_live', 'app_rejected', 'app_banned'];
const tabs = [['overview', 'Overview'], ['applications', 'Applications'], ['payments', 'Payments'], ['attachments', 'Files'], ['history', 'History & notes']];
const today = dateToday;
const focusFirstInvalid = element => requestAnimationFrame(() => { if (element?.isConnected) element.querySelector('[aria-invalid="true"]')?.focus(); });
const focusVisible = element => { if (element?.isConnected && !element.closest('[hidden], [inert]') && element.getClientRects().length) element.focus({ preventScroll: true }); };
function useEditorFocus(ref) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => focusVisible(ref.current?.querySelector('input:not([type="hidden"]):not([disabled]):not([readOnly]), textarea:not([disabled]), [role="combobox"]:not([disabled])')));
    return () => cancelAnimationFrame(frame);
  }, [ref]);
}
const safeUrl = value => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; } };

function cooperationContactUrl(record) {
  const value = record.contactValue?.trim();
  if (!value) return null;
  if (record.contactMethod === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${encodeURIComponent(value)}`;
  if (record.contactMethod === 'whatsapp' && /^\+[1-9]\d{6,14}$/.test(value.replace(/[\s().-]/g, ''))) return `https://wa.me/${value.replace(/\D/g, '')}`;
  if (record.contactMethod === 'telegram') {
    const username = value.replace(/^https:\/\/t\.me\//i, '').replace(/^@/, '').replace(/\/$/, '');
    if (/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username)) return `https://t.me/${username}`;
  }
  return null;
}

function Badge({ status }) { const { t } = useI18n(); return <span className={`status-badge ${statusTone(status)}`}>{t(statusLabel(status))}</span>; }
function Datum({ label, children }) { return <div><dt className="detail-label">{label}</dt><dd className="detail-value">{children || '—'}</dd></div>; }
function Feedback({ message }) { const { t } = useI18n(); return message ? <p className="form-error" role="alert">{t(message)}</p> : null; }

function ReviewForm({ record, busy, save, onDraftChange }) {
  const { t } = useI18n();
  const initialValues = () => ({ status: record.status, price: record.price ?? '', pricePeriod: record.pricePeriod || 'once', reviewNote: record.reviewNote || '' });
  const [values, setValues] = useState(initialValues);
  const [dirty, setDirty] = useState(false);
  const baseline = useRef(record);
  useEffect(() => { if (!dirty) { baseline.current = record; setValues(initialValues()); } }, [record.updatedAt, dirty]);
  useEffect(() => () => onDraftChange(`review:${record.id}`, false), [record.id, onDraftChange]);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const change = (name, value) => { setValues(current => ({ ...current, [name]: value })); setErrors(current => ({ ...current, [name]: '' })); setError(''); setDirty(true); onDraftChange(`review:${record.id}`, true); };
  const discard = () => { setValues(initialValues()); setErrors({}); setError(''); setDirty(false); onDraftChange(`review:${record.id}`, false); };
  const submit = async event => {
    event.preventDefault(); if (busy) return;
    const formElement = event.currentTarget;
    const nextErrors = {};
    if (values.price !== '' && (!Number.isFinite(Number(values.price)) || Number(values.price) < 0)) nextErrors.price = 'Enter a valid non-negative price.';
    if (values.status === 'account_rejected' && !values.reviewNote.trim()) nextErrors.reviewNote = 'Add a reason for the decision.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) { setError('Please check the highlighted fields.'); focusFirstInvalid(formElement); return; }
    const result = await save(`/consoles/${record.id}`, { status: values.status, price: values.price === '' ? null : Number(values.price), pricePeriod: values.pricePeriod, reviewNote: values.reviewNote.trim(), updatedAt: baseline.current.updatedAt }, 'Console review updated.');
    if (result.ok) { setDirty(false); onDraftChange(`review:${record.id}`, false); }
    else { setError(result.message); setErrors(result.fields); focusFirstInvalid(formElement); }
  };
  return <section className="detail-section"><h3>{t('Review & commercial terms')}</h3><form onSubmit={submit} noValidate><Feedback message={error} /><div className="form-grid">
    <Field label={t('Account status')} error={errors.status} wide><Select className="select" value={values.status} onChange={event => change('status', event.target.value)} disabled={busy}>{accountStatuses.map(status => <option key={status} value={status}>{t(statusLabel(status))}</option>)}</Select></Field>
    <Field label={t('Agreed price (USD)')} error={errors.price}><input className="input" type="number" min="0" step=".01" value={values.price} onChange={event => change('price', event.target.value)} disabled={busy} placeholder={t('Not agreed yet')} /></Field>
    <Field label={t('Price period')} error={errors.pricePeriod}><Select className="select" value={values.pricePeriod} onChange={event => change('pricePeriod', event.target.value)} disabled={busy}><option value="once">{t('One-time')}</option><option value="weekly">{t('Weekly')}</option><option value="monthly">{t('Monthly')}</option></Select></Field>
    <Field label={t('Review note')} error={errors.reviewNote} hint={t('Visible to the client. Explain decisions and any requested changes.')} wide><textarea className="textarea" rows={3} value={values.reviewNote} onChange={event => change('reviewNote', event.target.value)} disabled={busy} maxLength={4000} /></Field>
  </div><div className="detail-actions">{dirty ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={discard}>{t('Discard changes')}</button> : null}<button className="btn btn-primary" type="submit" disabled={busy}><Icon name={busy ? 'clock' : 'check'} />{t(busy ? 'Saving…' : 'Save review')}</button></div></form></section>;
}

function ApplicationForm({ application, consoleId, busy, save, onDone }) {
  const { t } = useI18n();
  const [values, setValues] = useState(() => ({ name: '', packageName: '', storeUrl: '', version: '', status: 'app_preparing', reviewDate: '', liveDate: '', updateDate: '', bannedDate: '', reviewNote: '', ...Object.fromEntries(Object.entries(application || {}).map(([key, value]) => [key, value ?? ''])) }));
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const updateDateTouched = useRef(false);
  const form = useRef(null);
  useEditorFocus(form);
  const change = (name, value) => {
    if (name === 'updateDate') updateDateTouched.current = true;
    setValues(current => {
      const next = { ...current, [name]: value };
      const milestone = name === 'status' ? { app_moderation: 'reviewDate', app_live: 'liveDate', app_banned: 'bannedDate' }[value] : null;
      if (milestone && !next[milestone]) next[milestone] = today();
      if (name === 'version' && application && !updateDateTouched.current) next.updateDate = value.trim() !== (application.version || '').trim() ? today() : application.updateDate || '';
      return next;
    });
    setErrors(current => ({ ...current, [name]: '' })); setError('');
  };
  const submit = async event => {
    event.preventDefault(); if (busy) return;
    const formElement = event.currentTarget;
    const nextErrors = {};
    if (!values.name.trim()) nextErrors.name = 'Enter an application name.';
    if (values.packageName && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(values.packageName.trim())) nextErrors.packageName = 'Use an Android package name, for example com.company.app.';
    if (values.storeUrl && !safeUrl(values.storeUrl)) nextErrors.storeUrl = 'Enter a valid http or https URL.';
    if (['app_rejected', 'app_banned'].includes(values.status) && !values.reviewNote.trim()) nextErrors.reviewNote = 'Add a reason for the decision.';
    for (const key of ['reviewDate', 'liveDate', 'updateDate', 'bannedDate']) if (values[key] && values[key] > today()) nextErrors[key] = 'This recorded event cannot be in the future.';
    if (values.reviewDate && values.liveDate && values.liveDate < values.reviewDate) nextErrors.liveDate = 'The live date must be on or after the review date.';
    if (values.liveDate && values.updateDate && values.updateDate < values.liveDate) nextErrors.updateDate = 'The update date must be on or after the live date.';
    if (values.liveDate && values.bannedDate && values.bannedDate < values.liveDate) nextErrors.bannedDate = 'The ban date must be on or after the live date.';
    if (values.updateDate && values.bannedDate && values.updateDate > values.bannedDate) nextErrors.updateDate = 'The update date cannot be after the ban date.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) { setError('Please check the highlighted fields.'); focusFirstInvalid(formElement); return; }
    const payload = { name: values.name.trim(), packageName: values.packageName.trim(), storeUrl: values.storeUrl.trim(), version: values.version.trim(), status: values.status, reviewNote: values.reviewNote.trim() };
    for (const key of ['reviewDate', 'liveDate', 'updateDate', 'bannedDate']) payload[key] = values[key] || null;
    const milestone = { app_moderation: 'reviewDate', app_live: 'liveDate', app_banned: 'bannedDate' }[values.status];
    if (milestone && !payload[milestone]) payload[milestone] = today();
    if (application && values.version.trim() !== (application.version || '').trim() && !updateDateTouched.current) payload.updateDate = today();
    if (application) payload.updatedAt = application.updatedAt;
    const result = await save(application ? `/applications/${application.id}` : `/consoles/${consoleId}/applications`, payload, application ? 'Application updated.' : 'Application added.', application ? 'PATCH' : 'POST');
    if (result.ok) onDone(); else { setError(result.message); setErrors(result.fields); focusFirstInvalid(formElement); }
  };
  return <form ref={form} className="detail-section" onSubmit={submit} noValidate><h3>{t(application ? 'Edit application' : 'Add application')}</h3><Feedback message={error} /><div className="form-grid">
    <Field label={t('Application name')} error={errors.name} wide><input className="input" value={values.name} onChange={event => change('name', event.target.value)} disabled={busy} maxLength={120} required /></Field>
    <Field label={t('Package name')} error={errors.packageName}><input className="input" value={values.packageName} onChange={event => change('packageName', event.target.value)} disabled={busy} maxLength={200} placeholder="com.company.app" /></Field>
    <Field label={t('Version')} error={errors.version}><input className="input" value={values.version} onChange={event => change('version', event.target.value)} disabled={busy} maxLength={40} placeholder="1.0.0" /></Field>
    <Field label={t('Google Play store URL')} error={errors.storeUrl} wide><input className="input" type="url" value={values.storeUrl} onChange={event => change('storeUrl', event.target.value)} disabled={busy} maxLength={500} placeholder="https://play.google.com/store/apps/details?id=…" /></Field>
    <Field label={t('Application status')} error={errors.status} wide><Select className="select" value={values.status} onChange={event => change('status', event.target.value)} disabled={busy}>{appStatuses.map(status => <option key={status} value={status}>{t(statusLabel(status))}</option>)}</Select></Field>
    <Field label={t('Review date')} error={errors.reviewDate}><DatePicker className="input" max={today()} value={values.reviewDate} onChange={event => change('reviewDate', event.target.value)} disabled={busy} /></Field>
    <Field label={t('Live date')} error={errors.liveDate}><DatePicker className="input" max={today()} value={values.liveDate} onChange={event => change('liveDate', event.target.value)} disabled={busy} /></Field>
    <Field label={t('Last update date')} error={errors.updateDate}><DatePicker className="input" max={today()} value={values.updateDate} onChange={event => change('updateDate', event.target.value)} disabled={busy} /></Field>
    <Field label={t('Ban date')} error={errors.bannedDate}><DatePicker className="input" max={today()} value={values.bannedDate} onChange={event => change('bannedDate', event.target.value)} disabled={busy} /></Field>
    <Field label={t('Application note')} error={errors.reviewNote} wide><textarea className="textarea" rows={3} value={values.reviewNote} onChange={event => change('reviewNote', event.target.value)} disabled={busy} maxLength={4000} /></Field>
  </div><div className="detail-actions"><button className="btn btn-secondary" type="button" onClick={onDone} disabled={busy}>{t('Cancel')}</button><button className="btn btn-primary" type="submit" disabled={busy}><Icon name={busy ? 'clock' : 'check'} />{t(busy ? 'Saving…' : 'Save application')}</button></div></form>;
}

function ApplicationCard({ application, isTeam, consoleId, busy, save, onDraftChange }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(null);
  const editButton = useRef(null);
  useEffect(() => () => onDraftChange(`application:${application.id}`, false), [application.id, onDraftChange]);
  const changeEditing = value => { setEditing(value ? application : null); onDraftChange(`application:${application.id}`, value); if (!value) requestAnimationFrame(() => focusVisible(editButton.current)); };
  if (editing) return <ApplicationForm application={editing} consoleId={consoleId} busy={busy} save={save} onDone={() => changeEditing(false)} />;
  const storeUrl = safeUrl(application.storeUrl);
  return <article className="detail-section application-card"><div className="detail-section-heading"><h3>{application.name}</h3><Badge status={application.status} /></div>
    <dl className="detail-grid"><Datum label={t('Package name')}>{application.packageName}</Datum><Datum label={t('Version')}>{application.version}</Datum><Datum label={t('Review date')}>{formatDate(application.reviewDate)}</Datum><Datum label={t('Live date')}>{formatDate(application.liveDate)}</Datum><Datum label={t('Last update date')}>{formatDate(application.updateDate)}</Datum><Datum label={t('Ban date')}>{formatDate(application.bannedDate)}</Datum></dl>
    {application.reviewNote ? <p className="detail-note">{application.reviewNote}</p> : null}
    <div className="detail-actions">{storeUrl ? <a className="btn btn-secondary" href={storeUrl} target="_blank" rel="noopener noreferrer">{t('View in Google Play')}<Icon name="arrow-right" /></a> : null}{isTeam ? <button ref={editButton} type="button" className="btn btn-secondary" onClick={() => changeEditing(true)} disabled={busy}>{t('Edit application')}</button> : null}</div>
  </article>;
}

function PaymentStatusForm({ payment, busy, save, onDone }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(payment.status);
  const [paidDate, setPaidDate] = useState(payment.paidDate || today());
  const [reference, setReference] = useState(payment.reference || '');
  const [amount, setAmount] = useState(String(payment.amount));
  const [dueDate, setDueDate] = useState(payment.dueDate || '');
  const [note, setNote] = useState(payment.note || '');
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const form = useRef(null);
  useEditorFocus(form);
  const submit = async event => {
    event.preventDefault(); if (busy) return;
    const formElement = event.currentTarget;
    const nextErrors = {};
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) nextErrors.amount = 'Enter an amount greater than zero.';
    if (status === 'paid' && !paidDate) nextErrors.paidDate = 'Enter the payment date.';
    if (status === 'paid' && !reference.trim()) nextErrors.reference = 'Add the transaction hash or payment reference.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) { setError('Please check the highlighted fields.'); focusFirstInvalid(formElement); return; }
    const result = await save(`/payments/${payment.id}`, { status, amount: Number(amount), dueDate: dueDate || null, paidDate: status === 'paid' ? paidDate : null, reference: reference.trim(), note: note.trim(), updatedAt: payment.updatedAt }, 'Payment record updated.');
    if (result.ok) onDone(); else { setError(result.message); setErrors(result.fields); focusFirstInvalid(formElement); }
  };
  return <form ref={form} onSubmit={submit} noValidate><Feedback message={error} /><div className="form-grid">
    <Field label={t('Amount')} error={errors.amount}><input className="input" type="number" min="0.000001" step={payment.currency === 'USD' ? '.01' : '.000001'} value={amount} onChange={event => setAmount(event.target.value)} disabled={busy} required /></Field>
    <Field label={t('Currency')}><input className="input" value={payment.currency} readOnly /></Field>
    <Field label={t('Due date')} error={errors.dueDate} wide><DatePicker className="input" value={dueDate} onChange={event => setDueDate(event.target.value)} disabled={busy} /></Field>
    <Field label={t('Status')} error={errors.status} wide><Select className="select" value={status} onChange={event => setStatus(event.target.value)} disabled={busy}>{['pending', 'paid', 'cancelled'].map(value => <option key={value} value={value}>{t(statusLabel(value))}</option>)}</Select></Field>
    {status === 'paid' ? <Field label={t('Payment date')} error={errors.paidDate} wide><DatePicker className="input" value={paidDate} max={today()} onChange={event => setPaidDate(event.target.value)} disabled={busy} /></Field> : null}
    <Field label={t('Transaction hash / reference')} error={errors.reference} wide><input className="input" value={reference} onChange={event => setReference(event.target.value)} disabled={busy} maxLength={300} /></Field>
    <Field label={t('Note')} error={errors.note} wide><textarea className="textarea" rows={3} value={note} onChange={event => setNote(event.target.value)} disabled={busy} maxLength={4000} /></Field>
  </div><div className="detail-actions"><button type="button" className="btn btn-secondary" onClick={onDone} disabled={busy}>{t('Cancel')}</button><button className="btn btn-primary" type="submit" disabled={busy}>{t(busy ? 'Saving…' : 'Update payment record')}</button></div></form>;
}

function PaymentCard({ payment, isTeam, busy, save, onDraftChange }) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(null);
  const editButton = useRef(null);
  useEffect(() => () => onDraftChange(`payment:${payment.id}`, false), [payment.id, onDraftChange]);
  const changeEditing = value => { setEditing(value ? payment : null); onDraftChange(`payment:${payment.id}`, value); if (!value) requestAnimationFrame(() => focusVisible(editButton.current)); };
  return <article className="detail-section"><div className="detail-section-heading"><h3>{payment.currency === 'USDT' ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(payment.amount)} USDT` : money(payment.amount, payment.currency)}</h3><Badge status={payment.status} /></div>
    <dl className="detail-grid"><Datum label={t('Method')}>{payment.method === 'paypal' ? 'PayPal' : 'USDT · TRC20'}</Datum><Datum label={t('Due date')}>{formatDate(payment.dueDate)}</Datum><Datum label={t('Payment date')}>{formatDate(payment.paidDate)}</Datum><Datum label={t('Transaction reference')}>{payment.reference}</Datum><Datum label={t('Recipient')}>{payment.recipient}</Datum></dl>
    {payment.note ? <p className="detail-note">{payment.note}</p> : null}
    {isTeam ? editing ? <PaymentStatusForm payment={editing} busy={busy} save={save} onDone={() => changeEditing(false)} /> : <button ref={editButton} type="button" className="btn btn-secondary" onClick={() => changeEditing(true)} disabled={busy}>{t('Update payment record')}</button> : null}
  </article>;
}

const maxAttachmentBytes = 5 * 1024 * 1024;
const attachmentTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const mimeByExtension = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const normalizeDetail = result => ({ ...result, applications: result.applications || [], payments: result.payments || [], notes: result.notes || [], activity: result.activity || [], attachments: result.attachments || [] });
const detailTab = value => tabs.some(([name]) => name === value) ? value : 'overview';

async function encodeAttachment(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let index = 0; index < bytes.length; index += 32768) binary += String.fromCharCode(...bytes.subarray(index, index + 32768));
    return btoa(binary);
  } catch { throw new Error('The file could not be read. Please choose it again.'); }
}

function Attachments({ files, recordId, user, archived, busy, save, onDraftChange }) {
  const { t, locale } = useI18n();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);
  const draftKey = `attachments:${recordId}`;
  useEffect(() => { onDraftChange(draftKey, Boolean(file || pendingDelete)); }, [file, pendingDelete, draftKey, onDraftChange]);
  useEffect(() => () => onDraftChange(draftKey, false), [draftKey, onDraftChange]);
  const clearFile = () => { setFile(null); if (input.current) input.current.value = ''; };
  const chooseFile = event => {
    const chosen = event.target.files?.[0];
    setError('');
    if (!chosen) { clearFile(); return; }
    const mime = chosen.type || mimeByExtension[chosen.name.split('.').pop().toLowerCase()];
    if (!attachmentTypes.has(mime)) { clearFile(); setError('Choose a PDF, PNG, JPEG or WebP file.'); return; }
    if (!chosen.size || chosen.size > maxAttachmentBytes) { clearFile(); setError('Choose a file between 1 byte and 5 MB.'); return; }
    setFile({ source: chosen, mime });
  };
  const upload = async event => {
    event.preventDefault(); if (busy) return;
    if (!file) { setError('Choose a file to upload.'); input.current?.focus(); return; }
    const result = await save(`/consoles/${encodeURIComponent(recordId)}/attachments`, async () => ({ name: file.source.name, mime: file.mime, dataBase64: await encodeAttachment(file.source) }), 'File uploaded.', 'POST', { timeoutMs: 30000 });
    if (result.ok) { clearFile(); setError(''); }
    else setError(result.fields.file || result.fields.dataBase64 || result.fields.mime || result.fields.name || result.message);
  };
  const remove = async id => {
    const result = await save(`/attachments/${encodeURIComponent(id)}`, undefined, 'File removed.', 'DELETE');
    if (result.ok) { setPendingDelete(null); setError(''); } else setError(result.message);
  };
  const sizeLabel = bytes => `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes >= 1024 * 1024 ? bytes / (1024 * 1024) : bytes / 1024)} ${bytes >= 1024 * 1024 ? 'MB' : 'KB'}`;
  return <section className="detail-section detail-files">
    <div className="detail-section-heading"><h3>{t('Files')}</h3><span className="detail-file-count">{files.length} / 20</span></div>
    <p className="muted">{t('PDF, PNG, JPEG or WebP. Up to 5 MB per file and 20 files per console.')}</p>
    <Feedback message={error} />
    {!archived ? <form className="detail-file-upload" onSubmit={upload} noValidate>
      <label className="field"><span>{t('Add a file')}</span><input ref={input} className="input" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp" onChange={chooseFile} disabled={busy || files.length >= 20} aria-label={t('Choose an attachment')} /></label>
      <div className="detail-actions"><button className="btn btn-primary" type="submit" disabled={busy || !file || files.length >= 20}><Icon name={busy ? 'clock' : 'plus'} />{t(busy ? 'Uploading…' : 'Upload file')}</button>{file ? <button className="btn btn-secondary" type="button" disabled={busy} onClick={clearFile}>{t('Clear selection')}</button> : null}</div>
      {files.length >= 20 ? <p className="field-hint">{t('The file limit has been reached. Remove a file before adding another.')}</p> : null}
    </form> : null}
    {files.length ? <ul className="detail-file-list">{files.map(item => {
      const canDelete = user.role === 'team' || item.authorId === user.id;
      const download = item.downloadUrl?.startsWith('/api/attachments/') ? item.downloadUrl : `/api/attachments/${encodeURIComponent(item.id)}/download`;
      return <li className="detail-file-item" key={item.id}>
        <Icon name="file" size={22} /><div className="detail-file-copy"><a href={download} download={item.name}>{item.name}</a><span>{sizeLabel(item.size)} · {item.authorName} · {formatDate(item.createdAt, true)}</span></div>
        <div className="detail-file-actions"><a className="btn btn-secondary" href={download} download={item.name} aria-label={`${t('Download file')}: ${item.name}`}><Icon name="download" />{t('Download')}</a>{canDelete ? <button className="btn btn-secondary" type="button" onClick={() => setPendingDelete(item.id)} disabled={busy} aria-label={`${t('Remove file')}: ${item.name}`}><Icon name="close" /></button> : null}</div>
        {pendingDelete === item.id ? <div className="detail-delete-confirm" role="group" aria-label={t('Confirm file removal')}><p>{t('Remove this file? This cannot be undone.')}</p><button type="button" className="btn btn-secondary" onClick={() => setPendingDelete(null)} disabled={busy}>{t('Keep file')}</button><button type="button" className="btn btn-danger" onClick={() => remove(item.id)} disabled={busy}>{t('Remove file')}</button></div> : null}
      </li>;
    })}</ul> : <div className="empty-state"><Icon name="file" size={30} /><p>{t('No files attached yet.')}</p><span>{t('Add account documents or screenshots for the shared review.')}</span></div>}
  </section>;
}

export default function ConsoleDetail({ recordId, initialTab = 'overview', user, onClose, onSaved, onAddPayment, notify }) {
  const { t } = useI18n();
  const tabId = useId();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncError, setSyncError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState(() => detailTab(initialTab));
  const [visitedTabs, setVisitedTabs] = useState(() => new Set([detailTab(initialTab)]));
  const [busy, setBusy] = useState(false);
  const [addingApp, setAddingApp] = useState(false);
  const [editingSubmission, setEditingSubmission] = useState(null);
  const [draftCount, setDraftCount] = useState(0);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const mounted = useRef(true);
  const currentId = useRef(recordId);
  const mutation = useRef(false);
  const refreshRequest = useRef(0);
  const drafts = useRef(new Set());
  const pollingLocked = useRef(true);
  const addAppButton = useRef(null);
  const tabStrip = useRef(null);
  currentId.current = recordId;
  const isTeam = user.role === 'team';
  const onDraftChange = useCallback((key, active) => {
    const existed = drafts.current.has(key);
    if (active) drafts.current.add(key); else drafts.current.delete(key);
    if (existed !== Boolean(active) && mounted.current) setDraftCount(drafts.current.size);
  }, []);
  pollingLocked.current = busy || loading || addingApp || Boolean(editingSubmission) || Boolean(note.trim()) || draftCount > 0;
  const canRefresh = !pollingLocked.current && !refreshing;
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    refreshRequest.current += 1; setRefreshing(false);
    drafts.current.clear(); setDraftCount(0);
    setLoading(true); setData(null); setError(''); setSyncError(false); setTab(detailTab(initialTab)); setVisitedTabs(new Set([detailTab(initialTab)])); setAddingApp(false); setEditingSubmission(null); setNote(''); setNoteError('');
    api(`/consoles/${encodeURIComponent(recordId)}`, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setData(normalizeDetail(result));
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message || 'Could not load this console.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); mounted.current = false; };
  }, [recordId, initialTab]);

  const detailReady = Boolean(data);
  useEffect(() => {
    const strip = tabStrip.current;
    if (!detailReady || !strip) return;
    const revealSelectedTab = () => {
      const selected = strip.querySelector('[aria-selected="true"]');
      if (!selected) return;
      const container = strip.getBoundingClientRect();
      const target = selected.getBoundingClientRect();
      // Move only the horizontal strip. scrollIntoView would also jump away
      // from a note or form the user is reading farther down the drawer.
      if (target.left < container.left) strip.scrollLeft -= container.left - target.left;
      else if (target.right > container.right) strip.scrollLeft += target.right - container.right;
    };
    const frame = requestAnimationFrame(revealSelectedTab);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(revealSelectedTab) : null;
    observer?.observe(strip);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [detailReady, tab, t]);
  useEffect(() => {
    if (!detailReady || !canRefresh) return;
    const controller = new AbortController();
    let pending = false;
    const poll = async () => {
      if (pending || document.hidden || pollingLocked.current || mutation.current || drafts.current.size) return;
      pending = true;
      const requestStamp = refreshRequest.current;
      try {
        const result = await api(`/consoles/${encodeURIComponent(recordId)}`, { signal: controller.signal });
        if (!controller.signal.aborted && requestStamp === refreshRequest.current && !document.hidden && !pollingLocked.current && !mutation.current && !drafts.current.size && currentId.current === recordId) { setData(normalizeDetail(result)); setSyncError(false); }
      } catch { if (!controller.signal.aborted && mounted.current) setSyncError(true); }
      finally { pending = false; }
    };
    const interval = setInterval(poll, 30000);
    const onVisible = () => { if (!document.hidden) poll(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { controller.abort(); clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
  }, [recordId, detailReady, canRefresh]);

  const refresh = async () => {
    if (mutation.current) return;
    const requestedId = recordId;
    const requestStamp = ++refreshRequest.current;
    setRefreshing(true); setError('');
    try { const result = await api(`/consoles/${encodeURIComponent(requestedId)}`); if (mounted.current && requestStamp === refreshRequest.current && currentId.current === requestedId && !pollingLocked.current && !drafts.current.size && !mutation.current) { setData(normalizeDetail(result)); setSyncError(false); } }
    catch (failure) { if (mounted.current && requestStamp === refreshRequest.current && currentId.current === requestedId) setError(failure.message || 'Could not load this console.'); }
    finally { if (mounted.current && requestStamp === refreshRequest.current && currentId.current === requestedId) setRefreshing(false); }
  };
  const save = async (path, body, successMessage, method = 'PATCH', options = {}) => {
    if (mutation.current) return { ok: false, message: 'Please wait for the current request.', fields: {} };
    mutation.current = true; refreshRequest.current += 1; setRefreshing(false); setBusy(true); setError('');
    try {
      const payload = typeof body === 'function' ? await body() : body;
      const result = await api(path, { ...options, method, body: payload });
      try { const refreshed = await api(`/consoles/${encodeURIComponent(recordId)}`); if (mounted.current && currentId.current === recordId) { setData(normalizeDetail(refreshed)); setSyncError(false); } }
      catch { if (mounted.current) setError('Changes were saved, but the details could not be refreshed. Please try again.'); }
      onSaved?.(result); notify?.(t(successMessage));
      return { ok: true };
    } catch (failure) { return { ok: false, message: failure.message || 'Could not save. Please try again.', fields: failure.fields || {} }; }
    finally { mutation.current = false; if (mounted.current) setBusy(false); }
  };
  const submitNote = async event => {
    event.preventDefault(); if (busy) return;
    const formElement = event.currentTarget;
    if (!note.trim()) { setNoteError('Write a note before posting.'); focusFirstInvalid(formElement); return; }
    const result = await save(`/consoles/${recordId}/notes`, { body: note.trim() }, 'Note added.', 'POST');
    if (result.ok) { setNote(''); setNoteError(''); } else { setNoteError(result.fields.body || result.message); focusFirstInvalid(formElement); }
  };
  const toggleArchive = async () => {
    const archived = !data.console.archivedAt;
    const result = await save(`/consoles/${encodeURIComponent(recordId)}/archive`, { archived, updatedAt: data.console.updatedAt }, archived ? 'Console archived.' : 'Console restored.', 'POST');
    if (!result.ok) setError(result.message);
  };
  const submissionSaved = result => {
    if (result.console) setData(current => current ? { ...current, console: result.console } : current);
    onSaved?.(result);
    refresh();
  };
  const selectTab = next => {
    setVisitedTabs(current => new Set([...current, next])); setTab(next);
    updateConsoleTabInAddress(recordId, next);
  };
  const finishAddingApp = () => { setAddingApp(false); requestAnimationFrame(() => focusVisible(addAppButton.current)); };
  const handleTabKeys = event => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = tabs.findIndex(([name]) => name === tab);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    const next = tabs[index][0]; selectTab(next);
    event.currentTarget.parentElement.querySelector(`[data-detail-tab="${next}"]`)?.focus();
  };
  const record = data?.console;
  const archived = Boolean(record?.archivedAt);
  const canEditSubmission = record && !archived && (isTeam || (['account_review', 'account_rejected'].includes(record.status) && !data.applications.length && !data.payments.length));
  return <>
    <ModalFrame title={record?.name || t('Console details')} drawer onClose={onClose} busy={busy} dirty={draftCount > 0 || addingApp || Boolean(note.trim())}>
      {loading ? <div className="empty-state" role="status"><Icon name="clock" /><p>{t('Loading console…')}</p></div> : null}
      {error ? <div className="form-error" role="alert"><p>{t(error)}</p><button type="button" className="btn btn-secondary" onClick={refresh} disabled={!canRefresh || refreshing}>{t('Try again')}</button></div> : null}
      {record ? <>
        <div className="detail-record-summary"><Badge status={record.status} /><span>{record.googlePlayId || record.accountEmail}</span>{archived ? <span className="detail-archived-badge">{t('Archived')}</span> : null}</div>
        <div className="detail-workflow-toolbar">
          <div className="detail-actions">{canEditSubmission ? <button type="button" className="btn btn-secondary" disabled={!canRefresh} onClick={() => setEditingSubmission(record)}><Icon name="file" />{t(user.role === 'client' && record.status === 'account_rejected' ? 'Edit & resubmit' : 'Edit submission')}</button> : null}{isTeam ? <button type="button" className="btn btn-secondary" disabled={!canRefresh} onClick={toggleArchive}><Icon name={archived ? 'refresh' : 'layers'} />{t(archived ? 'Restore console' : 'Archive console')}</button> : null}</div>
          <button className="detail-refresh" type="button" onClick={refresh} disabled={!canRefresh || refreshing} aria-label={t('Refresh console details')} title={t(canRefresh ? 'Refresh console details' : 'Save or discard changes before refreshing.')}><Icon name="refresh" size={15} />{t(refreshing ? 'Refreshing…' : canRefresh ? 'Auto-refresh · 30 sec' : 'Auto-refresh paused while editing')}</button>
        </div>
        {syncError ? <p className="detail-sync-error" role="status">{t('Could not refresh this console. Your open changes are safe.')}</p> : null}
        {archived ? <p className="detail-archive-notice"><Icon name="layers" />{t('This console is archived. Existing records and files remain available. Existing payment records can still be updated.')}</p> : null}
        <div className="tab-list" ref={tabStrip} role="tablist" aria-label={t('Console detail sections')}>{tabs.map(([name, label]) => <button type="button" className={`tab${tab === name ? ' active' : ''}`} key={name} id={`${tabId}-${name}`} role="tab" aria-selected={tab === name} aria-controls={`${tabId}-${name}-panel`} tabIndex={tab === name ? 0 : -1} data-detail-tab={name} disabled={busy} onClick={() => selectTab(name)} onKeyDown={handleTabKeys}>{t(label)}{name === 'applications' ? ` (${data.applications.length})` : name === 'payments' ? ` (${data.payments.length})` : name === 'attachments' ? ` (${data.attachments.length})` : ''}</button>)}</div>
        {tabs.filter(([name]) => visitedTabs.has(name)).map(([panel]) => <div key={panel} id={`${tabId}-${panel}-panel`} role="tabpanel" aria-labelledby={`${tabId}-${panel}`} tabIndex={0} hidden={tab !== panel} inert={tab !== panel || undefined}>
          {panel === 'overview' ? <>
            <section className="detail-section"><h3>{t('Account information')}</h3><dl className="detail-grid"><Datum label={t('Client')}>{data.client?.name}</Datum>{record.contactValue ? <Datum label={t('Cooperation contact')}>{cooperationContactUrl(record) ? <a className="text-link break-word" href={cooperationContactUrl(record)} target={record.contactMethod === 'email' ? undefined : '_blank'} rel="noopener noreferrer">{record.contactValue}<Icon name="arrow-up-right" size={14} /></a> : record.contactValue}</Datum> : null}{record.accountEmail ? <Datum label={t('Account email')}>{record.accountEmail}</Datum> : null}{record.googlePlayId ? <Datum label={t('Google Play developer ID')}>{record.googlePlayId}</Datum> : null}{record.country ? <Datum label={t('Country')}>{record.country}</Datum> : null}{['organization', 'personal'].includes(record.accountType) ? <Datum label={t('Account type')}>{t(record.accountType === 'organization' ? 'Organization' : 'Personal')}</Datum> : null}<Datum label={t('Creation date')}>{formatDate(record.createdDate)}</Datum><Datum label={t('Cooperation model')}>{t(record.dealType === 'purchase' ? 'Purchase' : 'Rental')}</Datum><Datum label={t('Submitted')}>{formatDate(record.submittedAt)}</Datum><Datum label={t('Reviewed')}>{formatDate(record.reviewedAt)}</Datum></dl>{safeUrl(record.consoleUrl) ? <a className="btn btn-secondary" href={safeUrl(record.consoleUrl)} target="_blank" rel="noopener noreferrer">{t('Open Google Play link')}<Icon name="arrow-right" /></a> : null}{data.attachments.length ? <div className="detail-actions"><button type="button" className="btn btn-secondary" onClick={() => selectTab('attachments')}><Icon name="file" />{t('View screenshots & files')} ({data.attachments.length})</button></div> : null}</section>
            {isTeam && !archived ? <ReviewForm key={record.id} record={record} busy={busy} save={save} onDraftChange={onDraftChange} /> : <section className="detail-section"><h3>{t('Review & commercial terms')}</h3><dl className="detail-grid"><Datum label={t('Agreed price (USD)')}>{record.price == null ? t('Not agreed yet') : money(record.price)}</Datum><Datum label={t('Price period')}>{t(record.pricePeriod === 'weekly' ? 'Weekly' : record.pricePeriod === 'monthly' ? 'Monthly' : 'One-time')}</Datum></dl>{record.reviewNote ? <p className="detail-note">{record.reviewNote}</p> : <p className="muted">{t('Our team will add review notes here.')}</p>}</section>}
          </> : null}
          {panel === 'applications' ? <>
            <section className="detail-section"><div className="detail-section-heading"><h3>{t('Applications')}</h3>{isTeam && !archived && record.status === 'account_approved' && !addingApp ? <button ref={addAppButton} type="button" className="btn btn-primary" onClick={() => setAddingApp(true)} disabled={busy}><Icon name="plus" />{t('Add application')}</button> : null}</div>{isTeam && !archived && record.status !== 'account_approved' ? <p className="muted">{t('Approve this console before adding applications.')}</p> : null}</section>
            {addingApp ? <ApplicationForm consoleId={record.id} busy={busy} save={save} onDone={finishAddingApp} /> : null}
            {data.applications.length ? data.applications.map(application => <ApplicationCard key={application.id} application={application} consoleId={record.id} isTeam={isTeam && !archived} busy={busy} save={save} onDraftChange={onDraftChange} />) : !addingApp ? <div className="empty-state"><p>{t('No applications yet.')}</p><span>{t('Application preparation, review and publication will appear here.')}</span></div> : null}
          </> : null}
          {panel === 'payments' ? <>
            <section className="detail-section"><div className="detail-section-heading"><h3>{t('Payments')}</h3>{isTeam && !archived && onAddPayment ? <button type="button" className="btn btn-primary" disabled={!canRefresh} onClick={() => onAddPayment(record)}><Icon name="plus" />{t('Add payment')}</button> : null}</div><p className="muted">{t('Payment records track your agreements. Transfers are completed separately.')}</p></section>
            {data.payments.length ? data.payments.map(payment => <PaymentCard key={payment.id} payment={payment} isTeam={isTeam} busy={busy} save={save} onDraftChange={onDraftChange} />) : <div className="empty-state"><Icon name="wallet" /><p>{t('No payment records yet.')}</p><span>{t('Agreed and completed payments will appear here.')}</span></div>}
          </> : null}
          {panel === 'attachments' ? <Attachments files={data.attachments} recordId={record.id} user={user} archived={archived} busy={busy} save={save} onDraftChange={onDraftChange} /> : null}
          {panel === 'history' ? <>
            <section className="detail-section"><h3>{t('Shared notes')}</h3><p className="muted">{t('Notes are visible to the client and the Aureon team.')}</p>{data.notes.length ? <ol className="timeline">{data.notes.map(item => <li className="timeline-item" key={item.id}><div className="timeline-meta"><strong>{item.authorName}</strong><time dateTime={item.createdAt}>{formatDate(item.createdAt, true)}</time></div><p>{item.body}</p></li>)}</ol> : <p className="muted">{t('No notes yet. Start the conversation below.')}</p>}
              {!archived ? <form onSubmit={submitNote} noValidate><Field label={t('Add a note')} error={noteError} wide><textarea className="textarea" rows={3} value={note} onChange={event => { setNote(event.target.value); setNoteError(''); }} maxLength={4000} disabled={busy} placeholder={t('Share an update or ask a question…')} required /></Field><div className="detail-actions"><button type="submit" className="btn btn-primary" disabled={busy}><Icon name={busy ? 'clock' : 'plus'} />{t(busy ? 'Posting…' : 'Post note')}</button>{note ? <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => { setNote(''); setNoteError(''); }}>{t('Clear draft')}</button> : null}</div></form> : null}
            </section>
            <section className="detail-section"><h3>{t('Activity history')}</h3>{data.activity.length ? <ol className="timeline">{data.activity.map(item => <li className="timeline-item" key={item.id}><p>{t(activityLabel(item))}</p><div className="timeline-meta"><span>{item.actorName}</span><time dateTime={item.createdAt}>{formatDate(item.createdAt, true)}</time></div></li>)}</ol> : <p className="muted">{t('No activity recorded yet.')}</p>}</section>
          </> : null}
        </div>)}
      </> : null}
    </ModalFrame>
    {editingSubmission ? <EditSubmissionForm record={editingSubmission} existingAttachments={data?.attachments || []} clientEmail={data?.client?.email || ''} user={user} onClose={() => setEditingSubmission(null)} onSaved={submissionSaved} notify={notify} /> : null}
  </>;
}
