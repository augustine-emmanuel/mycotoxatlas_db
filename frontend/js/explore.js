// ── UX Audit fixes: debounce, AbortController, URL state ──
let _filterDebounceTimer = null;
let _currentRequest = null;

function _debounce(fn, delay) {
  return function(...args) {
    clearTimeout(_filterDebounceTimer);
    _filterDebounceTimer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function _serializeFiltersToURL() {
  const params = new URLSearchParams();
  const fields = ['f-country','f-toxin','f-commodity','f-stage','f-exceedance'];
  fields.forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value) params.set(id.replace('f-',''), el.value);
  });
  const qs = params.toString();
  const newUrl = qs ? `${location.pathname}?${qs}` : location.pathname;
  history.replaceState(null, '', newUrl);
}

function _restoreFiltersFromURL() {
  const params = new URLSearchParams(location.search);
  const map = {country:'f-country', toxin:'f-toxin', commodity:'f-commodity', stage:'f-stage', exceedance:'f-exceedance'};
  Object.entries(map).forEach(([key, id]) => {
    const val = params.get(key);
    const el = document.getElementById(id);
    if (val && el) el.value = val;
  });
}

function _updateResultCount(shown, total, activeFilters) {
  const el = document.getElementById('result-count');
  if (!el) return;
  if (!total && total !== 0) {
    el.textContent = 'Showing approved occurrence records — open access, no login required';
    return;
  }
  if (activeFilters && activeFilters.length) {
    el.textContent = `Showing ${shown.toLocaleString()} of ${total.toLocaleString()} records for ${activeFilters.join(' · ')}`;
  } else {
    el.textContent = `Showing ${shown.toLocaleString()} approved records`;
  }
}

function _setExportFeedback(state) {
  const btn = document.getElementById('export-csv-btn');
  if (!btn) return;
  if (state === 'loading') {
    btn.disabled = true;
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation:spin .7s linear infinite"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg> Preparing…';
  } else {
    btn.disabled = false;
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7,10 12,15 17,10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> Export CSV';
    if (state === 'done') {
      if (typeof showToast === 'function') showToast('Download started', 'success', 4000);
    }
  }
}

document.addEventListener("DOMContentLoaded", function () {
  bootInternalPage({ requireAuth: false });
  initPwaPage({
    replayQueueOnOnline: true,
    queueBadge: true,
    updateToast: true,
    adjustMainPadding: true,
  });

  let currentPage = 0;
  const pageSize = 50;
  let allResults = [];
  const refData = { countries: {}, toxins: {}, commodities: {}, methods: {} };

  async function loadRefData() {
    try {
      const [countries, toxins, commodities, methods] = await Promise.all([API.countries(), API.toxins(), API.commodities(), API.methods()]);
      refData.countriesFull = countries;  // full objects with iso2, for map centroid lookup
      countries.forEach(function (item) {
        refData.countries[item.id] = item.name;
      });
      toxins.forEach(function (item) {
        refData.toxins[item.id] = item.abbreviation + " - " + item.name;
      });
      methods.forEach(function (item) {
        refData.methods[item.id] = item.abbreviation;
      });
      commodities.forEach(function (item) {
        refData.commodities[item.id] = { name: item.name, category: item.category };
      });

      const countrySelect = document.getElementById("f-country");
      const african = countries.filter(function (item) { return item.is_african; });
      const world = countries.filter(function (item) { return !item.is_african; });
      if (african.length) {
        const group = document.createElement("optgroup");
        group.label = "Africa";
        african.forEach(function (item) {
          group.appendChild(new Option(item.name, item.id));
        });
        countrySelect.appendChild(group);
      }
      if (world.length) {
        const group = document.createElement("optgroup");
        group.label = "Rest of world";
        world.forEach(function (item) {
          group.appendChild(new Option(item.name, item.id));
        });
        countrySelect.appendChild(group);
      }

      toxins.forEach(function (item) {
        addOption("f-toxin", item.id, item.abbreviation + " - " + item.name);
      });

      const categoryMap = {};
      commodities.forEach(function (item) {
        if (!categoryMap[item.category]) categoryMap[item.category] = [];
        categoryMap[item.category].push(item);
      });
      const commoditySelect = document.getElementById("f-commodity");
      Object.keys(categoryMap).sort().forEach(function (category) {
        const group = document.createElement("optgroup");
        group.label = category.replace(/_/g, " ").replace(/\b\w/g, function (letter) { return letter.toUpperCase(); });
        categoryMap[category].forEach(function (item) {
          group.appendChild(new Option(item.name, item.id));
        });
        commoditySelect.appendChild(group);
      });
    } catch (error) {
      toast("Failed to load filters: " + error.message, "error");
    }
  }

  function addOption(selectId, value, label) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    document.getElementById(selectId).appendChild(opt);
  }

  function buildFilterParams() {
    const params = {};
    const country = document.getElementById("f-country").value;
    const toxin = document.getElementById("f-toxin").value;
    const commodity = document.getElementById("f-commodity").value;
    const stage = document.getElementById("f-stage").value;
    const exceed = document.getElementById("f-exceedance").value;
    if (country) params.country_id = parseInt(country, 10);
    if (toxin) params.toxin_id = parseInt(toxin, 10);
    if (commodity) params.commodity_id = parseInt(commodity, 10);
    if (stage) params.food_chain_stage = stage;
    if (exceed === "exceeds_national") params.exceeds_national_limit = true;
    if (exceed === "exceeds_codex") params.exceeds_codex_limit = true;
    return params;
  }

  async function loadResults() {
    showLoading("results-table-wrap");
    const params = Object.assign({ skip: currentPage * pageSize, limit: pageSize }, buildFilterParams());
    try {
      const data = await API.getResults(params);
      allResults = data;
      window._mtaCurrentExploreResults = data;
      window._mtaExploreRefData = refData;
      renderTable(data);
      if (window.ExploreMap) ExploreMap.render(data, refData);

      const countEl = document.getElementById("result-count");
      if (data.length === 0 && currentPage === 0) {
        countEl.textContent = "No results found";
      } else {
        countEl.textContent = "Showing " + (currentPage * pageSize + 1) + "-" + (currentPage * pageSize + data.length) + " approved results";
      }

      document.getElementById("btn-prev").disabled = currentPage === 0;
      document.getElementById("btn-next").disabled = data.length < pageSize;
      document.getElementById("page-info").textContent = "Page " + (currentPage + 1);
    } catch (error) {
      document.getElementById("results-table-wrap").innerHTML = '<div class="alert alert-error" style="margin:20px;">' + escHtml(error.message) + "</div>";
    }
  }

  function renderTable(results) {
    const wrap = document.getElementById("results-table-wrap");
    if (!results.length) {
      wrap.innerHTML = `
        <div class="empty" style="padding:48px 24px;">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <h3>No results found</h3>
          <p style="max-width:380px;margin:0 auto;">
            Results only appear here after a study is <strong style="color:var(--lime)">approved</strong> and has
            samples, analyses, and concentration measurements attached.<br><br>
            If you have just approved a study, make sure it has samples -> analyses -> results entered through the
            <a href="submit.html" style="color:var(--lime)">Submit Data</a> wizard.
          </p>
        </div>`;
      return;
    }

    wrap.innerHTML = `
      <div class="table-wrap table-wide" style="border:none;border-radius:0;">
        <table>
          <thead><tr>
            <th>MTA Accession</th><th>Country</th><th>Region</th><th>Year</th>
            <th>Season</th><th>Stage</th><th>Commodity Type</th><th>Commodity</th>
            <th>Toxin</th><th>Mean (ug/kg)</th><th>Min</th><th>Max</th><th>SD</th>
            <th>% Positive</th><th>n Tested</th><th>Unit</th><th>LOD</th><th>LOQ</th>
            <th>Storage</th><th>Moisture %</th><th>aw</th>
            <th>Method</th><th>Lab</th><th>Accredited</th>
            <th>Nat. Limit</th><th>Codex Limit</th><th>Source</th>
          </tr></thead>
          <tbody>
            ${results.map(function (result, index) {
              return `
              <tr onclick="showDetail(${index})" style="cursor:pointer;">
                <td class="td-mono" style="white-space:nowrap;">${result.accession_number ? '<a href="sample-detail.html?accession=' + encodeURIComponent(result.accession_number) + '" onclick="event.stopPropagation()" style="color:var(--lime);font-weight:700;text-decoration:none;">' + escHtml(result.accession_number) + '</a>' : '<span class="text-muted">—</span>'}</td>
                <td style="white-space:nowrap;">${escHtml(refData.countries[result.country_id] || "—")}</td>
                <td class="text-muted text-sm">${escHtml(result.region || "—")}</td>
                <td class="td-mono">${result.collection_year ?? "—"}</td>
                <td class="text-sm">${escHtml((result.collection_season || "—").replace(/_/g, " "))}</td>
                <td class="text-sm">${escHtml((result.food_chain_stage || "—").replace(/_/g, " "))}</td>
                <td><span class="commodity-type-pill">${escHtml((refData.commodities[result.commodity_id]?.category || "—").replace(/_/g, " "))}</span></td>
                <td>${escHtml(refData.commodities[result.commodity_id]?.name || "—")}</td>
                <td>${escHtml(refData.toxins[result.toxin_id] || "—")}</td>
                <td class="td-mono">${result.concentration_mean != null ? Number(result.concentration_mean).toFixed(3) : "—"}</td>
                <td class="td-mono text-muted">${result.concentration_min != null ? Number(result.concentration_min).toFixed(3) : "—"}</td>
                <td class="td-mono text-muted">${result.concentration_max != null ? Number(result.concentration_max).toFixed(3) : "—"}</td>
                <td class="td-mono text-muted">${result.concentration_sd != null ? Number(result.concentration_sd).toFixed(3) : "—"}</td>
                <td class="td-mono">${result.pct_positive != null ? result.pct_positive + "%" : "—"}</td>
                <td class="td-mono">${result.n_samples_tested ?? "—"}</td>
                <td class="td-mono text-sm">${escHtml((result.unit || "—").replace("ug_per_kg", "ug/kg").replace("mg_per_kg", "mg/kg").replace("ng_per_g", "ng/g"))}</td>
                <td class="td-mono text-muted">${result.lod ?? "—"}</td>
                <td class="td-mono text-muted">${result.loq ?? "—"}</td>
                <td class="text-sm">${escHtml((result.storage_type || "—").replace(/_/g, " "))}</td>
                <td class="td-mono">${result.moisture_content_pct != null ? result.moisture_content_pct + "%" : "—"}</td>
                <td class="td-mono">${result.water_activity ?? "—"}</td>
                <td class="text-sm" style="white-space:nowrap;">${escHtml(refData.methods[result.method_id] || "—")}</td>
                <td class="text-sm">${escHtml(result.laboratory_name || "—")}</td>
                <td>${result.is_accredited ? '<span class="badge badge-green text-sm">Yes</span>' : '<span class="text-muted text-sm">—</span>'}</td>
                <td>${boolBadge(result.exceeds_national_limit)}</td>
                <td>${boolBadge(result.exceeds_codex_limit)}</td>
                <td class="text-sm">${escHtml((result.source_type || "—").replace(/_/g, " "))}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  }

  window.showDetail = function showDetail(index) {
    const result = allResults[index];
    if (!result) return;
    const panel = document.getElementById("detail-panel");
    document.getElementById("detail-content").innerHTML = `
      <div class="form-row cols-3" style="margin:0;">
        <div>
          <div class="stat-label">Commodity Type</div>
          <div style="text-transform:capitalize;">${escHtml((refData.commodities[result.commodity_id]?.category || "—").replace(/_/g, " "))}</div>
        </div>
        <div>
          <div class="stat-label">Commodity</div>
          <div style="font-weight:500;">${escHtml(refData.commodities[result.commodity_id]?.name || "—")}</div>
        </div>
        <div>
          <div class="stat-label">Toxin</div>
          <div style="font-weight:500;">${escHtml(refData.toxins[result.toxin_id] || result.toxin_id)}</div>
        </div>
      </div>
      <div class="divider"></div>
      <div class="form-row cols-3" style="margin:0;">
        <div>
          <div class="stat-label">Country</div>
          <div style="font-weight:500;">${escHtml(refData.countries[result.country_id] || "—")}</div>
        </div>
        <div>
          <div class="stat-label">Mean Concentration</div>
          <div class="td-mono" style="font-size:1.2rem;color:var(--amber);">${result.concentration_mean !== null ? Number(result.concentration_mean).toFixed(4) + " " + (result.unit || "") : "Not reported"}</div>
        </div>
        <div>
          <div class="stat-label">Prevalence</div>
          <div class="td-mono" style="font-size:1.2rem;">${result.pct_positive !== null ? result.pct_positive + "%" : "—"} <span style="font-size:.8rem;color:var(--text-dim);">(${result.n_samples_positive ?? "?"}/${result.n_samples_tested ?? "?"})</span></div>
        </div>
      </div>
      <div class="divider"></div>
      <div class="form-row cols-4" style="margin:0;">
        <div><div class="stat-label">Min</div><div class="td-mono">${result.concentration_min ?? "—"}</div></div>
        <div><div class="stat-label">Max</div><div class="td-mono">${result.concentration_max ?? "—"}</div></div>
        <div><div class="stat-label">LOD</div><div class="td-mono">${result.lod ?? "—"}</div></div>
        <div><div class="stat-label">LOQ</div><div class="td-mono">${result.loq ?? "—"}</div></div>
      </div>
      <div class="divider"></div>
      <div class="form-row cols-2" style="margin:0;">
        <div>
          <div class="stat-label">National Limit</div>
          ${boolBadge(result.exceeds_national_limit)}
        </div>
        <div>
          <div class="stat-label">Codex Limit</div>
          ${boolBadge(result.exceeds_codex_limit)}
        </div>
      </div>
      <div class="divider"></div>
      <div class="form-row cols-2" style="margin:0;">
        <div><div class="stat-label">Below-LOD handling</div><div class="td-mono text-sm">${escHtml(result.below_lod_stored_as || "—")}</div></div>
        <div><div class="stat-label">Record ID</div><div class="td-mono text-sm text-muted">${result.id}</div></div>
      </div>
      ${result.ncbi_accessions && result.ncbi_accessions.length ? `
      <div class="divider"></div>
      <div>
        <div class="stat-label" style="margin-bottom:8px;">NCBI Accession(s)</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${result.ncbi_accessions.map(function (acc) {
            return `
            <a href="https://www.ncbi.nlm.nih.gov/search/all/?term=${encodeURIComponent(acc)}"
               target="_blank" rel="noopener"
               style="display:inline-flex;align-items:center;gap:5px;padding:4px 12px;background:var(--lime-glow);border:1px solid rgba(126,200,80,.3);border-radius:20px;font-size:.78rem;font-weight:600;color:var(--lime);text-decoration:none;"
               title="Search NCBI for ${acc}">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15,3 21,3 21,9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
              ${escHtml(acc)}
            </a>`;
          }).join("")}
        </div>
      </div>` : ""}
      `;
    panel.classList.remove("hidden");
    panel.scrollIntoView({ behavior: "smooth" });
  };

  window.applyFilters = function applyFilters() {
    currentPage = 0;
    loadResults();
  };

  window.clearFilters = function clearFilters() {
    ["f-country", "f-toxin", "f-commodity", "f-stage", "f-exceedance"].forEach(function (id) {
      document.getElementById(id).value = "";
    });
    applyFilters();
  };

  window.nextPage = function nextPage() {
    currentPage += 1;
    loadResults();
  };

  window.prevPage = function prevPage() {
    if (currentPage > 0) {
      currentPage -= 1;
      loadResults();
    }
  };

  window._exportCSVOriginal = function _exportCSVOriginal() {
    const rows = window._mtaCurrentExploreResults || [];
    const refs = window._mtaExploreRefData || refData;
    if (!rows.length) {
      toast("No records to export for the current filters.", "error");
      return;
    }
    const headers = ["country", "region", "year", "commodity", "toxin", "mean", "unit", "n_tested", "pct_positive", "exceeds_national_limit", "exceeds_codex_limit"];
    const csvRows = [headers.join(",")].concat(rows.map(function (result) {
      const values = [
        refs.countries[result.country_id] || "",
        result.region || "",
        result.collection_year || "",
        refs.commodities[result.commodity_id]?.name || "",
        refs.toxins[result.toxin_id] || "",
        result.concentration_mean ?? "",
        result.unit || "",
        result.n_samples_tested ?? "",
        result.pct_positive ?? "",
        result.exceeds_national_limit ?? "",
        result.exceeds_codex_limit ?? "",
      ];
      return values.map(function (value) {
        return '"' + String(value).replace(/"/g, '""') + '"';
      }).join(",");
    }));
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "mycotoxatlas-results.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  loadRefData().then(function () {
    loadResults();
    if (window.ExploreMap) ExploreMap.init();
  });
});

// Debounced wrapper used by filter onchange handlers
const applyFiltersDebounced = _debounce(function() {
  _serializeFiltersToURL();
  applyFilters();
}, 300);


function exportCSV() {
  _setExportFeedback('loading');
  try {
    if (typeof window._exportCSVOriginal !== 'function') {
      throw new Error('Export is not ready yet.');
    }
    window._exportCSVOriginal();
    setTimeout(() => _setExportFeedback('done'), 800);
  } catch(e) {
    _setExportFeedback('idle');
    if (typeof showToast === 'function') showToast('Export failed. Please try again.', 'error', 6000);
  }
}
