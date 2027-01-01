/**
 * nav.js — Unified navigation for ALL pages (public + internal).
 *
 * Works with two HTML patterns:
 *   A) Public pages  (.shell-nav > .shell-nav-links) — index.html, about.html etc.
 *   B) Internal pages (.topbar  > .topbar-nav)       — dashboard.html, explore.html etc.
 *
 * Renders a shared institutional nav (Home · Explore · Contribute · Data ▾ · Resources ▾ · Tools ▾)
 * on every page. Guest users see Sign In instead of the user chip.
 * Admin / reviewer / moderator users see the Admin link in the chip dropdown
 * and in the Data dropdown.
 *
 * Sidebar and mobile drawer are only rendered on app-layout pages (internal).
 */

/* ─── SVG helpers ────────────────────────────────────────────────── */
var _SVG = {
  moon:    '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  sun:     '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>',
  dash:    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>',
  map:     '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="1,6 1,22 8,18 16,22 23,18 23,2 16,6 8,2"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>',
  explore: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  submit:  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  upload:  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17,8 12,3 7,8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
  studies: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14,2 14,8 20,8"/></svg>',
  profile: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  admin:   '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  home:    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9,22 9,12 15,12 15,22"/></svg>',
  signout: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16,17 21,12 16,7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
  chart:   '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="1" y="9" width="3" height="6" rx="1" fill="currentColor" opacity=".5"/><rect x="6" y="5" width="3" height="10" rx="1" fill="currentColor" opacity=".75"/><rect x="11" y="1" width="3" height="14" rx="1" fill="currentColor"/></svg>',
  info:    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  contact: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>',
  chevron: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="6,9 12,15 18,9"/></svg>',
  burger:  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>',
  colLeft: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="15,18 9,12 15,6"/></svg>',
  colRight:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="9,18 15,12 9,6"/></svg>',
  developer: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16,18 22,12 16,6"/><polyline points="8,6 2,12 8,18"/><line x1="14" y1="4" x2="10" y2="20"/></svg>',
};


/* ─── Helpers ────────────────────────────────────────────────────── */
function _esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function _getUser() {
  return (typeof Auth !== 'undefined' && Auth.getUser) ? Auth.getUser() : null;
}

function _signOut() {
  if (typeof Auth !== 'undefined') Auth.clear();
  window.location.href = 'index.html';
}


/* ─── Theme ──────────────────────────────────────────────────────── */
function _applyTheme(theme) {
  var t = (theme === 'light') ? 'light' : 'dark';
  document.documentElement.className = t;
  localStorage.setItem('mta_theme', t);
  var icon  = (t === 'dark') ? _SVG.sun  : _SVG.moon;
  var label = (t === 'dark') ? 'Switch to light mode' : 'Switch to dark mode';
  document.querySelectorAll(
    '.topbar-theme-btn, .landing-theme-btn, #theme-toggle, [data-mta-theme-btn]'
  ).forEach(function (btn) {
    btn.innerHTML = icon;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  });
}

window._applyTheme = _applyTheme;

function _initTheme() {
  _applyTheme(localStorage.getItem('mta_theme') || 'light');
  document.querySelectorAll(
    '.topbar-theme-btn, .landing-theme-btn, #theme-toggle, [data-mta-theme-btn]'
  ).forEach(function (btn) {
    if (btn.dataset.mtaThemeWired) return;
    btn.dataset.mtaThemeWired = '1';
    btn.addEventListener('click', function () {
      _applyTheme(document.documentElement.className === 'dark' ? 'light' : 'dark');
    });
  });
}

window._initTheme = _initTheme;


/* ─── Nav HTML builder ───────────────────────────────────────────── */
function _buildNavHTML(user, opts) {
  var cur = location.pathname.split('/').pop() || 'index.html';

  var isAdmin    = user && ['admin', 'superadmin'].includes(user.role);
  var isReviewer = user && ['reviewer', 'moderator'].includes(user.role);
  var isPriv     = isAdmin || isReviewer;

  var dataPages = ['search.html', 'explore.html', 'submit.html', 'map.html', 'studies.html'];
  var resourcePages = ['about.html', 'updates.html', 'api-docs.html', 'api-access.html', 'data-policy.html', 'contact.html'];
  var toolsPages = ['risk_assessment_standalone.html'];

  var dataActive = dataPages.includes(cur) ? ' active' : '';
  var resourcesActive = resourcePages.includes(cur) ? ' active' : '';
  var toolsActive = toolsPages.includes(cur) ? ' active' : '';

  function link(href, label) {
    var active  = (cur === href) ? ' active' : '';
    var curAttr = (cur === href) ? ' aria-current="page"' : '';
    return '<a class="' + opts.linkClass + active + '" href="' + href + '"' + curAttr + '>' + label + '</a>';
  }

  function drop(id, label, activeClass, items) {
    return (
      '<div class="' + opts.dropWrapClass + '" id="' + id + '">' +
        '<button class="' + opts.linkClass + ' ' + opts.dropBtnClass + activeClass + '" ' +
          'type="button" aria-haspopup="true" aria-expanded="false">' +
          label + ' ' + _SVG.chevron +
        '</button>' +
        '<div class="' + opts.dropClass + '" role="menu">' +
          items +
        '</div>' +
      '</div>'
    );
  }

  function ddItem(href, icon, label, target) {
    // Check if a target was provided, and format the attribute string
    var targetAttr = target ? ' target="' + target + '" rel="noopener noreferrer"' : '';
    
    return (
      '<a class="' + opts.dropItemClass + '" href="' + href + '"' + targetAttr + ' role="menuitem">' +
        icon + ' ' + label +
      '</a>'
    );
  }


  var adminLink = isPriv ? link('admin.html', isAdmin ? 'Administration' : 'Moderation') : '';

  return (
    link('index.html', 'Home') +
    link('explore.html', 'Explore') +
    link('submit.html', 'Contribute') +
    (user ? link('dashboard.html', 'Dashboard') : '') +

    drop('nav-drop-data', 'Data', dataActive,
      ddItem('search.html', _SVG.explore, 'Search records') +
      ddItem('explore.html', _SVG.explore, 'Browse the database') +
      ddItem('map.html', _SVG.map, 'Regulatory map') +
      (user ? ddItem('studies.html', _SVG.studies, 'My studies') : '')
    ) +

    drop('nav-drop-resources', 'Resources', resourcesActive,
      ddItem('about.html', _SVG.info, 'About the platform') +
      ddItem('updates.html', _SVG.info, 'Research updates') +
      ddItem('api-docs.html', _SVG.developer, 'API documentation') +
      ddItem('api-access.html', _SVG.developer, 'API access') +
      ddItem('data-policy.html', _SVG.info, 'Data policy') +
      ddItem('contact.html', _SVG.contact, 'Contact')
    ) +

    drop('nav-drop-tools', 'Tools', toolsActive,
      ddItem('risk_assessment_standalone.html', _SVG.chart, 'Risk assessment', '_blank')
    ) +
    adminLink
  );
}


/* ─── Dropdown wiring ────────────────────────────────────────────── */
// Always called with the specific container AFTER innerHTML has been set.
function _wireDropdowns(container) {
  var dropSel = '.shell-drop-wrap, .topbar-drop-wrap';

  function closeAll(returnFocus) {
    container.querySelectorAll(dropSel).forEach(function (wrap) {
      var btn = wrap.querySelector('[aria-expanded]');
      var wasOpen = wrap.classList.contains('open');
      wrap.classList.remove('open', 'opens-left');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      if (returnFocus && wasOpen && btn) btn.focus();
    });
  }

  function open(wrap, btn) {
    closeAll(false);
    wrap.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    // Keep the complete menu inside the viewport rather than centring it
    // beyond either edge of the navigation bar.
    wrap.classList.remove('opens-left');
    var menu = wrap.querySelector('.topbar-dropdown, .shell-dropdown');
    if (menu) {
      var rect = wrap.getBoundingClientRect();
      var width = Math.min(Math.max(menu.scrollWidth, 200), window.innerWidth - 24);
      if (rect.left + width > window.innerWidth - 12) wrap.classList.add('opens-left');
    }
  }

  container.querySelectorAll(dropSel).forEach(function (wrap) {
    var btn = wrap.querySelector('[aria-haspopup]');
    if (!btn) return;
    var timer;

    wrap.addEventListener('pointerenter', function (event) {
      if (event.pointerType === 'touch' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
      clearTimeout(timer);
      open(wrap, btn);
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
      var isOpen = wrap.classList.contains('open');
      if (isOpen) closeAll(false);
      else open(wrap, btn);
    });

    btn.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); closeAll(true); }
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        if (event.key === 'ArrowDown') event.preventDefault();
        open(wrap, btn);
        if (event.key === 'ArrowDown') {
          var first = wrap.querySelector('[role="menuitem"]');
          if (first) first.focus();
        }
      }
    });

    wrap.addEventListener('keydown', function (event) {
      var items = Array.prototype.slice.call(wrap.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])'));
      var index = items.indexOf(document.activeElement);
      if (event.key === 'Escape') { event.preventDefault(); closeAll(true); }
      if (event.key === 'ArrowDown' && items.length) { event.preventDefault(); items[(index + 1) % items.length].focus(); }
      if (event.key === 'ArrowUp' && items.length) { event.preventDefault(); items[(index - 1 + items.length) % items.length].focus(); }
      if (event.key === 'Home' && items.length) { event.preventDefault(); items[0].focus(); }
      if (event.key === 'End' && items.length) { event.preventDefault(); items[items.length - 1].focus(); }
    });
  });

  document.addEventListener('click', function (event) {
    if (!container.contains(event.target)) closeAll(false);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeAll(true);
  });
}

/* ─── User chip ──────────────────────────────────────────────────── */
function _buildChipDropdownHTML(user) {
  var isAdmin    = user && ['admin', 'superadmin'].includes(user.role);
  var isReviewer = user && ['reviewer', 'moderator'].includes(user.role);
  var adminRow   = (isAdmin || isReviewer)
    ? '<a class="udd-item" href="admin.html">' + _SVG.admin + (isAdmin ? ' Admin Panel' : ' Moderation Queue') + '</a>'
    : '';
  return (
    '<a class="udd-item" href="dashboard.html">' + _SVG.dash    + ' Dashboard</a>' +
    '<a class="udd-item" href="profile.html">'   + _SVG.profile + ' My Profile</a>' +
    '<a class="udd-item" href="studies.html">'   + _SVG.studies + ' My Studies</a>' +
    adminRow +
    '<div class="udd-divider"></div>' +
    '<a class="udd-item" href="index.html">'     + _SVG.home    + ' Public Homepage</a>' +
    '<div class="udd-divider"></div>' +
    '<button class="udd-item danger" id="nav-chip-signout">' + _SVG.signout + ' Sign Out</button>'
  );
}

function _renderUserChip(user) {
  var wrap = document.getElementById('user-chip-wrap');

  // Public pages: #auth-entry is a plain link — replace with chip wrap if logged in
  if (!wrap) {
    var entry = document.getElementById('auth-entry');
    if (entry) {
      if (!user) {
        entry.href = 'login.html';
        entry.textContent = 'Sign In';
        return;
      }
      var div = document.createElement('div');
      div.className = 'user-chip-wrap';
      div.id = 'user-chip-wrap';
      entry.parentNode.replaceChild(div, entry);
      wrap = div;
    }
  }

  if (!wrap) return;

  if (!user) {
    wrap.innerHTML = '<a class="btn btn-primary btn-sm" href="login.html">Sign In</a>';
    return;
  }

  var initials  = (user.full_name || user.email || '?')[0].toUpperCase();
  var firstName = (user.full_name || user.email || 'User').split(' ')[0];

  wrap.innerHTML =
    '<button class="user-chip-btn" id="user-chip-btn" aria-haspopup="menu" aria-expanded="false">' +
      '<div class="user-avatar">' + initials + '</div>' +
      '<span class="user-chip-name">' + _esc(firstName) + '</span>' +
      _SVG.chevron +
    '</button>' +
    '<div class="user-chip-dropdown" id="user-chip-dropdown" role="menu">' +
      _buildChipDropdownHTML(user) +
    '</div>';

  // Event delegation on wrap — avoids getElementById timing issues
  wrap.addEventListener('click', function (e) {
    var signoutBtn = e.target.closest('#nav-chip-signout');
    var chipBtn    = e.target.closest('#user-chip-btn');

    if (signoutBtn) {
      e.preventDefault();
      _signOut();
      return;
    }

    if (chipBtn) {
      e.stopPropagation();
      var dd = document.getElementById('user-chip-dropdown');
      if (!dd) return;
      var open = dd.classList.toggle('open');
      chipBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  });

  var chipBtn = document.getElementById('user-chip-btn');
  var chipMenu = document.getElementById('user-chip-dropdown');
  if (chipBtn && chipMenu) {
    chipBtn.setAttribute('aria-controls', 'user-chip-dropdown');
    chipBtn.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        chipMenu.classList.add('open');
        chipBtn.setAttribute('aria-expanded', 'true');
        var first = chipMenu.querySelector('.udd-item');
        if (first) first.focus();
      }
      if (event.key === 'Escape') {
        chipMenu.classList.remove('open');
        chipBtn.setAttribute('aria-expanded', 'false');
      }
    });
    chipMenu.addEventListener('keydown', function (event) {
      var items = Array.prototype.slice.call(chipMenu.querySelectorAll('.udd-item'));
      var index = items.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        chipMenu.classList.remove('open');
        chipBtn.setAttribute('aria-expanded', 'false');
        chipBtn.focus();
      }
      if (event.key === 'ArrowDown' && items.length) { event.preventDefault(); items[(index + 1) % items.length].focus(); }
      if (event.key === 'ArrowUp' && items.length) { event.preventDefault(); items[(index - 1 + items.length) % items.length].focus(); }
      if (event.key === 'Home' && items.length) { event.preventDefault(); items[0].focus(); }
      if (event.key === 'End' && items.length) { event.preventDefault(); items[items.length - 1].focus(); }
    });
  }

  // Close the account menu only when the interaction is genuinely outside it.
  if (!document.body.dataset.chipOutside) {
    document.body.dataset.chipOutside = '1';
    document.addEventListener('click', function (event) {
      var d = document.getElementById('user-chip-dropdown');
      var b = document.getElementById('user-chip-btn');
      if (d && !wrap.contains(event.target)) d.classList.remove('open');
      if (b && d && !wrap.contains(event.target)) b.setAttribute('aria-expanded', 'false');
    });
  }
}


/* ─── Sidebar HTML (internal pages only) ─────────────────────────── */
function _sidebarHTML(user) {
  var isAdmin    = user && ['admin', 'superadmin'].includes(user.role);
  var isReviewer = user && ['reviewer', 'moderator'].includes(user.role);
  var cur        = location.pathname.split('/').pop() || 'index.html';

  function navItem(href, icon, label, cls) {
    var active = (cur === href || (href.includes('#') && cur === href.split('#')[0])) ? ' active' : '';
    return (
      '<a class="nav-item' + active + (cls ? ' ' + cls : '') + '" href="' + href + '" data-label="' + label + '">' +
        icon + '<span>' + label + '</span>' +
      '</a>'
    );
  }

  return (
    '<div class="sidebar-section">' +
      '<div class="sidebar-label">Overview</div>' +
      navItem('dashboard.html', _SVG.dash,    'Dashboard') +
      navItem('map.html',       _SVG.map,     'Regulatory Map') +
    '</div>' +
    '<div class="sidebar-section">' +
      '<div class="sidebar-label">Data</div>' +
      navItem('search.html',              _SVG.explore, 'Search Records') +
      navItem('explore.html',             _SVG.explore, 'Explore DB') +
      navItem('submit.html',              _SVG.submit,  'Contribute Data') +
      navItem('submit.html#batch-upload', _SVG.upload,  'Bulk Import') +
      navItem('studies.html',             _SVG.studies, 'My Studies') +
    '</div>' +
    '<div class="sidebar-section">' +
      '<div class="sidebar-label">Resources</div>' +
      navItem('about.html', _SVG.info, 'About the Platform') +
      navItem('updates.html', _SVG.info, 'Research Updates') +
      navItem('api-docs.html', _SVG.developer, 'API Documentation') +
      navItem('data-policy.html', _SVG.info, 'Data Policy') +
    '</div>' +
    '<div class="sidebar-section">' +
      '<div class="sidebar-label">Tools</div>' +
      navItem('risk_assessment_standalone.html', _SVG.chart, 'Risk Assessment') +
    '</div>' +
    '<div class="sidebar-section">' +
      '<div class="sidebar-label">Account</div>' +
      navItem('profile.html', _SVG.profile, 'My Profile') +
      navItem('api-access.html', _SVG.developer, 'Developer')+
      (isAdmin    ? navItem('admin.html', _SVG.admin, 'Admin Panel')        : '') +
      (isReviewer ? navItem('admin.html', _SVG.admin, 'Moderation Queue')   : '') +
    '</div>' +
    '<div class="sidebar-footer">' +
      navItem('#', _SVG.signout, 'Sign Out', 'nav-item--signout') +
    '</div>'
  );
}


/* ─── Sidebar collapse ───────────────────────────────────────────── */
function _initSidebarCollapse() {
  var sidebar = document.getElementById('app-nav');
  var layout  = document.querySelector('.app-layout');
  if (!sidebar || !layout) return;
  if (document.getElementById('sidebar-collapse-btn')) return;

  var btn = document.createElement('button');
  btn.id = 'sidebar-collapse-btn';
  btn.className = 'sidebar-collapse-btn';
  btn.setAttribute('aria-label', 'Collapse sidebar');
  btn.innerHTML = _SVG.colLeft;
  sidebar.prepend(btn);

  function setCollapsed(yes) {
    layout.classList.toggle('sidebar-collapsed', yes);
    localStorage.setItem('mta_sidebar_collapsed', yes ? '1' : '0');
    btn.setAttribute('aria-label', yes ? 'Expand sidebar' : 'Collapse sidebar');
    btn.innerHTML = yes ? _SVG.colRight : _SVG.colLeft;
  }

  btn.addEventListener('click', function () {
    setCollapsed(!layout.classList.contains('sidebar-collapsed'));
  });

  if (localStorage.getItem('mta_sidebar_collapsed') === '1') setCollapsed(true);
}


/* ─── Mobile drawer ──────────────────────────────────────────────── */
function _initMobileDrawer(user) {
  if (document.getElementById('mobile-nav-btn')) return;
  var topbar = document.querySelector('.topbar');
  if (!topbar) return;

  var hamburger = document.createElement('button');
  hamburger.id = 'mobile-nav-btn';
  hamburger.className = 'mobile-nav-btn';
  hamburger.setAttribute('aria-label', 'Open navigation');
  hamburger.setAttribute('aria-expanded', 'false');
  hamburger.innerHTML = _SVG.burger;

  var userChip = document.getElementById('user-chip-wrap');
  topbar.insertBefore(hamburger, userChip || null);

  var overlay = document.createElement('div');
  overlay.className = 'sidebar-drawer-overlay';

  var drawer = document.createElement('nav');
  drawer.className = 'sidebar-drawer';
  drawer.setAttribute('aria-label', 'Mobile navigation');
  drawer.innerHTML =
    '<div class="sidebar-drawer-header">' +
      '<span class="topbar-logo-text" style="font-size:.95rem">Myco<span>Tox</span>Atlas</span>' +
      '<button class="sidebar-drawer-close" aria-label="Close navigation">&times;</button>' +
    '</div>' +
    _sidebarHTML(user);

  document.body.append(overlay, drawer);

  var closeBtn = drawer.querySelector('.sidebar-drawer-close');
  var previousFocus = null;
  var previousBodyOverflow = '';

  function openDrawer() {
    previousFocus = document.activeElement;
    previousBodyOverflow = document.body.style.overflow;
    overlay.classList.add('open');
    drawer.classList.add('open');
    document.body.style.overflow = 'hidden';
    hamburger.setAttribute('aria-expanded', 'true');
    hamburger.setAttribute('aria-label', 'Close navigation');
    closeBtn.focus();
  }
  function closeDrawer() {
    if (!drawer.classList.contains('open')) return;
    overlay.classList.remove('open');
    drawer.classList.remove('open');
    document.body.style.overflow = previousBodyOverflow;
    hamburger.setAttribute('aria-expanded', 'false');
    hamburger.setAttribute('aria-label', 'Open navigation');
    hamburger.focus();
  }

  hamburger.addEventListener('click', function () {
    if (drawer.classList.contains('open')) closeDrawer();
    else openDrawer();
  });
  closeBtn.addEventListener('click', closeDrawer);
  overlay.addEventListener('click', closeDrawer);
  drawer.addEventListener('click', function (event) {
    if (event.target.closest('a[href]')) closeDrawer();
  });
  document.addEventListener('keydown', function (event) {
    if (!drawer.classList.contains('open')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (event.key === 'Tab') {
      var focusable = Array.prototype.slice.call(drawer.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter(function (item) { return item.getClientRects().length > 0; });
      if (!focusable.length) { event.preventDefault(); closeBtn.focus(); return; }
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    }
  });

  drawer.querySelectorAll('.nav-item--signout').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      _signOut();
    });
  });
}


/* ─── Active sidebar state ───────────────────────────────────────── */
function _initSidebarActive() {
  var cur = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.nav-item').forEach(function (a) {
    var href = (a.getAttribute('href') || '').split('#')[0];
    a.classList.toggle('active', href === cur);
  });
}

function _initHideOnScroll() {
  // Works on both internal (.topbar) and public (.shell-nav) pages
  var bar = document.querySelector('.topbar') || document.querySelector('.shell-nav');
  if (!bar) return;

  var isTopbar  = bar.classList.contains('topbar');
  var scroller  = isTopbar ? (document.querySelector('.main') || window) : window;
  var threshold = 50;
  var lastY     = scroller === window ? window.scrollY : scroller.scrollTop;
  var ticking   = false;

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      var currentY = scroller === window ? window.scrollY : scroller.scrollTop;
      var diff     = currentY - lastY;
      var menuOpen = !!bar.querySelector('.topbar-drop-wrap.open, .user-chip-dropdown.open');
      if (menuOpen || bar.matches(':hover') || bar.contains(document.activeElement)) {
        bar.classList.remove('hidden');
      } else if (diff > 6 && currentY > threshold) {
        bar.classList.add('hidden');
      } else if (diff < -4) {
        bar.classList.remove('hidden');
      }
      lastY   = currentY;
      ticking = false;
    });
  }

  scroller.addEventListener('scroll', onScroll, { passive: true });
}

function _renderAppFooter() {
  var main = document.querySelector('.app-layout .main');
  if (!main || main.querySelector('.app-page-footer')) return;

  var footer = document.createElement('footer');
  footer.className = 'app-page-footer';
  footer.innerHTML =
    '<div class="app-page-footer-inner">' +
      '<span>MycoToxAtlas supports open surveillance, regulatory context, and evidence-driven food safety across Africa.</span>' +
      '<div class="app-page-footer-links">' +
        '<a href="index.html">Home</a>' +
        '<a href="dashboard.html">Dashboard</a>' +
        '<a href="explore.html">Explore Data</a>' +
        '<a href="map.html">Regulatory Map</a>' +
        '<a href="about.html">About</a>' +
        '<a href="privacy.html">Privacy</a>'+
         '<a href="api-access.html">Developer</a>'+
      '</div>' +
    '</div>';
  main.appendChild(footer);
}


/* ═══════════════════════════════════════════════════════════════════
   MAIN ENTRY — renderNav()
   Called by every page's JS after Auth is confirmed available.
═══════════════════════════════════════════════════════════════════ */
function renderNav() {
  var user = _getUser();

  // ── Pattern A: Public pages (.shell-nav > .shell-nav-links) ──────
  var shellNav = document.querySelector('.shell-nav-links');
  if (shellNav) {
    shellNav.innerHTML = _buildNavHTML(user, {
      linkClass:     'shell-nav-link',
      dropWrapClass: 'shell-drop-wrap',
      dropBtnClass:  'shell-drop-btn',
      dropClass:     'shell-dropdown',
      dropItemClass: 'shell-dd-item',
      soonClass:     'shell-dd-soon',
    });
    _wireDropdowns(shellNav); // called AFTER innerHTML is set — critical
  }

  // ── Pattern B: Internal pages (.topbar > .topbar-nav) ────────────
  var topbarNav = document.querySelector('.topbar-nav');
  if (topbarNav) {
    topbarNav.innerHTML = _buildNavHTML(user, {
      linkClass:     'topbar-nav-link',
      dropWrapClass: 'topbar-drop-wrap',
      dropBtnClass:  'topbar-drop-btn',
      dropClass:     'topbar-dropdown',
      dropItemClass: 'topbar-dd-item',
      soonClass:     'topbar-dd-soon',
    });
    _wireDropdowns(topbarNav); // called AFTER innerHTML is set — critical
  }

  // ── Sidebar (internal pages only) ─────────────────────────────────
  var sidebar = document.getElementById('app-nav');
  if (sidebar) sidebar.innerHTML = _sidebarHTML(user);

  // ── Shared init ───────────────────────────────────────────────────
  _initTheme();
  _renderUserChip(user);
  _initSidebarCollapse();
  _initMobileDrawer(user);
  _initSidebarActive();
  // _initHideOnScroll();
  _renderAppFooter();

  // Sign out links in sidebar
  document.querySelectorAll('#app-nav .nav-item--signout').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      _signOut();
    });
  });
}


/* ─── Compat aliases ─────────────────────────────────────────────── */
function initSidebar() { _initSidebarActive(); }
function toggleUserChip() {
  var btn = document.getElementById('user-chip-btn');
  if (btn) { btn.click(); return; }
  if (!_getUser()) window.location.href = 'login.html';
}

// Init theme immediately on script load — before renderNav is called
document.addEventListener('DOMContentLoaded', _initTheme);
