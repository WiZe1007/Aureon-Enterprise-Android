(() => {
  const preference = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)');
  const hiddenClass = 'aureon-cursor-native-hidden';
  const selectionClass = 'aureon-cursor-selecting';
  const shape = 'M3 2 24 15.8 14.5 17.1 19.8 26.3 16.4 28.3 11.1 19.1 4.6 25.4Z';
  const nativeControls = 'select, iframe, object, embed, dialog[open], [popover], input:is([type="range"], [type="file"], [type="color"], [type="date"], [type="time"], [type="datetime-local"], [type="month"], [type="week"])';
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
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    arrow.setAttribute('class', 'aureon-cursor-arrow');
    for (const [name, d] of [['edge', shape], ['body', shape], ['facet', 'M7 8.2 17.1 14.5 12.5 15.2 8.2 19.1Z']]) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('class', `aureon-cursor-${name}`);
      path.setAttribute('d', d);
      arrow.appendChild(path);
    }
    svg.appendChild(arrow);
    overlay.appendChild(svg);
    document.body.appendChild(overlay);
    let activeTarget = null;
    let point = null;
    let dragging = false;
    let nativeDrag = false;
    let primaryDown = false;
    let selectingText = false;
    let captured = false;
    let activePage = true;
    let frame = 0;
    let idleTimer = 0;
    let sampledTarget = null;
    let sampledMode = 'native';
    let sampleDirty = true;
    const brandedCursors = new Map();

    function restoreNative() {
      activeTarget?.classList.remove(hiddenClass);
      activeTarget = null;
    }
    function hide(forget = false) {
      sampledTarget = null;
      sampleDirty = true;
      restoreNative();
      overlay.hidden = true;
      overlay.classList.remove('is-action', 'is-pressed');
      overlay.style.setProperty('--aureon-cursor-tilt', '0deg');
      window.clearTimeout(idleTimer);
      if (frame) window.cancelAnimationFrame(frame);
      frame = idleTimer = 0;
      if (forget) point = null;
    }
    function endSelection() {
      selectingText = primaryDown = false;
      if (document.documentElement.classList.contains(selectionClass)) document.documentElement.classList.remove(selectionClass);
    }
    function beginSelection() {
      selectingText = true;
      document.documentElement.classList.add(selectionClass);
      hide();
    }
    function reset() {
      endSelection();
      dragging = nativeDrag = captured = false;
      hide(true);
    }
    function isNativeSurface(target) {
      if (target.closest(nativeControls)) return true;
      const field = target.closest('textarea');
      if (!field) return false;
      const style = getComputedStyle(field);
      const bounds = field.getBoundingClientRect();
      const side = style.direction === 'rtl' ? point.x - bounds.left : bounds.right - point.x;
      const bottom = bounds.bottom - point.y;
      // Browser-owned scrollbars and resize grips retain their native operation.
      return (style.resize !== 'none' && side <= 16 && bottom <= 16)
        || (field.scrollHeight > field.clientHeight && side <= 16)
        || (field.scrollWidth > field.clientWidth && bottom <= 16);
    }
    function position() {
      overlay.style.transform = `translate3d(${point.x - 3}px, ${point.y - 2}px, 0)`;
    }
    function remember(target, mode) {
      sampledTarget = target;
      sampledMode = mode;
      sampleDirty = false;
      return mode;
    }
    function sample() {
      if (!point || !activePage || document.hidden || dragging || captured || !preference.matches) { hide(); return 'native'; }
      const target = document.elementFromPoint(point.x, point.y);
      if (!(target instanceof Element)) { hide(); return 'native'; }
      if (selectingText) { hide(); return 'text'; }
      if (isNativeSurface(target) || target.closest(':disabled, [aria-disabled="true"], [aria-busy="true"], .calculator-bonus.is-disabled')) { hide(); return 'native'; }
      if (!sampleDirty && sampledTarget === target) {
        if (sampledMode === 'arrow') position();
        return sampledMode;
      }
      // Read the real underlying cursor when the target or UI changes. Leaving
      // our own `none` class in place masks text, busy and resize states. A
      // stationary target takes the fast path above, without style/class churn.
      restoreNative();
      const computed = getComputedStyle(target);
      const cursor = computed.cursor;
      const kind = computed.getPropertyValue('--aureon-cursor-kind').trim();
      // Text uses a native, themed SVG cursor. The browser owns selection,
      // auto-scroll and editing, so no second beam can appear during a handoff.
      if (kind === 'text' || cursor === 'text') { hide(); return remember(target, 'text'); }
      if (!brandedCursors.has(cursor)) {
        let branded = false;
        try { branded = cursor.includes('data:image/svg+xml') && decodeURIComponent(cursor).includes(shape); } catch { /* Keep the native fallback. */ }
        brandedCursors.set(cursor, branded);
      }
      if (kind !== 'arrow' || !brandedCursors.get(cursor)) { hide(); return remember(target, 'native'); }

      overlay.classList.toggle('is-action', computed.getPropertyValue('--aureon-cursor-action-state').trim() === '1');
      // Position never eases: only the shape animates around its exact hotspot.
      position();
      overlay.hidden = false;
      const style = getComputedStyle(overlay);
      if (style.position !== 'fixed' || style.pointerEvents !== 'none' || style.display === 'none' || style.visibility === 'hidden') { hide(); return 'native'; }
      activeTarget = target;
      target.classList.add(hiddenClass);
      return remember(target, 'arrow');
    }
    function queueSample() {
      sampleDirty = true;
      if (!point || frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; sample(); });
    }
    function update(event, lean = false) {
      if (event.pointerType !== 'mouse' || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)
        || event.clientX < 0 || event.clientY < 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight) { reset(); return 'native'; }
      const previous = point;
      point = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      const mode = sample();
      if (mode === 'arrow' && lean) {
        const elapsed = previous ? Math.max(8, point.time - previous.time) : 16;
        const tilt = previous ? Math.max(-5, Math.min(5, (point.x - previous.x) / elapsed * 2.5)) : 0;
        overlay.style.setProperty('--aureon-cursor-tilt', `${tilt.toFixed(2)}deg`);
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => { idleTimer = 0; overlay.style.setProperty('--aureon-cursor-tilt', '0deg'); }, 100);
      }
      return mode;
    }
    on(document, 'pointermove', event => {
      // Popups and releases outside the page can consume pointerup. An unpressed
      // mouse sample ends stale capture/drag/selection before drawing again.
      if (event.buttons === 0) {
        endSelection();
        dragging = nativeDrag = captured = false;
        if (overlay.classList.contains('is-pressed')) overlay.classList.remove('is-pressed');
      }
      update(event, true);
    }, { passive: true });
    on(document, 'pointerover', event => update(event), { passive: true });
    on(document, 'pointerout', event => { if (!event.relatedTarget) reset(); else queueSample(); }, { passive: true });
    on(document, 'pointerdown', event => {
      endSelection();
      dragging = nativeDrag = captured = false;
      primaryDown = event.pointerType === 'mouse' && event.button === 0;
      if (!primaryDown) { hide(true); return; }
      const mode = update(event);
      if (mode === 'text') beginSelection();
      else if (mode === 'arrow') overlay.classList.add('is-pressed');
    }, { passive: true });
    on(document, 'selectstart', () => {
      // Covers body copy, nested inline text and double/triple click selection,
      // including text that didn't declare a text cursor before selection.
      if (primaryDown && !nativeDrag && !captured) beginSelection();
    });
    on(document, 'pointerup', event => {
      endSelection();
      dragging = nativeDrag = captured = false;
      overlay.classList.remove('is-pressed');
      update(event);
    }, { passive: true });
    on(document, 'pointercancel', reset, { passive: true });
    on(document, 'gotpointercapture', () => {
      if (selectingText) return;
      captured = true;
      hide();
    }, { passive: true });
    on(document, 'lostpointercapture', () => { captured = false; queueSample(); }, { passive: true });
    on(document, 'dragstart', () => { endSelection(); dragging = nativeDrag = true; hide(true); });
    on(document, 'dragend', reset);
    for (const name of ['click', 'change', 'focusin', 'focusout', 'aureon:themechange']) on(document, name, queueSample);
    on(document, 'load', queueSample, { capture: true });
    const isTopLayerHost = target => target instanceof Element && (target.tagName === 'DIALOG' || target.getAttribute('popover') !== null);
    const topLayerChange = event => {
      if (!isTopLayerHost(event.target)) return;
      // The body overlay cannot paint above the browser's top layer. Restore
      // the themed native cursor before a modal/popover becomes visible.
      hide();
      queueSample();
    };
    for (const name of ['beforetoggle', 'toggle', 'close']) on(document, name, topLayerChange, { capture: true });
    on(document, 'keydown', reset);
    on(document, 'contextmenu', reset);
    // Keep the pointer at its viewport coordinates while the content moves.
    // Hiding on every scroll used to flash a system cursor during selection.
    on(window, 'scroll', queueSample, { passive: true, capture: true });
    on(window, 'resize', queueSample, { passive: true });
    on(window, 'blur', () => { activePage = false; reset(); });
    on(window, 'focus', () => { activePage = true; reset(); });
    on(document, 'visibilitychange', () => { if (document.hidden) reset(); });
    on(window, 'pagehide', () => { activePage = false; reset(); });
    on(window, 'pageshow', () => { activePage = true; reset(); });
    const normalizeClasses = value => (value || '').split(/\s+/).filter(name => name && name !== hiddenClass && name !== selectionClass).sort().join(' ');
    const observer = new MutationObserver(records => {
      if (records.some(record => {
        if (record.target === overlay || overlay.contains(record.target)) return false;
        // Ignore our own cursor classes; observing them would schedule an
        // endless sample/mutation loop even while the mouse stands still.
        if (record.attributeName === 'class' && normalizeClasses(record.oldValue) === normalizeClasses(record.target.getAttribute('class'))) return false;
        return true;
      })) {
        // showModal() changes `open` even in browsers without beforetoggle.
        // Restore the native cursor in this microtask, before the next paint.
        if (records.some(record => record.attributeName === 'open' && isTopLayerHost(record.target))) hide();
        queueSample();
      }
    });
    observer.observe(document.documentElement, { attributes: true, subtree: true, childList: true, attributeOldValue: true, attributeFilter: ['class', 'style', 'data-theme', 'disabled', 'aria-disabled', 'aria-busy', 'hidden', 'open', 'popover'] });

    return () => {
      controller.abort();
      observer.disconnect();
      reset();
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
