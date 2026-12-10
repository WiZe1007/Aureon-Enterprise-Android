(() => {
  // Every document starts dark. The button changes only the current page.
  const theme = 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#090b0a');
})();
