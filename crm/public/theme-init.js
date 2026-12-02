(() => {
  let theme = 'dark';
  try { if (localStorage.getItem('aureon.crm.theme') === 'light') theme = 'light'; } catch { /* Storage is optional. */ }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f5ef' : '#090b0a');
})();
