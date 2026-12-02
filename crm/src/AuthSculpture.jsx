import { useEffect, useRef } from 'react';
import { BrandMark } from './icons.jsx';
import portalImage from './assets/auth-glass-portal.png';
import './auth-sculpture.css';

export default function AuthSculpture({ className = '' }) {
  const figure = useRef(null);
  useEffect(() => {
    const element = figure.current;
    if (!element) return;
    const controller = new AbortController();
    const { signal } = controller;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = !('IntersectionObserver' in window);
    const synchronize = () => {
      element.dataset.motionPaused = String(!visible || document.hidden || reducedMotion.matches);
    };
    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      synchronize();
    }, { threshold: .02 }) : null;
    observer?.observe(element);
    document.addEventListener('visibilitychange', synchronize, { signal });
    reducedMotion.addEventListener('change', synchronize, { signal });
    window.addEventListener('pagehide', () => { element.dataset.motionPaused = 'true'; }, { signal });
    window.addEventListener('pageshow', synchronize, { signal });
    synchronize();
    return () => {
      controller.abort();
      observer?.disconnect();
      element.dataset.motionPaused = 'true';
    };
  }, []);

  return <figure className={`auth-sculpture${className ? ` ${className}` : ''}`} ref={figure} aria-hidden="true" data-motion-paused="true" style={{ '--auth-sculpture-mask': `url("${portalImage}")` }}>
    <div className="auth-sculpture__object">
      <img className="auth-sculpture__image" src={portalImage} width="1254" height="1254" alt="" draggable="false" decoding="async" fetchPriority="low" />
      <span className="auth-sculpture__sheen" />
    </div>
    <div className="auth-sculpture__mark"><BrandMark /></div>
  </figure>;
}
