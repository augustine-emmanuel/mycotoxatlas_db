/**
 * public-nav.js
 * Shared auth + theme + navigation for all public-facing pages.
 * Injects the same grouped nav as internal pages into .shell-nav-links.
 */

/* ─── Theme ──────────────────────────────────────────────────── */
const themeBtn = document.getElementById("theme-toggle");

function setTheme(theme) {
  // Delegate to shell.js MTA.applyTheme if available (prevents duplicate event binding)
  if (window.MTA && window.MTA.applyTheme) { window.MTA.applyTheme(theme); return; }
  const nextTheme = theme === "light" ? "light" : "dark";
  document.documentElement.className = nextTheme;
  localStorage.setItem("mta_theme", nextTheme);
  if (themeBtn) {
    const moonSVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    const sunSVG  = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
    themeBtn.innerHTML = nextTheme === "dark" ? sunSVG : moonSVG;
    const label = nextTheme === "dark" ? "Switch to light mode" : "Switch to dark mode";
    themeBtn.setAttribute("aria-label", label);
    themeBtn.setAttribute("title", label);
  }
}

if (themeBtn) {
  themeBtn.onclick = function () {
    setTheme(document.documentElement.className === "dark" ? "light" : "dark");
  };
}
setTheme(localStorage.getItem("mta_theme") || "dark");

/* ─── Auth helpers ───────────────────────────────────────────── */
function getUser() {
  try { return JSON.parse(localStorage.getItem("mta_user") || "null"); }
  catch { return null; }
}

/* ─── Public nav injection ───────────────────────────────────── */
// SVG icons (subset needed for public nav)
const _PSVG = {
  explore: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  submit:  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  map:     '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="1,6 1,22 8,18 16,22 23,18 23,2 16,6 8,2"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>',
  studies: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14,2 14,8 20,8"/></svg>',
  info:    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  contact: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>',
  chart:   '<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><rect x="1" y="9" width="3" height="6" rx="1" fill="currentColor" opacity=".5"/><rect x="6" y="5" width="3" height="10" rx="1" fill="currentColor" opacity=".75"/><rect x="11" y="1" width="3" height="14" rx="1" fill="currentColor"/></svg>',
  dash:    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>',
  chevron: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="6,9 12,15 18,9"/></svg>',
};

function _buildPublicNav() {
  // If shell.js has already built a logged-in nav, don't overwrite it
  if (window.MTA && window.MTA.syncAuthUI) {
    const user = (typeof Auth !== 'undefined' && Auth.getUser) ? Auth.getUser() : null;
    if (user) { window.MTA.syncAuthUI(user); return; }
  }
  const nav = document.querySelector(".shell-nav-links");
  if (!nav) return;

  const cur  = location.pathname.split("/").pop() || "index.html";
  const user = getUser();

  const dataPages  = ["explore.html", "submit.html", "map.html", "studies.html"];
  const aboutPages = ["about.html", "contact.html"];
  const toolsPages = ["risk_assessment_standalone.html"];
  const dataActive  = dataPages.includes(cur)  ? " active" : "";
  const aboutActive = aboutPages.includes(cur) ? " active" : "";
  const toolsActive = toolsPages.includes(cur) ? " active" : "";

  function link(href, label) {
    const active = cur === href ? ' aria-current="page"' : "";
    return `<a class="shell-nav-link" href="${href}"${active}>${label}</a>`;
  }

  function dropWrap(id, label, activeClass, items) {
    return `
      <div class="shell-drop-wrap" id="${id}">
        <button class="shell-nav-link shell-drop-btn${activeClass}" type="button" aria-haspopup="true" aria-expanded="false">
          ${label} ${_PSVG.chevron}
        </button>
        <div class="shell-dropdown" role="menu">
          ${items}
        </div>
      </div>`;
  }

  function ddItem(href, icon, label) {
    return `<a class="shell-dd-item" href="${href}" role="menuitem">${icon} ${label}</a>`;
  }

  const dashLink = link("dashboard.html", "Dashboard");
  const canModerate = user && ["admin", "superadmin", "reviewer", "moderator"].includes(user.role);
  const adminLink = canModerate
    ? link("admin.html", ["admin", "superadmin"].includes(user.role) ? "Admin" : "Moderation")
    : "";

  nav.innerHTML = `
    ${link("index.html", "Home")}
    ${dashLink}
    ${dropWrap("sdrop-data", "Data", dataActive, `
      ${ddItem("explore.html", _PSVG.explore, "Explore DB")}
      ${ddItem("submit.html",  _PSVG.submit,  "Submit Data")}
      ${ddItem("map.html",     _PSVG.map,     "Regulatory Map")}
      ${user ? ddItem("studies.html", _PSVG.studies, "My Studies") : ""}
    `)}
    ${dropWrap("sdrop-tools", "Tools", toolsActive, `
      ${ddItem("risk_assessment_standalone.html", _PSVG.chart, "Risk Assessment")}
      <span class="shell-dd-item shell-dd-soon" aria-disabled="true">${_PSVG.explore} More coming soon</span>
    `)}
    ${dropWrap("sdrop-about", "About", aboutActive, `
      ${ddItem("about.html",   _PSVG.info,    "About MTA")}
      ${ddItem("contact.html", _PSVG.contact, "Contact")}
    `)}
    ${adminLink}
  `;

  // Wire dropdowns — same pattern as nav.js topbar dropdowns
  nav.querySelectorAll(".shell-drop-wrap").forEach(function(wrap) {
    const btn = wrap.querySelector(".shell-drop-btn");
    if (!btn) return;
    let t;
    wrap.addEventListener("mouseenter", function() {
      clearTimeout(t);
      nav.querySelectorAll(".shell-drop-wrap.open").forEach(function(w) {
        w.classList.remove("open");
        const b = w.querySelector(".shell-drop-btn");
        if (b) b.setAttribute("aria-expanded", "false");
      });
      wrap.classList.add("open");
      btn.setAttribute("aria-expanded", "true");
    });
    wrap.addEventListener("mouseleave", function() {
      t = setTimeout(function() {
        wrap.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
      }, 120);
    });
    btn.addEventListener("click", function(e) {
      e.stopPropagation();
      const isOpen = wrap.classList.contains("open");
      nav.querySelectorAll(".shell-drop-wrap.open").forEach(function(w) {
        w.classList.remove("open");
        const b = w.querySelector(".shell-drop-btn");
        if (b) b.setAttribute("aria-expanded", "false");
      });
      if (!isOpen) {
        wrap.classList.add("open");
        btn.setAttribute("aria-expanded", "true");
      }
    });
    btn.addEventListener("keydown", function(e) {
      if (e.key === "Escape") { wrap.classList.remove("open"); btn.setAttribute("aria-expanded","false"); btn.focus(); }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        wrap.classList.add("open"); btn.setAttribute("aria-expanded","true");
        const first = wrap.querySelector(".shell-dd-item[href]");
        if (first) first.focus();
      }
    });
    wrap.addEventListener("keydown", function(e) {
      if (e.key === "Escape") { wrap.classList.remove("open"); btn.focus(); }
    });
  });

  document.addEventListener("click", function() {
    nav.querySelectorAll(".shell-drop-wrap.open").forEach(function(w) {
      w.classList.remove("open");
      const b = w.querySelector(".shell-drop-btn");
      if (b) b.setAttribute("aria-expanded", "false");
    });
  });
}

document.addEventListener("DOMContentLoaded", _buildPublicNav);

/* ─── Auth state (unchanged) ─────────────────────────────────── */
function updateNavForUser() {
  const user = getUser();
  const guestWrap = document.getElementById("auth-wrap-guest");
  const userWrap  = document.getElementById("auth-wrap-user");
  const syncCard  = document.getElementById("sync-card");
  const exportWrap= document.getElementById("export-link-wrap");
  const uploadBtn = document.getElementById("btn-hero-upload");
  const authButton= document.getElementById("btn-open-auth");

  if (user) {
    if (guestWrap) guestWrap.style.display = "none";
    if (userWrap)  userWrap.style.display  = "block";
    const avatar = document.getElementById("top-avatar");
    const name   = document.getElementById("top-name");
    if (avatar) avatar.textContent = (user.full_name || user.email || "?")[0].toUpperCase();
    if (name)   name.textContent   = (user.full_name || user.email || "").split(" ")[0];
    if (syncCard)   syncCard.style.display   = "block";
    if (exportWrap) exportWrap.style.display = "inline";
    if (uploadBtn)  uploadBtn.style.display  = "inline-flex";
    // Rebuild nav to show Dashboard link for logged-in users
    _buildPublicNav();
  } else {
    if (guestWrap) guestWrap.style.display = "block";
    if (userWrap)  userWrap.style.display  = "none";
    if (authButton) authButton.textContent = "Login/Register";
  }
}

function toggleAuthDropdown() {
  document.getElementById("auth-dropdown")?.classList.toggle("open");
  document.getElementById("user-dropdown")?.classList.remove("open");
}

function toggleUserDropdown() {
  document.getElementById("user-dropdown")?.classList.toggle("open");
  document.getElementById("auth-dropdown")?.classList.remove("open");
}

document.addEventListener("click", function(event) {
  if (!event.target.closest("#auth-wrap-guest"))
    document.getElementById("auth-dropdown")?.classList.remove("open");
  if (!event.target.closest("#auth-wrap-user"))
    document.getElementById("user-dropdown")?.classList.remove("open");
});

function switchAuthTab(tab) {
  document.querySelectorAll(".auth-tab").forEach(function(item, index) {
    item.classList.toggle("active", (index === 0 && tab === "login") || (index === 1 && tab === "register"));
  });
  document.getElementById("auth-login")?.classList.toggle("active", tab === "login");
  document.getElementById("auth-register")?.classList.toggle("active", tab === "register");
}

async function doLogin() {
  const email = document.getElementById("login-email").value.trim();
  const pass  = document.getElementById("login-pass").value;
  const errEl = document.getElementById("login-error");
  errEl.textContent = "";
  if (!email || !pass) { errEl.textContent = "Email and password required."; return; }
  try {
    const res  = await fetch(`${API_BASE}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pass }) });
    const data = await res.json();
    if (!res.ok) { errEl.textContent = data.detail || "Login failed."; return; }
    localStorage.setItem("mta_token", data.access_token);
    localStorage.setItem("mta_user",  JSON.stringify(data.user));
    document.getElementById("auth-dropdown")?.classList.remove("open");
    updateNavForUser();
    const _rt = sessionStorage.getItem('mta_return_to');
    sessionStorage.removeItem('mta_return_to');
    window.location.href = (_rt && !_rt.includes('login.html')) ? _rt : 'dashboard.html';
  } catch { errEl.textContent = "Connection error. Please try again."; }
}

async function doRegister() {
  const name  = document.getElementById("reg-name").value.trim();
  const email = document.getElementById("reg-email").value.trim();
  const inst  = document.getElementById("reg-inst").value.trim();
  const pass  = document.getElementById("reg-pass").value;
  const errEl = document.getElementById("reg-error");
  errEl.textContent = "";
  if (!name || !email || !pass) { errEl.textContent = "Name, email and password required."; return; }
  if (pass.length < 8) { errEl.textContent = "Password must be at least 8 characters."; return; }
  try {
    const res  = await fetch(`${API_BASE}/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ full_name: name, email, password: pass, institution: inst || null }) });
    const data = await res.json();
    if (!res.ok) { errEl.textContent = data.detail || "Registration failed."; return; }
    localStorage.setItem("mta_token", data.access_token);
    localStorage.setItem("mta_user",  JSON.stringify(data.user));
    document.getElementById("auth-dropdown")?.classList.remove("open");
    updateNavForUser();
    window.location.href = "dashboard.html";
  } catch { errEl.textContent = "Connection error. Please try again."; }
}

function doLogout() {
  localStorage.removeItem("mta_token");
  localStorage.removeItem("mta_user");
  updateNavForUser();
  document.getElementById("user-dropdown")?.classList.remove("open");
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(function() {});
}

window.addEventListener("offline",  function() { document.body.classList.add("is-offline"); });
window.addEventListener("online",   function() { document.body.classList.remove("is-offline"); });

updateNavForUser();

/**
 * syncPublicAuthEntry — public alias for updateNavForUser().
 * Call this from any public page after login state changes to ensure
 * the auth chip and nav are updated without a full page reload.
 */
window.syncPublicAuthEntry = function() {
  if (typeof updateNavForUser === 'function') updateNavForUser();
};

// Run once on load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', function() { if (typeof updateNavForUser === 'function') updateNavForUser(); });
} else {
  if (typeof updateNavForUser === 'function') updateNavForUser();
}

/* ─── Hide-on-scroll for public shell-nav ───────────────────────── */
(function initPublicScrollHide() {
  var nav = document.querySelector('.shell-nav');
  if (!nav) return;
  var lastY   = window.scrollY;
  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      var y    = window.scrollY;
      var diff = y - lastY;
      if (diff > 6 && y > 80)  nav.classList.add('hidden');
      else if (diff < -4)      nav.classList.remove('hidden');
      lastY   = y;
      ticking = false;
    });
  }, { passive: true });
})();
