document.addEventListener("DOMContentLoaded", function () {
  const user = bootInternalPage({
    allowedRoles: ["admin", "superadmin", "reviewer"],
  });
  initPwaPage();

  if (!user) return;

  let accessions = [];
  let editingNewsletterId = null;
  let editingLimitId = null;
  let limitRefDataLoaded = false;
  let limitsCache = [];
  const canManageLimits = ["admin", "superadmin"].includes(user.role);
  const limitRefs = {
    countries: [],
    toxins: [],
    commodities: [],
  };

  // switchTab: handled by patchSwitchTab() IIFE below

  window.loadQueue = async function loadQueue() {
    const el = document.getElementById("queue-list");
    el.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
    try {
      // Fetch all statuses that require reviewer attention
      const [pending, underReview, adjudication] = await Promise.all([
        API.getStudies({ status_filter: "pending" }),
        API.getStudies({ status_filter: "under_review" }),
        API.getStudies({ status_filter: "adjudication" }),
      ]);
      const studies = [...(pending||[]), ...(underReview||[]), ...(adjudication||[])]
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      document.getElementById("queue-badge").textContent = studies.length || "";
      if (!studies.length) {
        el.innerHTML = '<div class="empty"><h3>Queue is empty</h3><p>No studies pending review</p></div>';
        return;
      }
      el.innerHTML = studies
        .map(function (study) {
          const declared = study.n_samples_declared ? study.n_samples_declared + ' sample' + (study.n_samples_declared !== 1 ? 's' : '') : '';
          const rtype = study.result_type || '';
          // Status-specific label and available actions
          const isPending      = study.status === 'pending';
          const isUnderReview  = study.status === 'under_review';
          const isAdjudication = study.status === 'adjudication';
          const statusNote = isAdjudication
            ? `<div class="text-sm" style="margin-top:4px;color:var(--amber)">⚠ Score variance &gt;20 — adjudication required</div>`
            : isUnderReview
              ? `<div class="text-sm text-muted" style="margin-top:4px">In review · ${study.review_count || 0} of 2 reviews submitted</div>`
              : '';
          // "Assign to review" button shown only to admins for pending studies
          const assignBtn = isPending && user && ['admin','superadmin'].includes(user.role)
            ? `<button class="btn btn-ghost btn-sm" onclick="assignStudy('${study.id}')">Assign to review</button>`
            : '';
          // "Quick approve" is admin-only override; reviewers go straight to study detail
          const overrideBtn = user && ['admin','superadmin'].includes(user.role)
            ? `<button class="btn btn-ghost btn-sm" onclick="quickApprove('${study.id}')">Admin override</button>`
            : '';
          return `<div class="card" style="margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
        <span style="font-weight:600;flex:1">${escHtml(study.title)}</span>
        ${statusBadge(study.status)}
      </div>
      <div class="text-sm text-muted">${escHtml(study.source_type?.replace(/_/g, " ") || "")} · ${study.year || "—"} · Submitted ${formatDate(study.created_at)}</div>
      ${declared ? `<div class="text-sm text-muted" style="margin-top:2px">${escHtml(declared)}${rtype ? ' · ' + escHtml(rtype) : ''}</div>` : ''}
      ${statusNote}
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <a class="btn btn-primary btn-sm" href="study-detail.html?id=${study.id}">View &amp; review</a>
        ${assignBtn}
        ${overrideBtn}
        <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="deleteStudyAdmin('${study.id}')">Delete</button>
      </div>
    </div>`;
        })
        .join("");
    } catch (error) {
      el.innerHTML = '<div class="alert alert-error">' + escHtml(error.message) + "</div>";
    }
  };

  // Assign a pending study to the review queue (admin only)
  window.assignStudy = async function assignStudy(id) {
    if (!confirm("Assign this study to reviewers? Status will change to In Review.")) return;
    try {
      await api('POST', `/studies/${id}/assign`);
      toast("Study assigned to review queue", "success");
      loadQueue();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.quickApprove = async function quickApprove(id) {
    // This is the admin override path — normal reviews go through study-detail.html
    if (!user || !['admin','superadmin'].includes(user.role)) {
      toast("Use 'View & review' to submit a scored review", "info");
      return;
    }
    const rationale = prompt("Admin override — enter rationale (required, logged in audit trail):");
    if (!rationale) return;
    try {
      const result = await API.approveStudy(id, { rationale });
      showAccModal(result);
      loadQueue();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.quickReject = async function quickReject(id) {
    if (!confirm("Reject this study?")) return;
    const reason = prompt("Rejection reason (required - shown to submitter):");
    if (!reason) return;
    try {
      await API.rejectStudy(id, { reviewer_notes: reason });
      toast("Study rejected", "info");
      loadQueue();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.deleteStudyAdmin = async function deleteStudyAdmin(id) {
    if (!confirm("Permanently delete this study and ALL its data?")) return;
    try {
      await API.deleteStudy(id);
      toast("Deleted", "success");
      loadQueue();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  function showAccModal(result) {
    accessions = result.assigned_accessions || [];
    const body = document.getElementById("acc-modal-body");
    let html = '';
    if (result.msa_number) {
      html += '<div style="margin-bottom:14px;padding:10px 14px;background:var(--lime-glow);border:1px solid rgba(126,200,80,.3);border-radius:8px;">' +
        '<div style="font-size:.73rem;font-weight:700;color:var(--text-dim);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px;">MSA Study Archive Number</div>' +
        '<a href="study-detail.html?msa=' + encodeURIComponent(result.msa_number) + '" style="font-family:var(--font-mono,monospace);font-size:1.1rem;font-weight:700;color:var(--lime);text-decoration:none;">' + escHtml(result.msa_number) + '</a></div>';
    }
    if (!accessions.length) {
      html += '<div class="note-box" style="margin:0">No sample accessions assigned yet.</div>';
    } else {
      html += '<div style="font-size:.73rem;font-weight:700;color:var(--text-dim);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">MTA Sample Accessions</div>';
      html += '<div style="display:flex;flex-direction:column;gap:5px">' +
        accessions.map(function (acc, i) {
          return '<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:var(--surface2);border-radius:6px">' +
            '<span class="text-dim text-sm" style="width:24px">S' + (i+1) + '</span>' +
            '<a class="td-mono" href="sample-detail.html?accession=' + encodeURIComponent(acc) + '" style="color:var(--lime);font-weight:700;font-size:.95rem;text-decoration:none;">' + escHtml(acc) + '</a></div>';
        }).join('') + '</div>';
    }
    body.innerHTML = html;
    document.getElementById("acc-modal").style.display = "flex";
  }

  window.closeAccModal = function closeAccModal() {
    document.getElementById("acc-modal").style.display = "none";
  };

  window.copyAccessions = function copyAccessions() {
    navigator.clipboard.writeText(accessions.join("\n")).then(function () {
      toast("Copied", "success");
    }).catch(function () {
      const ta = document.createElement("textarea");
      ta.value = accessions.join("\n");
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      toast("Copied", "success");
    });
  };

  document.getElementById("acc-modal").addEventListener("click", function (event) {
    if (event.target === document.getElementById("acc-modal")) {
      closeAccModal();
    }
  });

  window.loadUsers = async function loadUsers() {
    const el = document.getElementById("users-list");
    el.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
    try {
      const users = await API.getUsers();
      el.innerHTML =
        '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Institution</th><th>Status</th><th>Joined</th><th>Actions</th></tr></thead><tbody>' +
        users
          .map(function (account) {
            return `<tr><td style="font-weight:500">${escHtml(account.full_name)}</td><td class="td-mono text-sm">${escHtml(account.email)}</td><td><span class="badge badge-grey">${escHtml(account.role)}</span></td><td class="text-sm text-muted">${escHtml(account.institution || "—")}</td><td>${account.is_active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-red">Inactive</span>'}</td><td class="text-sm text-muted">${formatDate(account.created_at)}</td>
    <td style="display:flex;gap:6px;flex-wrap:wrap">
      <select class="btn btn-ghost btn-sm" style="padding:4px 8px" onchange="changeRole('${account.id}',this.value)"><option value="">Role...</option>${["public", "researcher", "reviewer", "admin"].map(function (role) { return `<option value="${role}" ${account.role === role ? "selected" : ""}>${role}</option>`; }).join("")}</select>
      ${account.is_active ? `<button class="btn btn-ghost btn-sm" style="color:var(--amber)" onclick="toggleUser('${account.id}',false)">Deactivate</button>` : `<button class="btn btn-ghost btn-sm" style="color:var(--lime)" onclick="toggleUser('${account.id}',true)">Reactivate</button>`}
    </td></tr>`;
          })
          .join("") +
        "</tbody></table></div>";
    } catch (error) {
      document.getElementById("users-list").innerHTML = '<div class="alert alert-error">' + escHtml(error.message) + "</div>";
    }
  };

  window.changeRole = async function changeRole(id, role) {
    if (!role) return;
    try {
      await API.updateUserRole(id, role);
      toast("Role updated", "success");
      loadUsers();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.toggleUser = async function toggleUser(id, activate) {
    if (!confirm((activate ? "Reactivate" : "Deactivate") + " this user?")) return;
    try {
      if (activate) {
        await API.reactivateUser(id);
      } else {
        await API.deactivateUser(id);
      }
      toast(activate ? "User reactivated" : "User deactivated", "success");
      loadUsers();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  async function ensureLimitRefData() {
    if (limitRefDataLoaded) return;
    const data = await Promise.all([API.countries(), API.toxins(), API.commodities()]);
    limitRefs.countries = (data[0] || []).slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    limitRefs.toxins = (data[1] || []).slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    limitRefs.commodities = (data[2] || []).slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    populateLimitSelect(document.getElementById("limit-country"), limitRefs.countries, {
      includeBlank: true,
      blankLabel: "Global / all countries",
      valueField: "id",
      labelFn: function (item) { return item.name; },
    });
    populateLimitSelect(document.getElementById("limit-toxin"), limitRefs.toxins, {
      includeBlank: false,
      valueField: "id",
      labelFn: function (item) { return item.abbreviation ? item.name + " (" + item.abbreviation + ")" : item.name; },
    });
    populateLimitSelect(document.getElementById("limit-commodity"), limitRefs.commodities, {
      includeBlank: true,
      blankLabel: "All commodities",
      valueField: "id",
      labelFn: function (item) { return item.name; },
    });
    limitRefDataLoaded = true;
  }

  function populateLimitSelect(select, items, options) {
    if (!select) return;
    const opts = options || {};
    const html = [];
    if (opts.includeBlank) {
      html.push(`<option value="">${escHtml(opts.blankLabel || "All")}</option>`);
    }
    select.innerHTML = html.concat(items.map(function (item) {
      return `<option value="${item[opts.valueField || "id"]}">${escHtml(opts.labelFn ? opts.labelFn(item) : item.name)}</option>`;
    })).join("");
  }

  function findRefById(items, id) {
    return items.find(function (item) {
      return item.id === id;
    });
  }

  function limitCountryName(limit) {
    if (!limit.country_id) return limit.is_codex ? "Codex / Global" : "Global";
    const country = findRefById(limitRefs.countries, limit.country_id);
    return country ? country.name : "Country #" + limit.country_id;
  }

  function limitToxinName(limit) {
    const toxin = findRefById(limitRefs.toxins, limit.toxin_id);
    return toxin ? (toxin.abbreviation ? toxin.name + " (" + toxin.abbreviation + ")" : toxin.name) : "Toxin #" + limit.toxin_id;
  }

  function limitCommodityName(limit) {
    if (!limit.commodity_id) return "All commodities";
    const commodity = findRefById(limitRefs.commodities, limit.commodity_id);
    return commodity ? commodity.name : "Commodity #" + limit.commodity_id;
  }

  function formatLimitLabel(value) {
    return String(value || "").replace(/_/g, " ").replace(/\b\w/g, function (char) {
      return char.toUpperCase();
    });
  }

  function formatPopulationLabel(value) {
    return String(value || "general").replace(/_/g, " ").replace(/\b\w/g, function (char) {
      return char.toUpperCase();
    });
  }

  function formatUnitLabel(value) {
    const units = {
      ug_per_kg: "ug/kg",
      mg_per_kg: "mg/kg",
      ng_per_g: "ng/g",
      ng_per_ml: "ng/mL",
      ug_per_L: "ug/L",
    };
    return units[value] || value || "ug/kg";
  }

  function resetLimitForm() {
    editingLimitId = null;
    document.getElementById("limit-editor-title").textContent = "New Regulatory Limit";
    document.getElementById("limit-country").value = "";
    document.getElementById("limit-toxin").selectedIndex = 0;
    document.getElementById("limit-commodity").value = "";
    document.getElementById("limit-type").value = "maximum_level";
    document.getElementById("limit-population").value = "general";
    document.getElementById("limit-unit").value = "ug_per_kg";
    document.getElementById("limit-value").value = "";
    document.getElementById("limit-effective-date").value = "";
    document.getElementById("limit-is-codex").checked = false;
    document.getElementById("limit-source-document").value = "";
    document.getElementById("limit-notes").value = "";
  }

  window.showLimitEditor = async function showLimitEditor() {
    if (!canManageLimits) {
      toast("Admin access required", "error");
      return;
    }
    await ensureLimitRefData();
    resetLimitForm();
    document.getElementById("limit-editor").style.display = "block";
    document.getElementById("limit-editor").scrollIntoView({ behavior: "smooth", block: "start" });
  };

  window.cancelLimitEditor = function cancelLimitEditor() {
    document.getElementById("limit-editor").style.display = "none";
    resetLimitForm();
  };

  window.editLimit = async function editLimit(id) {
    if (!confirm("Edit this regulatory limit?")) return;
    if (!canManageLimits) {
      toast("Admin access required", "error");
      return;
    }
    await ensureLimitRefData();
    const limit = limitsCache.find(function (item) {
      return item.id === id;
    });
    if (!limit) {
      toast("Could not find that limit", "error");
      return;
    }
    editingLimitId = id;
    document.getElementById("limit-editor-title").textContent = "Edit Regulatory Limit";
    document.getElementById("limit-country").value = limit.country_id || "";
    document.getElementById("limit-toxin").value = limit.toxin_id || "";
    document.getElementById("limit-commodity").value = limit.commodity_id || "";
    document.getElementById("limit-type").value = limit.limit_type || "maximum_level";
    document.getElementById("limit-population").value = limit.population_group || "general";
    document.getElementById("limit-unit").value = limit.unit || "ug_per_kg";
    document.getElementById("limit-value").value = limit.limit_value || "";
    document.getElementById("limit-effective-date").value = limit.effective_date || "";
    document.getElementById("limit-is-codex").checked = !!limit.is_codex;
    document.getElementById("limit-source-document").value = limit.source_document || "";
    document.getElementById("limit-notes").value = limit.notes || "";
    document.getElementById("limit-editor").style.display = "block";
    document.getElementById("limit-editor").scrollIntoView({ behavior: "smooth", block: "start" });
  };

  window.saveLimit = async function saveLimit() {
    if (!canManageLimits) {
      toast("Admin access required", "error");
      return;
    }
    const toxinId = document.getElementById("limit-toxin").value;
    const limitValue = document.getElementById("limit-value").value;
    if (!toxinId || !limitValue) {
      toast("Toxin and limit value are required", "error");
      return;
    }
    const payload = {
      country_id: document.getElementById("limit-country").value ? parseInt(document.getElementById("limit-country").value, 10) : null,
      toxin_id: parseInt(toxinId, 10),
      commodity_id: document.getElementById("limit-commodity").value ? parseInt(document.getElementById("limit-commodity").value, 10) : null,
      limit_type: document.getElementById("limit-type").value,
      population_group: document.getElementById("limit-population").value,
      limit_value: parseFloat(limitValue),
      unit: document.getElementById("limit-unit").value,
      is_codex: document.getElementById("limit-is-codex").checked,
      source_document: document.getElementById("limit-source-document").value.trim() || null,
      effective_date: document.getElementById("limit-effective-date").value || null,
      notes: document.getElementById("limit-notes").value.trim() || null,
    };
    try {
      if (editingLimitId) {
        if (!confirm("Save changes to this regulatory limit?")) return;
        await API.updateLimit(editingLimitId, payload);
        toast("Limit updated", "success");
      } else {
        await API.createLimit(payload);
        toast("Limit created", "success");
      }
      cancelLimitEditor();
      loadLimits();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.loadLimits = async function loadLimits() {
    const el = document.getElementById("limits-list");
    el.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
    try {
      await ensureLimitRefData();
      const limits = await API.getLimits({});
      limitsCache = limits.slice();
      if (!limits.length) {
        el.innerHTML = '<div class="empty"><h3>No limits loaded yet</h3><p>Run the seed script to load regulatory data</p></div>';
        return;
      }
      el.innerHTML =
        '<div class="table-wrap"><table><thead><tr><th>Country</th><th>Toxin</th><th>Commodity</th><th>Type</th><th>Population</th><th>Limit</th><th>Codex</th><th>Actions</th></tr></thead><tbody>' +
        limits
          .slice(0, 50)
          .map(function (limit) {
            const actionButtons = canManageLimits
              ? `<button class="btn btn-ghost btn-sm" onclick="editLimit(${limit.id})">Edit</button><button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="deleteLimit(${limit.id})">Delete</button>`
              : '<span class="text-sm text-muted">Read only</span>';
            return `<tr><td>${escHtml(limitCountryName(limit))}</td><td>${escHtml(limitToxinName(limit))}</td><td>${escHtml(limitCommodityName(limit))}</td><td class="text-sm">${escHtml(formatLimitLabel(limit.limit_type))}</td><td class="text-sm">${escHtml(formatPopulationLabel(limit.population_group))}</td><td><div class="td-mono">${limit.limit_value}</div><div class="text-sm text-muted">${escHtml(formatUnitLabel(limit.unit))}</div></td><td>${limit.is_codex ? '<span class="badge badge-blue">Codex</span>' : "—"}</td><td style="display:flex;gap:6px;flex-wrap:wrap">${actionButtons}</td></tr>`;
          })
          .join("") +
        "</tbody></table></div>" +
        (limits.length > 50 ? `<p class="text-muted text-sm" style="padding:8px 0">Showing first 50 of ${limits.length} limits</p>` : "");
    } catch (error) {
      el.innerHTML = '<div class="alert alert-error">' + escHtml(error.message) + "</div>";
    }
  };

  window.deleteLimit = async function deleteLimit(id) {
    if (!canManageLimits) {
      toast("Admin access required", "error");
      return;
    }
    if (!confirm("Delete this limit?")) return;
    try {
      await API.deleteLimit(id);
      toast("Deleted", "success");
      loadLimits();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.loadNewsletters = async function loadNewsletters() {
    const el = document.getElementById("newsletters-list");
    el.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
    try {
      const list = await API.getNewsletters();
      if (!list.length) {
        el.innerHTML = '<div class="empty"><h3>No newsletters yet</h3></div>';
        return;
      }
      el.innerHTML =
        '<div class="table-wrap"><table><thead><tr><th>Title</th><th>Status</th><th>Published</th><th>Email</th><th>Actions</th></tr></thead><tbody>' +
        list
          .map(function (newsletter) {
            return `<tr><td style="font-weight:500">${escHtml(newsletter.title)}</td><td>${newsletter.is_published ? '<span class="badge badge-green">Published</span>' : '<span class="badge badge-grey">Draft</span>'}</td><td class="text-sm text-muted">${newsletter.published_at ? formatDate(newsletter.published_at) : "—"}</td><td>${newsletter.email_sent ? '<span class="badge badge-blue">Sent</span>' : '<span class="text-muted text-sm">Not sent</span>'}</td><td style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" onclick="editNl('${newsletter.id}')">Edit</button>${newsletter.is_published && !newsletter.email_sent ? `<button class="btn btn-primary btn-sm" onclick="sendEmail('${newsletter.id}')">Send Email</button>` : ""}<button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="deleteNl('${newsletter.id}')">Delete</button></td></tr>`;
          })
          .join("") +
        "</tbody></table></div>";
    } catch (error) {
      el.innerHTML = '<div class="alert alert-error">' + escHtml(error.message) + "</div>";
    }
  };

  window.showNlEditor = function showNlEditor() {
    editingNewsletterId = null;
    document.getElementById("nl-editor-title").textContent = "New Newsletter";
    ["nl-title", "nl-summary", "nl-body"].forEach(function (id) {
      document.getElementById(id).value = "";
    });
    document.getElementById("nl-editor").style.display = "block";
    document.getElementById("nl-editor").scrollIntoView({ behavior: "smooth" });
  };

  window.editNl = async function editNl(id) {
    if (!confirm("Edit this newsletter?")) return;
    try {
      const list = await API.getNewsletters();
      const newsletter = list.find(function (item) {
        return item.id === id;
      });
      if (!newsletter) return;
      editingNewsletterId = id;
      document.getElementById("nl-editor-title").textContent = "Edit Newsletter";
      document.getElementById("nl-title").value = newsletter.title;
      document.getElementById("nl-summary").value = newsletter.summary;
      document.getElementById("nl-body").value = newsletter.body_html;
      document.getElementById("nl-editor").style.display = "block";
      document.getElementById("nl-editor").scrollIntoView({ behavior: "smooth" });
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.cancelNlEditor = function cancelNlEditor() {
    document.getElementById("nl-editor").style.display = "none";
    editingNewsletterId = null;
  };

  window.saveNl = async function saveNl(publish) {
    const title = document.getElementById("nl-title").value.trim();
    const summary = document.getElementById("nl-summary").value.trim();
    const body = document.getElementById("nl-body").value.trim();
    if (!title || !summary || !body) {
      toast("All fields required", "error");
      return;
    }
    const payload = { title: title, summary: summary, body_html: body, is_published: publish };
    try {
      if (editingNewsletterId) {
        if (!confirm("Save changes to this newsletter?")) return;
        await API.updateNewsletter(editingNewsletterId, payload);
      } else {
        await API.createNewsletter(payload);
      }
      toast(publish ? "Newsletter published!" : "Draft saved", "success");
      cancelNlEditor();
      loadNewsletters();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.sendEmail = async function sendEmail(id) {
    if (!confirm("Send this newsletter to all verified researchers?")) return;
    try {
      const response = await API.sendNewsletterEmail(id);
      toast(response.message, "success");
      loadNewsletters();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.deleteNl = async function deleteNl(id) {
    if (!confirm("Delete this newsletter?")) return;
    try {
      await API.deleteNewsletter(id);
      toast("Deleted", "success");
      loadNewsletters();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.loadHomepageEditor = async function loadHomepageEditor() {
    try {
      const data = await API.getHomepageContentAdmin();
      const ads = Object.fromEntries((data.ads || []).map(function (ad) { return [ad.slot, ad]; }));
      const hero = ads.hero || {};
      const sidebar = ads.sidebar || {};
      document.getElementById("hp-ad-hero-title").value = hero.title || "";
      document.getElementById("hp-ad-hero-media").value = hero.media_label || "";
      document.getElementById("hp-ad-hero-body").value = hero.body || "";
      document.getElementById("hp-ad-hero-link").value = hero.href || "";
      document.getElementById("hp-ad-sidebar-title").value = sidebar.title || "";
      document.getElementById("hp-ad-sidebar-media").value = sidebar.media_label || "";
      document.getElementById("hp-ad-sidebar-body").value = sidebar.body || "";
      document.getElementById("hp-ad-sidebar-link").value = sidebar.href || "";
      renderCollaboratorRows(data.collaborators || []);
    } catch (error) {
      toast(error.message, "error");
    }
  };

  function collaboratorRowTemplate(item) {
    const row = item || {};
    return `<div class="card" style="margin:0;padding:14px 14px 12px">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px">
      <div class="text-sm" style="font-weight:600">Collaborator</div>
      <button class="btn btn-ghost btn-sm" type="button" onclick="removeCollaboratorRow(this)" style="color:var(--red)">Remove</button>
    </div>
    <div class="form-group" style="margin-bottom:10px"><label>Name</label><input type="text" data-collab-field="name" value="${escHtml(row.name || "")}" placeholder="e.g. NAFDAC"></div>
    <div class="form-group" style="margin-bottom:10px"><label>Website link</label><input type="text" data-collab-field="href" value="${escHtml(row.href || "")}" placeholder="https://example.org"></div>
    <div class="form-group" style="margin-bottom:0"><label>Logo image URL</label><input type="text" data-collab-field="image_url" value="${escHtml(row.image_url || "")}" placeholder="https://example.org/logo.png"></div>
  </div>`;
  }

  function renderCollaboratorRows(items) {
    const list = document.getElementById("hp-collaborators-list");
    if (!list) return;
    const rows = items && items.length ? items : [{}];
    list.innerHTML = rows.map(function (item) { return collaboratorRowTemplate(item); }).join("");
  }

  window.addCollaboratorRow = function addCollaboratorRow() {
    const list = document.getElementById("hp-collaborators-list");
    if (!list) return;
    list.insertAdjacentHTML("beforeend", collaboratorRowTemplate({}));
  };

  window.removeCollaboratorRow = function removeCollaboratorRow(btn) {
    const list = document.getElementById("hp-collaborators-list");
    const card = btn.closest(".card");
    if (card) card.remove();
    if (list && !list.children.length) {
      addCollaboratorRow();
    }
  };

  function collectCollaborators() {
    const list = document.getElementById("hp-collaborators-list");
    if (!list) return [];
    return Array.from(list.children)
      .map(function (card) {
        const name = card.querySelector('[data-collab-field="name"]').value.trim();
        const href = card.querySelector('[data-collab-field="href"]').value.trim();
        const imageUrl = card.querySelector('[data-collab-field="image_url"]').value.trim();
        return { name: name, href: href || null, image_url: imageUrl || null };
      })
      .filter(function (item) {
        return item.name;
      });
  }

  window.saveHomepageContent = async function saveHomepageContent() {
    try {
      const payload = {
        ads: [
          { slot: "hero", title: document.getElementById("hp-ad-hero-title").value.trim(), media_label: document.getElementById("hp-ad-hero-media").value.trim(), body: document.getElementById("hp-ad-hero-body").value.trim(), href: document.getElementById("hp-ad-hero-link").value.trim() || null },
          { slot: "sidebar", title: document.getElementById("hp-ad-sidebar-title").value.trim(), media_label: document.getElementById("hp-ad-sidebar-media").value.trim(), body: document.getElementById("hp-ad-sidebar-body").value.trim(), href: document.getElementById("hp-ad-sidebar-link").value.trim() || null },
        ],
        collaborators: collectCollaborators(),
      };
      await API.updateHomepageContent(payload);
      toast("Homepage content saved", "success");
    } catch (error) {
      toast(error.message || "Invalid homepage content", "error");
    }
  };

  if (canManageLimits) {
    const limitAddButton = document.getElementById("limit-add-btn");
    if (limitAddButton) limitAddButton.style.display = "inline-flex";
  }

  loadQueue();
});

/* ══════════════════════════════════════════════════════════════
   ADMIN.JS EXTENSIONS — new tabs: studies, ads, collaborators,
   reviewer tab restriction, user search filter
══════════════════════════════════════════════════════════════ */

// Override switchTab to handle new tabs + ARIA state
(function patchSwitchTab() {
  const ALL_TABS = ['queue','users','studies','limits','newsletters','ads','collaborators'];
  window.switchTab = function switchTab(tab) {
    // Update tab buttons
    ALL_TABS.forEach(t => {
      const btn = document.getElementById('atab-' + t);
      if (btn) {
        btn.classList.toggle('active', t === tab);
        btn.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      }
    });
    // Update panels
    ALL_TABS.forEach(t => {
      const panel = document.getElementById('tab-' + t);
      if (panel) panel.classList.toggle('active', t === tab);
    });
    // Load data
    if (tab === 'queue')         loadQueue();
    if (tab === 'users')         loadUsers();
    if (tab === 'studies')       loadAllStudies();
    if (tab === 'limits')        loadLimits();
    if (tab === 'newsletters')   loadNewsletters();
    if (tab === 'ads')           loadHomepageEditor();
    if (tab === 'collaborators') loadCollaboratorsEditor();
  };
})();

// ── Reviewer restriction: hide admin-only tabs ────────────────
(function restrictReviewerTabs() {
  document.addEventListener('DOMContentLoaded', function() {
    const user = window.Auth ? Auth.getUser() : null;
    if (!user) return;
    if (!['admin','superadmin'].includes(user.role)) {
      document.querySelectorAll('.admin-only-tab').forEach(el => {
        el.style.display = 'none';
      });
      const sub = document.getElementById('admin-role-sub');
      if (sub) sub.textContent = 'Review and moderate submitted studies';
    }
  });
})();

// ── All Studies tab ───────────────────────────────────────────
window.loadAllStudies = async function loadAllStudies() {
  const el = document.getElementById('all-studies-list');
  if (!el) return;
  el.innerHTML = '<div class="loading"><div class="spinner"></div>Loading&hellip;</div>';
  try {
    const statusFilter = document.getElementById('studies-status-filter');
    const status = statusFilter ? statusFilter.value : '';
    const params = status ? { status_filter: status } : {};
    const studies = await API.getStudies(params);
    if (!studies.length) {
      el.innerHTML = '<div class="empty-state">No studies found.</div>';
      return;
    }
    el.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>Title</th><th>Submitter</th><th>Status</th><th>Year</th><th>Submitted</th><th>Actions</th>
          </tr></thead>
          <tbody>
            ${studies.map(s => `
              <tr>
                <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(s.title)}">${escHtml(s.title)}</td>
                <td class="text-muted text-sm">${escHtml(s.submitter_name || s.submitter_email || '—')}</td>
                <td><span class="badge ${s.status === 'approved' ? 'badge-green' : s.status === 'rejected' ? 'badge-red' : s.status === 'flagged' ? 'badge-yellow' : 'badge-grey'}">${s.status || '—'}</span></td>
                <td class="td-mono">${s.year || '—'}</td>
                <td class="text-muted text-sm">${formatDate(s.created_at)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    ${s.status === 'approved' ? `<button class="btn btn-ghost btn-sm" style="color:var(--yellow)" onclick="flagStudy('${s.id}')">Flag</button>` : ''}
                    ${s.status !== 'approved' ? `<button class="btn btn-success btn-sm" onclick="quickApprove('${s.id}')">Approve</button>` : ''}
                    <button class="btn btn-danger btn-sm" onclick="deleteStudyAdmin('${s.id}')">Delete</button>
                  </div>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  } catch(err) {
    el.innerHTML = `<div class="alert alert-error">${escHtml(err.message)}</div>`;
  }
};

window.flagStudy = async function flagStudy(id) {
  const reason = prompt('Reason for flagging (shown to reviewer):');
  if (!reason) return;
  try {
    await API.rejectStudy(id, { reviewer_notes: 'FLAGGED: ' + reason });
    toast('Study flagged', 'info');
    loadAllStudies();
  } catch(err) { toast(err.message, 'error'); }
};

// ── User search filter ────────────────────────────────────────
let _allUsersCache = [];
window.filterUsers = function filterUsers(q) {
  const el = document.getElementById('users-list');
  if (!el || !_allUsersCache.length) return;
  const term = q.toLowerCase().trim();
  const filtered = term
    ? _allUsersCache.filter(u =>
        (u.full_name || '').toLowerCase().includes(term) ||
        (u.email || '').toLowerCase().includes(term))
    : _allUsersCache;
  el.innerHTML = _renderUsersTable(filtered);
};

function _renderUsersTable(list) {
  if (!list.length) return '<div class="empty-state">No users found.</div>';
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.map(account => `
            <tr>
              <td style="font-weight:600">${escHtml(account.full_name || '—')}</td>
              <td class="text-muted text-sm">${escHtml(account.email || '')}</td>
              <td>
                <select class="btn btn-ghost btn-sm" style="padding:4px 8px" onchange="changeRole('${account.id}',this.value)">
                  <option value="">Role…</option>
                  ${['public','researcher','reviewer','admin'].map(r =>
                    `<option value="${r}" ${account.role === r ? 'selected' : ''}>${r}</option>`).join('')}
                </select>
              </td>
              <td><span class="badge ${account.is_active === false ? 'badge-red' : 'badge-green'}">${account.is_active === false ? 'Inactive' : 'Active'}</span></td>
              <td>
                <div style="display:flex;gap:6px">
                  ${account.is_active === false
                    ? `<button class="btn btn-success btn-sm" onclick="toggleUser('${account.id}',true)">Reactivate</button>`
                    : `<button class="btn btn-ghost btn-sm" style="color:var(--yellow)" onclick="toggleUser('${account.id}',false)">Deactivate</button>`}
                  <button class="btn btn-danger btn-sm" onclick="deleteUser('${account.id}')">Remove</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

// Patch loadUsers to cache results
const _origLoadUsers = window.loadUsers;
window.loadUsers = async function loadUsers() {
  const el = document.getElementById('users-list');
  if (!el) return;
  el.innerHTML = '<div class="loading"><div class="spinner"></div>Loading&hellip;</div>';
  try {
    const accounts = await API.getUsers();
    _allUsersCache = accounts || [];
    el.innerHTML = _renderUsersTable(_allUsersCache);
  } catch(err) {
    el.innerHTML = `<div class="alert alert-error">${escHtml(err.message)}</div>`;
  }
};

window.deleteUser = async function deleteUser(id) {
  if (!confirm('Permanently remove this user and all their data?')) return;
  try {
    await API.deleteUser ? API.deleteUser(id) : fetch(`/api/v1/users/${id}`, { method:'DELETE', headers: API._authHeaders() });
    toast('User removed', 'success');
    loadUsers();
  } catch(err) { toast(err.message, 'error'); }
};

// ── Collaborators editor ──────────────────────────────────────
window.loadCollaboratorsEditor = async function loadCollaboratorsEditor() {
  const listEl = document.getElementById('hp-collaborators-list');
  if (!listEl) return;
  listEl.innerHTML = '<div class="loading"><div class="spinner"></div>Loading&hellip;</div>';
  try {
    const data = await API.getHomepageContent();
    const collabs = (data && data.collaborators) || [];
    listEl.innerHTML = '';
    if (!collabs.length) addCollaboratorRow();
    else collabs.forEach(c => addCollaboratorRow(c));
  } catch(err) {
    listEl.innerHTML = '';
    addCollaboratorRow();
  }
};

window.addCollaboratorRow = function addCollaboratorRow(data) {
  const list = document.getElementById('hp-collaborators-list');
  if (!list) return;
  const row = document.createElement('div');
  row.className = 'collaborator-editor-row';
  row.innerHTML = `
    <div class="form-row cols-3" style="margin:0;align-items:end">
      <div class="form-group" style="margin:0"><label>Name <span class="req">*</span></label>
        <input type="text" class="collab-name" value="${escHtml(data ? data.name || '' : '')}" placeholder="University of Lagos"></div>
      <div class="form-group" style="margin:0"><label>Logo URL (optional)</label>
        <input type="url" class="collab-logo" value="${escHtml(data ? data.logo_url || '' : '')}" placeholder="https://example.org/logo.png"></div>
      <div class="form-group" style="margin:0"><label>Link URL (optional)</label>
        <input type="url" class="collab-url" value="${escHtml(data ? data.url || '' : '')}" placeholder="https://example.org"></div>
    </div>
    <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red);margin-top:6px" onclick="this.closest('.collaborator-editor-row').remove()">Remove</button>
  `;
  list.appendChild(row);
};

// Patch saveHomepageContent to include collaborators
const _origSaveHP = window.saveHomepageContent;
window.saveHomepageContent = async function saveHomepageContent() {
  const collaborators = [];
  document.querySelectorAll('.collaborator-editor-row').forEach(row => {
    const name = row.querySelector('.collab-name')?.value.trim();
    if (name) {
      collaborators.push({
        name,
        logo_url: row.querySelector('.collab-logo')?.value.trim() || null,
        url:      row.querySelector('.collab-url')?.value.trim()  || null,
      });
    }
  });

  const payload = {
    ads: {
      hero:    { title: document.getElementById('hp-ad-hero-title')?.value.trim() || '', media: document.getElementById('hp-ad-hero-media')?.value.trim() || '', body: document.getElementById('hp-ad-hero-body')?.value.trim() || '', link: document.getElementById('hp-ad-hero-link')?.value.trim() || '' },
      sidebar: { title: document.getElementById('hp-ad-sidebar-title')?.value.trim() || '', media: document.getElementById('hp-ad-sidebar-media')?.value.trim() || '', body: document.getElementById('hp-ad-sidebar-body')?.value.trim() || '', link: document.getElementById('hp-ad-sidebar-link')?.value.trim() || '' },
    },
    collaborators,
  };
  try {
    await API.saveHomepageContent(payload);
    toast('Homepage content saved', 'success');
  } catch(err) { toast(err.message, 'error'); }
};
