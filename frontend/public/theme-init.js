// Apply the saved theme before first paint to avoid a flash.
// A separate file (not an inline script) so the Content Security Policy can forbid inline scripts.
try {
  const t = localStorage.getItem('lab.theme')
  const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  if (dark) document.documentElement.classList.add('dark')
} catch {
  /* storage blocked: keep the light theme */
}
