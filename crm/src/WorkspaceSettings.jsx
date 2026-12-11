import React, {useEffect, useRef, useState} from 'react';
import {api} from './api.js';
import {Field} from './RecordForms.jsx';
import {LanguageSelect, useI18n} from './i18n.jsx';
import {Icon} from './icons.jsx';
import {formatDate} from './utils.js';
import ProfilePhoto from './ProfilePhoto.jsx';
import {useTheme} from './Theme.jsx';
import paypalMark from '../../paypal-mark.svg';
import tetherMark from '../../tether-mark.svg';
import './settings.css';

export default function WorkspaceSettings({user, onEditProfile, onSaved, notify}) {
  const {t} = useI18n();
  const {theme, setTheme} = useTheme();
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
    <section className="panel settings-profile-panel" aria-labelledby="settings-profile-heading">
      <div className="settings-card-heading"><div><h2 id="settings-profile-heading">{t('Your profile')}</h2><p>{t('Your identity in the workspace.')}</p></div><button type="button" className="text-link" onClick={onEditProfile}>{t('Edit profile')}<Icon name="arrow-up-right" size={15}/></button></div>
      <div className="settings-card-body"><ProfilePhoto user={user} onSaved={onSaved} notify={notify}/></div>
    </section>
    <section className="panel appearance-panel" aria-labelledby="settings-appearance-heading">
      <div className="settings-card-heading"><div><h2 id="settings-appearance-heading">{t('Appearance')}</h2><p>{t('Make the workspace feel right for you.')}</p></div><Icon name="sun" size={20}/></div>
      <div className="settings-card-body">
        <div className="settings-theme-options" role="group" aria-label={t('Theme')}>{['dark','light'].map(value => <button key={value} type="button" className={`settings-theme-option${theme === value ? ' selected' : ''}`} aria-pressed={theme === value} onClick={() => setTheme(value)}><span className={`settings-theme-preview ${value}`} aria-hidden="true"><i/><i/><i/></span><span><Icon name={value === 'dark' ? 'moon' : 'sun'} size={15}/>{t(value === 'dark' ? 'Dark' : 'Light')}{theme === value ? <Icon name="check" size={15}/> : null}</span></button>)}</div>
        <div className="settings-language-row"><div><h3>{t('Language')}</h3><p>{t('Choose your interface language.')}</p></div><LanguageSelect/></div>
      </div>
    </section>
    {user.role === 'client' ? <section className="panel settings-payout-panel" aria-labelledby="settings-payout-heading">
      <div className="settings-card-heading"><div><h2 id="settings-payout-heading">{t('Payout preferences')}</h2><p>{t('Where you would like to receive your payouts.')}</p></div><Icon name="wallet" size={20}/></div>
      <div className="settings-card-body"><div className="settings-payout-summary"><span className={`settings-payment-mark ${user.paymentMethod || ''}`}>{user.paymentMethod ? <img src={user.paymentMethod === 'paypal' ? paypalMark : tetherMark} alt=""/> : <Icon name="wallet" size={22}/>}</span><div><h3>{user.paymentMethod === 'paypal' ? 'PayPal' : user.paymentMethod === 'usdt_trc20' ? 'USDT · TRC20' : t('No payout method yet')}</h3><p className="break-word">{recipient || t('Add your payment details to receive payouts.')}</p></div></div><button type="button" className="btn btn-secondary" onClick={onEditProfile}>{t('Edit payout details')}<Icon name="arrow-right" size={15}/></button></div>
    </section> : null}
    <section className="panel security-panel" aria-labelledby="settings-security-heading">
      <div className="settings-card-heading"><div><h2 id="settings-security-heading">{t('Security')}</h2><p>{t('Keep access to your account secure.')}</p></div><Icon name="shield" size={20}/></div>
      <div className="settings-card-body security-content"><div><h3>{t('Password')}</h3><p>{t('Use a unique password to keep your workspace private.')}</p></div>
        {user.isDemo ? <p className="settings-callout">{t('Demo account passwords cannot be changed.')}</p> : passwordOpen ? <ChangePassword onCancel={closePassword} onSaved={() => { closePassword(); loadSessions(); notify(t('Password updated. Other sessions were signed out.')); }}/> : <button ref={passwordButton} type="button" className="btn btn-secondary" onClick={() => setPasswordOpen(true)}>{t('Change password')}<Icon name="arrow-right" size={15}/></button>}
      </div>
    </section>
    <section className="panel sessions-panel" aria-labelledby="settings-sessions-heading">
      <div className="settings-card-heading"><div><h2 id="settings-sessions-heading">{t('Active sessions')}</h2><p>{t('Manage your signed-in sessions.')}</p></div><span className="count-label">{sessions.length}</span></div>
      <div className="settings-card-body security-content">
        {sessionError && <div className="form-error" role="alert">{t(sessionError)} <button className="text-link" onClick={() => loadSessions()}>{t('Try again')}</button></div>}
        {loading && !sessions.length ? <p role="status">{t('Loading sessions…')}</p> : <ul className="session-list">{sessions.map(session => <li key={session.id}><span className="session-symbol"><Icon name="shield" size={17}/></span><div><strong>{t(session.current ? 'This session' : 'Signed-in session')}</strong><span>{t('Started')} {formatDate(new Date(session.createdAt).toISOString(), true)}</span><small>{t('Expires')} {formatDate(new Date(session.expiresAt).toISOString(), true)}</small></div>{session.current ? <span className="session-current">{t('Current')}</span> : <button type="button" className="btn btn-secondary small-btn" disabled={revoking} onClick={() => revoke(session.id)}>{t('Sign out')}</button>}</li>)}</ul>}
        <button type="button" className="btn btn-secondary" disabled={revoking || !sessions.some(session => !session.current)} onClick={() => revoke()}>{t(revoking ? 'Saving…' : 'Sign out other sessions')}</button><p className="settings-hint">{t('Your current session will stay signed in.')}</p>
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
