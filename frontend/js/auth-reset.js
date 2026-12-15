(function () {
  function setStatus(message, tone) {
    const el = document.getElementById("reset-status");
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = "";
      el.dataset.tone = "";
      return;
    }
    el.hidden = false;
    el.textContent = message;
    el.dataset.tone = tone || "info";
  }

  async function resetPassword() {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    const password = document.getElementById("reset-password").value;
    const passwordConfirm = document.getElementById("reset-password-confirm").value;
    const errorEl = document.getElementById("reset-error");
    errorEl.textContent = "";
    setStatus("", "");

    if (!token) {
      errorEl.textContent = "This reset link is incomplete. Request a fresh password reset email.";
      return;
    }
    if (!password || !passwordConfirm) {
      errorEl.textContent = "Please enter and confirm your new password.";
      return;
    }
    if (password.length < 8) {
      errorEl.textContent = "Password must be at least 8 characters.";
      return;
    }
    if (password !== passwordConfirm) {
      errorEl.textContent = "Passwords do not match.";
      return;
    }

    const button = document.getElementById("reset-btn");
    button.disabled = true;
    button.textContent = "Updating...";
    try {
      const result = await API.resetPassword({
        token,
        password,
        password_confirm: passwordConfirm,
      });
      setStatus(result.message || "Your password has been updated. Redirecting you to sign in...", "success");
      window.setTimeout(function () {
        window.location.href = "login.html?reset=1";
      }, 1600);
    } catch (error) {
      errorEl.textContent = error.message || "Could not update password.";
    } finally {
      button.disabled = false;
      button.textContent = "Update password";
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.getElementById("reset-btn")?.addEventListener("click", resetPassword);
  });
})();
