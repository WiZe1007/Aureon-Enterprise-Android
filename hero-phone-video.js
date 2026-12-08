(() => {
  const copy = {
    en: { play: 'Play animation', pause: 'Pause animation', retry: 'Retry animation' },
    uk: { play: 'Відтворити анімацію', pause: 'Призупинити анімацію', retry: 'Повторити спробу' },
    ru: { play: 'Воспроизвести анимацию', pause: 'Приостановить анимацию', retry: 'Повторить попытку' },
    pt: { play: 'Reproduzir animação', pause: 'Pausar animação', retry: 'Tentar novamente' },
    es: { play: 'Reproducir animación', pause: 'Pausar animación', retry: 'Volver a intentar' }
  };

  document.querySelectorAll('[data-hero-motion]').forEach(wrapper => {
    const video = wrapper.querySelector('[data-hero-video]');
    const toggle = wrapper.querySelector('[data-hero-toggle]');
    if (!video || !toggle || typeof video.play !== 'function') return;
    const label = toggle.querySelector('[data-hero-toggle-label]');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mobile = window.matchMedia('(max-width: 767px)');
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const listeners = new AbortController();
    const on = (target, name, handler, options = {}) => target?.addEventListener?.(name, handler, { ...options, signal: listeners.signal });
    let language = document.documentElement.lang || 'en';
    let lightTheme = document.documentElement.dataset.theme === 'light';
    let visible = false;
    let activePage = true;
    let alive = true;
    let userPaused = false;
    let manualOverride = false;
    let blocked = false;
    let failed = false;
    let loaded = false;
    let ready = false;
    let loading = false;
    let generation = 0;
    let pending = null;
    let lastReduced = reduced.matches;
    let lastSaveData = Boolean(connection?.saveData);
    let observer;

    const staticMode = () => reduced.matches || Boolean(connection?.saveData);
    const canAnimate = () => alive && activePage && !document.hidden && visible && !userPaused
      && (manualOverride || !staticMode());
    const shouldPlay = () => !lightTheme && canAnimate() && !failed && (manualOverride || !blocked);
    const lightMoving = () => lightTheme && canAnimate();

    function render() {
      if (!alive) return;
      const playing = lightTheme ? lightMoving() : !video.paused && !video.ended;
      const modeFailed = !lightTheme && failed;
      const modePending = !lightTheme && (loading || pending !== null);
      wrapper.dataset.heroState = modeFailed ? 'error' : modePending ? 'loading' : playing ? 'playing'
        : lightTheme || loaded || userPaused || blocked ? 'paused' : 'idle';
      wrapper.classList.toggle('hero-light-motion-running', lightMoving());
      wrapper.classList.toggle('hero-video-ready', !lightTheme && ready && (!staticMode() || manualOverride));
      const locale = String(language).toLowerCase().split('-')[0];
      const text = copy[Object.hasOwn(copy, locale) ? locale : 'en'];
      const action = modeFailed ? 'retry' : playing || modePending ? 'pause' : 'play';
      toggle.setAttribute('aria-label', text[action]);
      toggle.setAttribute('title', text[action]);
      toggle.removeAttribute('aria-pressed');
      if (label) label.textContent = text[action];
    }

    function pause() {
      generation += 1;
      pending = null;
      loading = false;
      video.pause();
      render();
    }

    function mediaError() {
      if (!alive || failed) return;
      failed = true;
      ready = false;
      if (!lightTheme) manualOverride = false;
      loaded = false;
      pause();
      // Release a failed resource; only an explicit retry may request it again.
      video.removeAttribute('src');
      video.preload = 'none';
      try { video.load(); } catch { /* The original image and retry button remain. */ }
    }

    function loadSource() {
      if (loaded) return true;
      const desktop = video.dataset.src;
      const source = mobile.matches ? video.dataset.mobileSrc || desktop : desktop;
      if (!source) { mediaError(); return false; }
      loaded = true;
      video.preload = 'auto';
      video.setAttribute('src', source);
      try { video.load(); } catch { mediaError(); }
      return loaded && !failed;
    }

    function play() {
      if (!shouldPlay() || pending !== null || (!video.paused && !video.ended)) return;
      if (!loadSource()) return;
      const attempt = ++generation;
      pending = attempt;
      loading = true;
      render();
      let result;
      try { result = video.play(); } catch (error) { rejected(error); return; }
      Promise.resolve(result).then(() => {
        if (!alive) return;
        if (attempt !== generation) { if (!shouldPlay()) video.pause(); return; }
        pending = null;
        loading = false;
        if (!shouldPlay()) pause(); else render();
      }, rejected);
      function rejected(error) {
        if (!alive || attempt !== generation) return;
        if (video.error || error?.name === 'NotSupportedError') { mediaError(); return; }
        pending = null;
        loading = false;
        blocked = true;
        manualOverride = false;
        ready = false;
        video.pause();
        render();
      }
    }

    function synchronize() {
      if (!alive) return;
      // Light artwork has its own motion; never request or run the dark film
      // behind it. Pausing also invalidates play promises from the prior theme.
      if (lightTheme) { pause(); return; }
      if (shouldPlay()) play(); else pause();
    }

    function measureVisibility() {
      const bounds = wrapper.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
      const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
      const overlap = Math.max(0, Math.min(bounds.bottom, viewportHeight) - Math.max(bounds.top, 0));
      visible = bounds.width > 0 && overlap / Math.max(1, bounds.height) >= .15
        && bounds.right > 0 && bounds.left < viewportWidth;
      synchronize();
    }

    function preferencesChanged() {
      const saveData = Boolean(connection?.saveData);
      if ((reduced.matches && !lastReduced) || (saveData && !lastSaveData)) {
        manualOverride = false;
        ready = false;
        pause();
      }
      lastReduced = reduced.matches;
      lastSaveData = saveData;
      synchronize();
    }

    on(toggle, 'click', () => {
      if (lightMoving() || (!lightTheme && (pending !== null || (!video.paused && !video.ended)))) {
        userPaused = true;
        pause();
      } else {
        userPaused = false;
        manualOverride = true;
        if (!lightTheme) {
          blocked = false;
          failed = false;
        }
        synchronize();
      }
    });
    on(video, 'play', () => { if (!shouldPlay()) pause(); else render(); });
    on(video, 'playing', () => {
      if (!shouldPlay()) { pause(); return; }
      // `playing` follows decoded media readiness; a resolved play promise alone
      // must never hide the poster while the first frame is still unavailable.
      ready = true;
      loading = false;
      pending = null;
      render();
    });
    on(video, 'waiting', () => { if (shouldPlay()) { loading = true; render(); } });
    on(video, 'pause', render);
    on(video, 'error', () => { if (loaded) mediaError(); });
    on(document, 'visibilitychange', () => { if (document.hidden) pause(); else measureVisibility(); });
    on(window, 'pagehide', () => { activePage = false; pause(); });
    on(window, 'pageshow', () => { activePage = true; measureVisibility(); });
    on(document, 'aureon:languagechange', event => {
      language = event.detail?.language || document.documentElement.lang || 'en';
      render();
    });
    on(document, 'aureon:themechange', event => {
      const nextLight = (event.detail?.theme || document.documentElement.dataset.theme) === 'light';
      if (nextLight === lightTheme) return;
      lightTheme = nextLight;
      ready = false;
      pause();
      measureVisibility();
    });
    if (reduced.addEventListener) on(reduced, 'change', preferencesChanged);
    else reduced.addListener?.(preferencesChanged);
    on(connection, 'change', preferencesChanged);

    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.loop = true;
    video.autoplay = false;
    toggle.hidden = false;
    render();
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        const entry = entries[entries.length - 1];
        visible = entry.isIntersecting && entry.intersectionRatio >= .15;
        synchronize();
      }, { threshold: [0, .15] });
      observer.observe(wrapper);
    } else on(window, 'scroll', measureVisibility, { passive: true });
    on(window, 'resize', measureVisibility, { passive: true });
    measureVisibility();

    on(wrapper, 'aureon:herodestroy', () => {
      alive = false;
      generation += 1;
      video.pause();
      observer?.disconnect();
      reduced.removeListener?.(preferencesChanged);
      listeners.abort();
      wrapper.classList.remove('hero-video-ready', 'hero-light-motion-running');
      delete wrapper.dataset.heroState;
      toggle.hidden = true;
    }, { once: true });
  });
})();
