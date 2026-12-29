// Loaded before first paint to avoid theme flash.
(() => {
  const KEY = "immortal-theme";
  const root = document.documentElement;
  const system = window.matchMedia("(prefers-color-scheme: light)");

  let chosen = null;
  try {
    chosen = localStorage.getItem(KEY);
  } catch {}
  if (chosen !== "light" && chosen !== "dark") chosen = null;

  function apply() {
    const theme = chosen ?? (system.matches ? "light" : "dark");
    root.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "light" ? "#fcfcfb" : "#0a0a0c");
    const label = theme === "light" ? "Switch to dark theme" : "Switch to light theme";
    for (const button of document.querySelectorAll("[data-theme-toggle]")) {
      button.hidden = false;
      button.setAttribute("aria-label", label);
      button.title = label;
    }
  }

  apply();
  // Safari before 14 only implements the deprecated addListener.
  if (system.addEventListener) system.addEventListener("change", apply);
  else if (system.addListener) system.addListener(apply);
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY) return;
    chosen = event.newValue === "light" || event.newValue === "dark" ? event.newValue : null;
    apply();
  });

  document.addEventListener("DOMContentLoaded", () => {
    apply();
    for (const button of document.querySelectorAll("[data-theme-toggle]")) {
      button.addEventListener("click", () => {
        chosen = root.dataset.theme === "light" ? "dark" : "light";
        try {
          localStorage.setItem(KEY, chosen);
        } catch {}
        apply();
      });
    }
  });
})();
