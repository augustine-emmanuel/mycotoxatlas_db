(function () {
  function publicHeader() {
    return `
      <header class="shell-nav">
        <a class="topbar-logo" href="index.html" style="margin-top:-3px">
          <img src="logo.svg" width="34" height="34" alt="MycoToxAtlas logo">
          <span class="topbar-logo-text">Myco<span>Tox</span>Atlas</span>
        </a>
        <nav class="shell-nav-links" aria-label="Primary">
          <a class="shell-nav-link" href="index.html" aria-current="page">Home</a>
          <a class="shell-nav-link" href="dashboard.html">Dashboard</a>
          <div class="shell-drop-wrap" id="shell-drop-data-fallback">
            <button class="shell-nav-link shell-drop-btn" type="button" aria-haspopup="true" aria-expanded="false">
              Data
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="6,9 12,15 18,9"/></svg>
            </button>
            <div class="shell-dropdown" role="menu">
              <a class="shell-dd-item" href="explore.html" role="menuitem">Explore DB</a>
              <a class="shell-dd-item" href="submit.html" role="menuitem">Submit Data</a>
              <a class="shell-dd-item" href="map.html" role="menuitem">Regulatory Map</a>
            </div>
          </div>
          <div class="shell-drop-wrap" id="shell-drop-tools-fallback">
            <button class="shell-nav-link shell-drop-btn" type="button" aria-haspopup="true" aria-expanded="false">
              Tools
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="6,9 12,15 18,9"/></svg>
            </button>
            <div class="shell-dropdown" role="menu">
              <a class="shell-dd-item" href="risk_assessment_standalone.html" role="menuitem">Risk Assessment</a>
            </div>
          </div>
          <div class="shell-drop-wrap" id="shell-drop-about-fallback">
            <button class="shell-nav-link shell-drop-btn" type="button" aria-haspopup="true" aria-expanded="false">
              About
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="6,9 12,15 18,9"/></svg>
            </button>
            <div class="shell-dropdown" role="menu">
              <a class="shell-dd-item" href="about.html" role="menuitem">About MTA</a>
              <a class="shell-dd-item" href="contact.html" role="menuitem">Contact</a>
            </div>
          </div>
        </nav>
        <div class="landing-nav-actions">
          <button class="landing-theme-btn" id="theme-toggle" type="button" aria-label="Switch theme"></button>
          <a class="btn btn-primary" id="auth-entry" href="login.html">Sign In</a>
        </div>
      </header>
    `;
  }

  function publicFooter() {
    return `
      <footer class="shell-footer">
        <div class="shell-footer-inner">
          <span>MycoToxAtlas supports open surveillance, regulatory context, and evidence-driven food safety across Africa.</span>
          <div class="shell-footer-links">
            <a href="about.html">About</a>
            <a href="updates.html">Research updates</a>
            <a href="contact.html">Contact</a>
            <a href="explore.html">Explore Data</a>
            <a href="map.html">Regulatory Map</a>
            <a href="terms.html">Terms</a>
            <a href="privacy.html">Privacy</a>
            <a href="api-access.html">Developer</a>
          </div>
        </div>
      </footer>
    `;
  }

  function inject() {
    var headerHost = document.getElementById("public-header");
    if (headerHost) {
      headerHost.outerHTML = publicHeader();
    }

    var footerHost = document.getElementById("public-footer");
    if (footerHost) {
      footerHost.outerHTML = publicFooter();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", inject);
  } else {
    inject();
  }
})();
