document.addEventListener("DOMContentLoaded", function () {
  initSearchPage();
});

const state = {
  query: "",
  country: "",
  mycotoxin: "",
  commodity: "",
  yearFrom: "",
  yearTo: "",
  tab: "studies",
  limit: 20,
  offset: 0,
  results: null,
  loading: false,
};

const _suggestTimer = { id: null };

function initSearchPage() {
  loadFilterOptions();
  bindSearchForm();
  hydrateFromUrl();
  if (state.query) {
    search();
  } else {
    renderEmptyState();
  }
}

function bindSearchForm() {
  const input = document.getElementById("search-input");
  const form = document.getElementById("search-form");
  const tabStud = document.getElementById("tab-studies");
  const tabOcc = document.getElementById("tab-occurrences");
  const prevBtn = document.getElementById("page-prev");
  const nextBtn = document.getElementById("page-next");

  if (input) {
    input.addEventListener("input", function () {
      state.query = input.value.trim();
      updateAccessionHint();
      clearTimeout(_suggestTimer.id);
      _suggestTimer.id = setTimeout(function () {
        suggest(state.query);
      }, 300);
    });
    input.addEventListener("focus", function () {
      if (input.value.trim().length >= 2) suggest(input.value.trim());
    });
  }

  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      state.query = input ? input.value.trim() : state.query;
      state.offset = 0;
      search();
    });
  }

  if (tabStud) tabStud.addEventListener("click", function () { switchTab("studies"); });
  if (tabOcc) tabOcc.addEventListener("click", function () { switchTab("occurrences"); });
  if (prevBtn) prevBtn.addEventListener("click", function () { paginate(-1); });
  if (nextBtn) nextBtn.addEventListener("click", function () { paginate(1); });

  ["country", "mycotoxin", "commodity", "yearFrom", "yearTo"].forEach(function (key) {
    const el = document.getElementById(fieldId(key));
    if (!el) return;
    el.addEventListener("change", function () {
      state[key] = el.value;
      state.offset = 0;
      search();
    });
  });
}

function fieldId(name) {
  const map = {
    country: "filter-country",
    mycotoxin: "filter-mycotoxin",
    commodity: "filter-commodity",
    yearFrom: "filter-year-from",
    yearTo: "filter-year-to",
  };
  return map[name];
}

function hydrateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  state.query = params.get("q") || "";
  state.country = params.get("country") || "";
  state.mycotoxin = params.get("mycotoxin") || "";
  state.commodity = params.get("commodity") || "";
  state.yearFrom = params.get("year_from") || "";
  state.yearTo = params.get("year_to") || "";
  state.tab = params.get("tab") === "occurrences" ? "occurrences" : "studies";
  state.offset = Number(params.get("offset") || 0);
  const input = document.getElementById("search-input");
  if (input) input.value = state.query;
  syncFilters();
  switchTab(state.tab, true);
  updateAccessionHint();
}

function syncFilters() {
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value || "";
  };
  set("filter-country", state.country);
  set("filter-mycotoxin", state.mycotoxin);
  set("filter-commodity", state.commodity);
  set("filter-year-from", state.yearFrom);
  set("filter-year-to", state.yearTo);
}

function updateAccessionHint() {
  const hint = document.getElementById("accession-hint");
  if (!hint) return;
  hint.textContent = isAccession(state.query) ? "Lookup accession detected" : "Search supports studies and occurrences";
}

function isAccession(q) {
  return /^MSA-\d{4}-\d+$/i.test(q) || /^[A-Z]{2}_\d{6}_\d+$/i.test(q);
}

async function suggest(q) {
  const box = document.getElementById("suggestions");
  if (!box) return;
  if (!q || q.length < 2) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  try {
    const res = await fetch(`${API_BASE}/public/search/suggest?q=${encodeURIComponent(q)}&limit=8`);
    if (!res.ok) { box.hidden = true; return; }
    const data = await res.json();
    const groups = {};
    (data.results || []).forEach(function (item) {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    });
    const html = Object.keys(groups).map(function (cat) {
      const items = groups[cat].map(function (item) {
        return `<button type="button" class="suggestion-item" data-value="${escapeHtml(item.label)}">
          <span class="suggestion-label-main">${escapeHtml(item.label)}</span>
          <span class="suggestion-sublabel">${escapeHtml(item.sublabel || cat)}</span>
        </button>`;
      }).join("");
      return `<div class="suggestion-group">
        <div class="suggestion-label">${escapeHtml(cat)}</div>
        ${items}
      </div>`;
    }).join("");
    box.innerHTML = html || '<div class="search-hint">No suggestions found.</div>';
    box.hidden = !html;
    box.querySelectorAll("[data-value]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const value = btn.getAttribute("data-value") || "";
        const input = document.getElementById("search-input");
        if (input) input.value = value;
        state.query = value;
        box.hidden = true;
        search();
      });
    });
  } catch {
    box.hidden = true;
  }
}

async function loadFilterOptions() {
  const mapping = [
    ["filter-country", "/occurrences/ref/countries", "country"],
    ["filter-mycotoxin", "/occurrences/ref/mycotoxins", "mycotoxin"],
    ["filter-commodity", "/occurrences/ref/commodities", "commodity"],
  ];
  for (const [id, path, cacheKey] of mapping) {
    const el = document.getElementById(id);
    if (!el) continue;
    try {
      const cached = sessionStorage.getItem(`mta:${cacheKey}`);
      const data = cached ? JSON.parse(cached) : null;
      const rows = data || await fetch(`${API_BASE}/public${path}`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
      if (!data) sessionStorage.setItem(`mta:${cacheKey}`, JSON.stringify(rows));
      const items = normalizeRows(rows);
      el.innerHTML = `<option value="">All ${cacheKey[0].toUpperCase() + cacheKey.slice(1)}s</option>` +
        items.map(function (item) {
          const value = item.iso2 || item.abbreviation || item.name || "";
          const label = item.name || item.label || value;
          return `<option value="${escapeAttr(value)}">${escapeHtml(label)}</option>`;
        }).join("");
      el.value = state[cacheKey] || "";
    } catch {
      // keep defaults
    }
  }
}

async function search() {
  if (!state.query || state.query.length < 2) {
    renderEmptyState();
    return;
  }
  setLoading(true);
  const params = new URLSearchParams({
    q: state.query,
    limit: String(state.limit),
    offset: String(state.offset),
  });
  if (state.country) params.set("country", state.country);
  if (state.mycotoxin) params.set("mycotoxin", state.mycotoxin);
  if (state.commodity) params.set("commodity", state.commodity);
  if (state.yearFrom) params.set("year_from", state.yearFrom);
  if (state.yearTo) params.set("year_to", state.yearTo);
  if (state.tab) params.set("entity_type", state.tab === "studies" ? "study" : "occurrence");
  try {
    const res = await fetch(`${API_BASE}/public/search/?${params.toString()}`);
    if (!res.ok) {
      let detail = `Search error (${res.status})`;
      try { const e = await res.json(); detail = e?.detail?.message || e?.detail || detail; } catch {}
      throw new Error(detail);
    }
    const data = await res.json();
    state.results = data;
    updateUrl();
    renderResults();
  } catch (err) {
    renderMessage(`Search failed: ${err.message}`);
  } finally {
    setLoading(false);
  }
}

function updateUrl() {
  const params = new URLSearchParams();
  if (state.query) params.set("q", state.query);
  if (state.country) params.set("country", state.country);
  if (state.mycotoxin) params.set("mycotoxin", state.mycotoxin);
  if (state.commodity) params.set("commodity", state.commodity);
  if (state.yearFrom) params.set("year_from", state.yearFrom);
  if (state.yearTo) params.set("year_to", state.yearTo);
  if (state.tab) params.set("tab", state.tab);
  if (state.offset) params.set("offset", String(state.offset));
  history.pushState({}, "", `${location.pathname}?${params.toString()}`);
}

function renderResults() {
  const studies = state.results?.studies || { data: [], total: 0, count: 0, offset: 0, limit: state.limit };
  const occ = state.results?.occurrences || { data: [], total: 0, count: 0, offset: 0, limit: state.limit };
  const bucket = state.tab === "studies" ? studies : occ;
  const totalEl = document.getElementById("result-total");
  const studiesTotal = document.getElementById("studies-total");
  const occTotal = document.getElementById("occurrences-total");
  const body = document.getElementById("results-body");
  const meta = document.getElementById("results-meta");
  if (totalEl) totalEl.textContent = String(bucket.total || 0);
  if (studiesTotal) studiesTotal.textContent = String(studies.total || 0);
  if (occTotal) occTotal.textContent = String(occ.total || 0);
  if (meta) meta.textContent = `Showing ${bucket.count ? bucket.offset + 1 : 0}–${bucket.offset + bucket.count} of ${bucket.total || 0}`;
  if (!body) return;
  if (!bucket.data || !bucket.data.length) {
    renderEmptyState(true);
    return;
  }
  body.innerHTML = state.tab === "studies"
    ? bucket.data.map(renderStudyCard).join("")
    : bucket.data.map(renderOccurrenceCard).join("");
  updatePager(bucket);
  document.getElementById("results-wrap")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function normalizeRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.results)) return payload.results;
  return Object.values(payload).find(Array.isArray) || [];
}

function renderStudyCard(item) {
  const authors = Array.isArray(item.authors) ? item.authors.join(", ") : (item.authors || "Unknown authors");
  return `<article class="surface-card result-card">
    <div class="badge-row">
      <span class="badge badge-blue">${escapeHtml(item.accession || "MSA")}</span>
      ${item.quality_tier ? `<span class="badge badge-green">${escapeHtml(item.quality_tier)}</span>` : ""}
    </div>
    <h3>${escapeHtml(item.display_title || item.title || "Untitled study")}</h3>
    <div class="result-line">${escapeHtml(authors)} · ${escapeHtml(item.journal || "Journal unknown")} · ${escapeHtml(String(item.publication_year || ""))}</div>
    <div class="result-actions">
      <div class="result-line">${item.doi ? `<a class="panel-link" href="https://doi.org/${encodeURIComponent(item.doi)}" target="_blank" rel="noreferrer">DOI</a>` : ""}</div>
      <a class="btn btn-ghost btn-sm" href="/study-detail.html?id=${encodeURIComponent(item.entity_id)}">View study →</a>
    </div>
  </article>`;
}

function renderOccurrenceCard(item) {
  const country = item.country_name ? `${escapeHtml(item.country_name)}${item.country_iso2 ? ` (${escapeHtml(item.country_iso2)})` : ""}` : "Country unknown";
  const meta = [item.commodity_name, item.commodity_category, item.publication_year].filter(Boolean).join(" · ");
  const toxin = [item.mycotoxin_name || item.mycotoxin_abbr, item.final_score ? `Score: ${item.final_score}` : ""].filter(Boolean).join(" — ");
  return `<article class="surface-card result-card">
    <div class="badge-row">
      <span class="badge badge-blue">${escapeHtml(item.accession || "MTA")}</span>
      <span class="badge badge-amber">${country}</span>
    </div>
    <h3>${escapeHtml(item.display_title || item.accession || "Occurrence")}</h3>
    <div class="result-line">${escapeHtml(meta)}</div>
    <div class="result-line">Toxin: ${escapeHtml(toxin || "—")}</div>
    <div class="result-actions">
      <div class="result-line">${item.doi ? `<a class="panel-link" href="https://doi.org/${encodeURIComponent(item.doi)}" target="_blank" rel="noreferrer">DOI</a>` : ""}</div>
      <a class="btn btn-ghost btn-sm" href="/sample-detail.html?accession=${encodeURIComponent(item.accession || item.entity_id || "")}">View occurrence →</a>
    </div>
  </article>`;
}

function updatePager(bucket) {
  const prev = document.getElementById("page-prev");
  const next = document.getElementById("page-next");
  const info = document.getElementById("pager-info");
  if (prev) prev.disabled = bucket.offset <= 0;
  if (next) next.disabled = bucket.offset + bucket.count >= bucket.total;
  if (info) info.textContent = bucket.total
    ? `Showing ${bucket.offset + 1}–${bucket.offset + bucket.count} of ${bucket.total}`
    : "No results";
}

function paginate(direction) {
  const bucket = state.tab === "studies" ? state.results?.studies : state.results?.occurrences;
  if (!bucket) return;
  state.offset = Math.max(0, state.offset + (direction * state.limit));
  search();
}

function switchTab(tab, silent) {
  state.tab = tab;
  state.offset = 0;
  document.getElementById("tab-studies")?.classList.toggle("active", tab === "studies");
  document.getElementById("tab-occurrences")?.classList.toggle("active", tab === "occurrences");
  if (!silent && state.query) search();
}

function renderEmptyState(withSuggestion) {
  const body = document.getElementById("results-body");
  if (!body) return;
  body.innerHTML = `
    <div class="surface-card empty-hero">
      <div class="hero-kicker">Search</div>
      <h2 class="hero-title" style="font-size:clamp(1.6rem,4vw,2.4rem);">Try searching for mycotoxins, countries, or studies</h2>
      <p>${withSuggestion ? "No records matched your current search. Try broadening the filters or searching a different term." : "Try: Aflatoxin Nigeria Maize"}</p>
      <div class="badge-row">
        <a class="btn btn-primary" href="/api-docs.html">API docs →</a>
        <a class="btn btn-ghost" href="/search.html?q=aflatoxin">Try aflatoxin</a>
      </div>
    </div>`;
  updatePager({ offset: 0, count: 0, total: 0 });
}

function renderMessage(message) {
  const body = document.getElementById("results-body");
  if (body) body.innerHTML = `<div class="surface-card empty-hero"><p>${escapeHtml(message)}</p></div>`;
}

function setLoading(flag) {
  state.loading = flag;
  const loader = document.getElementById("search-loading");
  if (loader) loader.hidden = !flag;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}