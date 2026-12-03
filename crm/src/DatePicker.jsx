import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { useI18n } from './i18n.jsx';
import { dateToday } from './utils.js';
import { useControlPopover } from './useControlPopover.js';
import './date-picker.css';

const pad = value => String(value).padStart(2, '0');
const isoDate = date => `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const makeDate = (year, month, day = 1) => { const date = new Date(0); date.setHours(12, 0, 0, 0); date.setFullYear(year, month, day); return date; };
const parseDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && isoDate(date) === value ? date : null;
};
const daysInMonth = (year, month) => makeDate(year, month + 1, 0).getDate();
const shiftMonths = (date, amount) => {
  const first = makeDate(date.getFullYear(), date.getMonth() + amount);
  return makeDate(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), daysInMonth(first.getFullYear(), first.getMonth())));
};
const yearBlock = year => Math.floor((year - 1) / 12) * 12 + 1;

export function DatePicker({ value, defaultValue = '', onChange, name, id: suppliedId, className = 'input', min, max, disabled = false, required = false, clearable = true, placeholder, onKeyDown, onClick, form, ...props }) {
  const { t, locale } = useI18n();
  const generatedId = useId();
  const id = suppliedId || `date-${generatedId}`;
  const [internalValue, setInternalValue] = useState(defaultValue || '');
  const currentValue = value === undefined ? internalValue : value || '';
  const selected = parseDate(currentValue);
  const today = dateToday();
  const minimum = parseDate(min) ? min : '';
  const maximum = parseDate(max) ? max : '';
  const bounded = date => {
    const candidate = isoDate(date);
    return parseDate(minimum && candidate < minimum ? minimum : maximum && candidate > maximum ? maximum : candidate) || parseDate(today);
  };
  const initial = bounded(selected || parseDate(today));
  const [view, setView] = useState(() => ({ year: initial.getFullYear(), month: initial.getMonth() }));
  const [activeDate, setActiveDate] = useState(() => isoDate(initial));
  const [mode, setMode] = useState('days');
  const { open, setOpen, triggerRef, popoverRef, popoverStyle, close } = useControlPopover({ disabled, popoverWidth: 320, maxHeight: 364 });
  const localeCode = locale === 'uk' ? 'uk-UA' : locale === 'ru' ? 'ru-RU' : locale === 'es' ? 'es-ES' : 'en-GB';
  const formats = useMemo(() => ({
    date: new Intl.DateTimeFormat(localeCode, { day: 'numeric', month: 'short', year: 'numeric' }),
    full: new Intl.DateTimeFormat(localeCode, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    title: new Intl.DateTimeFormat(localeCode, { month: 'long', year: 'numeric' }),
    month: new Intl.DateTimeFormat(localeCode, { month: 'short' }),
    fullMonth: new Intl.DateTimeFormat(localeCode, { month: 'long' }),
    weekday: new Intl.DateTimeFormat(localeCode, { weekday: 'short' }),
    fullWeekday: new Intl.DateTimeFormat(localeCode, { weekday: 'long' })
  }), [localeCode]);
  const popupId = `${id}-calendar`;
  const gridId = `${id}-grid`;
  const activeId = mode === 'years' ? `${id}-year-${view.year}` : mode === 'months' ? `${id}-month-${view.month}` : `${id}-day-${activeDate}`;
  const canClear = clearable && !required;
  const inRange = date => { const iso = isoDate(date); return date.getFullYear() >= 1 && date.getFullYear() <= 9999 && (!minimum || iso >= minimum) && (!maximum || iso <= maximum); };
  const periodAvailable = (year, month = null, lastYear = year) => {
    if (year < 1 || year > 9999) return false;
    const first = isoDate(makeDate(year, month === null ? 0 : month));
    const last = isoDate(makeDate(Math.min(9999, lastYear), month === null ? 11 : month, month === null ? 31 : daysInMonth(year, month)));
    return (!maximum || first <= maximum) && (!minimum || last >= minimum);
  };

  useEffect(() => {
    if (!open) return;
    const seed = bounded(parseDate(currentValue) || parseDate(today));
    setView({ year: seed.getFullYear(), month: seed.getMonth() });
    setActiveDate(isoDate(seed));
    setMode('days');
  }, [open, currentValue, minimum, maximum, today]);

  function focusTrigger() { triggerRef.current?.focus({ preventScroll: true }); }
  function commit(next) {
    if (disabled || (next && (!parseDate(next) || !inRange(parseDate(next))))) return;
    if (!next && !canClear) return;
    if (value === undefined) setInternalValue(next);
    if (next !== currentValue) {
      const target = { value: next, name, id };
      onChange?.({ target, currentTarget: target, type: 'change' });
    }
    close(); focusTrigger();
  }
  function setCursor(date, nextMode = mode) {
    const safe = bounded(date);
    setActiveDate(isoDate(safe));
    setView({ year: safe.getFullYear(), month: safe.getMonth() });
    setMode(nextMode);
  }
  function navigate(direction) {
    if (mode === 'years') setCursor(shiftMonths(makeDate(view.year, view.month), direction * 144));
    else if (mode === 'months') setCursor(shiftMonths(makeDate(view.year, view.month), direction * 12));
    else setCursor(shiftMonths(parseDate(activeDate) || makeDate(view.year, view.month), direction));
  }
  function navigationAvailable(direction) {
    if (mode === 'years') { const start = yearBlock(view.year) + direction * 12; return periodAvailable(start, null, start + 11); }
    if (mode === 'months') return periodAvailable(view.year + direction);
    const next = makeDate(view.year, view.month + direction);
    return periodAvailable(next.getFullYear(), next.getMonth());
  }
  function selectCursor() {
    if (mode === 'years') setMode('months');
    else if (mode === 'months') setCursor(makeDate(view.year, view.month, Math.min((parseDate(activeDate) || initial).getDate(), daysInMonth(view.year, view.month))), 'days');
    else commit(activeDate);
  }
  function keyDown(event) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'Tab') { close(); return; }
    if ((event.key === 'Backspace' || event.key === 'Delete') && canClear) { event.preventDefault(); commit(''); return; }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (open) selectCursor(); else setOpen(true); return; }
    if (!open && ['ArrowDown', 'ArrowUp', 'PageUp', 'PageDown'].includes(event.key)) { event.preventDefault(); setOpen(true); return; }
    if (!open) return;
    if (event.ctrlKey && event.key === 'ArrowUp') { event.preventDefault(); setMode('years'); return; }
    if (event.ctrlKey && event.key === 'ArrowDown') { event.preventDefault(); setMode('days'); return; }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key.toLowerCase() === 't' || event.code === 'KeyT')) { event.preventDefault(); if (inRange(parseDate(today))) commit(today); return; }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const direction = event.key === 'PageUp' ? -1 : 1;
      const date = parseDate(activeDate) || initial;
      setCursor(shiftMonths(date, direction * (mode === 'years' ? 144 : mode === 'months' || event.shiftKey ? 12 : 1)));
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (mode === 'years') {
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[event.key];
        const target = event.key === 'Home' ? yearBlock(view.year) : event.key === 'End' ? yearBlock(view.year) + 11 : view.year + delta;
        setCursor(makeDate(Math.max(1, Math.min(9999, target)), view.month));
      } else if (mode === 'months') {
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[event.key];
        setCursor(makeDate(view.year, event.key === 'Home' ? 0 : event.key === 'End' ? 11 : view.month + delta));
      } else {
        const date = parseDate(activeDate) || initial;
        const weekDay = (date.getDay() + 6) % 7;
        const delta = event.key === 'Home' ? -weekDay : event.key === 'End' ? 6 - weekDay : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
        setCursor(makeDate(date.getFullYear(), date.getMonth(), date.getDate() + delta));
      }
    }
  }
  const headerTitle = mode === 'years' ? `${yearBlock(view.year)}–${Math.min(9999, yearBlock(view.year) + 11)}` : mode === 'months' ? String(view.year) : formats.title.format(makeDate(view.year, view.month));
  const first = makeDate(view.year, view.month);
  const offset = (first.getDay() + 6) % 7;
  const dates = Array.from({ length: 42 }, (_, index) => makeDate(view.year, view.month, index - offset + 1));
  const navigationLabel = direction => t(mode === 'years' ? direction < 0 ? 'Previous years' : 'Next years' : mode === 'months' ? direction < 0 ? 'Previous year' : 'Next year' : direction < 0 ? 'Previous month' : 'Next month');
  const describedBy = [props['aria-describedby'], `${id}-help`].filter(Boolean).join(' ');

  return <span className={`aureon-date${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}>
    <button {...props} id={id} type="button" form={form} ref={triggerRef} role="combobox" aria-haspopup="grid" aria-expanded={open} aria-controls={open ? gridId : undefined} aria-activedescendant={open ? activeId : undefined} aria-required={required || undefined} aria-describedby={describedBy} disabled={disabled} className={`aureon-date-trigger ${className}`} onKeyDown={keyDown} onClick={event => { onClick?.(event); if (!event.defaultPrevented) setOpen(previous => !previous); }}>
      <Icon name="calendar" size={17} /><span className={selected ? '' : 'is-placeholder'}>{selected ? formats.date.format(selected) : placeholder || t('Choose a date')}</span><Icon name="chevron-down" size={15} />
    </button>
    <span id={`${id}-help`} className="sr-only">{t('Arrows move dates; Page Up/Down changes month; Shift changes year. Ctrl+Up chooses a year. T selects today; Enter confirms.')}</span>
    {name ? <input type="hidden" name={name} form={form} value={currentValue} disabled={disabled} /> : null}
    {open && createPortal(<div className="aureon-calendar" id={popupId} ref={popoverRef} style={popoverStyle} onMouseDown={event => event.preventDefault()} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); focusTrigger(); } else if (event.key === 'Tab') { close(); focusTrigger(); } }}>
      <div className="aureon-calendar-header">
        <button type="button" tabIndex={-1} className="aureon-calendar-nav" disabled={!navigationAvailable(-1)} onClick={() => navigate(-1)} aria-label={navigationLabel(-1)}><Icon name="chevron-right" size={18} className="aureon-calendar-previous" /></button>
        <button type="button" tabIndex={-1} className="aureon-calendar-title" onClick={() => setMode(previous => previous === 'years' ? 'days' : 'years')} aria-label={t(mode === 'years' ? 'Return to calendar' : 'Choose month and year')}><span aria-live="polite">{headerTitle}</span><Icon name="chevron-down" size={13} /></button>
        <button type="button" tabIndex={-1} className="aureon-calendar-nav" disabled={!navigationAvailable(1)} onClick={() => navigate(1)} aria-label={navigationLabel(1)}><Icon name="chevron-right" size={18} /></button>
      </div>
      <div id={gridId} role="grid" aria-label={headerTitle} className={`aureon-calendar-grid is-${mode}`} aria-colcount={mode === 'days' ? 7 : mode === 'months' ? 3 : 4}>
        {mode === 'days' ? <>
          <div className="aureon-calendar-weekdays" role="row">{Array.from({ length: 7 }, (_, index) => <span role="columnheader" key={index} aria-label={formats.fullWeekday.format(makeDate(2024, 0, index + 1))}>{formats.weekday.format(makeDate(2024, 0, index + 1))}</span>)}</div>
          {Array.from({ length: 6 }, (_, row) => <div role="row" className="aureon-calendar-week" key={row}>{dates.slice(row * 7, row * 7 + 7).map(date => {
            const iso = isoDate(date);
            return <button type="button" role="gridcell" tabIndex={-1} id={`${id}-day-${iso}`} key={iso} disabled={!inRange(date)} aria-label={formats.full.format(date)} aria-selected={iso === currentValue} aria-current={iso === today ? 'date' : undefined} className={`aureon-calendar-cell${date.getMonth() !== view.month ? ' is-adjacent' : ''}${iso === activeDate ? ' is-active' : ''}${iso === currentValue ? ' is-selected' : ''}${iso === today ? ' is-today' : ''}`} onClick={() => commit(iso)}>{date.getDate()}</button>;
          })}</div>)}
        </> : mode === 'months' ? Array.from({ length: 4 }, (_, row) => <div role="row" className="aureon-calendar-month-row" key={row}>{Array.from({ length: 3 }, (_, column) => row * 3 + column).map(month => <button type="button" role="gridcell" tabIndex={-1} id={`${id}-month-${month}`} key={month} disabled={!periodAvailable(view.year, month)} aria-label={`${formats.fullMonth.format(makeDate(view.year, month))} ${view.year}`} aria-selected={selected?.getFullYear() === view.year && selected?.getMonth() === month} className={`aureon-calendar-cell${month === view.month ? ' is-active' : ''}${selected?.getFullYear() === view.year && selected?.getMonth() === month ? ' is-selected' : ''}`} onClick={() => setCursor(makeDate(view.year, month), 'days')}>{formats.month.format(makeDate(view.year, month))}</button>)}</div>) : Array.from({ length: 3 }, (_, row) => <div role="row" className="aureon-calendar-year-row" key={row}>{Array.from({ length: 4 }, (_, column) => yearBlock(view.year) + row * 4 + column).map(year => <button type="button" role="gridcell" tabIndex={-1} id={`${id}-year-${year}`} key={year} disabled={!periodAvailable(year)} aria-selected={selected?.getFullYear() === year} className={`aureon-calendar-cell${year === view.year ? ' is-active' : ''}${selected?.getFullYear() === year ? ' is-selected' : ''}`} onClick={() => setCursor(makeDate(year, view.month), 'months')}>{year}</button>)}</div>)}
      </div>
      <div className="aureon-calendar-footer"><button type="button" tabIndex={-1} disabled={!inRange(parseDate(today))} onClick={() => commit(today)}>{t('Today')}</button>{canClear ? <button type="button" tabIndex={-1} disabled={!currentValue} onClick={() => commit('')}>{t('Clear date')}</button> : null}</div>
    </div>, document.body)}
  </span>;
}

export default DatePicker;
