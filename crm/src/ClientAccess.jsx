import { useEffect, useId, useRef, useState } from 'react';
import { api } from './api.js';
import { Field } from './RecordForms.jsx';
import { Icon } from './icons.jsx';
import { useI18n } from './i18n.jsx';
import './client-access.css';

const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const emptyPasswords = { newPassword: '', confirmation: '', currentPassword: '' };

function PasswordControl({ value, onChange, disabled, ...inputProps }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return <span className="password-input client-access-password">
    <input {...inputProps} className="input" type={visible ? 'text' : 'password'} value={value} onChange={onChange} disabled={disabled} />
    <button type="button" className="icon-button" disabled={disabled} onClick={() => setVisible(current => !current)} aria-label={t(visible ? 'Hide password' : 'Show password')} aria-describedby={inputProps['aria-labelledby']} aria-controls={inputProps.id} aria-pressed={visible}><Icon name="eye" size={17} /></button>
  </span>;
}

function AccessForm({ client, onSaved, notify, onDone, onBusyChange, onDirtyChange, descriptionId, formId }) {
  const { t } = useI18n();
  const [values, setValues] = useState(() => ({ email: client.email, ...emptyPasswords }));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef(null);
  const alive = useRef(true);
  const request = useRef(null);
  const originalEmail = useRef(client.email.toLowerCase());
  const dirtyListener = useRef(onDirtyChange);
  dirtyListener.current = onDirtyChange;
  const dirty = values.email.trim().toLowerCase() !== originalEmail.current || Boolean(values.newPassword || values.confirmation || values.currentPassword);
  useEffect(() => { dirtyListener.current?.(dirty); }, [dirty]);
  useEffect(() => () => dirtyListener.current?.(false), []);

  useEffect(() => {
    alive.current = true;
    const focus = requestAnimationFrame(() => form.current?.querySelector('input')?.focus());
    return () => { alive.current = false; cancelAnimationFrame(focus); request.current?.abort(); };
  }, []);

  function change(name, value) {
    setValues(current => ({ ...current, [name]: value, ...(name === 'newPassword' && !value ? { confirmation: '' } : {}) }));
    setErrors(current => {
      const next = { ...current }; delete next[name];
      if (name === 'newPassword') delete next.confirmation;
      return next;
    });
    setError('');
  }

  function focusInvalid() {
    requestAnimationFrame(() => { if (alive.current) (form.current?.querySelector('[aria-invalid="true"]') || form.current?.querySelector('[role="alert"]'))?.focus(); });
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || request.current) return;
    const email = values.email.trim().toLowerCase();
    const emailChanged = email !== originalEmail.current;
    const nextErrors = {};
    if (!email || email.length > 254 || !validEmail(email)) nextErrors.email = 'Enter a valid email address.';
    if (values.newPassword && (values.newPassword.length < 10 || values.newPassword.length > 128)) nextErrors.newPassword = 'Use a password between 10 and 128 characters.';
    if (values.newPassword && values.confirmation !== values.newPassword) nextErrors.confirmation = 'The passwords do not match.';
    if (!emailChanged && !values.newPassword) nextErrors.email = 'Change the email or enter a new password.';
    if (!values.currentPassword) nextErrors.currentPassword = 'Enter your administrator password.';
    else if (values.currentPassword.length > 128) nextErrors.currentPassword = 'Use a password between 10 and 128 characters.';
    setErrors(nextErrors); setError('');
    if (Object.keys(nextErrors).length) { focusInvalid(); return; }
    const body = { currentPassword: values.currentPassword, ...(emailChanged ? { email } : {}), ...(values.newPassword ? { newPassword: values.newPassword } : {}) };
    const controller = new AbortController(); request.current = controller;
    setBusy(true); onBusyChange?.(true);
    try {
      const result = await api(`/clients/${encodeURIComponent(client.id)}/access`, { method: 'PATCH', body, signal: controller.signal });
      if (!alive.current) return;
      // Clear credentials as soon as the server confirms the change, before a
      // dashboard refresh. Closing the form then removes its state entirely.
      originalEmail.current = result.client.email.toLowerCase();
      setValues({ email: result.client.email, ...emptyPasswords });
      dirtyListener.current?.(false);
      await onSaved?.(result);
      if (!alive.current) return;
      notify?.(t('Client access updated. All client sessions were signed out.'));
      onDone();
    } catch (failure) {
      if (!alive.current || controller.signal.aborted) return;
      setErrors(failure.fields || {});
      setError(failure.message || 'Could not update account access. Please try again.');
      // Reauthentication secrets should be entered again after a failed save.
      setValues(current => ({ ...current, currentPassword: '' }));
      if (failure.fields?.currentPassword) setErrors(current => ({ ...current, currentPassword: failure.fields.currentPassword }));
      focusInvalid();
    } finally {
      if (alive.current) { setBusy(false); onBusyChange?.(false); }
      request.current = null;
    }
  }

  return <form id={formId} ref={form} className="client-access-form" onSubmit={submit} aria-describedby={descriptionId} aria-busy={busy || undefined} noValidate>
    {error ? <div className="form-error" role="alert" tabIndex={-1}>{t(error)}</div> : null}
    <Field label={t('Sign-in email')} error={errors.email} hint={t('This email is used to sign in. Payment details stay unchanged.')}>
      <input className="input" type="email" name="clientEmail" value={values.email} onChange={event => change('email', event.target.value)} autoComplete="off" maxLength={254} required disabled={busy} />
    </Field>
    <div className="form-grid">
      <Field label={t('New client password (optional)')} error={errors.newPassword} hint={t('Leave blank to keep the existing password.')}>
        <PasswordControl name="newPassword" value={values.newPassword} onChange={event => change('newPassword', event.target.value)} autoComplete="new-password" maxLength={128} disabled={busy} />
      </Field>
      <Field label={t('Confirm new password')} error={errors.confirmation}>
        <PasswordControl name="confirmation" value={values.confirmation} onChange={event => change('confirmation', event.target.value)} autoComplete="new-password" maxLength={128} required={Boolean(values.newPassword)} disabled={busy || !values.newPassword} />
      </Field>
    </div>
    <div className="client-access-reauth">
      <Field label={t('Your administrator password')} error={errors.currentPassword} hint={t('Confirm this change with your own Aureon team password.')}>
        <PasswordControl name="currentPassword" value={values.currentPassword} onChange={event => change('currentPassword', event.target.value)} autoComplete="current-password" maxLength={128} required disabled={busy} />
      </Field>
    </div>
    <div className="client-access-actions"><button type="button" className="btn btn-secondary" disabled={busy} onClick={onDone}>{t('Cancel')}</button><button type="submit" className="btn btn-primary" disabled={busy}><Icon name={busy ? 'clock' : 'shield'} size={17} />{t(busy ? 'Saving…' : 'Save access changes')}</button></div>
  </form>;
}

export default function ClientAccess({ client, user, onSaved, notify, onBusyChange, onDirtyChange }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = useRef(null);
  const id = useId();
  if (user?.role !== 'team' || client.role !== 'client') return null;
  const demo = Boolean(user.isDemo || client.isDemo);
  function changeBusy(value) { setBusy(value); onBusyChange?.(value); }
  function close() {
    setOpen(false); changeBusy(false);
    requestAnimationFrame(() => button.current?.focus());
  }
  return <section className="detail-section client-access">
    <div className="detail-section-heading"><h3>{t('Account access')}</h3><button ref={button} type="button" className="btn btn-secondary" disabled={busy || demo} aria-expanded={open} aria-controls={open ? `${id}-form` : undefined} onClick={() => open ? close() : setOpen(true)}><Icon name="shield" size={17} />{t('Manage access')}</button></div>
    <p id={`${id}-description`} className="client-access-description">{t('Update the client’s sign-in email or set a new password. Saving signs the client out of all sessions.')}</p>
    {demo ? <p className="client-access-demo">{t('Access changes are unavailable for demo accounts.')}</p> : null}
    {open && !demo ? <AccessForm key={client.id} client={client} onSaved={onSaved} notify={notify} onDone={close} onBusyChange={changeBusy} onDirtyChange={onDirtyChange} formId={`${id}-form`} descriptionId={`${id}-description`} /> : null}
  </section>;
}
