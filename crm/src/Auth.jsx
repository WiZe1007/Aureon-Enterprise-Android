import React,{useEffect,useRef,useState} from 'react';
import {api} from './api.js';
import {BrandMark,Icon} from './icons.jsx';
import {LanguageSelect,useI18n} from './i18n.jsx';
import {ThemeToggle} from './Theme.jsx';
import AuthSculpture from './AuthSculpture.jsx';
import TeamSetup from './TeamSetup.jsx';

function readSetupToken() {
 if(typeof window==='undefined')return null;
 const url=new URL(window.location.href);const fragment=new URLSearchParams(url.hash.slice(1));
 if(fragment.has('setup'))return fragment.get('setup')||'';
 return url.searchParams.has('setup')?url.searchParams.get('setup')||'':null;
}
function removeSetupFromAddress() {
 const url=new URL(window.location.href);const fragment=new URLSearchParams(url.hash.slice(1));let changed=false;
 if(url.searchParams.has('setup')){url.searchParams.delete('setup');changed=true;}
 if(fragment.has('setup')){fragment.delete('setup');url.hash=fragment.toString();changed=true;}
 if(changed)window.history.replaceState(window.history.state,'',`${url.pathname}${url.search}${url.hash}`);
}
// Capture once before StrictMode repeats a mount; keep the setup credential in memory.
let capturedSetupToken=readSetupToken();

export default function Auth({onAuth,demo=false}) {
 const {t}=useI18n(); const[mode,setMode]=useState('login');const[show,setShow]=useState(false);const[busy,setBusy]=useState(false);const[error,setError]=useState('');const[fields,setFields]=useState({});
 const[setupToken,setSetupToken]=useState(capturedSetupToken);
 const authenticationPending=useRef(false);
 useEffect(removeSetupFromAddress,[]);
 function clearSetup(){capturedSetupToken=null;setSetupToken(null);}
 async function submit(event){event.preventDefault();const form=new FormData(event.currentTarget);await authenticate({email:form.get('email'),password:form.get('password'),...(mode==='register'?{name:form.get('name')}:{})});}
 async function authenticate(body,endpoint=mode){if(authenticationPending.current)return;authenticationPending.current=true;setError('');setFields({});setBusy(true);try{const result=await api(`/auth/${endpoint}`,{method:'POST',body});onAuth(result.user);}catch(err){setError(err.message);setFields(err.fields||{});}finally{authenticationPending.current=false;setBusy(false);}}
 return <div className="auth-page"><section className="auth-brand"><a className="brand" href="/"><BrandMark/><span>AUREON<small>PLATFORM</small></span></a><AuthSculpture/><div className="auth-intro"><h1>{t('Partnership, under your control.')}</h1><p>{t('Your consoles, publications and payouts. One workspace.')}</p></div></section><main className="auth-main"><div className="auth-top"><ThemeToggle/><LanguageSelect/><a href="/" className="text-link">{t('Visit website')}<Icon name="arrow-up-right"/></a></div><section className="auth-card">{setupToken!==null?<TeamSetup token={setupToken} onCancel={clearSetup} onAuth={user=>{clearSetup();onAuth(user);}}/>:<><div className="auth-heading"><h2>{t(mode==='login'?'Welcome back.':'Create your account.')}</h2><p>{t('Keep track of every step of your partnership.')}</p></div><div className="auth-tabs" aria-label={t('Account access')}><button className={mode==='login'?'active':''} disabled={busy} onClick={()=>{setMode('login');setError('');setFields({});}}>{t('Sign in')}</button><button className={mode==='register'?'active':''} disabled={busy} onClick={()=>{setMode('register');setError('');setFields({});}}>{t('Create account')}</button></div><form onSubmit={submit} className="auth-form">
 {mode==='register'&&<label className="field">{t('Your name')}<input className="input" disabled={busy} name="name" autoComplete="name" required minLength={2} maxLength={100} placeholder={t('Full name')}/>{fields.name&&<span className="field-error">{t(fields.name)}</span>}</label>}
 <label className="field">{t('Email')}<input className="input" disabled={busy} type="email" spellCheck={false} name="email" autoComplete="email" required maxLength={254} placeholder="you@company.com"/>{fields.email&&<span className="field-error">{t(fields.email)}</span>}</label><label className="field">{t('Password')}<span className="password-input"><input className="input" disabled={busy} aria-label={t('Password')} name="password" type={show?'text':'password'} autoComplete={mode==='login'?'current-password':'new-password'} required minLength={mode==='register'?10:1} maxLength={128} placeholder={t('Enter your password')}/><button type="button" className="icon-button" disabled={busy} onClick={()=>setShow(!show)} aria-label={t(show?'Hide password':'Show password')} aria-pressed={show}><Icon name="eye"/></button></span>{mode==='register'&&<small>{t('At least 10 characters.')}</small>}{fields.password&&<span className="field-error">{t(fields.password)}</span>}</label>
 {error&&<p className="form-error" role="alert">{t(error)}</p>}<button className="btn btn-primary auth-submit" disabled={busy}>{t(busy?'Please wait…':mode==='login'?'Sign in':'Create account')}<Icon name="arrow-right"/></button></form>
 {demo&&<div className="demo-access"><p><span className="demo-dot"/>{t('Demo workspace · sample data')}</p><div><button disabled={busy} onClick={()=>authenticate({email:'team@aureon.demo',password:'AureonTeamDemo!2026'},'login')}>{t('Explore team view')}<Icon name="arrow-up-right" size={15}/></button><button disabled={busy} onClick={()=>authenticate({email:'client@aureon.demo',password:'AureonClientDemo!2026'},'login')}>{t('Explore client view')}<Icon name="arrow-up-right" size={15}/></button></div></div>}
 </>}</section><span className="auth-copyright">© {new Date().getFullYear()} Aureon Enterprise</span></main></div>;
}
