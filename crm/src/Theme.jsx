import React, {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import {useI18n} from './i18n.jsx';

const ThemeContext = createContext(null);
export const useTheme = () => useContext(ThemeContext);
const valid = value => value === 'light' || value === 'dark';

export function ThemeProvider({children}) {
  // Manual light mode lasts only for this document, never across a reload.
  const [theme, updateTheme] = useState('dark');
  const setTheme = useCallback(next => {
    if (!valid(next)) return;
    document.documentElement.dataset.aureonTheme = next;
    document.documentElement.style.colorScheme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'light' ? '#f4f5ef' : '#090b0a');
    updateTheme(next);
  }, []);
  useEffect(() => {
    setTheme('dark');
    const restored = () => setTheme('dark');
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [setTheme]);
  const value = useMemo(() => ({theme, setTheme}), [theme, setTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

const labels = {
  en: ['Switch to light theme', 'Switch to dark theme'],
  uk: ['Увімкнути світлу тему', 'Увімкнути темну тему'],
  ru: ['Включить светлую тему', 'Включить тёмную тему'],
  es: ['Cambiar al tema claro', 'Cambiar al tema oscuro'],
};
export function ThemeToggle() {
  const {locale} = useI18n();
  const {theme, setTheme} = useContext(ThemeContext);
  const light = theme === 'light';
  const label = (labels[locale] || labels.en)[light ? 1 : 0];
  return <button type="button" className="crm-theme-toggle icon-button" aria-label={label} title={label} onClick={() => setTheme(light ? 'dark' : 'light')}>
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{light ? <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/> : <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></>}</svg>
  </button>;
}
