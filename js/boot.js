// Runs before the app. Opening the app with ?safe=1 (or #safe) goes to the rescue page instead, which starts nothing.
if (/[?&]safe(=|&|$)/.test(location.search) || location.hash === "#safe") {
  location.replace(new URL("safe.html", location.href).href);
}
// Light / dark choice from Settings, applied before the page is drawn (no white flash in dark mode).
try {
  const theme = localStorage.getItem("friend-theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch { /* no storage: follow the phone */ }
