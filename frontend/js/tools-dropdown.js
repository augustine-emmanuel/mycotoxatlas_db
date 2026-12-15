/**
 * tools-dropdown.js
 * Wires up the Tools dropdown in the public shell nav.
 * Injected into every page that has class="shell-nav-links".
 * For internal pages the sidebar section is handled in nav.js directly.
 */
(function () {
  function init() {
    const menu     = document.getElementById('mta-tools-menu');
    const btn      = document.getElementById('mta-tools-btn');
    const dropdown = document.getElementById('mta-tools-dropdown');
    if (!menu || !btn || !dropdown) return;

    let closeTimer = null;

    function openMenu() {
      clearTimeout(closeTimer);
      dropdown.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => dropdown.classList.add('mta-open'));
    }

    function closeMenu() {
      dropdown.classList.remove('mta-open');
      btn.setAttribute('aria-expanded', 'false');
      closeTimer = setTimeout(() => { dropdown.hidden = true; }, 180);
    }

    // Hover — bridge gap prevents snap-close when cursor moves to dropdown
    menu.addEventListener('mouseenter', openMenu);
    menu.addEventListener('mouseleave', () => {
      closeTimer = setTimeout(closeMenu, 100);
    });

    // Click / tap toggle
    btn.addEventListener('click', () => {
      dropdown.hidden ? openMenu() : closeMenu();
    });

    // Close on outside click
    document.addEventListener('click', e => {
      if (!menu.contains(e.target)) closeMenu();
    });

    // Keyboard
    btn.addEventListener('keydown', e => {
      if (e.key === 'Escape') { closeMenu(); btn.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
        const first = dropdown.querySelector('a.mta-tools-item');
        if (first) first.focus();
      }
    });
    dropdown.addEventListener('keydown', e => {
      if (e.key === 'Escape') { closeMenu(); btn.focus(); }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
