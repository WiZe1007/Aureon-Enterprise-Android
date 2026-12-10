(() => {
  // Every document starts dark. The button changes only the current page.
  // Extensions may write data-theme; Aureon owns a separate attribute.
  const theme = 'dark';
  document.documentElement.dataset.aureonTheme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#050505');
})();
