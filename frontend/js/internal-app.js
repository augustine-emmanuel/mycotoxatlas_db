function bootInternalPage(options = {}) {
  const { requireAuth = true, allowedRoles = null } = options;

  if (!window.Auth || !window.renderNav) return null;

  if (requireAuth) {
    Auth.requireLogin();
  }

  renderNav();
  loadMilestonePopup();

  const user = Auth.getUser();
  if (allowedRoles && user && !allowedRoles.includes(user.role)) {
    const fallback = user ? "dashboard.html" : "login.html";
    sessionStorage.setItem("mta_return_to", window.location.href);
    window.location.replace(fallback);
    return null;
  }

  return user;
}

/**
 * Dynamically loads milestone-popup.js once per page, after api.js is
 * guaranteed to exist (bootInternalPage runs after api.js is loaded).
 * Avoids needing a <script> tag added to every internal HTML page.
 */
function loadMilestonePopup() {
  if (document.getElementById("milestone-popup-script")) return; // already loaded
  const script = document.createElement("script");
  script.id  = "milestone-popup-script";
  script.src = "js/milestone-popup.js";
  document.body.appendChild(script);
}
