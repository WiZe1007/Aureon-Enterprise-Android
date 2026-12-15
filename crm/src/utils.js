export const statusLabel = value => ({account_review:'Account Review',account_approved:'Account approved',account_rejected:'Account rejected',app_preparing:'App preparing',app_moderation:'App moderation',app_live:'App live',app_rejected:'App rejected',app_banned:'App banned',pending:'Pending',paid:'Paid',cancelled:'Cancelled'}[value] || value || '—');
export const statusTone = value => ({account_review:'amber',account_approved:'lime',account_rejected:'red',app_preparing:'neutral',app_moderation:'violet',app_live:'green',app_rejected:'red',app_banned:'red',pending:'amber',paid:'green',cancelled:'neutral'}[value] || 'neutral');
export const formatDate = (value, time = false) => {if(!value) return '—';const date=new Date(value.length===10?`${value}T12:00:00`:value);return Number.isNaN(date.getTime())?'—':new Intl.DateTimeFormat(document.documentElement.lang==='uk'?'uk-UA':document.documentElement.lang==='ru'?'ru-RU':document.documentElement.lang==='es'?'es-ES':'en-GB',{day:'numeric',month:'short',year:'numeric',...(time?{hour:'2-digit',minute:'2-digit'}:{})}).format(date);};
export const money = (value, currency = 'USD') => {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
  const locale = document.documentElement.lang === 'en' ? 'en-US' : document.documentElement.lang;
  if (currency === 'USDT') return `${new Intl.NumberFormat(locale, {maximumFractionDigits: 6}).format(Number(value))} USDT`;
  return new Intl.NumberFormat(locale, {style: 'currency', currency, minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2}).format(Number(value));
};
export const initials = name => (name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(n=>n[0]).join('').toUpperCase();
export const dateToday = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Kyiv'});
export const consoleStatus = (record, applications=[]) => record.status==='account_approved' ? (applications.find(a=>a.consoleId===record.id)?.status || record.status) : record.status;
export function updateConsoleTabInAddress(recordId, tab, browserWindow = window) {
  const url = new URL(browserWindow.location.href);
  const hash = url.hash.slice(1);
  const queryStart = hash.indexOf('?');
  if (queryStart < 0) return;
  const parameters = new URLSearchParams(hash.slice(queryStart + 1));
  // Ignore an old drawer if navigation has already moved to another record.
  if (parameters.get('console') !== recordId || parameters.get('tab') === tab) return;
  parameters.set('tab', tab);
  url.hash = `${hash.slice(0, queryStart)}?${parameters}`;
  browserWindow.history.replaceState(browserWindow.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}
export function serializeCsv(columns, rows) {
  const cell = value => {
    let text = String(value ?? '');
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return '\ufeff' + [columns, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
}
export function downloadCsv(filename, columns, rows) {
  const url = URL.createObjectURL(new Blob([serializeCsv(columns, rows)], {type: 'text/csv;charset=utf-8;'}));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename;
  document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const activityLabel = item => ({console_created:'Console submitted for account review.',console_reviewed:'Account review updated.',console_updated:'Console information updated.',console_resubmitted:'Console resubmitted for review.',console_archived:'Console archived.',console_restored:'Console restored.',attachment_added:'Review material added.',attachment_removed:'Review material removed.',note_added:'A note was added.',application_created:'Application added.',application_updated:'Application details updated.',payment_created:'Payment record created.',payment_updated:'Payment record updated.'}[item.kind] || item.message);

export function isOverdue(payment, today) {
  return payment.status === 'pending' && payment.dueDate && payment.dueDate < today;
}

// Overdue is a subset of pending, using the same business date as the overview.
export function paymentTotals(payments, today) {
  const totals = { pending: { USD: 0, USDT: 0 }, paid: { USD: 0, USDT: 0 }, overdue: { USD: 0, USDT: 0 } };
  for (const payment of payments) {
    if (payment.status !== 'pending' && payment.status !== 'paid') continue;
    totals[payment.status][payment.currency] += payment.amount;
    if (isOverdue(payment, today)) totals.overdue[payment.currency] += payment.amount;
  }
  return totals;
}
