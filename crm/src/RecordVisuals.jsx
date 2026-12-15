import React from 'react';
import { Icon } from './icons.jsx';
import { useI18n } from './i18n.jsx';
import { initials, statusLabel } from './utils.js';
import paypalMark from '../../paypal-mark.svg';
import tetherMark from '../../tether-mark.svg';

export function ConsoleMark({ name }) {
  const hue = Array.from(name || '').reduce((hash, letter) => (hash * 31 + letter.codePointAt(0)) % 360, 0);
  return <span className="console-monogram" aria-hidden="true" style={{ '--hue': hue }}>{initials(name)}</span>;
}

export function MethodLabel({ method }) {
  const { t } = useI18n();
  if (!method) return t('Not set');
  const paypal = method === 'paypal';
  return <span className="method-label">
    <span className={paypal ? 'payment-icon paypal' : 'payment-icon'}>
      <img src={paypal ? paypalMark : tetherMark} alt="" width="20" height="20" />
    </span>
    {paypal ? 'PayPal' : 'USDT TRC20'}
  </span>;
}

const stageIcons = {
  all: 'layers', account_review: 'clock', account_approved: 'check-circle', account_rejected: 'close',
  app_preparing: 'file', app_moderation: 'clock', app_live: 'play', app_rejected: 'close', app_banned: 'shield'
};

export function StageStrip({ rows, stages, selected, onChange }) {
  const { t, locale } = useI18n();
  const counts = new Map([['all', rows.length]]);
  for (const row of rows) counts.set(row.status, (counts.get(row.status) || 0) + 1);
  const format = new Intl.NumberFormat(locale);
  return <div className="stage-strip" role="group" aria-label={t('Filter by status')}>
    {['all', ...stages].map(stage =>
      <button key={stage} type="button" data-stage={stage} aria-pressed={selected === stage}
        onClick={() => onChange(stage === selected ? 'all' : stage)}>
        <span><Icon name={stageIcons[stage]} size={18}/>{t(stage === 'all' ? 'All' : statusLabel(stage))}</span>
        <strong>{format.format(counts.get(stage) || 0)}</strong>
      </button>)}
  </div>;
}
