(() => {
  // The website and platform share a preference written only by their buttons.
  const key = 'aureon-theme-choice';
  const root = document.documentElement;
  const toggles = Array.from(document.querySelectorAll('[data-theme-toggle]'));
  const labels = {
    en: { light: 'Switch to light theme', dark: 'Switch to dark theme' },
    ru: { light: 'Включить светлую тему', dark: 'Включить тёмную тему' },
    uk: { light: 'Увімкнути світлу тему', dark: 'Увімкнути темну тему' },
    pt: { light: 'Ativar tema claro', dark: 'Ativar tema escuro' },
    es: { light: 'Activar tema claro', dark: 'Activar tema oscuro' }
  };
  const valid = theme => theme === 'light' || theme === 'dark';
  let current = null;

  function readTheme(fallback = 'dark') {
    try {
      const saved = localStorage.getItem(key);
      return valid(saved) ? saved : fallback;
    } catch { return fallback; }
  }

  function updateControls() {
    const language = root.lang.split('-')[0].toLowerCase();
    const label = (labels[language] || labels.en)[current === 'light' ? 'dark' : 'light'];
    toggles.forEach(button => {
      button.removeAttribute('aria-pressed');
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
    });
  }

  function applyTheme(next, persist = false) {
    const theme = valid(next) ? next : 'dark';
    const changed = current !== theme;
    current = theme;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f5ef' : '#050505');
    document.querySelectorAll('img[data-theme-dark-src][data-theme-light-src]').forEach(image => {
      const source = theme === 'light' ? image.dataset.themeLightSrc : image.dataset.themeDarkSrc;
      if (source && image.getAttribute('src') !== source) image.setAttribute('src', source);
    });
    if (persist) {
      try { localStorage.setItem(key, theme); } catch { /* The visible choice remains usable without persistence. */ }
    }
    updateControls();
    if (changed) document.dispatchEvent(new CustomEvent('aureon:themechange', { detail: { theme }, bubbles: true }));
  }

  toggles.forEach(button => button.addEventListener('click', () => applyTheme(current === 'light' ? 'dark' : 'light', true)));
  document.addEventListener('aureon:languagechange', updateControls);
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    try { if (event.storageArea && event.storageArea !== localStorage) return; } catch { return; }
    applyTheme(valid(event.newValue) ? event.newValue : 'dark');
  });
  window.addEventListener('pageshow', () => applyTheme(readTheme(current || 'dark')));
  applyTheme(readTheme());
})();
