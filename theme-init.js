(() => {
  let theme = 'dark';
  try {
    const saved = localStorage.getItem('aureon-site-theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch { /* Theme switching still works when browser storage is unavailable. */ }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f5ef' : '#050505');
})();
