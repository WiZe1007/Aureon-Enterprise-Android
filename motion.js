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
    const links = all('.company-actions .button:first-child, .hero-actions .button:first-child');
    const reset = link => {
      link.style.removeProperty('--motion-magnet-x');
      link.style.removeProperty('--motion-magnet-y');
    };
    links.forEach(link => {
      link.classList.add('motion-magnetic');
      link.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') return;
        const rect = link.getBoundingClientRect();
        const x = (event.clientX - rect.left - rect.width / 2) * .2;
        const y = (event.clientY - rect.top - rect.height / 2) * .2;
        link.style.setProperty('--motion-magnet-x', clamp(x, -16, 16) + 'px');
        link.style.setProperty('--motion-magnet-y', clamp(y, -9, 9) + 'px');
      }, { passive: true, signal });
      link.addEventListener('pointerleave', () => reset(link), { signal });
    });
    window.addEventListener('blur', () => links.forEach(reset), { signal });
    return () => {
      controller.abort();
      links.forEach(link => {
        reset(link);
        link.classList.remove('motion-magnetic');
      });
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
