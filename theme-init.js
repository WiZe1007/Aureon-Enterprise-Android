(() => {
  let theme = 'dark';
  try {
    // Only an explicit choice recorded by the current theme button overrides
    // the default. Older website/CRM preferences are intentionally ignored.
    const saved = localStorage.getItem('aureon-theme-choice');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch { /* Theme switching still works when browser storage is unavailable. */ }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f5ef' : '#050505');
})();
