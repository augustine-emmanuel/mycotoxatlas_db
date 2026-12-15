document.addEventListener("DOMContentLoaded", function () {
  bootInternalPage({ requireAuth: false });
  initPwaPage();

  const regionOrder = ["North", "West", "Central", "East", "Southern", "Other"];
  const GEOJSON_URL = "/countries.geojson";
  const GEOJSON_CACHE_KEY = "mta_africa_geojson_cache_v1";
  const GEOJSON_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  let countriesCache = [];
  let currentAtlas = [];
  let currentCodex = [];
  let leafletMap = null;
  let leafletLayer = null;
  let africaFeatures = [];

  async function init() {
    try {
      const [toxins, commodities, countries] = await Promise.all([API.toxins(), API.commodities(), API.countries()]);
      countriesCache = countries.filter(function (country) {
        return country.is_african;
      });

      const toxinSelect = document.getElementById("map-toxin");
      toxins.forEach(function (toxin) {
        toxinSelect.appendChild(new Option(toxin.abbreviation + " - " + toxin.name, toxin.id));
      });

      const commoditySelect = document.getElementById("map-commodity");
      commoditySelect.appendChild(new Option("All commodities", ""));
      const grouped = {};
      commodities.forEach(function (commodity) {
        if (!grouped[commodity.category]) grouped[commodity.category] = [];
        grouped[commodity.category].push(commodity);
      });
      Object.keys(grouped).sort().forEach(function (category) {
        const group = document.createElement("optgroup");
        group.label = category.replace(/_/g, " ").replace(/\b\w/g, function (letter) { return letter.toUpperCase(); });
        grouped[category].forEach(function (commodity) {
          group.appendChild(new Option(commodity.name, commodity.id));
        });
        commoditySelect.appendChild(group);
      });

      initLeafletMap();
      try {
        africaFeatures = await loadAfricaGeometry();
      } catch (geometryError) {
        console.warn("[map] geometry unavailable", geometryError);
        africaFeatures = [];
        document.getElementById("atlas-map-caption").textContent = "Map geometry is unavailable, but the regulatory table is still available.";
      }
      if (toxins.length) loadMapData();
    } catch (error) {
      document.getElementById("atlas-map-caption").textContent = "Could not initialize the choropleth map.";
    }
  }

  function initLeafletMap() {
    if (!window.L) {
      const mapEl = document.getElementById("atlas-map");
      if (mapEl) {
        mapEl.innerHTML = '<div class="empty" style="height:100%;display:grid;place-items:center;padding:24px;text-align:center;"><h3>Map library unavailable</h3><p>The regulatory table below is still available.</p></div>';
      }
      leafletMap = null;
      return;
    }
    leafletMap = L.map("atlas-map", {
      zoomControl: true,
      attributionControl: true,
      minZoom: 2,
      maxZoom: 8,
      worldCopyJump: false,
    });

    leafletMap.attributionControl.setPrefix("");

    const backgroundBounds = [[-40, -30], [40, 65]];
    leafletMap.fitBounds(backgroundBounds);
  }

  async function loadAfricaGeometry() {
    const cached = readGeometryCache();
    if (cached) return filterAfricaFeatures(cached);

    const response = await fetch(GEOJSON_URL);
    if (!response.ok) throw new Error("Failed to load hosted country geometry");
    const geojson = await response.json();
    writeGeometryCache(geojson);
    return filterAfricaFeatures(geojson);
  }

  function readGeometryCache() {
    try {
      const raw = localStorage.getItem(GEOJSON_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed.timestamp || Date.now() - parsed.timestamp > GEOJSON_CACHE_TTL_MS) return null;
      return parsed.data;
    } catch (_) {
      return null;
    }
  }

  function writeGeometryCache(data) {
    try {
      localStorage.setItem(GEOJSON_CACHE_KEY, JSON.stringify({
        timestamp: Date.now(),
        data: data,
      }));
    } catch (_) {}
  }

  function filterAfricaFeatures(geojson) {
    const isoSet = new Set(countriesCache.map(function (country) { return country.iso2; }));
    return (geojson.features || []).filter(function (feature) {
      return isoSet.has(feature.properties["ISO3166-1-Alpha-2"]);
    });
  }

  window.loadMapData = async function loadMapData() {
    const toxinId = document.getElementById("map-toxin").value;
    const commodityId = document.getElementById("map-commodity").value;
    if (!toxinId) return;

    const tableEl = document.getElementById("limits-table");
    tableEl.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
    document.getElementById("atlas-map-caption").textContent = "Refreshing hosted geometry overlay...";

    try {
      if (!africaFeatures.length) {
        try {
          africaFeatures = await loadAfricaGeometry();
        } catch (geometryError) {
          console.warn("[map] geometry unavailable", geometryError);
          africaFeatures = [];
        }
      }

      const limits = await API.getLimits({ toxin_id: parseInt(toxinId, 10) });
      const filteredLimits = commodityId
        ? limits.filter(function (limit) { return String(limit.commodity_id) === commodityId || limit.commodity_id == null; })
        : limits;

      if (!filteredLimits.length) {
        tableEl.innerHTML = '<div class="empty"><h3>No limits found for this filter</h3></div>';
        currentAtlas = [];
        currentCodex = [];
        updateSummary([], []);
        renderChoropleth([]);
        renderEmptyDetail();
        return;
      }

      const countryMap = {};
      countriesCache.forEach(function (country) {
        countryMap[country.id] = country;
      });

      currentCodex = filteredLimits
        .filter(function (limit) { return limit.is_codex; })
        .sort(function (a, b) { return a.limit_value - b.limit_value; });
      currentAtlas = buildAtlasData(filteredLimits, countryMap);

      renderChoropleth(currentAtlas);
      renderTable(filteredLimits, countryMap);
      updateSummary(currentAtlas, currentCodex);
      if (currentAtlas.length) {
        renderCountryDetail(currentAtlas.slice().sort(function (a, b) { return a.strictest.limit_value - b.strictest.limit_value; })[0], currentCodex);
      } else {
        renderEmptyDetail();
      }
    } catch (error) {
      tableEl.innerHTML = '<div class="alert alert-error">' + escHtml(error.message) + "</div>";
      document.getElementById("atlas-map-caption").textContent = "Hosted geometry is unavailable right now.";
      renderChoropleth([]);
      renderEmptyDetail();
    }
  };

  function buildAtlasData(limits, countryMap) {
    const grouped = {};
    limits
      .filter(function (limit) { return !limit.is_codex && limit.country_id; })
      .forEach(function (limit) {
        if (!grouped[limit.country_id]) grouped[limit.country_id] = [];
        grouped[limit.country_id].push(limit);
      });

    return Object.keys(grouped)
      .map(function (countryId) {
        const entries = grouped[countryId].sort(function (a, b) { return a.limit_value - b.limit_value; });
        return {
          country: countryMap[countryId],
          strictest: entries[0],
          entries: entries,
        };
      })
      .filter(function (entry) { return !!entry.country; });
  }

  function renderChoropleth(atlasData) {
    if (!leafletMap) return;

    if (!africaFeatures.length) {
      document.getElementById("atlas-map-caption").textContent = atlasData.length
        ? "Map geometry is unavailable, but the table and summary are current."
        : "No national rules for this filter.";
      // Don't return — still render an empty GeoJSON layer so Leaflet displays
      // its background and the initial fitBounds view rather than a blank canvas.
    }

    const atlasByIso = {};
    atlasData.forEach(function (entry) {
      atlasByIso[entry.country.iso2] = entry;
    });

    const ranked = atlasData.slice().sort(function (a, b) {
      return a.strictest.limit_value - b.strictest.limit_value;
    });
    const tierMap = {};
    ranked.forEach(function (entry, index) {
      const ratio = ranked.length <= 1 ? 1 : index / (ranked.length - 1);
      tierMap[entry.country.iso2] = ratio < 0.25 ? 4 : ratio < 0.5 ? 3 : ratio < 0.75 ? 2 : 1;
    });

    if (leafletLayer) {
      leafletLayer.remove();
    }

    leafletLayer = L.geoJSON({ type: "FeatureCollection", features: africaFeatures }, {
      style: function (feature) {
        const iso2 = feature.properties["ISO3166-1-Alpha-2"];
        const tier = tierMap[iso2];
        const fillColor = tier === 4 ? "#e05050" : tier === 3 ? "#7ec850" : tier === 2 ? "#c8d44a" : tier === 1 ? "#4ea8de" : "#203728";
        return {
          color: "#102116",
          weight: 1.2,
          fillColor: fillColor,
          fillOpacity: tier ? 0.72 : 0.28,
        };
      },
      onEachFeature: function (feature, layer) {
        const iso2 = feature.properties["ISO3166-1-Alpha-2"];
        const entry = atlasByIso[iso2];
        const name = feature.properties.name || iso2;

        layer.bindTooltip(entry ? (name + ": " + entry.strictest.limit_value + " " + formatUnit(entry.strictest.unit)) : (name + ": no national rule"), {
          sticky: true,
        });

        layer.on("mouseover", function () {
          layer.setStyle({ weight: 2, color: "#dff0e2" });
        });
        layer.on("mouseout", function () {
          leafletLayer.resetStyle(layer);
        });
        layer.on("click", function () {
          if (entry) {
            renderCountryDetail(entry, currentCodex);
          } else {
            renderNoRuleDetail(name, iso2);
          }
          leafletMap.fitBounds(layer.getBounds(), { maxZoom: 5, padding: [20, 20] });
        });
      },
    }).addTo(leafletMap);

    if (africaFeatures.length) {
      leafletMap.fitBounds(leafletLayer.getBounds(), { padding: [18, 18] });
      document.getElementById("atlas-map-caption").textContent = atlasData.length
        ? "Hosted geometry loaded. Tap a country polygon to inspect its strictest national rule."
        : "Hosted geometry loaded, but there are no national rules for this filter.";
    }
  }

  function renderCountryDetail(entry, codexData) {
    const detail = document.getElementById("atlas-detail");
    const codex = codexData.length ? codexData[0] : null;
    const stricterThanCodex = codex ? entry.strictest.limit_value < codex.limit_value : null;
    detail.innerHTML = `
      <div class="atlas-detail-header">
        <div>
          <div class="atlas-detail-kicker">${escHtml((entry.country.au_region || "African") + " region")}</div>
          <h3>${escHtml(entry.country.name)}</h3>
        </div>
        <span class="badge badge-grey">${escHtml(entry.country.iso3)}</span>
      </div>
      <div class="atlas-detail-metric">
        <div class="stat-label">Strictest national rule</div>
        <div class="atlas-detail-value">${entry.strictest.limit_value} ${formatUnit(entry.strictest.unit)}</div>
        <div class="atlas-detail-note">${escHtml((entry.strictest.limit_type || "limit").replace(/_/g, " "))} for ${escHtml(entry.strictest.population_group || "general population")}</div>
      </div>
      <div class="atlas-detail-comparison">
        <div class="atlas-compare-card">
          <div class="stat-label">National</div>
          <div class="atlas-compare-value">${entry.strictest.limit_value}</div>
          <div class="atlas-detail-note">${formatUnit(entry.strictest.unit)}</div>
        </div>
        <div class="atlas-compare-card">
          <div class="stat-label">Codex</div>
          <div class="atlas-compare-value">${codex ? codex.limit_value : "—"}</div>
          <div class="atlas-detail-note">${codex ? formatUnit(codex.unit) : "No reference"}</div>
        </div>
      </div>
      <div class="note-box" style="margin:0 0 16px 0">${codex ? (stricterThanCodex ? "This national rule is stricter than the current Codex benchmark for the selected toxin." : "This national rule is aligned with or more permissive than the current Codex benchmark for the selected toxin.") : "No Codex reference is available for the current toxin selection."}</div>
      <div class="card-title" style="margin-bottom:10px">Country rule set</div>
      <div class="atlas-detail-list">
        ${entry.entries.map(function (limit) {
          return `<div class="atlas-detail-row">
            <div>
              <div class="atlas-detail-row-title">${limit.limit_value} ${formatUnit(limit.unit)}</div>
              <div class="atlas-detail-note">${escHtml((limit.limit_type || "limit").replace(/_/g, " "))} · ${escHtml(limit.population_group || "general")}</div>
            </div>
            <span class="badge ${limit.is_codex ? "badge-blue" : "badge-green"}">${limit.is_codex ? "Codex" : "National"}</span>
          </div>`;
        }).join("")}
      </div>`;
  }

  function renderNoRuleDetail(name, iso2) {
    document.getElementById("atlas-detail").innerHTML = `
      <div class="atlas-detail-header">
        <div>
          <div class="atlas-detail-kicker">Hosted geometry</div>
          <h3>${escHtml(name)}</h3>
        </div>
        <span class="badge badge-grey">${escHtml(iso2)}</span>
      </div>
      <div class="note-box" style="margin:0">No national regulatory rule is stored for this country under the current toxin and commodity filter.</div>`;
  }

  function renderEmptyDetail() {
    document.getElementById("atlas-detail").innerHTML = '<div class="atlas-detail-empty"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg><h3>No country selected</h3><p>No national regulatory entries matched the current filter.</p></div>';
  }

  function renderTable(limits, countryMap) {
    const tableEl = document.getElementById("limits-table");
    tableEl.innerHTML =
      '<div class="table-wrap"><table><thead><tr><th>Country</th><th>Limit Value</th><th>Unit</th><th>Type</th><th>Population</th><th>Codex</th></tr></thead><tbody>' +
      limits
        .slice()
        .sort(function (a, b) { return a.limit_value - b.limit_value; })
        .map(function (limit) {
          return `<tr><td style="font-weight:500">${limit.is_codex ? '<span class="badge badge-blue">Codex Global</span>' : escHtml(countryMap[limit.country_id]?.name || "Unknown")}</td><td class="td-mono">${limit.limit_value}</td><td class="text-sm">${formatUnit(limit.unit)}</td><td class="text-sm">${escHtml(limit.limit_type?.replace(/_/g, " ") || "")}</td><td class="text-sm">${escHtml(limit.population_group || "general")}</td><td>${limit.is_codex ? '<span class="badge badge-blue">Yes</span>' : "—"}</td></tr>`;
        })
        .join("") +
      "</tbody></table></div>";
  }

  function updateSummary(atlasData, codexData) {
    document.getElementById("atlas-country-count").textContent = String(atlasData.length);
    document.getElementById("atlas-country-sub").textContent = atlasData.length ? "African countries with national rules in this view" : "No national rules for the active filter";
    if (atlasData.length) {
      const strictest = atlasData.slice().sort(function (a, b) { return a.strictest.limit_value - b.strictest.limit_value; })[0];
      document.getElementById("atlas-strictest-value").textContent = strictest.strictest.limit_value;
      document.getElementById("atlas-strictest-sub").textContent = strictest.country.name + " · " + formatUnit(strictest.strictest.unit);
    } else {
      document.getElementById("atlas-strictest-value").textContent = "--";
      document.getElementById("atlas-strictest-sub").textContent = "Waiting for data";
    }
    if (codexData.length) {
      document.getElementById("atlas-codex-value").textContent = codexData[0].limit_value;
      document.getElementById("atlas-codex-sub").textContent = "Codex reference · " + formatUnit(codexData[0].unit);
    } else {
      document.getElementById("atlas-codex-value").textContent = "--";
      document.getElementById("atlas-codex-sub").textContent = "No Codex reference";
    }
  }

  function formatUnit(unit) {
    return escHtml((unit || "").replace("ug_per_kg", "ug/kg").replace("mg_per_kg", "mg/kg").replace("ng_per_g", "ng/g").replace("ng_per_ml", "ng/mL").replace("ug_per_L", "ug/L") || "—");
  }

  init();
});
