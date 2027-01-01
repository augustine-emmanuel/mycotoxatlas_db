/**
 * shell.js — Single source of truth for auth state, theme, and auth UI.
 *
 * Load order on ALL pages (public and app):
 *   <script src="api.js"></script>      <!-- defines Auth, API, API_BASE -->
 *   <script src="js/shell.js"></script> <!-- this file -->
 *   then page-specific scripts
 *
 * What this file owns:
 *   - MTA.theme    : init and toggle, deduplicates nav.js / public-nav.js / main.js
 *   - MTA.auth     : thin wrapper over Auth from api.js
 *   - MTA.syncAuthUI(user) : renders the correct auth chip on BOTH page types
 *
 * What this file does NOT own:
 *   - nav.js sidebar/topbar HTML (internal app pages only)
 *   - public-nav.js login modal / _buildPublicNav() (index.html only)
 *   - page-level data loading
 *
 * Regression prevention: any auth/theme UI bug fix goes here and applies everywhere.
 */

(function (window) {
  'use strict';

  /* ── 1. THEME ──────────────────────────────────────────────────────── */
  const THEME_KEY = 'mta_theme';

  const _moonSVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const _sunSVG  = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

  function _applyTheme(theme) {
    var t = (theme === 'light') ? 'light' : 'dark';
    document.documentElement.className = t;
    localStorage.setItem(THEME_KEY, t);
    var icon  = (t === 'dark') ? _sunSVG : _moonSVG;
    var label = (t === 'dark') ? 'Switch to light mode' : 'Switch to dark mode';
    document.querySelectorAll(
      '.topbar-theme-btn, .landing-theme-btn, #theme-toggle, [data-mta-theme-btn]'
    ).forEach(function (btn) {
      btn.innerHTML = icon;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }

  function _initTheme() {
    _applyTheme(localStorage.getItem(THEME_KEY) || 'light');
    document.querySelectorAll(
      '.topbar-theme-btn, .landing-theme-btn, #theme-toggle, [data-mta-theme-btn]'
    ).forEach(function (btn) {
      if (btn.dataset.mtaThemeWired) return;  // prevent double-bind
      btn.dataset.mtaThemeWired = '1';
      btn.addEventListener('click', function () {
        _applyTheme(document.documentElement.className === 'dark' ? 'light' : 'dark');
      });
    });
  }

  // Expose so nav.js / main.js can skip their own duplicate init
  window._applyTheme = _applyTheme;
  window._initTheme  = _initTheme;


  /* ── 2. AUTH CHIP (shared between public and app pages) ───────────── */
  // On public pages: targets #auth-entry (a plain <a> that gets replaced)
  // On app pages:    targets #user-chip-wrap (already handled by nav.js _renderUserChip)
  //                 — we skip if nav.js is going to handle it

  var _chipOutsideWired = false;

  function _chipDropdownHTML(user) {
    var isAdmin    = ['admin', 'superadmin'].includes(user.role);
    var isReviewer = user.role === 'reviewer';
    var adminRow   = (isAdmin || isReviewer)
      ? '<a class="udd-item" href="admin.html">' + (isAdmin ? 'Admin Panel' : 'Moderation Queue') + '</a>'
      : '';
    return '<a class="udd-item" href="dashboard.html">Dashboard</a>' +
           '<a class="udd-item" href="profile.html">My Profile</a>' +
           '<a class="udd-item" href="studies.html">My Studies</a>' +
           adminRow +
           '<div class="udd-divider"></div>' +
           '<a class="udd-item" href="index.html">Public Homepage</a>' +
           '<div class="udd-divider"></div>' +
           '<button class="udd-item danger" id="mta-chip-signout">Sign Out</button>';
  }

  /* ── Public nav rebuild (logged-in users on public pages) ────────── */
  function _buildLoggedInPublicNav(user) {
    const nav = document.querySelector('.shell-nav-links');
    if (!nav) return; // not a public page

    const cur      = location.pathname.split('/').pop() || 'index.html';
    const isAdmin  = user && ['admin','superadmin'].includes(user.role);
    const isReviewer = user && user.role === 'reviewer';

    function link(href, label) {
      var active = cur === href ? ' aria-current="page"' : '';
      return '<a class="shell-nav-link" href="' + href + '"' + active + '>' + label + '</a>';
    }

    var chevron = '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M2 3.5l3 3 3-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    function drop(id, label, items) {
      var activeItems = items.filter(function(i){ return cur === i.href; });
      var isActive = activeItems.length > 0;
      return '<div class="shell-drop-wrap' + (isActive ? ' active' : '') + '" id="' + id + '">' +
        '<button class="shell-nav-link shell-drop-btn' + (isActive ? ' active' : '') + '" type="button" aria-haspopup="true" aria-expanded="false">' +
          label + ' ' + chevron +
        '</button>' +
        '<div class="shell-dropdown" role="menu">' +
          items.map(function(i){
            // Check if target exists, default to empty string if it doesn't
            var targetAttr = i.target ? ' target="' + i.target + '" rel="noopener"' : '';
            
            // Injected targetAttr into the <a> tag
            return '<a class="shell-dd-item" href="' + i.href + '"' + targetAttr + ' role="menuitem">' + i.label + '</a>';
          }).join('') +
        '</div></div>';
    }

    // function drop(id, label, items) {
    //   var activeItems = items.filter(function(i){ return cur === i.href; });
    //   var isActive = activeItems.length > 0;
    //   return '<div class="shell-drop-wrap' + (isActive ? ' active' : '') + '" id="' + id + '">' +
    //     '<button class="shell-nav-link shell-drop-btn' + (isActive ? ' active' : '') + '" type="button" aria-haspopup="true" aria-expanded="false">' +
    //       label + ' ' + chevron +
    //     '</button>' +
    //     '<div class="shell-dropdown" role="menu">' +
    //       items.map(function(i){
    //         return '<a class="shell-dd-item" href="' + i.href + '" role="menuitem">' + i.label + '</a>';
    //       }).join('') +
    //     '</div></div>';
    // }

    var adminLink = (isAdmin || isReviewer)
      ? link('admin.html', isAdmin ? 'Admin' : 'Moderation')
      : '';

    nav.innerHTML =
      link('index.html',     'Home') +
      link('dashboard.html', 'Dashboard') +
      drop('shell-drop-data', 'Data', [
        { href: 'explore.html',  label: 'Explore DB' },
        { href: 'submit.html',   label: 'Submit Data' },
        { href: 'map.html',      label: 'Regulatory Map' },
        { href: 'studies.html',  label: 'My Studies' },
      ]) +
      drop('shell-drop-tools', 'Tools', [
        { href: 'risk_assessment_standalone.html', label: 'Risk Assessment', target: '_blank' },
      ]) +
      drop('shell-drop-about', 'About', [
        { href: 'about.html',   label: 'About MTA' },
        { href: 'contact.html', label: 'Contact' },
      ]) +
      adminLink;

    // Use the same predictable interaction model as the internal navigation.
    nav.querySelectorAll('.shell-drop-wrap').forEach(function (wrap) {
      var btn = wrap.querySelector('.shell-drop-btn');
      if (!btn) return;
      var timer;
      function closeAll() {
        nav.querySelectorAll('.shell-drop-wrap').forEach(function (item) {
          item.classList.remove('open', 'opens-left');
          var trigger = item.querySelector('.shell-drop-btn');
          if (trigger) trigger.setAttribute('aria-expanded', 'false');
        });
      }
      function open() {
        closeAll();
        wrap.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
        var menu = wrap.querySelector('.shell-dropdown');
        if (menu && wrap.getBoundingClientRect().left + Math.max(menu.scrollWidth, 200) > window.innerWidth - 12) {
          wrap.classList.add('opens-left');
        }
      }
      wrap.addEventListener('pointerenter', function (event) {
        if (event.pointerType === 'touch' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
        clearTimeout(timer);
        open();
      });
      wrap.addEventListener('pointerleave', function (event) {
        if (event.pointerType === 'touch') return;
        timer = setTimeout(function () {
          if (!wrap.contains(document.activeElement)) {
            wrap.classList.remove('open', 'opens-left');
            btn.setAttribute('aria-expanded', 'false');
          }
        }, 180);
      });
      wrap.addEventListener('focusin', function () { clearTimeout(timer); });
      wrap.addEventListener('focusout', function () {
        window.setTimeout(function () {
          if (!wrap.contains(document.activeElement) && !wrap.matches(':hover')) {
            wrap.classList.remove('open', 'opens-left');
            btn.setAttribute('aria-expanded', 'false');
          }
        }, 0);
      });
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        if (wrap.classList.contains('open')) closeAll();
        else open();
      });
      btn.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') { event.preventDefault(); closeAll(); btn.focus(); }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          open();
          var first = wrap.querySelector('[role="menuitem"]');
          if (first) first.focus();
        }
      });
      wrap.addEventListener('keydown', function (event) {
        var items = Array.prototype.slice.call(wrap.querySelectorAll('[role="menuitem"]'));
        var index = items.indexOf(document.activeElement);
        if (event.key === 'Escape') { event.preventDefault(); closeAll(); btn.focus(); }
        if (event.key === 'ArrowDown' && items.length) { event.preventDefault(); items[(index + 1) % items.length].focus(); }
        if (event.key === 'ArrowUp' && items.length) { event.preventDefault(); items[(index - 1 + items.length) % items.length].focus(); }
        if (event.key === 'Home' && items.length) { event.preventDefault(); items[0].focus(); }
        if (event.key === 'End' && items.length) { event.preventDefault(); items[items.length - 1].focus(); }
      });
    });
    document.addEventListener('click', function (event) {
      if (!nav.contains(event.target)) {
        nav.querySelectorAll('.shell-drop-wrap').forEach(function (wrap) {
          wrap.classList.remove('open', 'opens-left');
          var btn = wrap.querySelector('.shell-drop-btn');
          if (btn) btn.setAttribute('aria-expanded', 'false');
        });
      }
    });

  }

  /* ── Guest nav (consistent across all public pages) ────────────── */
  function _buildGuestPublicNav(user) {
    // Guest state is already handled by the HTML #auth-entry link.
    // This ensures the nav links themselves stay in guest mode
    // (no Dashboard link, no Data group with My Studies).
    var nav = document.querySelector('.shell-nav-links');
    if (!nav) return;
    // Only reset if we previously injected logged-in nav
    if (nav.querySelector('.shell-drop-wrap[id="shell-drop-data"]')) {
      // Restore original public nav structure via public-nav.js if available
      if (typeof _buildPublicNav === 'function') _buildPublicNav();
    }
  }

  /**
   * syncAuthUI(user) — render the correct auth state in the header.
   *
   * Handles two HTML patterns:
   *  A) #auth-entry  — a plain link used on all simple public pages
   *  B) #user-chip-wrap — the app pages container (nav.js also handles this;
   *     shell.js only touches it if nav.js hasn't run yet)
   */
  function syncAuthUI(user) {
    // Pattern A: public pages with a simple #auth-entry link
    var entry = document.getElementById('auth-entry');
    if (entry) {
      if (!user) {
        // Guest state — ensure public nav is in guest mode
        _buildGuestPublicNav();
        // Restore to sign-in link (handles the case where chip was previously injected)
        if (entry.id !== 'auth-entry' || entry.tagName !== 'A') {
          // It was replaced with a chip div — replace it back
          var link = document.createElement('a');
          link.className = 'btn btn-primary';
          link.id = 'auth-entry';
          link.href = 'login.html';
          link.textContent = 'Sign In';
          entry.parentNode.replaceChild(link, entry);
        } else {
          entry.href = 'login.html';
          entry.textContent = 'Sign In';
        }
      } else {
        // Logged-in on a public page — rebuild nav to match app nav
        _buildLoggedInPublicNav(user);

        var initials  = (user.full_name || user.email || '?')[0].toUpperCase();
        var firstName = (user.full_name || user.email || 'User').split(' ')[0];
        var chipHTML  =
          '<div class="user-chip-wrap" id="mta-auth-chip" style="position:relative;flex-shrink:0;">' +
            '<button class="user-chip-btn" id="mta-chip-btn" aria-haspopup="menu" aria-expanded="false">' +
              '<div class="user-avatar">' + initials + '</div>' +
              '<span class="user-chip-name">' + _esc(firstName) + '</span>' +
              '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true" style="opacity:.5"><polyline points="6,9 12,15 18,9"/></svg>' +
            '</button>' +
            '<div id="mta-chip-dd" class="user-chip-dropdown" role="menu">' +
              _chipDropdownHTML(user) +
            '</div>' +
          '</div>';
        entry.outerHTML = chipHTML;

        var btn = document.getElementById('mta-chip-btn');
        var dd  = document.getElementById('mta-chip-dd');
        if (btn && dd) {
          btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var open = dd.classList.toggle('open');
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
          });
        }
        var so = document.getElementById('mta-chip-signout');
        if (so) {
          so.addEventListener('click', function () {
            if (typeof Auth !== 'undefined') Auth.clear();
            window.location.href = 'index.html';
          });
        }
        if (!_chipOutsideWired) {
          _chipOutsideWired = true;
          document.addEventListener('click', function () {
            var d = document.getElementById('mta-chip-dd');
            var b = document.getElementById('mta-chip-btn');
            if (d) { d.classList.remove('open'); }
            if (b) { b.setAttribute('aria-expanded', 'false'); }
          });
        }
      }
    }

    // Pattern B: app pages — nav.js handles #user-chip-wrap via renderNav(),
    // so we do nothing here to avoid double-render.
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }


  /* ── 3. SIGN-IN LINK WIRING ────────────────────────────────────────── */
  // Intercept any "Sign In" link/button that goes to login.html
  // and save the current page as the return destination first.
  function _wireSignInLinks() {
    // Wire #auth-entry if it's still a plain link (not yet replaced with chip)
    function _intercept(el) {
      if (!el || el.dataset.mtaReturnWired) return;
      el.dataset.mtaReturnWired = '1';
      el.addEventListener('click', function(e) {
        var href = el.getAttribute('href') || '';
        if (href.includes('login.html') || href === 'login.html') {
          e.preventDefault();
          sessionStorage.setItem('mta_return_to', window.location.href);
          window.location.href = 'login.html';
        }
      });
    }
    // Wire immediately and re-check after DOM mutations (chip may replace the link)
    var entry = document.getElementById('auth-entry');
    if (entry) _intercept(entry);

    // Also wire any static "Sign In" / "Login" links in nav
    document.querySelectorAll('a[href="login.html"]').forEach(_intercept);
  }

  /* ── 3. PAGE BOOT ──────────────────────────────────────────────────── */
  function _boot() {
    _initTheme();
    var user = (typeof Auth !== 'undefined' && Auth.getUser) ? Auth.getUser() : null;
    syncAuthUI(user);
    _wireSignInLinks();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _boot);
  } else {
    _boot();
  }


  /* ── 4. PUBLIC API ─────────────────────────────────────────────────── */
  window.MTA = window.MTA || {};
  window.MTA.syncAuthUI        = syncAuthUI;
  window.MTA.applyTheme        = _applyTheme;
  window.syncPublicAuthEntry   = function () { syncAuthUI((typeof Auth !== 'undefined' && Auth.getUser) ? Auth.getUser() : null); };

}(window));
