/**
 * explore-map.js — Sample location map for MycoToxAtlas Explore page.
 *
 * Features:
 *  - Precise coordinates  → solid lime marker
 *  - Country-level only   → deterministic jitter from sample ID + pulsing glow ring
 *  - Leaflet.markercluster for density handling
 *  - Hover tooltip with toxin, commodity, concentration, precision indicator
 *  - Legend + coordinate-precision summary in filter bar
 *
 * Dependencies (loaded via CDN in explore.html):
 *  - Leaflet 1.9.x
 *  - Leaflet.markercluster
 *  - country_centroids.json (static, loaded once)
 *
 * Public API (called from explore.js):
 *  - ExploreMap.init()           — call once on DOMContentLoaded
 *  - ExploreMap.render(results, refData) — call after each API fetch
 *  - ExploreMap.show() / hide() — tab switching
 */

const ExploreMap = (function () {
  'use strict';

  /* ── Config ──────────────────────────────────────────────────────── */
  const JITTER_RADIUS   = 2.1;   // degrees — max offset from centroid
  const TILE_DARK  = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
  const TILE_LIGHT = 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
  const TILE_ATTR  = '&copy; <a href="https://carto.com/">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>';
  const AFRICA_BOUNDS = [[-35.0, -18.0], [37.0, 51.0]]; // default fit

  /* ── State ───────────────────────────────────────────────────────── */
  let _map         = null;
  let _cluster     = null;
  let _tileLayer   = null;
  let _centroids   = null;   // { ISO2: [lat, lng] }
  let _iso2ById    = {};     // country_id → iso2
  let _nameById    = {};     // country_id → name
  let _initialized = false;
  let _pendingRender = null; // {results, refData} if render called before init done

  /* ── Jitter ──────────────────────────────────────────────────────── */
  /**
   * Deterministic jitter seeded from sample/result id string.
   * Returns [latOffset, lngOffset] in range [-JITTER_RADIUS, +JITTER_RADIUS].
   * Same id always gives same offset — stable across re-renders.
   */
  function _jitter(id) {
    // Simple but stable hash: sum char codes with positional weight
    let h1 = 0, h2 = 0;
    for (let i = 0; i < id.length; i++) {
      const c = id.charCodeAt(i);
      h1 = ((h1 << 5) - h1 + c * (i + 1)) | 0;
      h2 = ((h2 << 3) + h2 + c * (id.length - i)) | 0;
    }
    // Normalise to [-1, 1] then scale
    const lat = ((h1 & 0xffff) / 0x10000 * 2 - 1) * JITTER_RADIUS;
    const lng = ((h2 & 0xffff) / 0x10000 * 2 - 1) * JITTER_RADIUS;
    return [lat, lng];
  }

  /* ── Markers ─────────────────────────────────────────────────────── */
  function _preciseIcon() {
    return L.divIcon({
      className: '',
      iconSize: [12, 12],
      iconAnchor: [6, 6],
      html: `<div class="mta-marker mta-marker--precise"></div>`
    });
  }

  function _approxIcon() {
    return L.divIcon({
      className: '',
      iconSize: [20, 20],
      iconAnchor: [10, 10],
      html: `<div class="mta-marker mta-marker--approx"><div class="mta-marker-pulse"></div></div>`
    });
  }

  /* ── Tooltip ─────────────────────────────────────────────────────── */
  function _tooltipHTML(r, refData, isPrecise) {
    const country  = _nameById[r.country_id] || refData.countries?.[r.country_id] || '—';
    const toxin    = refData.toxins?.[r.toxin_id]                    || '—';
    const commodity= refData.commodities?.[r.commodity_id]?.name     || '—';
    const conc     = r.concentration_mean != null
      ? Number(r.concentration_mean).toFixed(2) + ' µg/kg'
      : '—';
    const year     = r.collection_year || '—';
    const region   = r.region ? `<div class="mta-tt-row"><span>Region</span><span>${_esc(r.region)}</span></div>` : '';
    const precisionBadge = isPrecise
      ? `<span class="mta-tt-badge mta-tt-badge--precise">Precise GPS</span>`
      : `<span class="mta-tt-badge mta-tt-badge--approx">Country-level ±${JITTER_RADIUS}°</span>`;

    return `
      <div class="mta-tooltip">
        <div class="mta-tt-header">
          <strong>${_esc(country)}</strong>
          ${precisionBadge}
        </div>
        <div class="mta-tt-body">
          <div class="mta-tt-row"><span>Toxin</span><span>${_esc(toxin)}</span></div>
          <div class="mta-tt-row"><span>Commodity</span><span>${_esc(commodity)}</span></div>
          <div class="mta-tt-row"><span>Mean conc.</span><span>${conc}</span></div>
          <div class="mta-tt-row"><span>Year</span><span>${year}</span></div>
          ${region}
          ${r.exceeds_national_limit ? '<div class="mta-tt-warn">⚠ Exceeds national limit</div>' : ''}
          ${r.exceeds_codex_limit    ? '<div class="mta-tt-warn">⚠ Exceeds Codex limit</div>'    : ''}
          ${(r.country_iso2 || _iso2ById[r.country_id]) ? `<a class="explore-country-link" href="/search.html?country=${encodeURIComponent(r.country_iso2 || _iso2ById[r.country_id])}">View all occurrences →</a>` : ''}
        </div>
      </div>`;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  /* ── Tile layer (theme-aware) ────────────────────────────────────── */
  function _currentTileUrl() {
    return document.documentElement.className === 'light' ? TILE_LIGHT : TILE_DARK;
  }

  function _updateTiles() {
    if (!_map) return;
    if (_tileLayer) { _map.removeLayer(_tileLayer); }
    _tileLayer = L.tileLayer(_currentTileUrl(), {
      attribution: TILE_ATTR,
      maxZoom: 18,
      subdomains: 'abcd'
    }).addTo(_map);
  }

  /* ── Centroid loader ─────────────────────────────────────────────── */
  function _loadCentroids() {
    if (_centroids) return Promise.resolve(_centroids);
    return fetch('js/country_centroids.json')
      .then(r => r.json())
      .then(data => { _centroids = data; return data; });
  }

  /* ── Summary bar ─────────────────────────────────────────────────── */
  function _updateSummary(precise, approx, unmapped) {
    const el = document.getElementById('map-precision-summary');
    if (!el) return;
    el.innerHTML =
      `<span class="mta-summary-dot mta-summary-dot--precise"></span>${precise} precise &nbsp;` +
      `<span class="mta-summary-dot mta-summary-dot--approx"></span>${approx} country-level` +
      (unmapped ? ` &nbsp;<span style="color:var(--text-dim)">${unmapped} unmapped</span>` : '');
  }

  /* ── Core render ─────────────────────────────────────────────────── */
  function _doRender(results, refData) {
    if (!_map || !_centroids) return;

    // Clear existing markers
    _cluster.clearLayers();

    let nPrecise = 0, nApprox = 0, nUnmapped = 0;
    const markers = [];

    results.forEach(function (r) {
      let lat, lng, isPrecise;

      if (r.latitude != null && r.longitude != null) {
        // Precise GPS coordinate
        lat = r.latitude;
        lng = r.longitude;
        isPrecise = true;
        nPrecise++;
      } else {
        // Fall back to country centroid + deterministic jitter
        const iso2 = _iso2ById[r.country_id];
        const centroid = iso2 ? _centroids[iso2] : null;
        if (!centroid) { nUnmapped++; return; }
        const [dLat, dLng] = _jitter(r.id || r.analysis_id || String(r.country_id) + String(r.toxin_id));
        lat = centroid[0] + dLat;
        lng = centroid[1] + dLng;
        isPrecise = false;
        nApprox++;
      }

      const marker = L.marker([lat, lng], {
        icon: isPrecise ? _preciseIcon() : _approxIcon()
      });

      marker.bindTooltip(_tooltipHTML(r, refData, isPrecise), {
        className: 'mta-tooltip-wrap',
        direction: 'top',
        offset: [0, -8],
        sticky: false
      });

      markers.push(marker);
    });

    _cluster.addLayers(markers);
    _updateSummary(nPrecise, nApprox, nUnmapped);

    // Fit to markers if any, else default Africa view
    if (markers.length > 0) {
      try {
        const group = L.featureGroup(markers);
        _map.fitBounds(group.getBounds().pad(0.15), { maxZoom: 6 });
      } catch(e) {
        _map.setView([2.0, 20.0], 4);
      }
    } else {
      _map.setView([2.0, 20.0], 4); // ← setView instead of fitBounds
    }
  }

  /* ── Public API ──────────────────────────────────────────────────── */
  function init() {
    if (_initialized) return;

    // Inject CSS
    _injectStyles();

    // Build tab + map container into explore main
    _buildHTML();

    // Load Leaflet + markercluster from CDN, then init map
    _loadLeaflet().then(function () {
      _map = L.map('explore-map-container', {
        center: [5.0, 20.0],
        zoom: 4,
        zoomControl: true,
        attributionControl: true,
        maxBounds: [[-90, -180], [90, 180]],
        maxBoundsViscosity: 1.0,
        minZoom: 2,
      });

        setTimeout(function () {
          _map.invalidateSize();
          _map.setView([2.0, 20.0], 4);
        }, 300);


      _updateTiles();

      // Cluster group
      _cluster = L.markerClusterGroup({
        maxClusterRadius: 48,
        spiderfyOnMaxZoom: true,
        showCoverageOnHover: false,
        iconCreateFunction: function (cluster) {
          const count = cluster.getChildCount();
          const size  = count < 10 ? 'sm' : count < 50 ? 'md' : 'lg';
          return L.divIcon({
            html: `<div class="mta-cluster mta-cluster--${size}"><span>${count}</span></div>`,
            className: '',
            iconSize: L.point(40, 40)
          });
        }
      });
      _map.addLayer(_cluster);

      // Theme change observer — update tiles when html class changes
      new MutationObserver(function () { _updateTiles(); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

      _initialized = true;

      // Flush pending render
      if (_pendingRender) {
        const { results, refData } = _pendingRender;
        _pendingRender = null;
        _loadCentroids().then(function () { _doRender(results, refData); });
      }
    }).catch(function (error) {
      console.warn("[ExploreMap] map library unavailable", error);
      const container = document.getElementById("explore-map-container");
      if (container) {
        container.innerHTML = '<div class="empty" style="height:100%;display:grid;place-items:center;padding:24px;text-align:center;"><div><h3>Map library unavailable</h3><p>The results table is still available.</p></div></div>';
      }
      _initialized = true;
    });
  }

  function render(results, refData) {
    // Build iso2 and name lookup from refData.countriesFull (array from API.countries())
    if (refData.countriesFull) {
      refData.countriesFull.forEach(function (c) {
        _iso2ById[c.id]   = c.iso2;
        _nameById[c.id]   = c.name;
      });
    }

    if (!_initialized) {
      _pendingRender = { results, refData };
      return;
    }

    _loadCentroids().then(function () {
      _doRender(results, refData);
    });
  }

  function show() {
    const mapWrap = document.getElementById('explore-map-wrap');
    const tableWrap = document.getElementById('explore-table-wrap');
    if (mapWrap)   mapWrap.style.display   = 'block';
    if (tableWrap) tableWrap.style.display = 'none';
    document.querySelectorAll('.explore-tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.tab === 'map');
    });
    // Invalidate Leaflet size (container may have been hidden)
    if (_map) { setTimeout(function () { _map.invalidateSize(); }, 50); }
  }

  function hide() {
    const mapWrap   = document.getElementById('explore-map-wrap');
    const tableWrap = document.getElementById('explore-table-wrap');
    if (mapWrap)   mapWrap.style.display   = 'none';
    if (tableWrap) tableWrap.style.display = 'block';
    document.querySelectorAll('.explore-tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.tab === 'table');
    });
  }

  /* ── HTML injection ──────────────────────────────────────────────── */
  function _buildHTML() {
    const main = document.getElementById('main');
    if (!main) return;

    // Tab bar — insert before the filters card
    const filterCard = main.querySelector('.card');
    const tabBar = document.createElement('div');
    tabBar.className = 'explore-tab-bar';
    tabBar.innerHTML = `
      <button class="explore-tab active" data-tab="table" onclick="ExploreMap.hide()">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="1"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/></svg>
        Table
      </button>
      <button class="explore-tab" data-tab="map" onclick="ExploreMap.show()">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="1,6 1,22 8,18 16,22 23,18 23,2 16,6 8,2"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>
        Map
      </button>
      <div id="map-precision-summary" class="map-precision-summary"></div>
    `;
    main.insertBefore(tabBar, filterCard);

    // Wrap only the table card (second .card) and detail panel — NOT the filters card
    const allCards = Array.from(main.querySelectorAll(':scope > .card'));
    // filters card = allCards[0], table card = allCards[1]
    const tableCard   = allCards[1] || allCards[0];
    const detailPanel = document.getElementById('detail-panel');

    const tableWrap = document.createElement('div');
    tableWrap.id = 'explore-table-wrap';
    tableCard.parentNode.insertBefore(tableWrap, tableCard);
    tableWrap.appendChild(tableCard);
    if (detailPanel && !tableWrap.contains(detailPanel)) {
      tableWrap.appendChild(detailPanel);
    }

    // Map wrap — inserted between filters card and table wrap
    const mapWrap = document.createElement('div');
    mapWrap.id = 'explore-map-wrap';
    mapWrap.style.display = 'none';
    mapWrap.innerHTML = `
      <div class="card" style="padding:0;overflow:hidden;">
        <div id="explore-map-container" style="height:560px;width:100%;background:var(--surface);"></div>
        <div class="map-legend">
          <span><span class="mta-summary-dot mta-summary-dot--precise"></span>Precise GPS</span>
          <span><span class="mta-summary-dot mta-summary-dot--approx" style="animation:none;"></span>Country-level (jittered)</span>
          <span style="color:var(--text-dim);font-size:.75rem;">Click cluster to zoom · hover marker for detail</span>
        </div>
      </div>`;
    // Insert: tabBar already prepended, filters card stays in place,
    // mapWrap goes right before tableWrap so DOM order is: filters → map → table
    tableWrap.parentNode.insertBefore(mapWrap, tableWrap);
  }

  /* ── Leaflet loader ──────────────────────────────────────────────── */
  function _loadLeaflet() {
    if (window.L && window.L.markerClusterGroup) return Promise.resolve();

    const LEAFLET_CSS   = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
    const LEAFLET_JS    = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    const CLUSTER_CSS   = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.min.css';
    const CLUSTER_DEF   = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.Default.min.css';
    const CLUSTER_JS    = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.min.js';

    function loadCSS(href) {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = href;
      document.head.appendChild(l);
    }
    function loadJS(src) {
      return new Promise(function (res, rej) {
        const s = document.createElement('script');
        s.src = src; s.onload = res; s.onerror = rej;
        document.head.appendChild(s);
      });
    }

    loadCSS(LEAFLET_CSS);
    loadCSS(CLUSTER_CSS);
    loadCSS(CLUSTER_DEF);

    return loadJS(LEAFLET_JS).then(function () { return loadJS(CLUSTER_JS); });
  }

  /* ── Styles ──────────────────────────────────────────────────────── */
  function _injectStyles() {
    if (document.getElementById('explore-map-styles')) return;
    const style = document.createElement('style');
    style.id = 'explore-map-styles';
    style.textContent = `
/* ── Tab bar ────────────────────────────────────────── */
.explore-tab-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 16px;
}
.explore-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-muted);
  font-size: .82rem;
  font-weight: 500;
  cursor: pointer;
  transition: background .15s, color .15s, border-color .15s;
}
.explore-tab:hover {
  background: var(--surface2);
  color: var(--text);
}
.explore-tab.active {
  background: color-mix(in srgb, var(--lime) 14%, var(--surface));
  border-color: color-mix(in srgb, var(--lime) 40%, var(--border));
  color: var(--lime);
}

/* ── Precision summary ──────────────────────────────── */
.map-precision-summary {
  margin-left: auto;
  font-size: .78rem;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  gap: 8px;
}
.mta-summary-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-right: 3px;
  vertical-align: middle;
}
.mta-summary-dot--precise {
  background: #7ec850;
  box-shadow: 0 0 4px rgba(126,200,80,.7);
}
.mta-summary-dot--approx {
  background: transparent;
  border: 2px solid #7ec850;
  animation: mta-pulse-ring 2s ease-out infinite;
}

/* ── Map legend ─────────────────────────────────────── */
.map-legend {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 10px 16px;
  border-top: 1px solid var(--border);
  font-size: .78rem;
  color: var(--text-muted);
  background: var(--surface);
  flex-wrap: wrap;
}

/* ── Markers ────────────────────────────────────────── */
.mta-marker {
  border-radius: 50%;
  position: relative;
}
.mta-marker--precise {
  width: 10px;
  height: 10px;
  background: #7ec850;
  border: 2px solid rgba(255,255,255,.35);
  box-shadow: 0 0 6px rgba(126,200,80,.8), 0 0 2px rgba(126,200,80,1);
}
.mta-marker--approx {
  width: 10px;
  height: 10px;
  background: rgba(126,200,80,.55);
  border: 1.5px solid #7ec850;
}
.mta-marker-pulse {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid rgba(126,200,80,.6);
  animation: mta-pulse-ring 2.2s ease-out infinite;
  pointer-events: none;
}

@keyframes mta-pulse-ring {
  0%   { transform: translate(-50%,-50%) scale(.6); opacity: .9; }
  70%  { transform: translate(-50%,-50%) scale(1.8); opacity: 0; }
  100% { transform: translate(-50%,-50%) scale(1.8); opacity: 0; }
}

/* ── Clusters ───────────────────────────────────────── */
.mta-cluster {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-weight: 700;
  color: #0f2016;
  border: 2px solid rgba(255,255,255,.25);
}
.mta-cluster--sm {
  width: 32px; height: 32px;
  background: rgba(126,200,80,.90);
  font-size: .78rem;
}
.mta-cluster--md {
  width: 40px; height: 40px;
  background: rgba(126,200,80,.80);
  font-size: .84rem;
}
.mta-cluster--lg {
  width: 50px; height: 50px;
  background: rgba(126,200,80,.70);
  font-size: .9rem;
}

/* ── Tooltips ───────────────────────────────────────── */
.mta-tooltip-wrap .leaflet-tooltip {
  background: none !important;
  border: none !important;
  box-shadow: none !important;
  padding: 0 !important;
}
.mta-tooltip {
  background: var(--surface2);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0;
  min-width: 200px;
  box-shadow: 0 8px 24px rgba(0,0,0,.4);
  overflow: hidden;
  font-family: inherit;
}
.mta-tt-header {
  background: var(--surface3);
  padding: 8px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: .84rem;
  color: var(--text);
  border-bottom: 1px solid var(--border);
}
.mta-tt-body {
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.mta-tt-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: .78rem;
}
.mta-tt-row span:first-child { color: var(--text-muted); }
.mta-tt-row span:last-child  { color: var(--text); font-weight: 500; text-align: right; }
.mta-tt-warn {
  font-size: .74rem;
  color: #e05050;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid var(--border);
}
.mta-tt-badge {
  font-size: .68rem;
  padding: 2px 6px;
  border-radius: 4px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
}
.mta-tt-badge--precise {
  background: rgba(126,200,80,.18);
  color: #7ec850;
  border: 1px solid rgba(126,200,80,.3);
}
.mta-tt-badge--approx {
  background: rgba(126,200,80,.08);
  color: var(--text-muted);
  border: 1px solid var(--border);
}
`;
    document.head.appendChild(style);
  }

  return { init, render, show, hide };
}());

window.ExploreMap = ExploreMap;
