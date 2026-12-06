// Runs before the app. Opening the app with ?safe=1 (or #safe) goes to the rescue page instead, which starts nothing.
if (/[?&]safe(=|&|$)/.test(location.search) || location.hash === "#safe") {
  location.replace(new URL("safe.html", location.href).href);
}
