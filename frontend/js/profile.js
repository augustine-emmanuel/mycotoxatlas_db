document.addEventListener("DOMContentLoaded", async function () {
  const user = bootInternalPage();
  initPwaPage();
  if (!user) return;

  function escHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  async function loadCountries() {
    const select = document.getElementById("p-country");
    if (!select) return;
    try {
      const countries = await API.countries();
      select.innerHTML =
        '<option value="">Select country</option>' +
        countries
          .slice()
          .sort(function (a, b) { return a.name.localeCompare(b.name); })
          .map(function (country) {
            return `<option value="${country.id}">${escHtml(country.name)}</option>`;
          })
          .join("");
    } catch (_) {}
  }

  async function loadProfile() {
    try {
      document.getElementById("p-name").value = user.full_name || "";
      document.getElementById("p-email").value = user.email || "";
      document.getElementById("p-institution").value = user.institution || "";
      document.getElementById("p-country").value = user.country_id || "";
      document.getElementById("p-orcid").value = user.orcid_id || "";
      document.getElementById("p-bio").value = user.bio || "";
      document.getElementById("p-role").textContent = user.role || "";
      document.getElementById("p-newsletter").checked = !!user.newsletter_opt_in;
      document.getElementById("p-leaderboard").checked = !!user.show_on_leaderboard;

      const studies = await API.getStudies({});
      document.getElementById("s-studies").textContent = studies.length;
      document.getElementById("s-approved").textContent = studies.filter((study) => study.status === "approved").length;
      document.getElementById("s-pending").textContent = studies.filter((study) => study.status === "pending").length;
    } catch (error) {}
  }

  window.saveProfile = async function saveProfile() {
    try {
      const data = {
        full_name: document.getElementById("p-name").value.trim(),
        institution: document.getElementById("p-institution").value.trim(),
        country_id: document.getElementById("p-country").value ? parseInt(document.getElementById("p-country").value, 10) : null,
        orcid_id: document.getElementById("p-orcid").value.trim() || null,
        bio: document.getElementById("p-bio").value.trim() || null,
        newsletter_opt_in: document.getElementById("p-newsletter").checked,
      };
      const updatedUser = await API.updateMe(data);
      Auth.setSession(Auth.getToken(), updatedUser);
      toast("Profile updated", "success");
      const nameEl = document.getElementById("user-name");
      const avatarEl = document.getElementById("user-avatar");
      if (nameEl) nameEl.textContent = (updatedUser.full_name || updatedUser.email || "").split(" ")[0];
      if (avatarEl) avatarEl.textContent = (updatedUser.full_name || updatedUser.email || "?")[0].toUpperCase();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.saveLeaderboard = async function saveLeaderboard() {
    try {
      const show = document.getElementById("p-leaderboard").checked;
      const newsletter = document.getElementById("p-newsletter").checked;
      await API.toggleLeaderboard(show);
      await API.updateMe({ newsletter_opt_in: newsletter });
      const currentUser = Auth.getUser();
      if (currentUser) {
        currentUser.show_on_leaderboard = show;
        currentUser.newsletter_opt_in = newsletter;
        Auth.setSession(Auth.getToken(), currentUser);
      }
      toast("Contributor preferences saved", "success");
    } catch (error) {
      toast(error.message, "error");
    }
  };

  await loadCountries();
  loadProfile();
});
