(function () {
  const STATS_CACHE_KEY = "mta_home_stats_cache_v1";
  const STATS_CACHE_TTL = 24 * 60 * 60 * 1000;

  let countriesById = {};
  let commoditiesById = {};
  let toxins = [];
  let regulatoryLimits = [];
  let activeNewsletterTrigger = null;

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

  function formatNumber(value) {
    return new Intl.NumberFormat().format(value || 0);
  }

  function formatUnit(unit) {
    return String(unit || "ug_per_kg")
      .replace("ug_per_kg", "ug/kg")
      .replace("mg_per_kg", "mg/kg")
      .replace("ng_per_g", "ng/g")
      .replace("ng_per_ml", "ng/mL")
      .replace("ug_per_L", "ug/L");
  }

  function setStat(id, value) {
    const el = byId(id);
    if (el) {
      el.textContent = formatNumber(value);
      el.classList.remove("stat-skeleton");
    }
  }

  function setFreshness(text) {
    const el = byId("stats-freshness");
    if (el) el.textContent = text;
  }

  function initThemeToggle() {
    if (typeof window._applyTheme === "function") return;
    const toggle = byId("theme-toggle");
    if (!toggle) return;

    const moonSVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    const sunSVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

    function applyTheme(theme) {
      const normalized = theme === "light" ? "light" : "dark";
      document.documentElement.className = normalized;
      localStorage.setItem("mta_theme", normalized);
      toggle.innerHTML = normalized === "dark" ? sunSVG : moonSVG;
      const label = normalized === "dark" ? "Switch to light mode" : "Switch to dark mode";
      toggle.setAttribute("aria-label", label);
      toggle.setAttribute("title", label);
    }

    applyTheme(localStorage.getItem("mta_theme") || document.documentElement.className || "light");
    toggle.addEventListener("click", function () {
      applyTheme(document.documentElement.className === "dark" ? "light" : "dark");
    });
  }

  function updateAuthEntry() {
    const entry = byId("auth-entry");
    if (!entry || typeof Auth === "undefined") return;
    const user = Auth.getUser();

    if (!user) {
      if (entry.tagName !== "A") {
        entry.outerHTML = '<a class="btn btn-primary btn-sm" id="auth-entry" href="login.html">Sign In</a>';
      } else {
        entry.href = "login.html";
        entry.textContent = "Sign In";
      }
      return;
    }

    const isAdmin = ["admin", "superadmin"].includes(user.role);
    const isReviewer = user.role === "reviewer";
    const initials = (user.full_name || user.email || "?")[0].toUpperCase();
    const firstName = (user.full_name || user.email || "User").split(" ")[0];
    const adminRow = (isAdmin || isReviewer)
      ? `<a class="udd-item" href="admin.html">${isAdmin ? "Admin Panel" : "Moderation Queue"}</a>`
      : "";

    entry.outerHTML = `
      <div class="user-chip-wrap" id="auth-chip-wrap" style="position:relative;flex-shrink:0;">
        <button class="user-chip-btn" id="auth-chip-btn" aria-haspopup="menu" aria-expanded="false">
          <div class="user-avatar">${escapeHtml(initials)}</div>
          <span class="user-chip-name">${escapeHtml(firstName)}</span>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true" style="opacity:.5"><polyline points="6,9 12,15 18,9"/></svg>
        </button>
        <div id="auth-chip-dropdown" class="user-chip-dropdown" role="menu">
          <a class="udd-item" href="dashboard.html">Dashboard</a>
          <a class="udd-item" href="profile.html">My Profile</a>
          <a class="udd-item" href="studies.html">My Studies</a>
          ${adminRow}
          <div class="udd-divider"></div>
          <button class="udd-item danger" id="auth-chip-signout">Sign Out</button>
        </div>
      </div>`;

    const btn = byId("auth-chip-btn");
    const dd = byId("auth-chip-dropdown");
    if (btn && dd) {
      btn.addEventListener("click", function (event) {
        event.stopPropagation();
        const open = dd.classList.toggle("open");
        btn.setAttribute("aria-expanded", open ? "true" : "false");
      });
      document.addEventListener("click", function () {
        dd.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
      });
    }

    byId("auth-chip-signout")?.addEventListener("click", function () {
      localStorage.removeItem("mta_token");
      localStorage.removeItem("mta_user");
      window.location.href = "index.html";
    });
  }

  function applyStats(stats, sourceLabel, updatedAt) {
    setStat("stat-samples", stats.samples);
    setStat("stat-countries", stats.countries);
    setStat("stat-results", stats.results);
    setStat("stat-studies", stats.studies);
    const refreshed = new Date(updatedAt);
    const stamp = refreshed.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    setFreshness(`Homepage metrics ${sourceLabel}. Last refresh ${stamp}.`);
  }

  async function loadWeeklyStats() {
    try {
      const raw = localStorage.getItem(STATS_CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached.updatedAt && Date.now() - cached.updatedAt < STATS_CACHE_TTL && cached.stats) {
          applyStats(cached.stats, "loaded from weekly cache", cached.updatedAt);
          return;
        }
      }
    } catch (error) {
      console.warn("Unable to read stats cache", error);
    }

    try {
      const statsUrl = typeof API_BASE !== "undefined"
        ? API_BASE.replace(/\/api\/v1$/, "") + "/api/v1/public/stats"
        : "/api/v1/public/stats";
      const stats = await fetch(statsUrl).then((response) => {
        if (!response.ok) throw new Error("stats fetch failed");
        return response.json();
      });
      const payload = { stats, updatedAt: Date.now() };
      localStorage.setItem(STATS_CACHE_KEY, JSON.stringify(payload));
      applyStats(stats, "refreshed from the API", payload.updatedAt);
    } catch (error) {
      console.warn("Unable to load public stats", error);
      setFreshness("Homepage metrics are temporarily unavailable.");
    }
  }

// ── Leaderboard helpers ─────────────────────────────────────────────────

  function _lbRowsHTML(entries) {
    return entries.map((e, i) => {
      const score = e.total_score ?? e.score ?? 0;
      const inst  = e.institution && e.institution !== "—"
        ? `<div class="leaderboard-inst">${escapeHtml(e.institution)}</div>` : "";
      return `<tr>
        <td><span class="leaderboard-rank ${i < 3 ? "top" : ""}">${i + 1}</span></td>
        <td><div class="leaderboard-name">${escapeHtml(e.full_name || "Anonymous")}</div>${inst}</td>
        <td class="leaderboard-score">${formatNumber(score)}</td>
      </tr>`;
    }).join("");
  }

  function _lbTableHTML(entries) {
    if (!entries.length) return '<div class="empty-state" style="padding:24px 0">No contributors yet.</div>';
    return `<table class="leaderboard-table" aria-label="Contributor leaderboard">
      <thead><tr><th style="width:36px">#</th><th>Name</th><th>Score</th></tr></thead>
      <tbody>${_lbRowsHTML(entries)}</tbody>
    </table>`;
  }

  function renderLeaderboard(entries) {
    const panel = byId("leaderboard-panel");
    if (!panel) return;
    panel.innerHTML = entries.length
      ? `<div class="leaderboard-wrap">${_lbTableHTML(entries)}</div>`
      : '<div class="empty-state">No contributors on the leaderboard yet.</div>';
  }

  // ── Full leaderboard modal ──────────────────────────────────────────────

  const _lbCache = {};

  function _ensureLbModal() {
    if (byId("lb-modal")) return;
    document.body.insertAdjacentHTML("beforeend", `
      <div id="lb-modal" class="lb-modal-backdrop" role="dialog" aria-modal="true" hidden>
        <div class="lb-modal-box">
          <div class="lb-modal-head">
            <span class="lb-modal-title">Top 100 Contributors</span>
            <button id="lb-modal-close" class="lb-modal-close" aria-label="Close">✕</button>
          </div>
          <div class="lb-modal-tabs" role="tablist">
            <button class="lb-tab active" data-period="all">All time</button>
            <button class="lb-tab" data-period="60days">Last 60 days</button>
            <button class="lb-tab" data-period="30days">Last 30 days</button>
          </div>
          <div id="lb-modal-body" class="lb-modal-body">
            <div class="empty-state" style="padding:32px 0">Loading…</div>
          </div>
        </div>
      </div>`);

    byId("lb-modal-close").addEventListener("click", _closeLbModal);
    byId("lb-modal").addEventListener("click", e => { if (e.target.id === "lb-modal") _closeLbModal(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") _closeLbModal(); });
    byId("lb-modal").querySelectorAll(".lb-tab").forEach(btn =>
      btn.addEventListener("click", () => _switchLbPeriod(btn.dataset.period))
    );
  }

  function _closeLbModal() {
    const m = byId("lb-modal");
    if (m) { m.hidden = true; document.body.style.overflow = ""; }
  }

  async function _switchLbPeriod(period) {
    byId("lb-modal").querySelectorAll(".lb-tab").forEach(b =>
      b.classList.toggle("active", b.dataset.period === period)
    );
    const body = byId("lb-modal-body");
    if (_lbCache[period]) {
      body.innerHTML = `<div class="leaderboard-wrap">${_lbTableHTML(_lbCache[period])}</div>`;
      return;
    }
    body.innerHTML = '<div class="empty-state" style="padding:32px 0">Loading…</div>';
    try {
      const data = await API.getLeaderboard({ limit: 100, period });
      _lbCache[period] = Array.isArray(data) ? data : (data.items || []);
      body.innerHTML = `<div class="leaderboard-wrap">${_lbTableHTML(_lbCache[period])}</div>`;
    } catch {
      body.innerHTML = '<div class="empty-state" style="padding:32px 0">Could not load leaderboard.</div>';
    }
  }

  function _openLbModal() {
    _ensureLbModal();
    byId("lb-modal").hidden = false;
    document.body.style.overflow = "hidden";
    _switchLbPeriod("all");
  }

  async function loadLeaderboard() {
    try {
      const data = await API.getLeaderboard({ limit: 10, period: "all" });
      const entries = Array.isArray(data) ? data : (data.items || []);
      _lbCache["all"] = entries;
      renderLeaderboard(entries);
      // Inject "See more" link once, only if there are entries
      if (entries.length && !byId("lb-see-more")) {
        const panel = byId("leaderboard-panel");
        if (panel) panel.insertAdjacentHTML("afterend",
          `<a id="lb-see-more" class="lb-see-more" href="#">See full leaderboard →</a>`);
        byId("lb-see-more").addEventListener("click", e => { e.preventDefault(); _openLbModal(); });
      }
    } catch (error) {
      console.warn("Unable to load leaderboard", error);
      const panel = byId("leaderboard-panel");
      if (panel) panel.innerHTML = '<div class="empty-state">Leaderboard unavailable right now.</div>';
    }
  }

  window.MTALeaderboard = {
    load: loadLeaderboard,
    openModal: _openLbModal,
    render: renderLeaderboard
  };

  function renderNewsletters(list) {
    const grid = byId("newsletters-grid");
    if (!grid) return;
    if (!list.length) {
      grid.innerHTML = '<div class="empty-state">No published updates yet.</div>';
      return;
    }

    grid.innerHTML = list.map((item) => {
      const published = item.published_at
        ? new Date(item.published_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
        : "Draft";
      return `
        <div class="brief-row">
          <div>
            <button type="button" class="brief-title" data-newsletter-id="${escapeHtml(item.id)}">${escapeHtml(item.title)}</button>
            <p class="brief-meta">${escapeHtml(item.summary || "No summary available yet.")} - ${published}</p>
          </div>
          <span class="brief-tag">Brief</span>
        </div>`;
    }).join("");

    grid.querySelectorAll("[data-newsletter-id]").forEach((button) => {
      button.addEventListener("click", function () {
        activeNewsletterTrigger = button;
        openNewsletter(button.getAttribute("data-newsletter-id"));
      });
    });
  }

  async function loadNewsletters() {
    try {
      const list = await API.getPublicNewsletters({ limit: 4 });
      renderNewsletters(Array.isArray(list) ? list : []);
    } catch (error) {
      console.warn("Unable to load newsletters", error);
      const grid = byId("newsletters-grid");
      if (grid) grid.innerHTML = '<div class="empty-state">Updates unavailable right now.</div>';
    }
  }

  async function openNewsletter(id) {
    const modal = byId("newsletter-modal");
    const content = byId("newsletter-modal-content");
    if (!modal || !content) return;
    modal.hidden = false;
    content.innerHTML = '<div class="empty-state">Loading newsletter...</div>';
    byId("newsletter-close")?.focus();
    try {
      const newsletter = await API.getPublicNewsletter(id);
      const published = newsletter.published_at
        ? new Date(newsletter.published_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
        : "";
      content.innerHTML = `
        <span class="news-date">${published}</span>
        <h2 class="modal-title" id="newsletter-modal-title">${escapeHtml(newsletter.title)}</h2>
        <div class="modal-body">${newsletter.body_html || "<p>No content supplied.</p>"}</div>`;
    } catch (error) {
      console.warn("Unable to open newsletter", error);
      content.innerHTML = '<div class="empty-state">Failed to load newsletter details.</div>';
    }
  }

  function closeNewsletter() {
    const modal = byId("newsletter-modal");
    if (modal) modal.hidden = true;
    if (activeNewsletterTrigger) activeNewsletterTrigger.focus();
  }

  async function loadReferenceData() {
    const [countries, toxinList, commodities, limits] = await Promise.all([
      API.countries(),
      API.toxins(),
      API.commodities(),
      API.getRegulatoryLimits({ limit: 1000 }),
    ]);
    countriesById = Object.fromEntries(countries.map((country) => [String(country.id), country.name]));
    commoditiesById = Object.fromEntries(commodities.map((commodity) => [String(commodity.id), commodity.name]));
    regulatoryLimits = Array.isArray(limits) ? limits : [];
    const toxinIdsWithLimits = new Set(regulatoryLimits.map((limit) => String(limit.toxin_id)));
    toxins = toxinList.filter((toxin) => toxinIdsWithLimits.has(String(toxin.id)));
  }

  function renderRegulatoryPreview(entries) {
    const list = byId("reg-preview-list");
    const countryCount = byId("reg-country-count");
    const codexCount = byId("reg-codex-count");
    const minLimit = byId("reg-min-limit");
    if (!list || !countryCount || !codexCount || !minLimit) return;

    if (!entries.length) {
      countryCount.textContent = "0";
      codexCount.textContent = "0";
      minLimit.textContent = "-";
      list.innerHTML = '<div class="empty-state">No published limits for this toxin yet.</div>';
      return;
    }

    const sorted = [...entries].sort((a, b) => Number(a.limit_value) - Number(b.limit_value));
    const uniqueCountries = new Set(entries.filter((entry) => !entry.is_codex && entry.country_id).map((entry) => String(entry.country_id)));
    const codex = entries.filter((entry) => entry.is_codex).length;
    countryCount.textContent = formatNumber(uniqueCountries.size);
    codexCount.textContent = formatNumber(codex);
    minLimit.textContent = `${sorted[0].limit_value} ${formatUnit(sorted[0].unit)}`;

    list.innerHTML = `
      <div class="reg-table-wrap">
        <table class="reg-intel-table" aria-label="Regulatory limits for selected toxin">
          <thead><tr><th>Country</th><th>Commodity</th><th>Limit</th><th>MRL</th></tr></thead>
          <tbody>
            ${sorted.map((entry) => {
              const country = entry.is_codex ? "Codex" : (countriesById[String(entry.country_id)] || "Not specified");
              const commodity = commoditiesById[String(entry.commodity_id)] || "All commodities";
              const limit = `${entry.limit_value} ${formatUnit(entry.unit)}`;
              const mrl = entry.limit_type ? entry.limit_type.replace(/_/g, " ") : "Maximum residue limit";
              return `
                <tr>
                  <td>${escapeHtml(country)} ${entry.is_codex ? '<span class="badge badge-blue">Codex</span>' : ""}</td>
                  <td>${escapeHtml(commodity)}</td>
                  <td>${escapeHtml(limit)}</td>
                  <td>${escapeHtml(mrl)}</td>
                </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function updateRegulatoryPreview(toxinId) {
    renderRegulatoryPreview(regulatoryLimits.filter((entry) => String(entry.toxin_id) === String(toxinId)));
  }

  function initRegulatorySelector() {
    const select = byId("reg-toxin-select");
    if (!select) return;
    if (!toxins.length) {
      select.innerHTML = '<option value="">No toxins with limits</option>';
      renderRegulatoryPreview([]);
      return;
    }

    select.innerHTML = toxins
      .map((toxin) => `<option value="${toxin.id}">${escapeHtml(toxin.abbreviation)} - ${escapeHtml(toxin.name)}</option>`)
      .join("");
    select.value = String(toxins[0].id);
    select.addEventListener("change", function () {
      updateRegulatoryPreview(select.value);
    });
    updateRegulatoryPreview(select.value);
  }

  function bindModalEvents() {
    byId("newsletter-close")?.addEventListener("click", closeNewsletter);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && byId("newsletter-modal") && !byId("newsletter-modal").hidden) closeNewsletter();
    });
    document.querySelectorAll("[data-close-newsletter='true']").forEach((element) => {
      element.addEventListener("click", closeNewsletter);
    });
  }

  function initLandingCarousel() {
    const track = byId("carousel-track");
    const dotsEl = byId("carousel-dots");
    const prevBtn = byId("carousel-prev");
    const nextBtn = byId("carousel-next");
    if (!track || !dotsEl || !prevBtn || !nextBtn) return;

    const landingImages = [
      { src: "assets/landing/slide-2.webp", caption: "Field sampling programme - smallholder maize farms" },
      { src: "assets/landing/slide-3.webp", caption: "Laboratory analysis - HPLC mycotoxin quantification" },
      { src: "assets/landing/slide-4.webp", caption: "Regional regulatory harmonisation workshop" },
    ];
    const fallback = [{ src: "assets/landing_pic.png", caption: "Pan-African mycotoxin surveillance atlas" }];
    let current = 0;
    let timer;

    function buildSlides(images) {
      track.innerHTML = "";
      dotsEl.innerHTML = "";
      images.forEach((image, index) => {
        const slide = document.createElement("div");
        slide.className = "carousel-slide";
        slide.innerHTML = `
          <img src="${escapeHtml(image.src)}" alt="${escapeHtml(image.caption)}">
          <div class="carousel-slide-overlay">
            <p class="carousel-slide-caption">${escapeHtml(image.caption)}</p>
          </div>`;
        track.appendChild(slide);

        const dot = document.createElement("button");
        dot.className = "carousel-dot" + (index === 0 ? " active" : "");
        dot.type = "button";
        dot.setAttribute("aria-label", `Slide ${index + 1}`);
        dot.addEventListener("click", () => goTo(index));
        dotsEl.appendChild(dot);
      });
    }

    function goTo(index) {
      const slides = track.querySelectorAll(".carousel-slide");
      const dots = dotsEl.querySelectorAll(".carousel-dot");
      if (!slides.length) return;
      current = (index + slides.length) % slides.length;
      track.style.transform = `translateX(-${current * 100}%)`;
      dots.forEach((dot, i) => dot.classList.toggle("active", i === current));
      resetTimer();
    }

    function resetTimer() {
      clearInterval(timer);
      timer = setInterval(() => goTo(current + 1), 5000);
    }

    prevBtn.addEventListener("click", () => goTo(current - 1));
    nextBtn.addEventListener("click", () => goTo(current + 1));

    let touchStartX = 0;
    track.addEventListener("touchstart", (event) => { touchStartX = event.touches[0].clientX; }, { passive: true });
    track.addEventListener("touchend", (event) => {
      const dx = event.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 40) goTo(dx < 0 ? current + 1 : current - 1);
    });

    buildSlides(landingImages);
    resetTimer();
    const firstImg = track.querySelector("img");
    if (firstImg) {
      firstImg.addEventListener("error", function onError() {
        firstImg.removeEventListener("error", onError);
        buildSlides(fallback);
        resetTimer();
      });
    }
  }

  async function init() {
    initThemeToggle();
    updateAuthEntry();
    // Initialise only the widgets present on the current page.
    if (byId("newsletter-modal")) bindModalEvents();
    if (byId("stat-samples")) loadWeeklyStats();
    if (byId("leaderboard-panel")) loadLeaderboard();
    if (byId("newsletters-grid")) loadNewsletters();
    if (byId("carousel-track")) initLandingCarousel();

    if (byId("reg-toxin-select")) {
      try {
        await loadReferenceData();
        initRegulatorySelector();
      } catch (error) {
        console.warn("[homepage] regulatory preview unavailable", error);
        const list = byId("reg-preview-list");
        if (list) list.innerHTML = '<div class="empty-state">Reference data unavailable for regulatory preview.</div>';
      }
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
