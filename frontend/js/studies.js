document.addEventListener("DOMContentLoaded", function () {
  bootInternalPage();
  initPwaPage();

  let currentStatus = "";

  window.loadStudies = async function loadStudies() {
    const el = document.getElementById("studies-list");
    el.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
    try {
      const params = currentStatus ? { status_filter: currentStatus } : {};
      const studies = await API.getStudies(params);
      if (!studies.length) {
        el.innerHTML = '<div class="empty"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/></svg><h3>No studies found</h3><p>Submit your first dataset to get started</p><a href="submit.html" class="btn btn-primary" style="margin-top:12px">Submit Data</a></div>';
        return;
      }
      const me = Auth.getUser();
      const isAdmin = me && ["admin", "superadmin", "reviewer"].includes(me.role);
      el.innerHTML = studies
        .map(
          (study) => `<div class="card" style="margin-bottom:10px;cursor:pointer" onclick="showStudy('${study.id}')">
      <div style="display:flex;align-items:flex-start;gap:12px">
        <div style="flex:1">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap">
            ${statusBadge(study.status)}
            <span class="badge badge-grey">${escHtml(study.source_type?.replace(/_/g, " ") || "")}</span>
            ${study.year ? `<span class="badge badge-grey">${study.year}</span>` : ""}
            ${study.confidence_score ? `<span class="badge badge-blue">★ ${study.confidence_score}/5</span>` : ""}
          </div>
          <div style="font-weight:600;color:var(--text);margin-bottom:3px">${escHtml(study.title)}</div>
          <div class="text-sm text-muted">${study.journal ? escHtml(study.journal) + " · " : ""} Submitted ${formatDate(study.created_at)}</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;flex-wrap:wrap">
          ${study.status === "draft" ? `<a href="submit.html?edit=${study.id}" class="btn btn-ghost btn-sm" onclick="event.stopPropagation();return confirm('Edit this draft study?')">Edit</a>` : ""}
          ${study.status === "rejected" ? `<a href="submit.html?edit=${study.id}" class="btn btn-ghost btn-sm" style="color:var(--lime)" onclick="event.stopPropagation();return confirm('Revise and resubmit this rejected study?')">Revise &amp; resubmit</a>` : ""}
          ${(study.status === "draft" || study.status === "pending" || isAdmin) ? `<button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="event.stopPropagation();deleteStudyConfirm('${study.id}','${escHtml(study.title).replace(/'/g, "\\'")}')">Delete</button>` : ""}
        </div>
      </div>
    </div>`
        )
        .join("");
    } catch (error) {
      document.getElementById("studies-list").innerHTML = '<div class="alert alert-error">' + escHtml(error.message) + "</div>";
    }
  };

  window.showStudy = async function showStudy(id) {
    try {
      const study = await API.getStudy(id);
      if (!study) return;
      document.getElementById("study-detail-content").innerHTML = `
      <div class="form-row cols-3" style="margin:0">
        <div><div class="stat-label">Status</div>${statusBadge(study.status)}</div>
        <div><div class="stat-label">Source</div><span class="badge badge-grey">${escHtml(study.source_type?.replace(/_/g, " ") || "")}</span></div>
        <div><div class="stat-label">Year</div><div class="td-mono">${study.year || "—"}</div></div>
      </div>
      ${study.confidence_score ? `<div style="margin-top:10px"><div class="stat-label" style="margin-bottom:5px">Confidence Score</div><div style="display:flex;align-items:center;gap:5px">${[1, 2, 3, 4, 5].map((score) => '<div style="width:18px;height:18px;border-radius:3px;background:' + (score <= study.confidence_score ? 'var(--lime)' : 'var(--surface3)') + '"></div>').join("")}<span class="td-mono" style="color:var(--lime);margin-left:6px">${study.confidence_score}/5</span></div></div>` : ""}
      ${study.reviewer_notes ? `<div style="margin-top:10px"><div class="stat-label" style="margin-bottom:4px">Reviewer Notes</div><div style="font-size:.84rem;color:var(--text-muted);background:var(--surface2);padding:10px 12px;border-radius:6px;border-left:3px solid var(--lime)">${escHtml(study.reviewer_notes)}</div></div>` : ""}
      <div class="divider"></div>
      <div class="form-group" style="margin:0"><div class="stat-label">Title</div><div style="font-weight:600">${escHtml(study.title)}</div></div>
      ${study.doi ? `<div style="margin-top:8px"><div class="stat-label">DOI</div><div class="td-mono text-sm">${escHtml(study.doi)}</div></div>` : ""}
      ${study.status === "approved" ? `<div class="divider"></div>${study.msa_number ? `<div style="margin-bottom:10px;padding:9px 12px;background:var(--lime-glow);border:1px solid rgba(126,200,80,.25);border-radius:7px;display:flex;align-items:center;gap:10px;"><div class="stat-label" style="margin:0;white-space:nowrap;">MSA Number</div><a href="study-detail.html?msa=${encodeURIComponent(study.msa_number)}" class="td-mono" style="color:var(--lime);font-weight:700;font-size:.9rem;text-decoration:none;" onclick="event.stopPropagation()">${escHtml(study.msa_number)}</a></div>` : ""}<div><div class="stat-label" style="margin-bottom:8px">MTA Sample Accession Numbers</div><div id="acc-list-${study.id}"><div class="loading" style="padding:4px 0"><div class="spinner" style="width:14px;height:14px"></div></div></div></div>` : ""}`;
      document.getElementById("study-detail").style.display = "block";
      document.getElementById("study-detail").scrollIntoView({ behavior: "smooth" });
      if (study.status === "approved") {
        API.getSamples({ study_id: study.id }).then((samples) => {
          const el = document.getElementById("acc-list-" + study.id);
          if (!el) return;
          const withAcc = (samples || []).filter((item) => item.accession_number);
          if (!withAcc.length) {
            el.innerHTML = '<span class="text-muted text-sm">None assigned yet</span>';
            return;
          }
          el.innerHTML = '<div style="display:flex;flex-direction:column;gap:4px">' + withAcc.map((sample, index) => '<div style="display:flex;align-items:center;gap:8px;padding:5px 10px;background:var(--surface2);border-radius:5px"><span class="text-dim text-sm" style="width:20px">S' + (index + 1) + '</span><a class="td-mono" href="sample-detail.html?accession=' + encodeURIComponent(sample.accession_number) + '" onclick="event.stopPropagation()" style="color:var(--lime);font-weight:700;text-decoration:none;">' + escHtml(sample.accession_number) + "</a></div>").join("") + "</div>";
        }).catch(() => {
          const accEl = document.getElementById('acc-list-' + study.id);
          if (accEl) accEl.innerHTML = '<span class="text-muted text-sm">Could not load accession numbers.</span>';
        });
      }
    } catch (error) {
      toast(error.message, "error");
    }
  };

  window.deleteStudyConfirm = async function deleteStudyConfirm(id, title) {
    if (!confirm('Delete study "' + title + '"?\n\nThis permanently removes all samples, analyses, and results.\nThis cannot be undone.')) return;
    try {
      await API.deleteStudy(id);
      toast("Study deleted", "success");
      loadStudies();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  const filter = document.getElementById("status-filter");
  if (filter) {
    filter.addEventListener("change", function () {
      currentStatus = filter.value;
      loadStudies();
    });
  }

  loadStudies();
});
