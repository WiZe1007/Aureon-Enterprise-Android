import React, {useEffect, useRef, useState} from 'react';
import {api} from './api.js';
import {Field} from './RecordForms.jsx';
import {LanguageSelect, useI18n} from './i18n.jsx';
import {Icon} from './icons.jsx';
import {formatDate, initials} from './utils.js';
import './settings.css';

export default function WorkspaceSettings({user, onEditProfile, notify}) {
  const {t} = useI18n();
  const [sessions, setSessions] = useState([]);
  const [sessionError, setSessionError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const alive = useRef(true);
  const passwordButton = useRef(null);
  const closePassword = () => { setPasswordOpen(false); requestAnimationFrame(() => passwordButton.current?.focus()); };

  const loadSessions = async signal => {
    setLoading(true);
    try {
      const result = await api('/auth/sessions', {signal});
      if (alive.current && !signal?.aborted) { setSessions(result.sessions); setSessionError(''); }
    } catch (error) {
      if (alive.current && !signal?.aborted) setSessionError(error.message);
    } finally { if (alive.current && !signal?.aborted) setLoading(false); }
  };
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    loadSessions(controller.signal);
    return () => { alive.current = false; controller.abort(); };
  }, []);

  async function revoke(id) {
    if (revoking) return;
    setRevoking(true); setSessionError('');
    try {
      await api(id ? `/auth/sessions/${encodeURIComponent(id)}` : '/auth/sessions/revoke-others', {method: id ? 'DELETE' : 'POST', body: id ? undefined : {}});
      await loadSessions();
      notify(t('Other sessions have been signed out.'));
    } catch (error) { if (alive.current) setSessionError(error.message); }
    finally { if (alive.current) setRevoking(false); }
  }

  const recipient = user.paymentMethod === 'paypal' ? user.paypalEmail : user.paymentMethod === 'usdt_trc20' ? user.usdtAddress : '';
  return <div className="settings-layout">
    <section className="panel settings-panel">
      <div className="settings-profile"><span className="avatar large">{initials(user.name)}</span><div><h2>{user.name}</h2><p>{user.email}</p><span className="subtle-label">{t(user.role === 'team' ? 'Aureon team' : 'Partner account')}</span></div></div>
      <dl className="settings-details"><div><dt>{t('Payment method')}</dt><dd>{user.paymentMethod === 'paypal' ? 'PayPal' : user.paymentMethod === 'usdt_trc20' ? 'USDT TRC20' : t('Not set')}</dd></div><div><dt>{t('Payment details')}</dt><dd className="break-word">{recipient || t('Add your payment details to receive payouts.')}</dd></div><div><dt>{t('Language')}</dt><dd><LanguageSelect/></dd></div></dl>
      <button className="btn btn-primary" onClick={onEditProfile}>{t('Edit profile')}<Icon name="arrow-right" size={16}/></button>
    </section>
    <section className="panel security-panel">
      <div className="section-toolbar"><h2>{t('Security')}</h2><Icon name="shield" size={21}/></div>
      <div className="security-content"><h3>{t('Password')}</h3><p>{t('Use a unique password to keep your workspace private.')}</p>
        {user.isDemo ? <p className="settings-callout">{t('Demo account passwords cannot be changed.')}</p> : passwordOpen ? <ChangePassword onCancel={closePassword} onSaved={() => { closePassword(); loadSessions(); notify(t('Password updated. Other sessions were signed out.')); }}/> : <button ref={passwordButton} className="btn btn-secondary" onClick={() => setPasswordOpen(true)}>{t('Change password')}</button>}
      </div>
    </section>
    <section className="panel sessions-panel">
      <div className="section-toolbar"><h2>{t('Active sessions')}</h2><span className="count-label">{sessions.length}</span></div>
      <div className="security-content"><p>{t('Review where you are signed in. Your current session stays active when you sign out other sessions.')}</p>
        {sessionError && <div className="form-error" role="alert">{t(sessionError)} <button className="text-link" onClick={() => loadSessions()}>{t('Try again')}</button></div>}
        {loading && !sessions.length ? <p role="status">{t('Loading sessions…')}</p> : <ul className="session-list">{sessions.map(session => <li key={session.id}><span className="session-symbol"><Icon name="shield" size={19}/></span><div><strong>{t(session.current ? 'This session' : 'Signed-in session')}</strong><span>{t('Started')} {formatDate(new Date(session.createdAt).toISOString(), true)}</span><small>{t('Expires')} {formatDate(new Date(session.expiresAt).toISOString(), true)}</small></div>{session.current ? <span className="session-current">{t('Current')}</span> : <button className="btn btn-secondary small-btn" disabled={revoking} onClick={() => revoke(session.id)}>{t('Sign out')}</button>}</li>)}</ul>}
        <button className="btn btn-secondary" disabled={revoking || !sessions.some(session => !session.current)} onClick={() => revoke()}>{t(revoking ? 'Saving…' : 'Sign out other sessions')}</button>
      </div>
    </section>
    {user.role === 'team' && !user.isDemo && <TelegramConnection/>}
  </div>;
}

function TelegramConnection() {
  const {t} = useI18n();
  const [connection, setConnection] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const controller = useRef(null);
  useEffect(() => {
    const request = new AbortController();
    api('/admin/telegram/status', {signal: request.signal})
      .then(data => { if (!request.signal.aborted) setConnection(data); })
      .catch(() => {}); // This section is available only to configured administrators.
    return () => { request.abort(); controller.current?.abort(); };
  }, []);
  async function sendTest() {
    if (busy || !connection?.enabled) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true); setResult(null);
    try {
      const data = await api('/admin/telegram/test', {method: 'POST', body: {}, signal: request.signal});
      if (!request.signal.aborted) {
        const sent = data.status === 'sent';
        const failures = {
          telegram_chat_not_found: 'Telegram could not find the channel. Check its configuration.',
          telegram_unauthorized: 'Telegram rejected the bot token. Update the bot configuration.',
          telegram_bot_not_member: 'Add the bot to your Telegram channel as an administrator.',
          telegram_send_forbidden: 'Allow the bot to post messages in your Telegram channel.',
          telegram_forbidden: 'Allow the bot to post messages in your Telegram channel.',
          telegram_rate_limited: 'Telegram is limiting messages. Try again in a few minutes.',
          telegram_network_failure: 'Telegram could not be reached. Try again shortly.',
          telegram_timeout: 'Telegram could not be reached. Try again shortly.',
          telegram_unavailable: 'Telegram could not be reached. Try again shortly.'
        };
        setResult({sent, message: sent ? 'Test notification sent. Check your Telegram channel.' : failures[data.errorCode] || 'The test could not be delivered. Check the bot and channel configuration.'});
      }
    } catch (error) {
      if (!request.signal.aborted) setResult({sent: false, message: error.message});
    } finally { if (!request.signal.aborted) setBusy(false); }
  }
  if (!connection) return null;
  return <section className="panel telegram-panel">
    <div className="section-toolbar"><h2>{t('Telegram notifications')}</h2><Icon name="bell" size={21}/></div>
    <div className="security-content">
      <p>{t('New and resubmitted consoles are sent to your private team channel.')}</p>
      {!connection.enabled && <p className="form-error" role="status">{t('Telegram notifications are not configured.')}</p>}
      <button className="btn btn-secondary" disabled={busy || !connection.enabled} onClick={sendTest} aria-busy={busy}>{t(busy ? 'Sending…' : 'Send test notification')}</button>
      {result && <p className={result.sent ? 'telegram-test-success' : 'form-error'} role={result.sent ? 'status' : 'alert'}>{t(result.message)}</p>}
    </div>
  </section>;
}

function ChangePassword({onCancel, onSaved}) {
  const {t} = useI18n();
  const [values, setValues] = useState({currentPassword: '', newPassword: '', confirmation: ''});
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef(null);
  useEffect(() => {
    const focus = requestAnimationFrame(() => form.current?.querySelector('input:not([disabled])')?.focus());
    return () => cancelAnimationFrame(focus);
  }, []);
  const change = (key, value) => { setValues(previous => ({...previous, [key]: value})); setErrors(previous => ({...previous, [key]: ''})); setError(''); };
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const invalid = {};
    if (!values.currentPassword) invalid.currentPassword = 'Enter your current password.';
    if (values.newPassword.length < 10 || values.newPassword.length > 128) invalid.newPassword = 'Use a password between 10 and 128 characters.';
    if (values.newPassword !== values.confirmation) invalid.confirmation = 'The passwords do not match.';
    if (values.newPassword && values.newPassword === values.currentPassword) invalid.newPassword = 'Choose a different new password.';
    setErrors(invalid); setError('');
    if (Object.keys(invalid).length) { requestAnimationFrame(() => form.current?.querySelector('[aria-invalid="true"]')?.focus()); return; }
    setBusy(true);
    try { await api('/auth/password', {method: 'POST', body: {currentPassword: values.currentPassword, newPassword: values.newPassword}}); onSaved(); }
    catch (failure) { setErrors(failure.fields || {}); setError(failure.message); requestAnimationFrame(() => form.current?.querySelector('[aria-invalid="true"]')?.focus()); }
    finally { setBusy(false); }
  }
  return <form className="password-change-form" ref={form} onSubmit={submit} noValidate>
    <Field label={t('Current password')} error={errors.currentPassword}><input className="input" type="password" autoComplete="current-password" maxLength={128} required disabled={busy} value={values.currentPassword} onChange={event => change('currentPassword', event.target.value)}/></Field>
    <Field label={t('New password')} error={errors.newPassword} hint={t('At least 10 characters.')}><input className="input" type="password" autoComplete="new-password" minLength={10} maxLength={128} required disabled={busy} value={values.newPassword} onChange={event => change('newPassword', event.target.value)}/></Field>
    <Field label={t('Confirm new password')} error={errors.confirmation}><input className="input" type="password" autoComplete="new-password" maxLength={128} required disabled={busy} value={values.confirmation} onChange={event => change('confirmation', event.target.value)}/></Field>
    {error && <p className="form-error" role="alert">{t(error)}</p>}
    <p className="field-hint">{t('Changing your password signs out all other sessions.')}</p>
    <div className="detail-actions"><button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>{t('Cancel')}</button><button className="btn btn-primary" disabled={busy}>{t(busy ? 'Saving…' : 'Update password')}</button></div>
  </form>;
}
