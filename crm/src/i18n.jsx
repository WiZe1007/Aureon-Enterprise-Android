import React,{createContext,useContext,useEffect,useMemo,useState} from 'react';
import { Select } from './Select.jsx';
import {translations} from './translations.js';
import {detailTranslations} from './detail-translations.js';
import {workspaceTranslations} from './workspace-translations.js';
import {settingsTranslations} from './settings-translations.js';
import {serverTranslations} from './server-translations.js';
import {datePickerTranslations} from './date-picker-translations.js';
import {clientAccessTranslations} from './client-access-translations.js';
import {submissionTranslations} from './submission-translations.js';
const dictionaries = Object.fromEntries(['uk', 'ru', 'es'].map(locale => [locale, {
  ...translations[locale], ...detailTranslations[locale], ...workspaceTranslations[locale],
  ...settingsTranslations[locale], ...serverTranslations[locale], ...datePickerTranslations[locale], ...clientAccessTranslations[locale], ...submissionTranslations[locale]
}]));
const Context=createContext(null);
const valid=['en','uk','ru','es'];
export function I18nProvider({children}) {
 const [locale,setLocale]=useState(()=>{try{const saved=localStorage.getItem('aureon.crm.language');if(valid.includes(saved))return saved;const websiteLanguage=localStorage.getItem('aureon_lang');return valid.includes(websiteLanguage)?websiteLanguage:'en';}catch{return 'en';}});
 useEffect(()=>{document.documentElement.lang=locale;try{localStorage.setItem('aureon.crm.language',locale);}catch{}},[locale]);
 const value=useMemo(()=>({locale,setLocale:next=>{if(!valid.includes(next))return;document.documentElement.lang=next;setLocale(next);},t:(key,vars={})=>{let text=(dictionaries[locale]||{})[key]||key;for(const [name,value]of Object.entries(vars))text=text.replaceAll(`{${name}}`,String(value));return text;}}),[locale]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useI18n=()=>useContext(Context);
export function LanguageSelect(){const{locale,setLocale,t}=useI18n();return <label className="language-select"><span className="sr-only">{t('Language')}</span><Select aria-label={t('Language')} menuMinWidth={120} value={locale} onChange={e=>setLocale(e.target.value)}><option value="en">EN</option><option value="uk">UA</option><option value="ru">RU</option><option value="es">ES</option></Select></label>;}
