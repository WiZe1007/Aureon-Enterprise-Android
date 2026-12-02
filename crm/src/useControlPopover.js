import {useCallback, useId, useLayoutEffect, useRef, useState} from 'react';

export function useControlPopover({disabled = false, popoverWidth, minWidth = 0, maxHeight = 360} = {}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [popoverStyle, setStyle] = useState({position: 'fixed', visibility: 'hidden', zIndex: 160});
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => { if (disabled) close(); }, [disabled, close]);
  useLayoutEffect(() => {
    if (!open || disabled) return;
    const reposition = () => {
      const trigger = triggerRef.current, popup = popoverRef.current;
      if (!trigger || !popup) return;
      const anchor = trigger.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft || 0, viewportTop = viewport?.offsetTop || 0;
      const viewportWidth = viewport?.width || document.documentElement.clientWidth;
      const viewportHeight = viewport?.height || window.innerHeight;
      const gutter = 12, gap = 7;
      const width = Math.min(popoverWidth ?? Math.max(anchor.width, minWidth), viewportWidth - gutter * 2);
      const below = viewportTop + viewportHeight - anchor.bottom - gap - gutter;
      const above = anchor.top - viewportTop - gap - gutter;
      const desired = Math.min(maxHeight, popup.scrollHeight || maxHeight);
      const flipped = below < desired && above > below;
      const available = Math.max(72, flipped ? above : below);
      const height = Math.min(desired, available);
      const top = Math.max(viewportTop + gutter, flipped ? anchor.top - gap - height : anchor.bottom + gap);
      const left = Math.max(viewportLeft + gutter, Math.min(anchor.left, viewportLeft + viewportWidth - width - gutter));
      const next = {position: 'fixed', top: Math.round(top), left: Math.round(left), width: Math.round(width), maxHeight: Math.floor(Math.min(maxHeight, available)), visibility: 'visible', zIndex: 160};
      setStyle(previous => Object.keys(next).every(key => previous[key] === next[key]) ? previous : next);
    };
    const outside = event => {
      if (!triggerRef.current?.contains(event.target) && !popoverRef.current?.contains(event.target)) close();
    };
    const anotherOpened = event => { if (event.detail !== id) close(); };
    const scrolled = event => { if (!popoverRef.current?.contains(event.target)) reposition(); };
    document.dispatchEvent(new CustomEvent('aureon:controlopen', {detail: id}));
    document.addEventListener('aureon:controlopen', anotherOpened);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', scrolled, true);
    window.visualViewport?.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('scroll', reposition);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(reposition) : null;
    if (triggerRef.current) observer?.observe(triggerRef.current);
    if (popoverRef.current) observer?.observe(popoverRef.current);
    reposition();
    return () => {
      observer?.disconnect();
      document.removeEventListener('aureon:controlopen', anotherOpened);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', scrolled, true);
      window.visualViewport?.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('scroll', reposition);
    };
  }, [open, disabled, popoverWidth, minWidth, maxHeight, close, id]);
  return {open: open && !disabled, setOpen, triggerRef, popoverRef, popoverStyle, close};
}
