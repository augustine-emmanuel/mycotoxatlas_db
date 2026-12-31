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
      console.error("[map] initialization failed", error);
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

      currentCodex = filteredLimits.filter(function (limit) { return limit.is_codex; });
      currentAtlas = buildAtlasData(filteredLimits, countryMap);

      renderChoropleth(currentAtlas);
      renderTable(filteredLimits, countryMap);
      updateSummary(currentAtlas, currentCodex);
      if (currentAtlas.length) {
        renderCountryDetail(currentAtlas.slice().sort(function (a, b) { return b.entries.length - a.entries.length; })[0]);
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
        const entries = grouped[countryId].slice().sort(function (a, b) {
          const typeOrder = String(a.limit_type || "").localeCompare(String(b.limit_type || ""));
          if (typeOrder) return typeOrder;
          return String(a.population_group || "").localeCompare(String(b.population_group || ""));
        });
        return { country: countryMap[countryId], entries: entries };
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

    // Encode the number of stored national rules, not regulatory stringency.
    // Raw values cannot be ranked across unlike units and regulatory scopes.
    const counts = atlasData.map(function (entry) { return entry.entries.length; });
    const minCount = counts.length ? Math.min.apply(null, counts) : 0;
    const maxCount = counts.length ? Math.max.apply(null, counts) : 0;
    const tierMap = {};
    atlasData.forEach(function (entry) {
      const ratio = maxCount === minCount ? 0.5 : (entry.entries.length - minCount) / (maxCount - minCount);
      tierMap[entry.country.iso2] = ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 0.75 ? 3 : 4;
    });

    if (leafletLayer) {
      leafletLayer.remove();
    }

    leafletLayer = L.geoJSON({ type: "FeatureCollection", features: africaFeatures }, {
      style: function (feature) {
        const iso2 = feature.properties["ISO3166-1-Alpha-2"];
        const tier = tierMap[iso2];
        const fillColor = tier === 4 ? "#14513a" : tier === 3 ? "#287f58" : tier === 2 ? "#8bc8a1" : tier === 1 ? "#dceee4" : "#d9e2dc";
        return {
          color: "#ffffff",
          weight: 1.2,
          fillColor: fillColor,
          fillOpacity: tier ? 0.72 : 0.28,
        };
      },
      onEachFeature: function (feature, layer) {
        const iso2 = feature.properties["ISO3166-1-Alpha-2"];
        const entry = atlasByIso[iso2];
        const name = feature.properties.name || iso2;

        layer.bindTooltip(entry ? (name + ": " + entry.entries.length + " national rule record(s)") : (name + ": no national rule"), {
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
            renderCountryDetail(entry);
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
        ? "Hosted geometry loaded. Select a country to inspect its recorded national rules."
        : "Hosted geometry loaded, but there are no national rules for this filter.";
    }
  }

  function renderCountryDetail(entry) {
    const detail = document.getElementById("atlas-detail");
    detail.innerHTML = `
      <div class="atlas-detail-header">
        <div>
          <div class="atlas-detail-kicker">${escHtml((entry.country.au_region || "African") + " region")}</div>
          <h3>${escHtml(entry.country.name)}</h3>
        </div>
        <span class="badge badge-grey">${escHtml(entry.country.iso3)}</span>
      </div>
      <div class="atlas-detail-metric">
        <div class="stat-label">National rule records</div>
        <div class="atlas-detail-value">${entry.entries.length}</div>
        <div class="atlas-detail-note">Records for the selected toxin and commodity filter. This count does not indicate regulatory strictness.</div>
      </div>
      <div class="note-box" style="margin:0 0 16px 0">Limits are listed with their original units and regulatory scope. Values are not ranked or compared here because their units, commodity coverage and limit types may differ.</div>
      <div class="card-title" style="margin-bottom:10px">National rule set</div>
      <div class="atlas-detail-list">
        ${entry.entries.map(function (limit) {
          return `<div class="atlas-detail-row">
            <div>
              <div class="atlas-detail-row-title">${escHtml(String(limit.limit_value))} ${formatUnit(limit.unit)}</div>
              <div class="atlas-detail-note">${escHtml((limit.limit_type || "limit").replace(/_/g, " "))} · ${escHtml(limit.population_group || "general")}</div>
            </div>
            <span class="badge badge-green">National</span>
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
        .sort(function (a, b) {
          if (!!a.is_codex !== !!b.is_codex) return a.is_codex ? 1 : -1;
          const countryA = countryMap[a.country_id]?.name || "Codex";
          const countryB = countryMap[b.country_id]?.name || "Codex";
          const countryOrder = countryA.localeCompare(countryB);
          if (countryOrder) return countryOrder;
          const typeOrder = String(a.limit_type || "").localeCompare(String(b.limit_type || ""));
          if (typeOrder) return typeOrder;
          return String(a.population_group || "").localeCompare(String(b.population_group || ""));
        })
        .map(function (limit) {
          return `<tr><td style="font-weight:500">${limit.is_codex ? '<span class="badge badge-blue">Codex Global</span>' : escHtml(countryMap[limit.country_id]?.name || "Unknown")}</td><td class="td-mono">${limit.limit_value}</td><td class="text-sm">${formatUnit(limit.unit)}</td><td class="text-sm">${escHtml(limit.limit_type?.replace(/_/g, " ") || "")}</td><td class="text-sm">${escHtml(limit.population_group || "general")}</td><td>${limit.is_codex ? '<span class="badge badge-blue">Yes</span>' : "—"}</td></tr>`;
        })
        .join("") +
      "</tbody></table></div>";
  }

  function updateSummary(atlasData, codexData) {
    const nationalRuleCount = atlasData.reduce(function (sum, entry) {
      return sum + entry.entries.length;
    }, 0);
    document.getElementById("atlas-country-count").textContent = String(atlasData.length);
    document.getElementById("atlas-country-sub").textContent = atlasData.length
      ? "African countries with at least one national rule"
      : "No national rules for the active filter";
    document.getElementById("atlas-national-rule-count").textContent = String(nationalRuleCount);
    document.getElementById("atlas-national-rule-caption").textContent = "National records for the selected filter";
    document.getElementById("atlas-codex-value").textContent = String(codexData.length);
    document.getElementById("atlas-codex-sub").textContent = codexData.length
      ? "Codex records for the selected toxin and commodity"
      : "No Codex reference for this filter";
  }

  function formatUnit(unit) {
    return escHtml((unit || "").replace("ug_per_kg", "ug/kg").replace("mg_per_kg", "mg/kg").replace("ng_per_g", "ng/g").replace("ng_per_ml", "ng/mL").replace("ug_per_L", "ug/L") || "—");
  }

  init();
});
