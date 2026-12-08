(() => {
  const preference = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)');
  const hiddenClass = 'aureon-cursor-native-hidden';
  const shape = 'M3 2 24 15.8 14.5 17.1 19.8 26.3 16.4 28.3 11.1 19.1 4.6 25.4Z';
  const nativeControls = 'select, textarea, iframe, object, embed, input:is([type="range"], [type="file"], [type="color"], [type="date"], [type="time"], [type="datetime-local"], [type="month"], [type="week"])';
  let dispose = () => {};

  function start() {
    const controller = new AbortController();
    const on = (target, event, handler, options = {}) => target.addEventListener(event, handler, { ...options, signal: controller.signal });
    const overlay = document.createElement('div');
    overlay.className = 'aureon-cursor-motion';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.hidden = true;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [name, value] of Object.entries({ class: 'aureon-cursor-shape', width: '28', height: '32', viewBox: '0 0 28 32', focusable: 'false' })) svg.setAttribute(name, value);
    for (const [name, d] of [['edge', shape], ['body', shape], ['facet', 'M7 8.2 17.1 14.5 12.5 15.2 8.2 19.1Z']]) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('class', `aureon-cursor-${name}`);
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    overlay.appendChild(svg);
    document.body.appendChild(overlay);
    let activeTarget = null;
    let point = null;
    let dragging = false;
    let nativeDrag = false;
    let captured = false;
    let activePage = true;
    let frame = 0;
    let idleTimer = 0;

    function restoreNative() {
      activeTarget?.classList.remove(hiddenClass);
      activeTarget = null;
    }
    function hide(forget = false) {
      restoreNative();
      overlay.hidden = true;
      overlay.classList.remove('is-action', 'is-pressed');
      overlay.style.setProperty('--aureon-cursor-tilt', '0deg');
      window.clearTimeout(idleTimer);
      if (frame) window.cancelAnimationFrame(frame);
      frame = idleTimer = 0;
      if (forget) point = null;
    }
    function sample() {
      // Restore first: our own cursor:none must not become the next hit's
      // eligibility signal, including when a descendant inherits that value.
      restoreNative();
      if (!point || !activePage || document.hidden || dragging || captured || !preference.matches) { hide(); return false; }
      const target = document.elementFromPoint(point.x, point.y);
      if (!(target instanceof Element) || target.closest(nativeControls)
        || target.closest(':disabled, [aria-disabled="true"], [aria-busy="true"], .calculator-bonus.is-disabled')) { hide(); return false; }
      const cursor = getComputedStyle(target).cursor;
      let branded = false;
      try { branded = cursor.includes('data:image/svg+xml') && decodeURIComponent(cursor).includes(shape); } catch { /* Keep the native fallback. */ }
      if (!branded) { hide(); return false; }

      // Position is immediate; only the inner shape rotates/scales around the
      // same hotspot. There is no delayed follower or moving click target.
      overlay.style.transform = `translate3d(${point.x - 3}px, ${point.y - 2}px, 0)`;
      overlay.classList.toggle('is-action', /,\s*pointer\s*$/.test(cursor));
      overlay.hidden = false;
      const style = getComputedStyle(overlay);
      if (style.position !== 'fixed' || style.pointerEvents !== 'none' || style.display === 'none' || style.visibility === 'hidden') { hide(); return false; }
      activeTarget = target;
      target.classList.add(hiddenClass);
      return true;
    }
    function queueSample() {
      if (!point || frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; sample(); });
    }
    function update(event, lean = false) {
      if (event.pointerType !== 'mouse' || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)
        || event.clientX < 0 || event.clientY < 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight) { hide(true); return false; }
      const previous = point;
      point = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      if (!sample()) return false;
      if (lean) {
        const elapsed = previous ? Math.max(8, point.time - previous.time) : 16;
        const tilt = previous ? Math.max(-7, Math.min(7, (point.x - previous.x) / elapsed * 3.5)) : 0;
        overlay.style.setProperty('--aureon-cursor-tilt', `${tilt.toFixed(2)}deg`);
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => { idleTimer = 0; overlay.style.setProperty('--aureon-cursor-tilt', '0deg'); }, 110);
      }
      return true;
    }
    on(document, 'pointermove', event => {
      // Native popups and an outside release may consume pointerup. A fresh
      // unpressed mouse sample safely ends that selection/press operation.
      if (event.buttons === 0 && !nativeDrag) {
        dragging = false;
        overlay.classList.remove('is-pressed');
      }
      update(event, true);
    }, { passive: true });
    on(document, 'pointerover', event => update(event), { passive: true });
    on(document, 'pointerout', event => { if (!event.relatedTarget) hide(true); else queueSample(); }, { passive: true });
    on(document, 'pointerdown', event => {
      dragging = nativeDrag = false;
      if (event.button !== 0 || !update(event)) { dragging = true; hide(); return; }
      overlay.classList.add('is-pressed');
    }, { passive: true });
    on(document, 'pointerup', event => {
      dragging = false;
      overlay.classList.remove('is-pressed');
      update(event);
    }, { passive: true });
    on(document, 'pointercancel', () => { dragging = nativeDrag; captured = false; hide(true); }, { passive: true });
    on(document, 'gotpointercapture', () => { captured = true; hide(true); }, { passive: true });
    on(document, 'lostpointercapture', () => { captured = false; hide(true); }, { passive: true });
    on(document, 'dragstart', () => { dragging = nativeDrag = true; hide(true); });
    on(document, 'dragend', () => { dragging = nativeDrag = false; hide(true); });
    for (const name of ['click', 'change', 'aureon:themechange']) on(document, name, queueSample);
    for (const name of ['keydown', 'contextmenu']) on(document, name, () => hide(true));
    for (const name of ['scroll', 'resize', 'blur']) on(window, name, () => hide(true), { passive: true, capture: name === 'scroll' });
    on(document, 'visibilitychange', () => { if (document.hidden) hide(true); });
    on(window, 'pagehide', () => { activePage = false; hide(true); });
    on(window, 'pageshow', () => { activePage = true; dragging = nativeDrag = captured = false; hide(true); });
    const observer = new MutationObserver(records => {
      if (records.some(record => record.target !== overlay && !overlay.contains(record.target))) queueSample();
    });
    observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['disabled', 'aria-disabled', 'aria-busy', 'hidden'] });

    return () => {
      controller.abort();
      observer.disconnect();
      hide(true);
      overlay.remove();
    };
  }
  function synchronize() {
    dispose();
    dispose = preference.matches ? start() : () => {};
  }
  preference.addEventListener('change', synchronize);
  synchronize();
})();
