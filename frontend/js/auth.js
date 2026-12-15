// ── UX Audit: Password visibility toggle ──────────────────────
function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isPassword = input.type === 'password';
  input.type = isPassword ? 'text' : 'password';
  btn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
  // Swap icon
  const eyeOpen  = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
  const eyeClosed = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>';
  const svg = btn.querySelector('svg');
  if (svg) svg.innerHTML = isPassword ? eyeClosed : eyeOpen;
}

// ── UX Audit: Auth tab ARIA sync ──────────────────────────────
function _syncAuthTabAria(activeTab) {
  document.querySelectorAll('.auth-tabs [role="tab"]').forEach(btn => {
    const isActive = btn.dataset.tab === activeTab;
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    btn.classList.toggle('is-active', isActive);
  });
}

(function () {
  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function initThemeToggle() {
    const toggle = byId("theme-toggle");
    if (!toggle) return;

    const moonSVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    const sunSVG  = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

    function applyTheme(theme) {
      const normalized = theme === "light" ? "light" : "dark";
      document.documentElement.className = normalized;
      localStorage.setItem("mta_theme", normalized);
      toggle.innerHTML = normalized === "dark" ? sunSVG : moonSVG;
      const label = normalized === "dark" ? "Switch to light mode" : "Switch to dark mode";
      toggle.setAttribute("aria-label", label);
      toggle.setAttribute("title", label);
    }

    applyTheme(localStorage.getItem("mta_theme") || document.documentElement.className || "dark");
    toggle.addEventListener("click", function () {
      applyTheme(document.documentElement.className === "dark" ? "light" : "dark");
    });
  }

  function clearErrors() {
    ["login-error", "reg-error", "forgot-error"].forEach((id) => {
      const element = byId(id);
      if (element) {
        element.textContent = "";
        element.removeAttribute("style");
      }
    });
  }

  function setStatus(message, tone) {
    const el = byId("auth-status");
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = "";
      el.dataset.tone = "";
      return;
    }
    el.hidden = false;
    el.dataset.tone = tone || "info";
    el.innerHTML = escapeHtml(message);
  }

  function setFieldWarning(errorEl, message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.style.background = "rgba(224,80,80,.12)";
    errorEl.style.border = "1px solid rgba(224,80,80,.35)";
    errorEl.style.borderRadius = "10px";
    errorEl.style.padding = "10px 12px";
  }
  // ── Per-field inline validation helpers ──────────────────────
  function _fieldError(inputId, message) {
    const input = byId(inputId);
    const span  = byId("err-" + inputId);
    if (input) input.classList.add("field-invalid");
    if (span)  { span.textContent = message; span.classList.add("is-visible"); }
    // Auto-clear the error when the user starts correcting the field
    if (input && !input._errListenerAdded) {
      input._errListenerAdded = true;
      input.addEventListener(input.type === "checkbox" ? "change" : "input", function () {
        input.classList.remove("field-invalid");
        if (span) { span.textContent = ""; span.classList.remove("is-visible"); }
      }, { once: false });
    }
  }

  function _clearFieldErrors(inputIds) {
    inputIds.forEach(function (id) {
      const input = byId(id);
      const span  = byId("err-" + id);
      if (input) input.classList.remove("field-invalid");
      if (span)  { span.textContent = ""; span.classList.remove("is-visible"); }
    });
  }

  function showTab(tab) {
    ["login", "register", "forgot"].forEach((name) => {
      const panel = byId(`panel-${name}`);
      const button = document.querySelector(`[data-tab="${name}"]`);
      const active = name === tab;
      if (panel) panel.classList.toggle("is-active", active);
      if (button) button.classList.toggle("is-active", active);
    });
    _syncAuthTabAria(tab);
    clearErrors();
  }

  async function loadCountries() {
    const select = byId("reg-country");
    if (!select || !window.API) return;
    try {
      const countries = await API.countries();
      select.innerHTML = '<option value="">Select country</option>' + countries
        .map((country) => `<option value="${country.id}">${escapeHtml(country.name)}</option>`)
        .join("");
    } catch (error) {
      console.warn("Unable to load countries", error);
    }
  }

  async function doLogin() {
    // Clear previous field errors
    _clearFieldErrors(["login-email", "login-password"]);

    const email    = byId("login-email").value.trim();
    const password = byId("login-password").value;

    let valid = true;
    if (!email)    { _fieldError("login-email",    "Email is required.");    valid = false; }
    if (!password) { _fieldError("login-password", "Password is required."); valid = false; }
    if (!valid) return;

    const button = byId("login-btn");
    button.disabled = true;
    button.textContent = "Signing in...";
    try {
      const data = await API.login(email, password);
      Auth.setSession(data.access_token, data.user);
      const _returnTo = sessionStorage.getItem("mta_return_to");
      sessionStorage.removeItem("mta_return_to");
      window.location.href = (_returnTo && !_returnTo.includes("login.html")) ? _returnTo : "dashboard.html";
    } catch (error) {
      _fieldError("login-password", error.message || "Login failed. Check your email and password.");
      button.disabled = false;
      button.textContent = "Sign In";
    }
  }

  async function doRegister() {
    const payload = {
      full_name:        byId("reg-name").value.trim(),
      email:            byId("reg-email").value.trim(),
      institution:      byId("reg-institution").value.trim() || null,
      country_id:       byId("reg-country").value ? parseInt(byId("reg-country").value, 10) : null,
      orcid_id:         byId("reg-orcid").value.trim() || null,
      password:         byId("reg-password").value,
      password_confirm: byId("reg-password-confirm").value,
      accept_terms:     byId("reg-terms").checked,
      newsletter_opt_in:   byId("reg-newsletter").checked,
      show_on_leaderboard: byId("reg-leaderboard").checked,
    };

    _clearFieldErrors(["reg-name", "reg-email", "reg-password", "reg-password-confirm", "reg-terms"]);

    let valid = true;
    if (!payload.full_name) {
      _fieldError("reg-name", "Full name is required.");
      valid = false;
    }
    if (!payload.email) {
      _fieldError("reg-email", "Email is required.");
      valid = false;
    }
    if (!payload.password) {
      _fieldError("reg-password", "Password is required.");
      valid = false;
    } else if (payload.password.length < 8) {
      _fieldError("reg-password", "Password must be at least 8 characters.");
      valid = false;
    }
    if (!payload.password_confirm) {
      _fieldError("reg-password-confirm", "Please confirm your password.");
      valid = false;
    } else if (payload.password && payload.password !== payload.password_confirm) {
      _fieldError("reg-password-confirm", "Passwords do not match.");
      valid = false;
    }
    if (!payload.accept_terms) {
      _fieldError("reg-terms", "You must accept the terms and policies.");
      valid = false;
    }
    if (!valid) return;

    const button = byId("reg-btn");
    button.disabled = true;
    button.textContent = "Creating account...";
    try {
      const data = await API.register(payload);
      setStatus(data.message || "Account created. Please confirm your email before signing in.", "success");
      showTab("login");
      byId("login-email").value = payload.email;
      ["reg-name", "reg-email", "reg-institution", "reg-orcid", "reg-password", "reg-password-confirm"].forEach((id) => {
        if (byId(id)) byId(id).value = "";
      });
      if (byId("reg-country")) byId("reg-country").value = "";
      ["reg-terms", "reg-newsletter", "reg-leaderboard"].forEach((id) => {
        if (byId(id)) byId(id).checked = false;
      });
    } catch (error) {
      // Show server error under the email field (most server errors are email conflicts)
      _fieldError("reg-email", error.message || "Registration failed.");
    } finally {
      button.disabled = false;
      button.textContent = "Create Account";
    }
  }

  async function doForgotPassword() {
    _clearFieldErrors(["forgot-email"]);

    const email = byId("forgot-email").value.trim();
    if (!email) {
      _fieldError("forgot-email", "Email is required.");
      return;
    }

    const button = byId("forgot-btn");
    button.disabled = true;
    button.textContent = "Sending...";
    try {
      const data = await API.forgotPassword(email);
      setStatus(data.message || "If that email exists, a reset link has been sent.", "success");
      byId("forgot-email").value = "";
      showTab("login");
    } catch (error) {
      _fieldError("forgot-email", error.message || "Could not send the reset link.");
    } finally {
      button.disabled = false;
      button.textContent = "Send reset link";
    }
  }

  async function resendVerification() {
    const email = window.prompt("Enter the email address that needs a fresh confirmation link.");
    if (!email) return;
    try {
      const data = await API.resendVerification(email.trim());
      setStatus(data.message || "If an eligible account exists, a confirmation email has been sent.", "success");
    } catch (error) {
      setStatus(error.message || "Could not resend confirmation email.", "error");
    }
  }


  // ── ORCID email collection ─────────────────────────────────────
  // Called when an ORCID user was created/logged in but has no email on file.
  // We already issued a JWT (user is effectively in) — we just want their email
  // for records. No password required, no verification gate.
  function _showOrcidEmailPrompt(orcidToken, rawName) {
    const name = rawName ? decodeURIComponent(rawName) : "there";

    // Build a lightweight overlay inside the existing auth-card
    const card = document.querySelector(".auth-card");
    if (!card) return;

    const overlay = document.createElement("div");
    overlay.id = "orcid-email-overlay";
    overlay.style.cssText = [
      "position:absolute;inset:0;z-index:10;",
      "display:flex;flex-direction:column;justify-content:center;",
      "padding:32px 28px;border-radius:inherit;",
      "background:var(--surface);",
    ].join("");

    overlay.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:20px;">
        <svg width="28" height="28" viewBox="0 0 72 72" xmlns="http://www.w3.org/2000/svg">
          <circle cx="36" cy="36" r="36" fill="#a6ce39"/>
          <path fill="#fff" d="M22.5 48.8h4.3V23.2h-4.3v25.6zm2.1-29.5c1.5 0 2.7-1.2 2.7-2.7s-1.2-2.7-2.7-2.7-2.7 1.2-2.7 2.7 1.2 2.7 2.7 2.7zm8.1 29.5h11.4c10.8 0 15.1-7.7 15.1-12.8 0-6.8-5.2-12.8-15-12.8H32.7v25.6zm4.3-21.7h6.8c7.1 0 11 4 11 8.9 0 4.7-3.5 8.9-11 8.9h-6.8V27.1z"/>
        </svg>
        <strong style="font-size:1.05rem;">One more thing, ${escapeHtml(name)}</strong>
      </div>
      <p style="font-size:.85rem;color:var(--text-muted);margin:0 0 18px;">
        Your ORCID profile does not have a public email address.
        We would like one for account notifications. You will not need to verify it to continue.
      </p>
      <div id="orcid-email-error" class="auth-error" style="margin-bottom:10px;"></div>
      <div class="form-group" style="margin-bottom:16px;">
        <label for="orcid-email-input">Email address <span class="req">*</span></label>
        <input type="email" id="orcid-email-input"
               placeholder="researcher@institution.edu"
               autocomplete="email" style="width:100%;box-sizing:border-box;">
      </div>
      <div style="display:flex;gap:10px;">
        <button class="btn btn-primary" id="orcid-email-save-btn"
                style="flex:1;justify-content:center;padding:10px;" type="button">
          Save and continue
        </button>
        <button class="btn btn-ghost" id="orcid-email-skip-btn" type="button">
          Skip
        </button>
      </div>
    `;

    // Make the card a positioning context
    card.style.position = "relative";
    card.appendChild(overlay);
    byId("orcid-email-input")?.focus();

    async function saveEmail() {
      const email = (byId("orcid-email-input")?.value || "").trim();
      const errEl = byId("orcid-email-error");
      if (!email) {
        setFieldWarning(errEl, "Please enter an email address.");
        return;
      }
      const btn = byId("orcid-email-save-btn");
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const resp = await fetch("/auth/orcid/set-email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + orcidToken,
          },
          body: JSON.stringify({ email }),
        });
        if (!resp.ok) {
          const d = await resp.json().catch(() => ({}));
          throw new Error(d.detail || "Failed to save email.");
        }
      } catch (err) {
        setFieldWarning(byId("orcid-email-error"), err.message || "Could not save email. You can update it later in your profile.");
        btn.disabled = false;
        btn.textContent = "Save and continue";
        return;
      }
      _finishOrcidLogin(orcidToken);
    }

    byId("orcid-email-save-btn")?.addEventListener("click", saveEmail);
    byId("orcid-email-input")?.addEventListener("keydown", e => { if (e.key === "Enter") saveEmail(); });
    byId("orcid-email-skip-btn")?.addEventListener("click", () => _finishOrcidLogin(orcidToken));
  }

  function _finishOrcidLogin(token) {
    fetch("/api/users/me", { headers: { Authorization: "Bearer " + token } })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(user => { Auth.setSession(token, user); })
      .catch(() => { Auth.setSession(token, null); })
      .finally(() => {
        const returnTo = sessionStorage.getItem("mta_return_to");
        sessionStorage.removeItem("mta_return_to");
        window.location.href = (returnTo && !returnTo.includes("login.html"))
          ? returnTo : "dashboard.html";
      });
  }

  function applyQueryState() {
    const params = new URLSearchParams(window.location.search);
    const tab    = params.get("tab");
    const error  = params.get("error"); // ← was undefined before; killed the entire DOMContentLoaded

    if (tab && ["login", "register", "forgot"].includes(tab)) {
      showTab(tab);
    }
    const verified = params.get("verified");
    if (verified === "1") {
      setStatus("Your email has been confirmed. You can sign in now.", "success");
    }
    const reset = params.get("reset");
    if (reset === "1") {
      setStatus("Your password has been updated. Please sign in with the new password.", "success");
    }

    // Pre-fill ORCID fields when returning from ORCID auth with no email
    const orcidId   = params.get("orcid_id");
    const orcidName = params.get("orcid_name");
    if (orcidId) {
      const orcidInput = byId("reg-orcid");
      if (orcidInput) orcidInput.value = orcidId;
    }
    if (orcidName) {
      const nameInput = byId("reg-name");
      if (nameInput && !nameInput.value) nameInput.value = decodeURIComponent(orcidName);
    }

    // ORCID user created but has no email — show inline email-collection prompt
    if (error === "orcid_needs_email") {
      const orcidToken = params.get("orcid_token");
      _showOrcidEmailPrompt(orcidToken, orcidName);
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    initThemeToggle();
    if (Auth.isLoggedIn()) {
      window.location.replace("dashboard.html");
      return;
    }
    showTab("login");
    loadCountries();
    applyQueryState();

    byId("login-btn")?.addEventListener("click", doLogin);
    byId("reg-btn")?.addEventListener("click", doRegister);
    byId("forgot-btn")?.addEventListener("click", doForgotPassword);
    byId("forgot-link-btn")?.addEventListener("click", function () { showTab("forgot"); });
    byId("resend-link-btn")?.addEventListener("click", resendVerification);
    byId("login-password")?.addEventListener("keydown", function (event) {
      if (event.key === "Enter") doLogin();
    });
    document.querySelectorAll("[data-tab]").forEach((button) => {
      button.addEventListener("click", function () {
        showTab(button.dataset.tab);
      });
    });
  });
})();
