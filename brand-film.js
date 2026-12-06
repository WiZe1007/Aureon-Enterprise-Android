(() => {
  'use strict';

  const copy = {
    en: {
      video: 'Aureon Enterprise logo animation.', play: 'Play film', pause: 'Pause film', replay: 'Replay film', restart: 'Restart film',
      playShort: 'Play', pauseShort: 'Pause', replayShort: 'Replay',
      soundOn: 'Turn sound on', soundOff: 'Mute film', progress: 'Film progress', time: '{current} of {duration}',
      loading: 'Loading film…', error: 'The film could not be loaded. Press Play to try again.',
      blocked: 'Playback is paused. Press Play to start.', ended: 'Film finished. Replay to watch again.'
    },
    uk: {
      video: 'Анімація логотипа Aureon Enterprise.', play: 'Відтворити відео', pause: 'Призупинити відео', replay: 'Відтворити ще раз', restart: 'Відтворити спочатку',
      playShort: 'Відтворити', pauseShort: 'Пауза', replayShort: 'Ще раз',
      soundOn: 'Увімкнути звук', soundOff: 'Вимкнути звук', progress: 'Перебіг відео', time: '{current} із {duration}',
      loading: 'Завантаження відео…', error: 'Не вдалося завантажити відео. Натисніть «Відтворити», щоб спробувати ще раз.',
      blocked: 'Відтворення призупинено. Натисніть «Відтворити», щоб почати.', ended: 'Відео завершено. Можна відтворити ще раз.'
    },
    ru: {
      video: 'Анимация логотипа Aureon Enterprise.', play: 'Воспроизвести видео', pause: 'Приостановить видео', replay: 'Воспроизвести ещё раз', restart: 'Воспроизвести сначала',
      playShort: 'Воспроизвести', pauseShort: 'Пауза', replayShort: 'Повторить',
      soundOn: 'Включить звук', soundOff: 'Выключить звук', progress: 'Ход воспроизведения', time: '{current} из {duration}',
      loading: 'Загрузка видео…', error: 'Не удалось загрузить видео. Нажмите «Воспроизвести», чтобы повторить попытку.',
      blocked: 'Воспроизведение приостановлено. Нажмите «Воспроизвести», чтобы начать.', ended: 'Видео завершено. Можно воспроизвести ещё раз.'
    },
    pt: {
      video: 'Animação do logótipo da Aureon Enterprise.', play: 'Reproduzir vídeo', pause: 'Pausar vídeo', replay: 'Reproduzir novamente', restart: 'Reproduzir do início',
      playShort: 'Reproduzir', pauseShort: 'Pausar', replayShort: 'Repetir',
      soundOn: 'Ativar som', soundOff: 'Desativar som', progress: 'Progresso do vídeo', time: '{current} de {duration}',
      loading: 'A carregar vídeo…', error: 'Não foi possível carregar o vídeo. Prima «Reproduzir» para tentar novamente.',
      blocked: 'A reprodução está em pausa. Prima «Reproduzir» para começar.', ended: 'O vídeo terminou. Pode reproduzi-lo novamente.'
    },
    es: {
      video: 'Animación del logotipo de Aureon Enterprise.', play: 'Reproducir vídeo', pause: 'Pausar vídeo', replay: 'Volver a reproducir', restart: 'Reproducir desde el inicio',
      playShort: 'Reproducir', pauseShort: 'Pausar', replayShort: 'Repetir',
      soundOn: 'Activar sonido', soundOff: 'Silenciar vídeo', progress: 'Progreso del vídeo', time: '{current} de {duration}',
      loading: 'Cargando vídeo…', error: 'No se ha podido cargar el vídeo. Pulsa «Reproducir» para intentarlo de nuevo.',
      blocked: 'La reproducción está en pausa. Pulsa «Reproducir» para empezar.', ended: 'El vídeo ha terminado. Puedes volver a reproducirlo.'
    }
  };

  document.querySelectorAll('[data-brand-film]').forEach(section => {
    const video = section.querySelector('[data-film-video]');
    const toggle = section.querySelector('[data-film-toggle]');
    if (!video || !toggle) return; // Leave the native video fallback intact.

    const sound = section.querySelector('[data-film-sound]');
    const restart = section.querySelector('[data-film-restart]');
    const controls = section.querySelector('[data-film-controls]');
    const progress = section.querySelector('[data-film-progress]');
    const time = section.querySelector('[data-film-time]');
    const status = section.querySelector('[data-film-status]');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mobile = window.matchMedia('(max-width: 767px)');
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const listeners = new AbortController();
    const nativeControls = video.controls;
    const controlsWereHidden = controls?.hidden;
    const originalSource = video.getAttribute('src');
    const sources = Array.from(video.querySelectorAll('source')).map(node => ({ node, desktop: node.dataset.src || node.getAttribute('src'), mobile: node.dataset.mobileSrc }));
    let visible = false;
    let nearby = false;
    let activePage = true;
    let userPaused = false;
    let manualIntent = false;
    let autoplayBlocked = false;
    let finished = false;
    let failed = false;
    let sourceLoaded = false;
    let loading = false;
    let restartPending = false;
    let generation = 0;
    let pendingPlay = null;
    let statusKey = '';
    let alive = true;
    let lastSaveData = Boolean(connection?.saveData);
    let visibilityObserver;
    let nearbyObserver;

    const on = (target, name, handler, options = {}) => target?.addEventListener?.(name, handler, { ...options, signal: listeners.signal });
    const t = key => (copy[document.documentElement.lang.split('-')[0]] || copy.en)[key];
    const formatTime = value => {
      const seconds = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    };
    const canAutoplay = () => !reducedMotion.matches && !connection?.saveData && !autoplayBlocked && video.muted;
    const shouldPlay = () => alive && activePage && !document.hidden && visible && !userPaused && !finished && !failed && (manualIntent || canAutoplay());

    function label(button, selector, text, visibleText = text) {
      if (!button) return;
      button.setAttribute('aria-label', text);
      button.setAttribute('title', text);
      button.removeAttribute('aria-pressed'); // The accessible name describes the next action.
      const span = button.querySelector(selector);
      if (span) span.textContent = visibleText;
      else {
        const textNodes = Array.from(button.childNodes).filter(node => node.nodeType === 3 && node.textContent.trim());
        if (textNodes.length) {
          textNodes[0].textContent = visibleText;
          textNodes.slice(1).forEach(node => { node.textContent = ''; });
        } else if (!button.children.length) button.textContent = visibleText;
      }
    }

    function render() {
      if (!alive) return;
      const playing = !video.paused && !video.ended && !finished && !failed;
      const intending = playing || pendingPlay !== null;
      const state = failed ? 'error' : loading && intending ? 'loading' : playing ? 'playing' : finished ? 'ended' : sourceLoaded ? 'paused' : 'idle';
      section.dataset.filmState = state;
      section.classList.toggle('is-playing', playing);
      section.classList.toggle('is-muted', video.muted);
      section.classList.toggle('is-loading', state === 'loading');
      section.classList.toggle('has-film-error', failed);
      const action = intending ? 'pause' : finished ? 'replay' : 'play';
      label(toggle, '[data-film-toggle-label]', t(action), t(`${action}Short`));
      label(sound, '[data-film-sound-label]', t(video.muted ? 'soundOn' : 'soundOff'));
      label(restart, '[data-film-restart-label]', t('restart'));
      video.setAttribute('aria-label', t('video'));
      const duration = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration : Math.max(0, Number(video.dataset.duration) || 0);
      const current = Math.min(duration || Infinity, Math.max(0, video.currentTime || 0));
      if (progress) {
        progress.max = duration || 1;
        progress.value = duration ? current : 0;
        progress.setAttribute('aria-label', t('progress'));
        progress.setAttribute('aria-valuetext', t('time').replace('{current}', formatTime(current)).replace('{duration}', formatTime(duration)));
      }
      const clock = `${formatTime(current)} / ${formatTime(duration)}`;
      if (time && time.textContent !== clock) time.textContent = clock;
      const announcement = statusKey ? t(statusKey) : '';
      if (status && status.textContent !== announcement) status.textContent = announcement;
    }

    function pause() {
      generation += 1;
      pendingPlay = null;
      loading = false;
      video.pause();
      if (statusKey === 'loading') statusKey = '';
      render();
    }

    function mediaError() {
      if (!alive || failed) return;
      failed = true;
      manualIntent = false;
      pause();
      sourceLoaded = false;
      // Empty the failed resource to reveal the original poster, without retrying in a loop.
      video.removeAttribute('src');
      sources.forEach(({ node }) => node.removeAttribute('src'));
      video.preload = 'none';
      try { video.load(); } catch { /* The poster and retry control remain available. */ }
      statusKey = 'error';
      render();
    }

    function loadSource() {
      if (sourceLoaded) return true;
      if (failed) return false;
      const desktop = video.dataset.src || originalSource;
      const selected = mobile.matches ? video.dataset.mobileSrc || desktop : desktop;
      let available = Boolean(selected);
      if (selected) video.setAttribute('src', selected);
      else sources.forEach(source => {
        const url = mobile.matches ? source.mobile || source.desktop : source.desktop;
        if (url) { source.node.setAttribute('src', url); available = true; }
      });
      if (!available) { mediaError(); return false; }
      sourceLoaded = true;
      video.preload = 'metadata';
      try { video.load(); } catch { mediaError(); return false; }
      return true;
    }

    function play() {
      if (!shouldPlay()) { pause(); return; }
      if (pendingPlay !== null || (!video.paused && !video.ended)) return;
      if (!loadSource()) return;
      const attempt = ++generation;
      pendingPlay = attempt;
      loading = true;
      statusKey = 'loading';
      render();
      let result;
      try { result = video.play(); } catch (error) { rejected(error); return; }
      Promise.resolve(result).then(() => {
        if (!alive) return;
        if (attempt !== generation) { if (!shouldPlay()) video.pause(); return; }
        pendingPlay = null;
        loading = false;
        statusKey = '';
        if (!shouldPlay()) pause(); else render();
      }, rejected);
      function rejected(error) {
        if (!alive || attempt !== generation) return;
        pendingPlay = null;
        loading = false;
        if (video.error || error?.name === 'NotSupportedError') { mediaError(); return; }
        autoplayBlocked = true;
        manualIntent = false;
        video.pause();
        statusKey = 'blocked';
        render();
      }
    }

    function syncPlayback() {
      if (!alive) return;
      if (nearby && activePage && !document.hidden && !reducedMotion.matches && !connection?.saveData && !failed) loadSource();
      if (shouldPlay()) play(); else pause();
    }

    function seekStart() {
      try { video.currentTime = 0; restartPending = false; } catch { restartPending = true; }
    }

    function manualPlay(fromStart = false) {
      pause();
      const replay = fromStart || finished || video.ended;
      finished = false;
      failed = false;
      userPaused = false;
      manualIntent = true;
      autoplayBlocked = false;
      statusKey = '';
      if (!loadSource()) return;
      if (replay) seekStart();
      syncPlayback();
    }

    function measureVisibility() {
      const rect = section.getBoundingClientRect();
      const height = window.innerHeight || document.documentElement.clientHeight;
      nearby = rect.bottom > -320 && rect.top < height + 320;
      const overlap = Math.max(0, Math.min(rect.bottom, height) - Math.max(rect.top, 0));
      visible = overlap > 0 && overlap / Math.min(rect.height || 1, height) >= .15;
      syncPlayback();
    }

    on(toggle, 'click', () => {
      if (pendingPlay !== null || (!video.paused && !video.ended)) {
        userPaused = true;
        manualIntent = false;
        pause();
      } else manualPlay();
    });
    on(restart, 'click', () => manualPlay(true));
    on(sound, 'click', () => {
      video.muted = !video.muted;
      if (!video.paused && !video.muted) manualIntent = true;
      render();
    });
    ['timeupdate', 'durationchange', 'seeking', 'seeked', 'volumechange', 'pause', 'canplay'].forEach(name => on(video, name, render));
    on(video, 'loadedmetadata', () => { if (restartPending) seekStart(); render(); });
    on(video, 'play', () => { if (!shouldPlay()) pause(); else render(); });
    on(video, 'playing', () => {
      if (!shouldPlay()) { pause(); return; }
      pendingPlay = null;
      loading = false;
      statusKey = '';
      render();
    });
    on(video, 'waiting', () => { if (shouldPlay()) { loading = true; render(); } });
    on(video, 'ended', () => {
      finished = true;
      userPaused = true;
      manualIntent = false;
      pause();
      statusKey = 'ended';
      render();
    });
    on(video, 'error', () => { if (sourceLoaded) mediaError(); });
    on(document, 'aureon:languagechange', render);
    on(document, 'visibilitychange', syncPlayback);
    on(window, 'pagehide', () => { activePage = false; pause(); });
    on(window, 'pageshow', () => { activePage = true; measureVisibility(); });
    const preferencesChanged = () => {
      if (reducedMotion.matches) manualIntent = false;
      syncPlayback();
    };
    if (reducedMotion.addEventListener) on(reducedMotion, 'change', preferencesChanged);
    else reducedMotion.addListener?.(preferencesChanged);
    on(connection, 'change', () => {
      const saveData = Boolean(connection.saveData);
      if (saveData && !lastSaveData) manualIntent = false;
      lastSaveData = saveData;
      syncPlayback();
    });
    if ('IntersectionObserver' in window) {
      visibilityObserver = new IntersectionObserver(entries => {
        const entry = entries[entries.length - 1];
        visible = entry.isIntersecting && entry.intersectionRatio >= .15;
        syncPlayback();
      }, { threshold: [0, .15] });
      nearbyObserver = new IntersectionObserver(entries => {
        nearby = entries[entries.length - 1].isIntersecting;
        syncPlayback();
      }, { rootMargin: '320px 0px' });
      visibilityObserver.observe(section);
      nearbyObserver.observe(section);
    } else {
      on(window, 'scroll', measureVisibility, { passive: true });
      on(window, 'resize', measureVisibility, { passive: true });
      measureVisibility();
    }
    on(section, 'aureon:filmdestroy', () => {
      alive = false;
      generation += 1;
      video.pause();
      visibilityObserver?.disconnect();
      nearbyObserver?.disconnect();
      reducedMotion.removeListener?.(preferencesChanged);
      listeners.abort();
      video.controls = nativeControls;
      if (controls) controls.hidden = controlsWereHidden;
      delete section.dataset.filmEnhanced;
    }, { once: true });

    if (status) { status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); }
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.autoplay = false;
    video.loop = false;
    video.controls = false;
    if (controls) controls.hidden = false;
    section.dataset.filmEnhanced = 'true';
    render();
  });
})();
