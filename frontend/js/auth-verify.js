(function () {
  function setStatus(message, tone) {
    const el = document.getElementById("verify-status");
    if (!el) return;
    el.textContent = message;
    el.dataset.tone = tone || "info";
  }

  document.addEventListener("DOMContentLoaded", async function () {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    if (!token) {
      setStatus("This confirmation link is missing a token. Request a fresh email confirmation from the sign-in page.", "error");
      return;
    }
    try {
      const result = await API.verifyEmail(token);
      setStatus(result.message || "Your email has been confirmed. Redirecting you to sign in...", "success");
      window.setTimeout(function () {
        window.location.href = "login.html?verified=1";
      }, 1600);
    } catch (error) {
      setStatus(error.message || "This confirmation link is no longer valid.", "error");
    }
  });
})();
