import React, { useEffect, useId, useRef, useState } from 'react';
import { api } from './api.js';
import { BrandMark, Icon } from './icons.jsx';
import { LanguageSelect, useI18n } from './i18n.jsx';
import { ThemeToggle } from './Theme.jsx';
import AuthSculpture from './AuthSculpture.jsx';
import TeamSetup from './TeamSetup.jsx';

function readSetupToken() {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (fragment.has('setup')) return fragment.get('setup') || '';
  return url.searchParams.has('setup') ? url.searchParams.get('setup') || '' : null;
}

function removeSetupFromAddress() {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  let changed = false;
  if (url.searchParams.has('setup')) {
    url.searchParams.delete('setup');
    changed = true;
  }
  if (fragment.has('setup')) {
    fragment.delete('setup');
    url.hash = fragment.toString();
    changed = true;
  }
  if (changed) window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

// Capture once before StrictMode repeats a mount; keep the setup credential in memory.
let capturedSetupToken = readSetupToken();

export default function Auth({ onAuth, demo = false }) {
  const { t } = useI18n();
  const id = useId();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const [setupToken, setSetupToken] = useState(capturedSetupToken);
  const authenticationPending = useRef(false);
  const formRef = useRef(null);
  const registering = mode === 'register';
  const fieldId = name => `${id}-${name}`;
  const passwordDescription = [registering ? fieldId('password-hint') : '', fields.password ? fieldId('password-error') : ''].filter(Boolean).join(' ') || undefined;

  useEffect(removeSetupFromAddress, []);

  function clearSetup() {
    capturedSetupToken = null;
    setSetupToken(null);
  }

  function changeMode(nextMode) {
    if (authenticationPending.current || nextMode === mode) return;
    setMode(nextMode);
    setShow(false);
    setError('');
    setFields({});
  }

  function clearField(field) {
    setError('');
    setFields(current => {
      if (!Object.hasOwn(current, field)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await authenticate({
      email: form.get('email'),
      password: form.get('password'),
      ...(registering ? { name: form.get('name') } : {})
    });
  }

  async function authenticate(body, endpoint = mode) {
    if (authenticationPending.current) return;
    authenticationPending.current = true;
    setError('');
    setFields({});
    setBusy(true);
    try {
      const result = await api(`/auth/${endpoint}`, { method: 'POST', body });
      onAuth(result.user);
    } catch (failure) {
      setError(failure.message);
      setFields(failure.fields || {});
      requestAnimationFrame(() => {
        const form = formRef.current;
        (form?.querySelector('[aria-invalid="true"]') || form?.querySelector('[role="alert"]'))?.focus();
      });
    } finally {
      authenticationPending.current = false;
      setBusy(false);
    }
  }

  return <div className="auth-page">
    <section className="auth-brand">
      <a className="brand" href="/"><BrandMark /><span>AUREON<small>PLATFORM</small></span></a>
      <AuthSculpture />
      <div className="auth-intro">
        <h1>{t('Partnership, under your control.')}</h1>
        <p>{t('Your consoles, publications and payouts. One workspace.')}</p>
      </div>
    </section>
    <main className="auth-main">
      <div className="auth-top">
        <div className="auth-tools"><ThemeToggle /><LanguageSelect /></div>
        <a href="/" className="text-link auth-website-link"><Icon name="arrow-right" />{t('Visit website')}</a>
      </div>
      <section className="auth-card">
        {setupToken !== null ? <TeamSetup token={setupToken} onCancel={clearSetup} onAuth={user => { clearSetup(); onAuth(user); }} /> : <>
          <div className="auth-heading" key={mode}>
            <h2>{t(registering ? 'Create your account.' : 'Welcome back.')}</h2>
            <p>{t('Keep track of every step of your partnership.')}</p>
          </div>
          <div className="auth-tabs" role="group" aria-label={t('Account access')}>
            <button type="button" className={!registering ? 'active' : ''} aria-pressed={!registering} disabled={busy} onClick={() => changeMode('login')}>{t('Sign in')}</button>
            <button type="button" className={registering ? 'active' : ''} aria-pressed={registering} disabled={busy} onClick={() => changeMode('register')}>{t('Create account')}</button>
          </div>
          <form ref={formRef} onSubmit={submit} className="auth-form" aria-busy={busy || undefined}>
            {registering && <div className="field" key="name">
              <label htmlFor={fieldId('name')}>{t('Your name')}</label>
              <input id={fieldId('name')} className="input" name="name" autoComplete="name" value={name} onChange={event => { setName(event.target.value); clearField('name'); }} required minLength={2} maxLength={100} placeholder={t('Full name')} disabled={busy} aria-invalid={Boolean(fields.name) || undefined} aria-describedby={fields.name ? fieldId('name-error') : undefined} />
              {fields.name && <span id={fieldId('name-error')} className="field-error">{t(fields.name)}</span>}
            </div>}
            <div className="field" key="email">
              <label htmlFor={fieldId('email')}>{t('Email')}</label>
              <input id={fieldId('email')} className="input" type="email" name="email" autoComplete={registering ? 'email' : 'username'} onChange={() => clearField('email')} autoCapitalize="none" spellCheck={false} required maxLength={254} placeholder="you@company.com" disabled={busy} aria-invalid={Boolean(fields.email) || undefined} aria-describedby={fields.email ? fieldId('email-error') : undefined} />
              {fields.email && <span id={fieldId('email-error')} className="field-error">{t(fields.email)}</span>}
            </div>
            <div className="field" key="password">
              <label htmlFor={fieldId('password')}>{t('Password')}</label>
              <span className="password-input">
                <input id={fieldId('password')} className="input" name="password" type={show ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'} onChange={() => clearField('password')} required minLength={registering ? 10 : 1} maxLength={128} placeholder={t('Enter your password')} disabled={busy} aria-invalid={Boolean(fields.password) || undefined} aria-describedby={passwordDescription} />
                <button type="button" className="icon-button" disabled={busy} onClick={() => setShow(current => !current)} aria-label={t(show ? 'Hide password' : 'Show password')} aria-controls={fieldId('password')}><Icon name="eye" /></button>
              </span>
              {registering && <small id={fieldId('password-hint')}>{t('At least 10 characters.')}</small>}
              {fields.password && <span id={fieldId('password-error')} className="field-error">{t(fields.password)}</span>}
            </div>
            {error && <p className="form-error" role="alert" tabIndex={-1}>{t(error)}</p>}
            <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>{t(busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in')}<Icon name="arrow-right" /></button>
          </form>
          {demo && <div className="demo-access">
            <p><span className="demo-dot" />{t('Demo workspace · sample data')}</p>
            <div>
              <button type="button" disabled={busy} onClick={() => authenticate({ email: 'team@aureon.demo', password: 'AureonTeamDemo!2026' }, 'login')}>{t('Explore team view')}<Icon name="arrow-up-right" size={15} /></button>
              <button type="button" disabled={busy} onClick={() => authenticate({ email: 'client@aureon.demo', password: 'AureonClientDemo!2026' }, 'login')}>{t('Explore client view')}<Icon name="arrow-up-right" size={15} /></button>
            </div>
          </div>}
        </>}
      </section>
      <span className="auth-copyright">© {new Date().getFullYear()} Aureon Enterprise</span>
    </main>
  </div>;
}
