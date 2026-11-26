/* Apply the theme before styles load to avoid a flash of the wrong colors. */
(function initializeTheme() {
  'use strict';

  const storageKey = 'contacthub-theme';
  const systemPreference = window.matchMedia('(prefers-color-scheme: dark)');
  let savedTheme = null;

  function readSavedTheme() {
    try {
      const value = localStorage.getItem(storageKey);
      return value === 'dark' || value === 'light' ? value : null;
    } catch {
      return null;
    }
  }

  function applyTheme() {
    const theme = savedTheme || (systemPreference.matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'dark' ? '#0f172a' : '#7c3aed';
    const toggle = document.getElementById('themeToggleBtn');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(theme === 'dark'));
      toggle.title = `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`;
    }
  }

  savedTheme = readSavedTheme();
  applyTheme();

  systemPreference.addEventListener('change', () => {
    if (!savedTheme) applyTheme();
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) {
      savedTheme = readSavedTheme();
      applyTheme();
    }
  });
  document.addEventListener('DOMContentLoaded', () => {
    applyTheme();
    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      savedTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      // Switching still works when browser storage is full or unavailable.
      try { localStorage.setItem(storageKey, savedTheme); } catch { /* Keep this session's choice. */ }
    });
  }, { once: true });
})();
