/**
 * dashboard.js — MycoToxAtlas dashboard controller
 *
 * Depends on api.js being loaded first (defines Auth, API, API_BASE, statusBadge).
 * Shell scripts (shell.js, nav.js, internal-app.js, pwa.js) are optional enhancers —
 * we no longer hard-exit if they haven't run yet.
 */

// document.addEventListener("DOMContentLoaded", function () {
//   if (window.renderNav) renderNav();

//   if (!window.Auth || !window.API) {
//     console.warn("[dashboard] Auth/API not yet available — retrying in 300ms");
//     setTimeout(function () {
//       if (!window.Auth || !window.API) {
//         _showStatError("Auth/API failed to load. Please refresh.");
//         return;
//       }
//       _boot();
//     }, 300);
//     return;
//   }

//   _boot();
// });

document.addEventListener("DOMContentLoaded", function () {
  if (window.renderNav) renderNav();
  _boot();
});

// ─── Boot ──────────────────────────────────────────────────────────


function _boot() {
  Auth.requireLogin();
  if (typeof initPwaPage === "function") initPwaPage();

  var user = Auth.getUser();
  var greeting = document.getElementById("dash-greeting");
  if (user && greeting) {
    var name = (user.full_name || user.email || "").split(" ")[0];
    greeting.textContent = "Welcome back, " + name;
  }

  _loadStats();
  _loadMyStudies();
  _loadExceedanceChart();

  if (window.MTALeaderboard) {
    MTALeaderboard.load();
  }
  _loadRecentStudies();
  _loadRegulatoryLimits();
}

// ─── Platform stats ──────────────────────────────────────────────────────────

function _loadStats() {
  var root = typeof API_BASE !== "undefined"
    ? API_BASE.replace(/\/api\/v1$/, "") : "";

  fetch(root + "/api/v1/public/stats")
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(function (stats) {
      var map = {
        "s-studies":   stats.studies,
        "s-samples":   stats.samples,
        "s-results":   stats.results,
        "s-countries": stats.countries,
      };
      Object.keys(map).forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        var v = map[id];
        el.textContent = (v != null) ? Number(v).toLocaleString() : "\u2014";
      });
    })
    .catch(function (err) {
      console.error("[dashboard] stats:", err);
      _showStatError("Stats unavailable");
    });
}

function _showStatError(msg) {
  ["s-studies", "s-samples", "s-results", "s-countries"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) { el.textContent = "\u2014"; el.title = msg; }
  });
}

// ─── My submissions ──────────────────────────────────────────────────────────

function _loadMyStudies() {
  API.getMyStudies()
    .then(function (studies) {
      var el = document.getElementById("my-studies-summary");
      if (!el) return;

      if (!studies || !studies.length) {
        el.innerHTML =
          '<div class="dash-empty">' +
          'No studies yet. <a href="submit.html">Submit your first dataset</a>.' +
          "</div>";
        return;
      }

      var counts = {};
      studies.forEach(function (s) {
        counts[s.status] = (counts[s.status] || 0) + 1;
      });

      var rows = Object.keys(counts).map(function (status) {
        return (
          '<div style="display:flex;justify-content:space-between;align-items:center;' +
          'padding:7px 0;border-bottom:1px solid var(--border);">' +
          "<span>" + statusBadge(status) + "</span>" +
          '<span class="td-mono" style="font-size:.85rem;">' + counts[status] + "</span>" +
          "</div>"
        );
      });

      el.innerHTML =
        rows.join("") +
        '<div style="margin-top:10px;">' +
        '<a href="studies.html" class="btn btn-ghost btn-sm">View all &rarr;</a>' +
        "</div>";
    })
    .catch(function (err) {
      console.error("[dashboard] getMyStudies:", err);
      var el = document.getElementById("my-studies-summary");
      if (el) {
        el.innerHTML =
          '<div class="dash-error">\u26A0 Failed to load. ' +
          '<button onclick="_loadMyStudies()" class="btn btn-ghost btn-sm">Retry</button></div>';
      }
    });
}

// ─── Toxin exceedance chart ──────────────────────────────────────────────────

function _loadExceedanceChart() {
  var el = document.getElementById("exceed-chart");
  var scopeEl = document.getElementById("exceed-scope");
  if (!el) return;

  Promise.all([
    API.getResults({ limit: 200 }),
    API.getRegulatoryLimits({ limit: 1000 }),
    API.toxins(),
  ])
    .then(function (data) {
      var results = Array.isArray(data[0]) ? data[0] : (data[0].items || []);
      var limits  = Array.isArray(data[1]) ? data[1] : (data[1].items || []);
      var toxins  = Array.isArray(data[2]) ? data[2] : [];
      var toxinNames = {};
      toxins.forEach(function (toxin) {
        toxinNames[String(toxin.id)] = toxin.abbreviation || toxin.name || ("Toxin " + toxin.id);
      });

      if (!results.length) {
        el.innerHTML = '<div class="dash-empty">No result data yet.</div>';
        return;
      }

      // Lowest available limit per toxin across countries/commodities.
      var limitMap = {};
      limits.forEach(function (lim) {
        var key = lim.toxin_id != null ? String(lim.toxin_id) : (lim.toxin_name || lim.toxin || "").toLowerCase();
        if (!key) return;
        var v = parseFloat(lim.limit_value || 0);
        if (!limitMap[key] || v < limitMap[key]) limitMap[key] = v;
      });

      var toxinData = {};
      results.forEach(function (r) {
        var toxinId = r.toxin_id != null ? String(r.toxin_id) : "";
        var tox = toxinNames[toxinId] || (r.toxin_name || r.toxin || "Unknown").trim();
        var key = toxinId || tox.toLowerCase();
        if (!toxinData[key]) toxinData[key] = { label: tox, total: 0, exceed: 0 };
        toxinData[key].total++;
        var val = parseFloat(
          r.concentration_mean != null ? r.concentration_mean :
          r.concentration != null ? r.concentration :
          r.value != null ? r.value : 0
        );
        var limit = limitMap[toxinId] || limitMap[tox.toLowerCase()];
        if (limit && val > limit) toxinData[key].exceed++;
      });

      var toxinKeys = Object.keys(toxinData).sort(function (a, b) {
        return toxinData[b].exceed - toxinData[a].exceed;
      }).slice(0, 8);

      if (scopeEl) scopeEl.textContent = "last " + results.length + " results";

      var maxPct = 0;
      toxinKeys.forEach(function (t) {
        var d = toxinData[t];
        var pct = d.total ? Math.round((d.exceed / d.total) * 100) : 0;
        if (pct > maxPct) maxPct = pct;
      });

      el.innerHTML = toxinKeys.map(function (tox) {
        var d    = toxinData[tox];
        var pct  = d.total ? Math.round((d.exceed / d.total) * 100) : 0;
        var cls  = pct >= 50 ? "high" : pct >= 20 ? "medium" : "low";
        var barW = maxPct ? Math.round((pct / maxPct) * 100) : pct;
        var label = d.label || tox;
        return (
          '<div class="exceed-row">' +
          '<div class="exceed-label" title="' + _esc(label) + '">' + _esc(label) + "</div>" +
          '<div class="exceed-track">' +
          '<div class="exceed-fill ' + cls + '" style="width:' + barW + '%;"></div>' +
          "</div>" +
          '<div class="exceed-pct">' + pct + "%</div>" +
          "</div>"
        );
      }).join("") +
      '<div style="margin-top:6px;font-size:.7rem;color:var(--text-muted);">' +
      "% exceeding lowest available regulatory limit</div>";
    })
    .catch(function (err) {
      console.error("[dashboard] exceedance:", err);
      el.innerHTML = '<div class="dash-error">\u26A0 Could not load exceedance data.</div>';
    });
}



// ─── Recent studies ───────────────────────────────────────────────────────────

function _loadRecentStudies() {
  var el = document.getElementById("recent-activity");
  if (!el) return;

  API.getStudies({ limit: 6, order_by: "created_at", order_dir: "desc" })
    .then(function (data) {
      var studies = Array.isArray(data) ? data : (data.items || []);
      if (!studies.length) {
        el.innerHTML = '<div class="dash-empty">No studies yet.</div>';
        return;
      }

      el.innerHTML = studies.map(function (s) {
        var dotCls = s.status || "draft";
        var when   = s.created_at ? _timeAgo(s.created_at) : "";
        var title  = _esc(s.title || s.name || "Untitled study");
        var author = _esc(s.submitter_name || s.owner_email || "");
        return (
          '<div class="activity-item">' +
          '<div class="activity-dot ' + dotCls + '"></div>' +
          "<div>" +
          '<div class="activity-text">' +
          '<a href="study-detail.html?id=' + s.id + '" style="color:inherit;text-decoration:none;">' +
          title + "</a>" +
          (author
            ? ' <span style="color:var(--text-muted);font-size:.72rem;">by ' + author + "</span>"
            : "") +
          "</div>" +
          '<div class="activity-time">' + statusBadge(s.status) +
          (when ? " &middot; " + when : "") + "</div>" +
          "</div>" +
          "</div>"
        );
      }).join("") +
      '<div style="margin-top:10px;">' +
      '<a href="explore.html" class="btn btn-ghost btn-sm">Browse all &rarr;</a>' +
      "</div>";
    })
    .catch(function (err) {
      console.error("[dashboard] recent studies:", err);
      el.innerHTML = '<div class="dash-error">\u26A0 Could not load recent studies.</div>';
    });
}

// ─── Regulatory limits ────────────────────────────────────────────────────────

function _loadRegulatoryLimits() {
  var el = document.getElementById("reg-limits-panel");
  if (!el) return;

  Promise.all([API.getRegulatoryLimits({ limit: 8 }), API.toxins(), API.commodities(), API.countries()])
    .then(function (data) {
      var rows = Array.isArray(data[0]) ? data[0] : (data[0].items || []);
      var toxins = {};
      var commodities = {};
      var countries = {};
      (data[1] || []).forEach(function (item) { toxins[String(item.id)] = item.abbreviation || item.name; });
      (data[2] || []).forEach(function (item) { commodities[String(item.id)] = item.name; });
      (data[3] || []).forEach(function (item) { countries[String(item.id)] = item.name; });
      if (!rows.length) {
        el.innerHTML =
          '<div class="dash-empty">No limits configured. ' +
          '<a href="map.html">Add limits &rarr;</a></div>';
        return;
      }

      el.innerHTML =
        '<table class="reg-table"><thead><tr>' +
        "<th>Toxin</th><th>Commodity</th><th>Country</th><th>Limit</th>" +
        "</tr></thead><tbody>" +
        rows.map(function (r) {
          var limit  = parseFloat(r.limit_value || 0);
          var severe = limit > 0 && limit <= 2;
          return (
            "<tr>" +
            "<td>" + _esc(toxins[String(r.toxin_id)] || r.toxin_name || r.toxin || "\u2014") + "</td>" +
            "<td>" + _esc(commodities[String(r.commodity_id)] || r.commodity_name || r.commodity || "All") + "</td>" +
            "<td>" + (r.is_codex ? '<span class="badge badge-blue">Codex</span>' : _esc(countries[String(r.country_id)] || "\u2014")) + "</td>" +
            '<td style="font-weight:600;color:' +
            (severe ? "#e24b4a" : "inherit") + ';">' +
            limit.toLocaleString() + " " + _esc(_unitLabel(r.unit)) + "</td>" +
            "</tr>"
          );
        }).join("") +
        "</tbody></table>";
    })
    .catch(function (err) {
      console.error("[dashboard] reg limits:", err);
      el.innerHTML = '<div class="dash-error">\u26A0 Could not load regulatory limits.</div>';
    });
}

function _unitLabel(unit) {
  return String(unit || "ug_per_kg")
    .replace("ug_per_kg", "ug/kg")
    .replace("mg_per_kg", "mg/kg")
    .replace("ng_per_g", "ng/g")
    .replace("ng_per_ml", "ng/mL")
    .replace("ug_per_L", "ug/L");
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function _timeAgo(iso) {
  try {
    var diff = Date.now() - new Date(iso).getTime();
    var mins = Math.floor(diff / 60000);
    if (mins < 2)  return "just now";
    if (mins < 60) return mins + "m ago";
    var hrs = Math.floor(mins / 60);
    if (hrs < 24)  return hrs + "h ago";
    var days = Math.floor(hrs / 24);
    if (days < 30) return days + "d ago";
    return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  } catch (e) { return ""; }
}

// Guard in case api.js hasn't defined escHtml yet (shouldn't happen, but safe)
function _esc(s) {
  if (typeof escHtml === "function") return escHtml(s);
  return String(s || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
