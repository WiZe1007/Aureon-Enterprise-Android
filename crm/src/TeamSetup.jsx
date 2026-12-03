import React, {useEffect, useRef, useState} from 'react';
import {api} from './api.js';
import {Icon} from './icons.jsx';
import {useI18n} from './i18n.jsx';
import './team-setup.css';

const translations = {
  es: {
    title: 'Configura tu cuenta de equipo.',
    intro: 'Crea la primera cuenta de equipo para gestionar tu espacio de trabajo Aureon.',
    note: 'Este enlace solo se puede utilizar una vez. Mantén esta página abierta hasta terminar.',
    name: 'Tu nombre', namePlaceholder: 'Nombre completo', email: 'Email del equipo', emailPlaceholder: 'Introduce el email de tu equipo',
    password: 'Contraseña', confirmation: 'Confirma la contraseña',
    passwordHint: 'Usa entre 10 y 128 caracteres. Elige una contraseña única.',
    passwordPlaceholder: 'Crea tu contraseña', confirmationPlaceholder: 'Vuelve a introducir tu contraseña',
    show: 'Mostrar contraseña', hide: 'Ocultar contraseña',
    showConfirmation: 'Mostrar confirmación de contraseña', hideConfirmation: 'Ocultar confirmación de contraseña',
    submit: 'Crear cuenta de equipo', busy: 'Creando cuenta…', cancel: 'Volver al inicio de sesión',
    nameError: 'Introduce un nombre de al menos 2 caracteres.',
    emailError: 'Introduce una dirección de email válida.',
    passwordError: 'Usa una contraseña de entre 10 y 128 caracteres.',
    confirmationError: 'Las contraseñas no coinciden.',
    checkFields: 'Revisa los campos resaltados.',
    invalidLink: 'Este enlace de configuración no es válido o ha caducado. Solicita uno nuevo.',
    failed: 'No se ha podido crear la cuenta de equipo. Inténtalo de nuevo.',
    'Team setup is no longer available.': 'El equipo ya está configurado. Inicia sesión con la cuenta de equipo existente.',
    'Invalid or expired setup token.': 'Este enlace de configuración no es válido o ha caducado. Solicita uno nuevo.',
    'Invalid setup token.': 'Este enlace de configuración no es válido o ha caducado. Solicita uno nuevo.',
    'This setup link is invalid or has expired.': 'Este enlace de configuración no es válido o ha caducado. Solicita uno nuevo.',
    'The team account is already configured. Please sign in.': 'La cuenta de equipo ya está configurada. Inicia sesión.',
    'Please check the highlighted fields.': 'Revisa los campos resaltados.',
  },
  en: {
    title: 'Set up your team account.',
    intro: 'Create the first team account to manage your Aureon workspace.',
    note: 'This setup link can be used once. Keep this page open until you finish.',
    name: 'Your name', namePlaceholder: 'Full name', email: 'Team email', emailPlaceholder: 'Enter your team email',
    password: 'Password', confirmation: 'Confirm password',
    passwordHint: 'Use 10–128 characters. Choose a unique password.',
    passwordPlaceholder: 'Create your password', confirmationPlaceholder: 'Enter your password again',
    show: 'Show password', hide: 'Hide password',
    showConfirmation: 'Show password confirmation', hideConfirmation: 'Hide password confirmation',
    submit: 'Create team account', busy: 'Creating account…', cancel: 'Back to sign in',
    nameError: 'Enter your name with at least 2 characters.',
    emailError: 'Enter a valid email address.',
    passwordError: 'Use a password between 10 and 128 characters.',
    confirmationError: 'The passwords do not match.',
    checkFields: 'Please check the highlighted fields.',
    invalidLink: 'This setup link is invalid or has expired. Request a new setup link.',
    failed: 'Could not create the team account. Please try again.',
    'Team setup is no longer available.': 'Team setup is no longer available. Sign in to the existing team account.',
    'Invalid or expired setup token.': 'This setup link is invalid or has expired. Request a new setup link.',
    'Invalid setup token.': 'This setup link is invalid or has expired. Request a new setup link.',
    'This setup link is invalid or has expired.': 'This setup link is invalid or has expired. Request a new setup link.',
    'The team account is already configured. Please sign in.': 'The team account is already configured. Please sign in.',
    'Please check the highlighted fields.': 'Please check the highlighted fields.',
  },
  uk: {
    title: 'Налаштуйте обліковий запис команди.',
    intro: 'Створіть перший обліковий запис команди для керування робочим простором Aureon.',
    note: 'Це посилання одноразове. Залишайте сторінку відкритою до завершення налаштування.',
    name: 'Ваше ім’я', namePlaceholder: 'Повне ім’я', email: 'Електронна пошта команди', emailPlaceholder: 'Введіть електронну пошту команди',
    password: 'Пароль', confirmation: 'Підтвердьте пароль',
    passwordHint: 'Від 10 до 128 символів. Виберіть унікальний пароль.',
    passwordPlaceholder: 'Створіть пароль', confirmationPlaceholder: 'Введіть пароль ще раз',
    show: 'Показати пароль', hide: 'Приховати пароль',
    showConfirmation: 'Показати підтвердження пароля', hideConfirmation: 'Приховати підтвердження пароля',
    submit: 'Створити обліковий запис команди', busy: 'Створення облікового запису…', cancel: 'Повернутися до входу',
    nameError: 'Введіть ім’я, щонайменше 2 символи.',
    emailError: 'Введіть коректну електронну адресу.',
    passwordError: 'Пароль має містити від 10 до 128 символів.',
    confirmationError: 'Паролі не збігаються.',
    checkFields: 'Перевірте виділені поля.',
    invalidLink: 'Посилання недійсне або термін його дії минув. Запросіть нове посилання для налаштування.',
    failed: 'Не вдалося створити обліковий запис команди. Спробуйте ще раз.',
    'Team setup is no longer available.': 'Команду вже налаштовано. Увійдіть у наявний обліковий запис команди.',
    'Invalid or expired setup token.': 'Посилання недійсне або термін його дії минув. Запросіть нове посилання для налаштування.',
    'Invalid setup token.': 'Посилання недійсне або термін його дії минув. Запросіть нове посилання для налаштування.',
    'This setup link is invalid or has expired.': 'Посилання недійсне або термін його дії минув. Запросіть нове посилання для налаштування.',
    'The team account is already configured. Please sign in.': 'Обліковий запис команди вже налаштовано. Увійдіть у нього.',
    'Please check the highlighted fields.': 'Перевірте виділені поля.',
  },
  ru: {
    title: 'Настройте аккаунт команды.',
    intro: 'Создайте первый аккаунт команды для управления рабочим пространством Aureon.',
    note: 'Эта ссылка одноразовая. Оставьте страницу открытой до завершения настройки.',
    name: 'Ваше имя', namePlaceholder: 'Полное имя', email: 'Почта команды', emailPlaceholder: 'Введите почту команды',
    password: 'Пароль', confirmation: 'Подтвердите пароль',
    passwordHint: 'От 10 до 128 символов. Выберите уникальный пароль.',
    passwordPlaceholder: 'Создайте пароль', confirmationPlaceholder: 'Введите пароль ещё раз',
    show: 'Показать пароль', hide: 'Скрыть пароль',
    showConfirmation: 'Показать подтверждение пароля', hideConfirmation: 'Скрыть подтверждение пароля',
    submit: 'Создать аккаунт команды', busy: 'Создание аккаунта…', cancel: 'Вернуться ко входу',
    nameError: 'Введите имя, минимум 2 символа.',
    emailError: 'Введите корректный адрес электронной почты.',
    passwordError: 'Пароль должен содержать от 10 до 128 символов.',
    confirmationError: 'Пароли не совпадают.',
    checkFields: 'Проверьте выделенные поля.',
    invalidLink: 'Ссылка недействительна или срок её действия истёк. Запросите новую ссылку для настройки.',
    failed: 'Не удалось создать аккаунт команды. Попробуйте ещё раз.',
    'Team setup is no longer available.': 'Команда уже настроена. Войдите в существующий аккаунт команды.',
    'Invalid or expired setup token.': 'Ссылка недействительна или срок её действия истёк. Запросите новую ссылку для настройки.',
    'Invalid setup token.': 'Ссылка недействительна или срок её действия истёк. Запросите новую ссылку для настройки.',
    'This setup link is invalid or has expired.': 'Ссылка недействительна или срок её действия истёк. Запросите новую ссылку для настройки.',
    'The team account is already configured. Please sign in.': 'Аккаунт команды уже настроен. Войдите в него.',
    'Please check the highlighted fields.': 'Проверьте выделенные поля.',
  },
};

export default function TeamSetup({token, onAuth, onCancel}) {
  const {locale, t} = useI18n();
  const text = key => translations[locale]?.[key] || translations.en[key] || t(key);
  const [values, setValues] = useState({name: '', email: '', password: '', confirmation: ''});
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const pending = useRef(false);
  const form = useRef(null);
  const focusTarget = useRef(null);
  const validLink = typeof token === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(token);

  useEffect(() => {
    if (busy || !focusTarget.current) return;
    form.current?.elements.namedItem(focusTarget.current)?.focus();
    focusTarget.current = null;
  }, [fields, busy]);

  function change(field, value) {
    setValues(previous => ({...previous, [field]: value}));
    setFields(previous => ({...previous, [field]: '', ...(field === 'password' ? {confirmation: ''} : {})}));
    setError('');
  }

  function showFields(nextFields) {
    const first = ['name', 'email', 'password', 'confirmation'].find(field => nextFields[field]);
    focusTarget.current = first || null;
    setFields(nextFields);
  }

  async function submit(event) {
    event.preventDefault();
    if (pending.current || !validLink) return;
    const nextFields = {};
    if (values.name.trim().length < 2) nextFields.name = 'nameError';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) nextFields.email = 'emailError';
    if (values.password.length < 10 || values.password.length > 128) nextFields.password = 'passwordError';
    if (values.password !== values.confirmation) nextFields.confirmation = 'confirmationError';
    if (Object.keys(nextFields).length) { showFields(nextFields); setError('checkFields'); return; }
    pending.current = true;
    setBusy(true);
    setFields({});
    setError('');
    try {
      const result = await api('/auth/setup-team', {method: 'POST', body: {
        token, name: values.name.trim(), email: values.email.trim(), password: values.password,
      }});
      if (!result.user) throw new Error('failed');
      setValues({name: '', email: '', password: '', confirmation: ''});
      onAuth(result.user);
    } catch (failure) {
      showFields(failure.fields || {});
      setError(failure.fields?.token ? 'invalidLink' : failure.message || 'failed');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <div className="team-setup">
    <div className="auth-heading"><h2>{text('title')}</h2><p>{text('intro')}</p></div>
    {validLink ? <>
      <p className="team-setup-note">{text('note')}</p>
      <form ref={form} onSubmit={submit} className="auth-form" noValidate aria-busy={busy}>
        <div className="field"><label htmlFor="team-setup-name">{text('name')}</label>
          <input id="team-setup-name" name="name" className="input" autoComplete="name" value={values.name} onChange={event => change('name', event.target.value)} required minLength={2} maxLength={100} placeholder={text('namePlaceholder')} disabled={busy} aria-invalid={Boolean(fields.name) || undefined} aria-describedby={fields.name ? 'team-setup-name-error' : undefined}/>
          {fields.name && <span id="team-setup-name-error" className="field-error">{text(fields.name)}</span>}
        </div>
        <div className="field"><label htmlFor="team-setup-email">{text('email')}</label>
          <input id="team-setup-email" name="email" type="email" className="input" autoComplete="email" value={values.email} onChange={event => change('email', event.target.value)} required maxLength={254} placeholder={text('emailPlaceholder')} disabled={busy} aria-invalid={Boolean(fields.email) || undefined} aria-describedby={fields.email ? 'team-setup-email-error' : undefined}/>
          {fields.email && <span id="team-setup-email-error" className="field-error">{text(fields.email)}</span>}
        </div>
        <div className="field"><label htmlFor="team-setup-password">{text('password')}</label>
          <span className="password-input"><input id="team-setup-password" name="password" className="input" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={values.password} onChange={event => change('password', event.target.value)} required minLength={10} maxLength={128} placeholder={text('passwordPlaceholder')} disabled={busy} aria-invalid={Boolean(fields.password) || undefined} aria-describedby={`team-setup-password-hint${fields.password ? ' team-setup-password-error' : ''}`}/>
            <button type="button" className="icon-button" disabled={busy} onClick={() => setShowPassword(previous => !previous)} aria-label={text(showPassword ? 'hide' : 'show')} aria-pressed={showPassword}><Icon name="eye"/></button>
          </span>
          <small id="team-setup-password-hint">{text('passwordHint')}</small>
          {fields.password && <span id="team-setup-password-error" className="field-error">{text(fields.password)}</span>}
        </div>
        <div className="field"><label htmlFor="team-setup-confirmation">{text('confirmation')}</label>
          <span className="password-input"><input id="team-setup-confirmation" name="confirmation" className="input" type={showConfirmation ? 'text' : 'password'} autoComplete="new-password" value={values.confirmation} onChange={event => change('confirmation', event.target.value)} required minLength={10} maxLength={128} placeholder={text('confirmationPlaceholder')} disabled={busy} aria-invalid={Boolean(fields.confirmation) || undefined} aria-describedby={fields.confirmation ? 'team-setup-confirmation-error' : undefined}/>
            <button type="button" className="icon-button" disabled={busy} onClick={() => setShowConfirmation(previous => !previous)} aria-label={text(showConfirmation ? 'hideConfirmation' : 'showConfirmation')} aria-pressed={showConfirmation}><Icon name="eye"/></button>
          </span>
          {fields.confirmation && <span id="team-setup-confirmation-error" className="field-error">{text(fields.confirmation)}</span>}
        </div>
        {error && <p className="form-error" role="alert">{text(error)}</p>}
        <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>{text(busy ? 'busy' : 'submit')}</button>
      </form>
    </> : <p className="form-error team-setup-invalid" role="alert">{text('invalidLink')}</p>}
    <button type="button" className="text-link team-setup-cancel" disabled={busy} onClick={onCancel}>{text('cancel')}</button>
  </div>;
}
