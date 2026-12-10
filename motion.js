(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(pointer: fine)');
  const all = selector => Array.from(document.querySelectorAll(selector));
  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  const isLightTheme = event => (event?.detail?.theme || document.documentElement?.dataset?.aureonTheme) === 'light';
  const noop = () => {};
  let dispose = noop;

  function startPointerMotion() {
    const controller = new AbortController();
    const { signal } = controller;
    const records = new Map();
    const active = new Set();
    const dot = document.querySelector('[data-cursor-dot]');
    const halo = document.querySelector('[data-cursor-halo]');
    const body = document.body;
    let frame = 0;
    let point = { x: 0, y: 0, target: null };
    let cursorVisible = false;
    let cursorAvailable = false;
    let lightTheme = isLightTheme();

    const checkCursor = () => {
      cursorAvailable = Boolean(dot && halo && getComputedStyle(dot).display !== 'none' && getComputedStyle(halo).display !== 'none');
      if (!cursorAvailable) body.classList.remove('cursor-enabled', 'cursor-ready', 'cursor-active', 'cursor-on-light');
    };
    const recordFor = element => {
      if (!records.has(element)) records.set(element, { element, tilt: false, magnetic: false, phone: false, offer: false });
      return records.get(element);
    };
    all('.service-card, .why-card, .step-card, .metric-card, .ios-wallet-card, .ios-notification, .payout-card, .direct-links a, .calculator-result').forEach(element => {
      recordFor(element).tilt = true;
      element.classList.add('motion-tilt');
    });
    all('.company-actions .button:first-child, .hero-actions .button:first-child, .offer-final-cta, .calculator-cta').forEach(element => {
      recordFor(element).magnetic = true;
      element.classList.add('motion-magnetic');
    });
    all('.company-visual').forEach(element => {
      const record = recordFor(element);
      record.phone = true;
      record.layers = all('.hero-phone-render, .floating-panel').filter(layer => element.contains(layer));
    });
    all('[data-offer-board]').forEach(element => {
      const record = recordFor(element);
      record.offer = true;
      record.main = element.querySelector('.offer-main');
      record.orbs = Array.from(element.querySelectorAll('[data-offer-orb]'));
    });

    const clearProperties = (element, properties) => properties.forEach(property => element.style.removeProperty(property));
    const resetRecord = record => {
      const { element } = record;
      element.dataset.motionActive = 'false';
      clearProperties(element, ['--motion-tilt-x', '--motion-tilt-y', '--motion-lift', '--motion-magnet-x', '--motion-magnet-y']);
      if (record.phone) record.layers.forEach(layer => clearProperties(layer, ['--motion-parallax-x', '--motion-parallax-y']));
      if (record.offer) {
        element.classList.remove('is-interacting');
        if (record.main) clearProperties(record.main, ['--motion-parallax-x', '--motion-parallax-y']);
        record.orbs.forEach(orb => orb.style.removeProperty('translate'));
      }
    };
    const paint = () => {
      frame = 0;
      if (document.hidden) return;
      // Read every hovered element before updating styles to avoid layout thrashing.
      const measurements = Array.from(active, record => ({ record, bounds: record.element.getBoundingClientRect() }));
      if (cursorVisible && cursorAvailable) {
        const position = `translate3d(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        dot.style.transform = position;
        halo.style.transform = position;
        body.classList.add('cursor-enabled', 'cursor-ready');
        body.classList.toggle('cursor-active', Boolean(point.target?.closest('a, button, input, select, textarea, [role="option"], .service-card, .why-card, .step-card, .payout-card, [data-offer-board]')));
        body.classList.toggle('cursor-on-light', lightTheme || Boolean(point.target?.closest('.contact-copy')));
      }
      measurements.forEach(({ record, bounds }) => {
        if (!bounds.width || !bounds.height) return;
        const localX = point.x - bounds.left;
        const localY = point.y - bounds.top;
        const x = clamp(localX / bounds.width - 0.5, -0.5, 0.5);
        const y = clamp(localY / bounds.height - 0.5, -0.5, 0.5);
        const { element } = record;
        if (record.tilt) {
          element.style.setProperty('--motion-tilt-x', `${(-y * 3.5).toFixed(2)}deg`);
          element.style.setProperty('--motion-tilt-y', `${(x * 3.5).toFixed(2)}deg`);
          element.style.setProperty('--motion-lift', '-3px');
        }
        if (record.magnetic) {
          element.style.setProperty('--motion-magnet-x', `${clamp((localX - bounds.width / 2) * 0.2, -16, 16).toFixed(1)}px`);
          element.style.setProperty('--motion-magnet-y', `${clamp((localY - bounds.height / 2) * 0.2, -9, 9).toFixed(1)}px`);
        }
        if (record.phone) record.layers.forEach((layer, index) => {
          const depth = layer.classList.contains('hero-phone-render') ? 16 : (index + 1) * 10;
          layer.style.setProperty('--motion-parallax-x', `${(x * depth).toFixed(1)}px`);
          layer.style.setProperty('--motion-parallax-y', `${(y * depth).toFixed(1)}px`);
        });
        if (record.offer) {
          if (record.main) {
            record.main.style.setProperty('--motion-parallax-x', `${(-x * 8).toFixed(1)}px`);
            record.main.style.setProperty('--motion-parallax-y', `${(-y * 6).toFixed(1)}px`);
          }
          record.orbs.forEach((orb, index) => {
            const depth = [34, -24, 18][index % 3];
            orb.style.translate = `${(x * depth).toFixed(1)}px ${(y * depth).toFixed(1)}px`;
          });
        }
      });
    };
    const schedule = () => { if (!frame && !document.hidden) frame = requestAnimationFrame(paint); };
    const updatePoint = event => {
      if (event.pointerType === 'touch') return false;
      point = { x: event.clientX, y: event.clientY, target: event.target instanceof Element ? event.target : null };
      // A tab can regain focus with the pointer already inside a card.
      if (!cursorVisible && point.target) records.forEach(record => {
        if (!record.element.contains(point.target)) return;
        active.add(record);
        record.element.dataset.motionActive = 'true';
        if (record.offer) record.element.classList.add('is-interacting');
      });
      cursorVisible = true;
      schedule();
      return true;
    };
    const resetPointer = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      cursorVisible = false;
      body.classList.remove('cursor-enabled', 'cursor-ready', 'cursor-active', 'cursor-on-light');
      active.forEach(resetRecord);
      active.clear();
    };

    records.forEach(record => {
      record.element.addEventListener('pointerenter', event => {
        if (!updatePoint(event)) return;
        active.add(record);
        record.element.dataset.motionActive = 'true';
        if (record.offer) record.element.classList.add('is-interacting');
      }, { passive: true, signal });
      record.element.addEventListener('pointerleave', () => {
        active.delete(record);
        resetRecord(record);
      }, { passive: true, signal });
    });
    document.addEventListener('pointermove', updatePoint, { passive: true, signal });
    document.documentElement.addEventListener('pointerleave', resetPointer, { passive: true, signal });
    window.addEventListener('blur', resetPointer, { signal });
    window.addEventListener('resize', () => { checkCursor(); schedule(); }, { passive: true, signal });
    window.addEventListener('scroll', schedule, { passive: true, signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) resetPointer(); }, { signal });
    document.addEventListener('aureon:themechange', event => {
      lightTheme = isLightTheme(event);
      checkCursor();
      if (cursorVisible) schedule();
    }, { signal });
    checkCursor();

    return () => {
      controller.abort();
      resetPointer();
      records.forEach(record => {
        resetRecord(record);
        record.element.classList.remove('motion-tilt', 'motion-magnetic');
        delete record.element.dataset.motionActive;
      });
      [dot, halo].forEach(node => node?.style.removeProperty('transform'));

    };
  }

  function startParticles() {
    const canvas = document.getElementById('particle-canvas');
    if (!canvas || getComputedStyle(canvas).display === 'none') return noop;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) return noop;
    const controller = new AbortController();
    const { signal } = controller;
    const count = finePointer.matches ? 28 : 24;
    const interval = 1000 / 30;
    const palettes = {
      dark: ['199,255,0', '21,76,255', '139,92,246', '40,209,146'],
      light: ['75,102,0', '73,99,78', '86,108,120', '115,113,84']
    };
    let lightTheme = isLightTheme();
    let colors = lightTheme ? palettes.light : palettes.dark;
    let width = 0;
    let height = 0;
    let particles = [];
    let frame = 0;
    let resizeFrame = 0;
    let lastDraw = 0;

    const resize = () => {
      resizeFrame = 0;
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width, y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.55, vy: (Math.random() - 0.5) * 0.55,
        radius: Math.random() * 1.5 + 0.5, alpha: Math.random() * 0.4 + 0.15,
        colorIndex: Math.floor(Math.random() * colors.length)
      }));
    };
    const tick = now => {
      if (document.hidden) { frame = 0; return; }
      frame = requestAnimationFrame(tick);
      const elapsed = now - lastDraw;
      if (elapsed < interval) return;
      lastDraw = now - (elapsed % interval);
      const step = Math.min(elapsed / interval, 2);
      context.clearRect(0, 0, width, height);
      const maxDistance = clamp(width * 0.08, 80, 140);
      const maxDistanceSquared = maxDistance * maxDistance;
      particles.forEach((particle, index) => {
        particle.x += particle.vx * step;
        particle.y += particle.vy * step;
        if (particle.x < -10) particle.x = width + 10;
        if (particle.x > width + 10) particle.x = -10;
        if (particle.y < -10) particle.y = height + 10;
        if (particle.y > height + 10) particle.y = -10;
        context.beginPath();
        context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
        const tint = colors[particle.colorIndex];
        const opacity = lightTheme ? Math.min(.65, particle.alpha * 1.15) : particle.alpha;
        context.fillStyle = `rgba(${tint},${opacity})`;
        context.fill();
        for (let otherIndex = index + 1; otherIndex < particles.length; otherIndex += 1) {
          const other = particles[otherIndex];
          const distanceSquared = (particle.x - other.x) ** 2 + (particle.y - other.y) ** 2;
          if (distanceSquared >= maxDistanceSquared) continue;
          context.beginPath();
          context.moveTo(particle.x, particle.y);
          context.lineTo(other.x, other.y);
          context.strokeStyle = `rgba(${tint},${(1 - distanceSquared / maxDistanceSquared) * (lightTheme ? .18 : .14)})`;
          context.lineWidth = 0.6;
          context.stroke();
        }
      });
    };
    const resume = () => {
      if (frame || document.hidden) return;
      lastDraw = performance.now();
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(frame); frame = 0; }
      else resume();
    }, { signal });
    document.addEventListener('aureon:themechange', event => {
      lightTheme = isLightTheme(event);
      colors = lightTheme ? palettes.light : palettes.dark;
      resume();
    }, { signal });
    window.addEventListener('resize', () => { if (!resizeFrame) resizeFrame = requestAnimationFrame(resize); }, { passive: true, signal });
    resize();
    resume();
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(resizeFrame);
      context.clearRect(0, 0, width, height);
    };
  }

  function synchronizeMotion() {
    dispose();
    dispose = noop;
    if (reducedMotion.matches) return;
    const disposePointer = finePointer.matches ? startPointerMotion() : noop;
    const disposeParticles = startParticles();
    dispose = () => { disposePointer(); disposeParticles(); };
  }
  reducedMotion.addEventListener('change', synchronizeMotion);
  finePointer.addEventListener('change', synchronizeMotion);
  window.addEventListener('pagehide', () => { dispose(); dispose = noop; });
  window.addEventListener('pageshow', event => { if (event.persisted) synchronizeMotion(); });
  synchronizeMotion();
})();
