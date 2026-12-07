import { cloneElement, createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';
import { dateToday, statusLabel } from './utils.js';
import { useI18n } from './i18n.jsx';
import { Select } from './Select.jsx';
import DatePicker from './DatePicker.jsx';

let openFrames = 0;
let originalOverflow = '';
const ModalDismissContext = createContext(null);
const isVisibleControl = node => !node.closest('[hidden], [inert]') && node.getClientRects().length > 0;
const focusableControls = root => Array.from(root?.querySelectorAll('a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || []).filter(node => node.tabIndex >= 0 && isVisibleControl(node));
const localToday = dateToday;
const focusFirstInvalid = element => requestAnimationFrame(() => { if (element?.isConnected) element.querySelector('[aria-invalid="true"]')?.focus(); });
const emailValid = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
const urlValid = value => {
  if (!value.trim()) return true;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
};

export function ModalDismissButton({ onClick, ...props }) {
  const dismiss = useContext(ModalDismissContext);
  return <button {...props} onClick={event => { onClick?.(event); if (!event.defaultPrevented) dismiss?.(); }} />;
}

export function ModalFrame({ title, onClose, children, footer, wide = false, drawer = false, busy = false, dirty = false }) {
  const { t } = useI18n();
  const headingId = useId();
  const frame = useRef(null);
  const prompt = useRef(null);
  const dismissOrigin = useRef(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  const dirtyRef = useRef(dirty);
  const dismissRef = useRef(null);
  const keepEditingRef = useRef(null);
  closeRef.current = onClose;
  busyRef.current = busy;
  dirtyRef.current = dirty;
  const requestClose = () => {
    if (busyRef.current) return;
    if (!dirtyRef.current) { closeRef.current?.(); return; }
    dismissOrigin.current = document.activeElement;
    setConfirmDiscard(true);
  };
  const keepEditing = () => {
    setConfirmDiscard(false);
    requestAnimationFrame(() => {
      const target = dismissOrigin.current;
      if (target?.isConnected && isVisibleControl(target)) target.focus();
      else (focusableControls(frame.current)[0] || frame.current)?.focus();
    });
  };
  dismissRef.current = requestClose;
  keepEditingRef.current = keepEditing;
  useEffect(() => {
    if (!confirmDiscard) return;
    const focus = requestAnimationFrame(() => (focusableControls(prompt.current)[0] || prompt.current)?.focus());
    return () => cancelAnimationFrame(focus);
  }, [confirmDiscard]);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    const previousFocus = document.activeElement;
    if (openFrames++ === 0) { originalOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    const initialFocus = requestAnimationFrame(() => {
      const target = Array.from(frame.current?.querySelectorAll('[data-autofocus], input:not([type="hidden"]):not([disabled]):not([readOnly]), select:not([disabled]), [role="combobox"]:not([disabled]), textarea:not([disabled])') || []).find(isVisibleControl);
      (target || frame.current)?.focus();
    });
    const handleKey = event => {
      const frames = document.querySelectorAll('[data-modal-frame]');
      if (frames[frames.length - 1] !== frame.current) return;
      if (event.key === 'Escape' && !busyRef.current) {
        event.preventDefault(); event.stopPropagation();
        if (prompt.current) keepEditingRef.current?.(); else dismissRef.current?.();
      }
      if (event.key !== 'Tab') return;
      const activeFrame = prompt.current || frame.current;
      const controls = focusableControls(activeFrame);
      if (!controls.length) { event.preventDefault(); activeFrame.focus(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === activeFrame || !activeFrame.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !activeFrame.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      cancelAnimationFrame(initialFocus);
      document.removeEventListener('keydown', handleKey);
      if (--openFrames === 0) document.body.style.overflow = originalOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);
  return <ModalDismissContext.Provider value={requestClose}><div className={drawer ? 'drawer-backdrop' : 'modal-backdrop'} onMouseDown={event => { if (event.target === event.currentTarget && !confirmDiscard) requestClose(); }}>
    <section className={drawer ? 'detail-drawer' : `modal${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={headingId} aria-busy={busy || undefined} tabIndex={-1} ref={frame} data-modal-frame>
      <header className={drawer ? 'drawer-header' : 'modal-header'} inert={confirmDiscard || undefined}>
        <h2 id={headingId}>{title}</h2>
        <button type="button" className="btn btn-secondary icon-btn" onClick={requestClose} disabled={busy} aria-label={t('Close dialog')}><Icon name="close" /></button>
      </header>
      <div className={drawer ? 'drawer-body' : 'modal-body'} inert={confirmDiscard || undefined}>{children}</div>
      {footer ? <footer className="modal-footer" inert={confirmDiscard || undefined}>{footer}</footer> : null}
      {confirmDiscard ? <div className="modal-discard-backdrop"><section className="modal-discard-confirm" ref={prompt} role="alertdialog" aria-modal="true" aria-labelledby={`${headingId}-discard-title`} aria-describedby={`${headingId}-discard-description`} tabIndex={-1}>
        <h3 id={`${headingId}-discard-title`}>{t('Discard unsaved changes?')}</h3>
        <p id={`${headingId}-discard-description`}>{t('Your changes have not been saved. You can keep editing or discard them.')}</p>
        <div className="modal-discard-actions"><button type="button" className="btn btn-secondary" onClick={keepEditing}>{t('Keep editing')}</button><button type="button" className="btn btn-danger" onClick={() => closeRef.current?.()}>{t('Discard changes')}</button></div>
      </section></div> : null}
    </section>
  </div></ModalDismissContext.Provider>;
}

export function Field({ label, error, hint, children, wide = false }) {
  const { t } = useI18n();
  const generatedId = useId();
  const id = children.props.id || generatedId;
  const describedBy = [children.props['aria-describedby'], hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return <div className={`field${wide ? ' field-wide' : ''}`}>
    <label htmlFor={id} id={`${id}-label`}>{label}</label>
    {cloneElement(children, { id, 'aria-labelledby': children.props['aria-labelledby'] || (children.props['aria-label'] ? undefined : `${id}-label`), 'aria-invalid': Boolean(error) || undefined, 'aria-describedby': describedBy || undefined })}
    {hint ? <small id={`${id}-hint`} className="field-hint">{hint}</small> : null}
    {error ? <small id={`${id}-error`} className="field-error">{t(error)}</small> : null}
  </div>;
}

function useDraft(initial) {
  const ref = useRef(null);
  const [values, setValues] = useState(initial);
  const baseline = useRef(null);
  if (baseline.current === null) baseline.current = JSON.stringify(values);
  const dirty = JSON.stringify(values) !== baseline.current;
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (name, value) => {
    setValues(current => ({ ...current, [name]: value }));
    setErrors(current => { const next = { ...current }; delete next[name]; return next; });
    setError('');
  };
  const fail = failure => { setError(failure.message || 'Could not save. Please try again.'); setErrors(failure.fields || {}); focusFirstInvalid(ref.current); };
  return { ref, values, setValues, dirty, errors, setErrors, error, setError, busy, setBusy, change, fail };
}

function FormFeedback({ error }) {
  const { t } = useI18n();
  return error ? <p className="form-error" role="alert">{t(error)}</p> : null;
}

export function SubmitConsoleForm({ user, clients = [], record = null, onClose, onSaved, notify }) {
  const { t } = useI18n();
  const editing = Boolean(record);
  const resubmitting = editing && user.role === 'client' && record.status === 'account_rejected';
  const form = useDraft(() => ({ name: record?.name || '', googlePlayId: record?.googlePlayId || '', consoleUrl: record?.consoleUrl || '', accountEmail: record?.accountEmail || user.email || '', country: record?.country || '', accountType: record?.accountType || 'personal', createdDate: record?.createdDate || '', dealType: record?.dealType || 'rent', clientId: record?.clientId || '' }));
  const v = form.values;
  const changeIdentifier = (name, value) => {
    form.change(name, value);
    if (value.trim()) form.setErrors(current => {
      const next = { ...current };
      const identifierErrors = ['Enter a Google Play developer ID or console URL.', 'Enter a Google Play developer ID or a console URL for a specific developer account.'];
      for (const key of ['googlePlayId', 'consoleUrl']) if (identifierErrors.includes(next[key])) delete next[key];
      return next;
    });
  };
  const submit = async event => {
    event.preventDefault();
    if (form.busy) return;
    const errors = {};
    if (v.name.trim().length < 2) errors.name = 'Enter a console name with at least 2 characters.';
    if (!emailValid(v.accountEmail)) errors.accountEmail = 'Enter a valid email address.';
    if (!v.country.trim()) errors.country = 'Enter the registration country.';
    if (!v.googlePlayId.trim() && !v.consoleUrl.trim()) {
      errors.googlePlayId = 'Enter a Google Play developer ID or console URL.';
      errors.consoleUrl = 'Enter a Google Play developer ID or console URL.';
    }
    if (!urlValid(v.consoleUrl)) errors.consoleUrl = 'Enter a valid http or https URL.';
    if (v.createdDate && v.createdDate > localToday()) errors.createdDate = 'The creation date cannot be in the future.';
    if (user.role === 'team' && !editing && !v.clientId) errors.clientId = 'Choose a client for this console.';
    form.setErrors(errors);
    if (Object.keys(errors).length) { form.setError('Please check the highlighted fields.'); focusFirstInvalid(event.currentTarget); return; }
    form.setBusy(true); form.setError('');
    try {
      const payload = { name: v.name.trim(), googlePlayId: v.googlePlayId.trim(), consoleUrl: v.consoleUrl.trim(), accountEmail: v.accountEmail.trim(), country: v.country.trim(), accountType: v.accountType, createdDate: v.createdDate || null, dealType: v.dealType };
      if (!editing && user.role === 'team') payload.clientId = v.clientId;
      if (editing) payload.updatedAt = record.updatedAt;
      const result = await api(editing ? `/consoles/${encodeURIComponent(record.id)}/submission` : '/consoles', { method: editing ? 'PATCH' : 'POST', body: payload });
      onSaved?.(result); onClose?.(); notify?.(t(editing ? resubmitting ? 'Console resubmitted for review.' : 'Submission updated.' : 'Console submitted for review.'));
    } catch (error) { form.fail(error); } finally { form.setBusy(false); }
  };
  return <ModalFrame title={t(editing ? resubmitting ? 'Edit & resubmit console' : 'Edit submission' : 'Submit a console')} onClose={onClose} busy={form.busy} dirty={form.dirty} wide>
    <p className="form-intro">{t(editing ? resubmitting ? 'Update the details and resubmit this console for review.' : 'Update the saved information for this console.' : 'Add your Google Play Console details. Our team will review your submission. Do not share your password or recovery codes.')}</p>
    <form ref={form.ref} onSubmit={submit} noValidate>
      <FormFeedback error={form.error} />
      <div className="form-grid">
        {user.role === 'team' && !editing ? <Field label={t('Client')} error={form.errors.clientId} wide><Select className="select" value={v.clientId} onChange={event => form.change('clientId', event.target.value)} disabled={form.busy}><option value="">{t('Choose a client')}</option>{clients.map(client => <option key={client.id} value={client.id}>{client.name} · {client.email}</option>)}</Select></Field> : null}
        <Field label={t('Console name')} error={form.errors.name} wide><input className="input" value={v.name} onChange={event => form.change('name', event.target.value)} disabled={form.busy} maxLength={120} autoComplete="off" placeholder={t('e.g. Studio Android Console')} required /></Field>
        <Field label={t('Account email')} error={form.errors.accountEmail}><input className="input" type="email" value={v.accountEmail} onChange={event => form.change('accountEmail', event.target.value)} disabled={form.busy} maxLength={254} autoComplete="email" required /></Field>
        <Field label={t('Registration country')} error={form.errors.country}><input className="input" value={v.country} onChange={event => form.change('country', event.target.value)} disabled={form.busy} maxLength={80} placeholder={t('e.g. Portugal')} required /></Field>
        <Field label={t('Google Play developer ID')} error={form.errors.googlePlayId}><input className="input" value={v.googlePlayId} onChange={event => changeIdentifier('googlePlayId', event.target.value)} disabled={form.busy} maxLength={100} autoComplete="off" /></Field>
        <Field label={t('Creation date')} error={form.errors.createdDate}><DatePicker className="input" value={v.createdDate} max={localToday()} onChange={event => form.change('createdDate', event.target.value)} disabled={form.busy} /></Field>
        <Field label={t('Console URL')} error={form.errors.consoleUrl} wide><input className="input" type="url" value={v.consoleUrl} onChange={event => changeIdentifier('consoleUrl', event.target.value)} disabled={form.busy} maxLength={500} placeholder="https://play.google.com/console/…" /></Field>
        <Field label={t('Account type')} error={form.errors.accountType}><Select className="select" value={v.accountType} onChange={event => form.change('accountType', event.target.value)} disabled={form.busy}><option value="personal">{t('Personal')}</option><option value="organization">{t('Organization')}</option></Select></Field>
        <Field label={t('Cooperation model')} error={form.errors.dealType}><Select className="select" value={v.dealType} onChange={event => form.change('dealType', event.target.value)} disabled={form.busy}><option value="rent">{t('Rental')}</option><option value="purchase">{t('Purchase')}</option></Select></Field>
      </div>
      <div className="modal-footer"><ModalDismissButton type="button" className="btn btn-secondary" disabled={form.busy}>{t('Cancel')}</ModalDismissButton><button className="btn btn-primary" type="submit" disabled={form.busy}><Icon name={form.busy ? 'clock' : 'arrow-right'} />{t(form.busy ? editing ? 'Saving…' : 'Submitting…' : editing ? resubmitting ? 'Save & resubmit' : 'Save changes' : 'Submit for review')}</button></div>
    </form>
  </ModalFrame>;
}

export function EditSubmissionForm(props) { return <SubmitConsoleForm {...props} />; }

export function PaymentForm({ consoles = [], clients = [], initialConsoleId = '', onClose, onSaved, notify }) {
  const { t } = useI18n();
  const availableConsoles = consoles.filter(record => !record.archivedAt);
  const clientFor = consoleId => clients.find(client => client.id === consoles.find(record => record.id === consoleId)?.clientId);
  const initialConsole = initialConsoleId ? availableConsoles.find(record => record.id === initialConsoleId) : availableConsoles[0];
  const initialClient = clientFor(initialConsole?.id);
  const initialMethod = initialClient?.paymentMethod || 'usdt_trc20';
  const form = useDraft(() => ({ consoleId: initialConsole?.id || '', amount: initialMethod === 'paypal' ? initialConsole?.price ?? '' : '', method: initialMethod, status: 'pending', dueDate: localToday(), paidDate: localToday(), reference: '', note: '' }));
  const v = form.values;
  const selectedClient = clientFor(v.consoleId);
  const recipient = (v.method === 'paypal' ? selectedClient?.paypalEmail : selectedClient?.usdtAddress) || '';
  useEffect(() => {
    if (recipient) form.setErrors(current => {
      if (current.recipient !== 'The client must first add payment details for this method.') return current;
      const next = { ...current }; delete next.recipient; return next;
    });
  }, [recipient]);
  const selectConsole = id => {
    const client = clientFor(id);
    const method = client?.paymentMethod || 'usdt_trc20';
    const record = consoles.find(item => item.id === id);
    form.setValues(current => ({ ...current, consoleId: id, method, amount: method === 'paypal' ? record?.price ?? '' : '' }));
    form.setErrors({}); form.setError('');
  };
  const selectMethod = method => {
    form.change('method', method);
    form.change('amount', method === 'paypal' ? consoles.find(record => record.id === v.consoleId)?.price ?? '' : '');
  };
  const submit = async event => {
    event.preventDefault(); if (form.busy) return;
    const errors = {};
    if (!availableConsoles.some(record => record.id === v.consoleId)) errors.consoleId = 'Choose an active console.';
    if (!Number.isFinite(Number(v.amount)) || Number(v.amount) <= 0) errors.amount = 'Enter an amount greater than zero.';
    if (!recipient.trim()) errors.recipient = 'The client must first add payment details for this method.';
    else if (v.method === 'paypal' && !emailValid(recipient)) errors.recipient = 'Enter a valid PayPal email address.';
    if (v.status === 'paid' && !v.paidDate) errors.paidDate = 'Enter the payment date.';
    if (v.status === 'paid' && !v.reference.trim()) errors.reference = 'Add the transaction hash or payment reference.';
    form.setErrors(errors);
    if (Object.keys(errors).length) { form.setError('Please check the highlighted fields.'); focusFirstInvalid(event.currentTarget); return; }
    form.setBusy(true); form.setError('');
    try {
      const result = await api('/payments', { method: 'POST', body: { consoleId: v.consoleId, amount: Number(v.amount), currency: v.method === 'usdt_trc20' ? 'USDT' : 'USD', method: v.method, recipient: recipient.trim(), status: v.status, dueDate: v.dueDate || null, paidDate: v.status === 'paid' ? v.paidDate : null, reference: v.reference.trim(), note: v.note.trim() } });
      onSaved?.(result); onClose?.(); notify?.(t('Payment record saved.'));
    } catch (error) { form.fail(error); } finally { form.setBusy(false); }
  };
  return <ModalFrame title={t('Record a payment')} onClose={onClose} busy={form.busy} dirty={form.dirty} wide>
    <p className="form-intro">{t('Keep agreed amounts, due dates and transaction references together. This form records a payment; it does not transfer funds.')}</p>
    {!availableConsoles.length ? <p className="form-intro">{t('Restore a console before adding a new payment record.')}</p> : null}
    <form ref={form.ref} onSubmit={submit} noValidate><FormFeedback error={form.error} /><div className="form-grid">
      <Field label={t('Console')} error={form.errors.consoleId} wide><Select className="select" value={v.consoleId} onChange={event => selectConsole(event.target.value)} disabled={form.busy}><option value="">{t('Choose a console')}</option>{availableConsoles.map(record => <option key={record.id} value={record.id}>{record.name} · {clientFor(record.id)?.name || record.accountEmail}</option>)}</Select></Field>
      <Field label={t('Amount')} error={form.errors.amount}><input className="input" type="number" min="0.000001" step={v.method === 'paypal' ? '.01' : '.000001'} value={v.amount} onChange={event => form.change('amount', event.target.value)} disabled={form.busy} required /></Field>
      <Field label={t('Payment method')} error={form.errors.method}><Select className="select" value={v.method} onChange={event => selectMethod(event.target.value)} disabled={form.busy}><option value="usdt_trc20">USDT · TRC20</option><option value="paypal">PayPal · USD</option></Select></Field>
      <Field label={t(v.method === 'paypal' ? 'PayPal email' : 'USDT TRC20 address')} error={form.errors.recipient} hint={t(recipient ? 'Recipient comes from the client’s saved payout preferences.' : 'Ask the client to add payout details in their profile before recording a payment.')} wide><input className="input" type={v.method === 'paypal' ? 'email' : 'text'} value={recipient} readOnly maxLength={254} autoComplete="off" /></Field>
      <Field label={t('Status')} error={form.errors.status}><Select className="select" value={v.status} onChange={event => form.change('status', event.target.value)} disabled={form.busy}>{['pending', 'paid', 'cancelled'].map(status => <option key={status} value={status}>{t(statusLabel(status))}</option>)}</Select></Field>
      <Field label={t('Due date')} error={form.errors.dueDate}><DatePicker className="input" value={v.dueDate} onChange={event => form.change('dueDate', event.target.value)} disabled={form.busy} /></Field>
      {v.status === 'paid' ? <Field label={t('Payment date')} error={form.errors.paidDate}><DatePicker className="input" value={v.paidDate} max={localToday()} onChange={event => form.change('paidDate', event.target.value)} disabled={form.busy} required /></Field> : null}
      <Field label={t('Transaction hash / reference')} error={form.errors.reference} wide><input className="input" value={v.reference} onChange={event => form.change('reference', event.target.value)} disabled={form.busy} maxLength={300} required={v.status === 'paid'} /></Field>
      <Field label={t('Note')} error={form.errors.note} wide><textarea className="textarea" rows={3} value={v.note} onChange={event => form.change('note', event.target.value)} disabled={form.busy} maxLength={2000} /></Field>
    </div><div className="modal-footer"><ModalDismissButton type="button" className="btn btn-secondary" disabled={form.busy}>{t('Cancel')}</ModalDismissButton><button className="btn btn-primary" type="submit" disabled={form.busy || !availableConsoles.length}><Icon name={form.busy ? 'clock' : 'wallet'} />{t(form.busy ? 'Saving…' : 'Save payment record')}</button></div></form>
  </ModalFrame>;
}

export function ProfileForm({ user, onClose, onSaved, notify }) {
  const { t } = useI18n();
  const form = useDraft(() => ({ name: user.name || '', paymentMethod: user.paymentMethod || '', usdtAddress: user.usdtAddress || '', paypalEmail: user.paypalEmail || '' }));
  const v = form.values;
  const submit = async event => {
    event.preventDefault(); if (form.busy) return;
    const errors = {};
    if (v.name.trim().length < 2) errors.name = 'Enter your name with at least 2 characters.';
    if (v.paymentMethod === 'usdt_trc20' && !v.usdtAddress.trim()) errors.usdtAddress = 'Enter your USDT TRC20 address.';
    if (v.paymentMethod === 'paypal' && !emailValid(v.paypalEmail)) errors.paypalEmail = 'Enter a valid PayPal email address.';
    form.setErrors(errors);
    if (Object.keys(errors).length) { form.setError('Please check the highlighted fields.'); focusFirstInvalid(event.currentTarget); return; }
    form.setBusy(true); form.setError('');
    try {
      const result = await api('/profile', { method: 'PATCH', body: { name: v.name.trim(), paymentMethod: v.paymentMethod || null, ...(v.paymentMethod === 'usdt_trc20' ? { usdtAddress: v.usdtAddress.trim() } : v.paymentMethod === 'paypal' ? { paypalEmail: v.paypalEmail.trim() } : {}) } });
      onSaved?.(result); onClose?.(); notify?.(t('Profile updated.'));
    } catch (error) { form.fail(error); } finally { form.setBusy(false); }
  };
  return <ModalFrame title={t('Profile & payout preferences')} onClose={onClose} busy={form.busy} dirty={form.dirty}>
    <form ref={form.ref} onSubmit={submit} noValidate><FormFeedback error={form.error} /><div className="form-grid">
      <Field label={t('Full name')} error={form.errors.name} wide><input className="input" value={v.name} onChange={event => form.change('name', event.target.value)} disabled={form.busy} maxLength={100} autoComplete="name" required /></Field>
      <Field label={t('Email')} hint={t('Your sign-in email.')} wide><input className="input" type="email" value={user.email} readOnly /></Field>
      <Field label={t('Preferred payout method')} error={form.errors.paymentMethod} wide><Select className="select" value={v.paymentMethod} onChange={event => form.change('paymentMethod', event.target.value)} disabled={form.busy}><option value="">{t('Choose later')}</option><option value="usdt_trc20">USDT · TRC20</option><option value="paypal">PayPal</option></Select></Field>
      {v.paymentMethod === 'usdt_trc20' ? <Field label={t('USDT TRC20 address')} error={form.errors.usdtAddress} hint={t('Use an address on the TRON (TRC20) network.')} wide><input className="input" value={v.usdtAddress} onChange={event => form.change('usdtAddress', event.target.value)} disabled={form.busy} autoComplete="off" maxLength={100} required /></Field> : null}
      {v.paymentMethod === 'paypal' ? <Field label={t('PayPal email')} error={form.errors.paypalEmail} wide><input className="input" type="email" value={v.paypalEmail} onChange={event => form.change('paypalEmail', event.target.value)} disabled={form.busy} autoComplete="email" maxLength={254} required /></Field> : null}
    </div><div className="modal-footer"><ModalDismissButton type="button" className="btn btn-secondary" disabled={form.busy}>{t('Cancel')}</ModalDismissButton><button className="btn btn-primary" type="submit" disabled={form.busy}><Icon name={form.busy ? 'clock' : 'check'} />{t(form.busy ? 'Saving…' : 'Save preferences')}</button></div></form>
  </ModalFrame>;
}
