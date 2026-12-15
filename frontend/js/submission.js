document.addEventListener("DOMContentLoaded", function () {
  if (!window.location.pathname.endsWith("submit.html")) return;
  if (window.initPwaPage) {
    initPwaPage({ replayQueueOnOnline:true, queueBadge:true, updateToast:true, adjustMainPadding:true, offlineClass:true });
  }
  // Bind Step 1 field changes to wizard bar progress
  ['s1-title','s1-source-type','s1-result-type','s1-sample-count','s1-sample-count-agg','def-method'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input',  updateWizardBar);
    el.addEventListener('change', updateWizardBar);
  });
  updateWizardBar();

  // ── Auto-save every 30 s ──────────────────────────────────────────────
  setInterval(autoSaveDraft, 30000);
});

bootInternalPage();

const state = {
  studyId:null, totalSamples:0, resultType:'',
  currentSample:1, savedSamples:[], prevData:null,
  refData:{countries:[],toxins:[],commodities:[],methods:[]}
};

// ─── Wizard progress bar (slim, top of form) ──────────────────────────────
function updateWizardBar(step) {
  const fill = document.getElementById('wizard-progress-fill');
  if (!fill) return;
  if (step === 2) { fill.style.width = '100%'; return; }
  // Step 1: calculate completeness 0–50%
  const resultType = getResultTypeValue();
  const countId = resultType === 'aggregated' ? 's1-sample-count-agg' : 's1-sample-count';
  const items = [
    !!(document.getElementById('s1-title')?.value.trim() && document.getElementById('s1-source-type')?.value),
    !!resultType,
    !!(parseInt(document.getElementById(countId)?.value, 10) > 0),
    !!document.getElementById('def-method')?.value,
  ];
  const done = items.filter(Boolean).length;
  fill.style.width = (done / 4 * 50) + '%';
}

function toggleEmbargoFields() {
  const on = document.querySelector('input[name="embargo-toggle"][value="on"]')?.checked;
  const el = document.getElementById('embargo-fields');
  if (el) el.style.display = on ? '' : 'none';
}

// ─── Inline validation helpers ────────────────────────────────────────────
const ERR_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

function fieldError(idOrEl, msg) {
  const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
  if (!el) return;
  el.classList.add('field-error');
  el.setAttribute('aria-invalid', 'true');
  // Remove any existing error message
  clearFieldError(el);
  const wrap = el.closest('.field-wrap') || el.parentElement;
  const errEl = document.createElement('div');
  errEl.className = 'field-error-msg';
  errEl.innerHTML = ERR_ICON + msg;
  wrap.appendChild(errEl);
  // Mark parent block error dot
  const block = el.closest('.block');
  if (block) {
    const dot = block.querySelector('.block-error-dot');
    if (dot) dot.classList.add('visible');
    // Expand the block so the error is visible
    if (block.classList.contains('collapsed')) toggleBlock(block.id);
  }
}

function clearFieldError(el) {
  el.classList.remove('field-error');
  el.removeAttribute('aria-invalid');
  const wrap = el.closest('.field-wrap') || el.parentElement;
  wrap.querySelectorAll('.field-error-msg').forEach(e => e.remove());
}

function clearAllErrors(panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  panel.querySelectorAll('.field-error').forEach(el => {
    el.classList.remove('field-error');
    el.removeAttribute('aria-invalid');
  });
  panel.querySelectorAll('.field-error-msg').forEach(e => e.remove());
  panel.querySelectorAll('.block-error-dot').forEach(d => d.classList.remove('visible'));
}

function shakeBtn(id) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.classList.remove('btn-shake');
  void btn.offsetWidth; // reflow to restart animation
  btn.classList.add('btn-shake');
  setTimeout(() => btn.classList.remove('btn-shake'), 400);
}

function scrollToFirstError(panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  const first = panel.querySelector('.field-error');
  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ─── DOM helpers ──────────────────────────────────────────────────────────
function toggleBlock(id) {
  const b = document.getElementById(id);
  if (!b) return;
  const collapsed = b.classList.toggle('collapsed');
  const body = b.querySelector('.block-body');
  const chevron = b.querySelector('.block-chevron');
  if (body)   body.style.display = collapsed ? 'none' : '';
  if (chevron) chevron.style.transform = collapsed ? 'rotate(-90deg)' : '';
  // Persist collapsed state in sessionStorage
  try { sessionStorage.setItem('block-collapsed-'+id, collapsed ? '1' : '0'); } catch(e) {}
}

function restoreBlockStates() {
  document.querySelectorAll('.block[id]').forEach(b => {
    try {
      const saved = sessionStorage.getItem('block-collapsed-'+b.id);
      if (saved === null) return;
      const collapsed = saved === '1';
      const isCurrentlyCollapsed = b.classList.contains('collapsed');
      if (collapsed !== isCurrentlyCollapsed) toggleBlock(b.id);
    } catch(e) {}
  });
}

function goStep(n) {
  const p1 = document.getElementById('panel-1');
  const p2 = document.getElementById('panel-2');
  if (p1) p1.style.display = n === 1 ? '' : 'none';
  if (p2) p2.style.display = n === 2 ? '' : 'none';
  // Progress bar: step 1 = based on completeness, step 2 = 50–100%
  if (n === 2) {
    const fill = document.getElementById('wizard-progress-fill');
    if (fill) fill.style.width = '50%';
  } else {
    updateWizardBar();
  }
  // Scroll to top on step transition
  if (n === 2) {
    const main = document.getElementById('main');
    if (main) main.scrollTo({ top: 0, behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

// ─── Reference data ────────────────────────────────────────────────────────
async function loadRefData() {
  try {
    const [c,t,co,m] = await Promise.all([API.countries(),API.toxins(),API.commodities(),API.methods()]);
    state.refData = { countries:c, toxins:t, commodities:co, methods:m };
    buildGroupedCountrySelect(document.getElementById('s-country'), c, '-- Select country --');
    buildGroupedCountrySelect(document.getElementById('def-lab-country'), c, '-- Select country --');
    ['def-method','s-method-override'].forEach((id,idx) => {
      const sel = document.getElementById(id);
      sel.innerHTML = idx===0 ? '<option value="">-- Select method --</option>' : '<option value="">-- Use default --</option>';
      const tiers = {};
      m.forEach(x => { if(!tiers[x.confidence_tier]) tiers[x.confidence_tier]=[]; tiers[x.confidence_tier].push(x); });
      [1,2,3,4].forEach(tier => {
        if (!tiers[tier]) return;
        const grp = document.createElement('optgroup');
        grp.label = 'Tier '+tier+' — '+['Confirmatory (LC-MS/GC-MS)','HPLC-FLD/UV','Immunoassay (ELISA/LFIA)','Screening / rapid'][tier-1];
        tiers[tier].forEach(x => grp.appendChild(new Option(x.abbreviation+' — '+x.name, x.id)));
        sel.appendChild(grp);
      });
    });
    buildGroupedCommoditySelect(document.getElementById('s-commodity'), co);
    addToxinRow();

    // Smart defaults: pre-fill year fields with current year
    const thisYear = new Date().getFullYear();
    ['s1-year','def-year','s-col-year'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.max = thisYear;
        if (!el.value) el.value = thisYear;
      }
    });

    const params = new URLSearchParams(window.location.search);
    const editId = params.get('edit');
    if (editId) loadExistingStudy(editId);

    restoreBlockStates();
  } catch(e) { toast('Failed to load reference data: '+e.message, 'error'); }
}

function buildGroupedCommoditySelect(sel, co) {
  sel.innerHTML = '<option value="">-- Select commodity --</option>';
  const cm = {};
  co.forEach(x => { if(!cm[x.category]) cm[x.category]=[]; cm[x.category].push(x); });
  Object.keys(cm).sort().forEach(cat => {
    const grp = document.createElement('optgroup');
    grp.label = cat.replace(/_/g,' ').replace(/\b\w/g,l=>l.toUpperCase());
    cm[cat].forEach(x => grp.appendChild(new Option(x.name, x.id)));
    sel.appendChild(grp);
  });
}

function buildGroupedCountrySelect(sel, countries, placeholder) {
  if (!sel) return;
  sel.innerHTML = placeholder ? '<option value="">'+placeholder+'</option>' : '<option value=""></option>';
  const af = countries.filter(c => c.is_african), wr = countries.filter(c => !c.is_african);
  if (af.length) { const g=document.createElement('optgroup');g.label='Africa (AU member states)';af.forEach(c=>g.appendChild(new Option(c.name,c.id)));sel.appendChild(g); }
  if (wr.length) { const g=document.createElement('optgroup');g.label='Rest of world';wr.forEach(c=>g.appendChild(new Option(c.name,c.id)));sel.appendChild(g); }
}

// ─── Step 1 UI helpers ─────────────────────────────────────────────────────
function updateResultTypeMode() {
  const v = getResultTypeValue();
  document.getElementById('individual-count-wrap').style.display   = v==='individual' ? '' : 'none';
  document.getElementById('aggregated-summary-wrap').style.display = v==='aggregated'  ? '' : 'none';
  updateCountPreview();
  updateWizardBar();
}

function getResultTypeValue() {
  const checked = document.querySelector('input[name="s1-result-type"]:checked');
  return checked ? checked.value : '';
}
function updateCountPreview() {
  const n = parseInt(document.getElementById('s1-sample-count').value) || 0;
  document.getElementById('count-num').textContent = n;
  document.getElementById('count-preview').style.display = n > 0 ? 'block' : 'none';
}
function updateResultTypeNote() { updateResultTypeMode(); }

// ─── Auto-save draft (silent) ──────────────────────────────────────────────
let _lastAutoSave = null;

async function autoSaveDraft() {
  // Only auto-save if the user has entered a title — don't create empty drafts
  const title = document.getElementById('s1-title')?.value.trim();
  if (!title) return;
  // Only attempt if Step 1 is visible
  const p1 = document.getElementById('panel-1');
  if (p1 && p1.style.display === 'none') return;
  try {
    await saveStudyAction('draft', false, true); // silent=true
    const now = new Date();
    const stamp = 'Auto-saved '+now.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
    ['autosave-stamp','autosave-stamp-bar'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = stamp;
      el.style.display = '';
      el.classList.add('fresh');
      setTimeout(() => el.classList.remove('fresh'), 3000);
    });
    _lastAutoSave = now;
  } catch(e) { /* silent auto-save failures are acceptable */ }
}

// ─── Save study ────────────────────────────────────────────────────────────
async function saveStudyAction(status, navigateToSamples=false, silent=false) {
  const title       = document.getElementById('s1-title').value.trim();
  const source_type = document.getElementById('s1-source-type').value;
  const result_type = getResultTypeValue();
  const method_id   = document.getElementById('def-method').value;

  if (!silent) clearAllErrors('panel-1');

  let hasError = false;
  if (!title)       { if(!silent){fieldError('s1-title','Study title is required');} hasError=true; }
  if (!source_type) { if(!silent){fieldError('s1-source-type','Source type is required');} hasError=true; }
  if (!result_type) { if(!silent){fieldError('s1-result-type','Result type is required');} hasError=true; }
  if (!method_id && navigateToSamples) { if(!silent){fieldError('def-method','Analytical method is required before entering samples');} hasError=true; }

  const embargoOn = document.querySelector('input[name="embargo-toggle"][value="on"]')?.checked;
  const embargoUntil = document.getElementById('embargo-until')?.value || '';
  const embargoReason = document.getElementById('embargo-reason')?.value.trim() || null;
  if (embargoOn) {
    if (!embargoUntil) {
      if (!silent) fieldError('embargo-until', 'Embargo end date is required');
      hasError = true;
    } else {
      const embargoDate = new Date(embargoUntil + 'T00:00:00Z');
      if (isNaN(embargoDate.getTime()) || embargoDate <= new Date()) {
        if (!silent) fieldError('embargo-until', 'Embargo date must be in the future');
        hasError = true;
      }
    }
  }

  const isAgg = result_type === 'aggregated';
  const countField = isAgg ? 's1-sample-count-agg' : 's1-sample-count';
  const n_samples = parseInt(document.getElementById(countField)?.value);
  if ((!n_samples || n_samples < 1) && navigateToSamples) {
    if (!silent) fieldError(countField, 'Enter the number of samples in this study');
    hasError = true;
  }

  if (hasError) {
    if (!silent) {
      shakeBtn(navigateToSamples ? 'btn-save-study' : 'btn-save-draft');
      scrollToFirstError('panel-1');
    }
    if (navigateToSamples) return;
    // For draft save, fail silently if no title yet
    if (!title) return;
  }

  // DOI format validation
  const doiVal = document.getElementById('s1-doi').value.trim();
  if (doiVal && !/^10\.\d{4,}\/\S+/.test(doiVal)) {
    if (!silent) {
      fieldError('s1-doi','DOI format looks wrong — expected 10.XXXX/…');
      shakeBtn('btn-save-study');
      scrollToFirstError('panel-1');
    }
    return;
  }

  const rawAuthors = document.getElementById('s1-authors').value;
  const payload = {
    source_type, title, status,
    n_samples_declared: n_samples || null,
    result_type: result_type || null,
    is_embargoed: !!embargoOn,
    embargo_until: embargoOn ? embargoUntil : null,
    embargo_reason: embargoOn ? embargoReason : null,
    authors: rawAuthors ? rawAuthors.split('\n').map(a=>a.trim()).filter(Boolean) : null,
    doi:     document.getElementById('s1-doi').value.trim() || null,
    journal: document.getElementById('s1-journal').value.trim() || null,
    year:    document.getElementById('s1-year').value ? parseInt(document.getElementById('s1-year').value) : null,
  };

  const btnId = navigateToSamples ? 'btn-save-study' : 'btn-save-draft';
  const btn = document.getElementById(btnId);
  if (btn && !silent) { btn.disabled=true; btn.textContent='Saving…'; }
  try {
    const study = state.studyId ? await API.updateStudy(state.studyId, payload) : await API.createStudy(payload);
    state.studyId     = study.id;
    state.resultType  = result_type;
    state.totalSamples = isAgg ? 1 : (n_samples || 0);
    state.isAggregated = isAgg;
    document.getElementById('study-saved-badge').innerHTML = '<span class="badge badge-green">&#10003; Saved</span>';
    if (navigateToSamples) {
      const msg = isAgg ? 'Study saved — enter the aggregated summary in Step 2'
                        : 'Study saved — enter your '+n_samples+' sample(s)';
      toast(msg, 'success');
      initStep2();
      goStep(2);
    } else if (!silent) {
      toast('Draft saved', 'success');
    }
    updateWizardBar(navigateToSamples ? 2 : 1);
  } catch(e) {
    if (!silent) toast('Failed to save study: '+e.message, 'error');
    else throw e; // re-throw so auto-save swallows it
  } finally {
    if (btn && !silent) {
      btn.disabled = false;
      btn.textContent = navigateToSamples ? 'Continue' : 'Save Draft';
    }
  }
}

function saveStudy()      { saveStudyAction('draft', true); }
function saveStudyDraft() { saveStudyAction('draft', false); }

// ─── Step 2 init ───────────────────────────────────────────────────────────
function initStep2() {
  state.currentSample = 1;
  state.savedSamples  = [];
  state.prevData      = null;
  const isAgg = state.isAggregated;
  document.getElementById('agg-summary-panel').style.display  = isAgg ? '' : 'none';
  document.getElementById('ind-progress-panel').style.display = isAgg ? 'none' : '';
  const saveBtn = document.getElementById('btn-save-sample');
  if (saveBtn) saveBtn.textContent = isAgg ? 'Save Summary' : 'Save Sample';
  ['btn-prev-sample','btn-next-sample'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = isAgg ? 'none' : 'none'; // hidden until ≥2 samples saved
  });
  updateProgressBar();
  updateResultTypeDisplay();
  updateCopyButtons();
  addToxinRow(true);
}

function updateProgressBar() {
  const total = state.totalSamples, saved = state.savedSamples.length, cur = state.currentSample;
  const isAgg = state.isAggregated;

  const spLabel = document.getElementById('sp-label');
  const spFill  = document.getElementById('sp-fill');
  const dotsEl  = document.getElementById('sp-dots');
  if (spLabel) {
    if (isAgg) {
      spLabel.textContent = 'Summary entry';
    } else {
      spLabel.innerHTML = 'Sample '+cur+' of '+total+
        ' <button class="btn-copy-block" onclick="editSampleCount()" style="font-size:.72rem;margin-left:8px;">Edit count</button>';
    }
  }
  if (spFill) spFill.style.width = total ? (saved/total*100)+'%' : '0%';
  if (dotsEl) {
    dotsEl.innerHTML = '';
    if (!isAgg) {
      for (let i=1; i<=Math.min(total,20); i++) {
        const d = document.createElement('div');
        d.className = 'sample-dot'+(i<=saved?' saved':i===cur?' current':'');
        d.textContent = i; d.title = 'Sample '+i;
        if (i<=saved) d.onclick = () => reviewSample(i);
        dotsEl.appendChild(d);
      }
      if (total>20) {
        const s=document.createElement('span');
        s.style.cssText='font-size:.73rem;color:var(--text-dim);align-self:center;';
        s.textContent='+'+(total-20)+' more'; dotsEl.appendChild(s);
      }
    }
  }

  const prevBtn = document.getElementById('btn-prev-sample');
  const nextBtn = document.getElementById('btn-next-sample');
  if (prevBtn) prevBtn.style.display = (!isAgg && cur>1 && saved>=cur-1) ? 'inline-flex' : 'none';
  if (nextBtn) nextBtn.style.display = (!isAgg && cur<saved) ? 'inline-flex' : 'none';

  // Wizard bar: 50% + proportion of samples saved
  const wizFill = document.getElementById('wizard-progress-fill');
  if (wizFill && total > 0) wizFill.style.width = (50 + (saved/total*50))+'%';

  const lock  = document.getElementById('submit-lock-banner');
  const msg   = document.getElementById('submit-lock-msg');
  const sbtn  = document.getElementById('btn-submit-study');
  const icon  = document.getElementById('submit-lock-icon');
  if (saved >= total && total > 0) {
    lock.classList.add('unlocked');
    msg.textContent = isAgg
      ? 'Aggregated summary saved. Ready to submit for review.'
      : 'All '+total+' samples entered. Ready to submit for review.';
    if (sbtn) sbtn.style.display = 'inline-flex';
    if (icon) icon.innerHTML = '<polyline points="20,6 9,17 4,12" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
    if (wizFill) wizFill.style.width = '100%';
  } else {
    lock.classList.remove('unlocked');
    msg.textContent = isAgg
      ? 'Save the aggregated summary above to unlock submission.'
      : saved+' of '+total+' samples entered. Enter all to unlock.';
    if (sbtn) sbtn.style.display = 'none';
    if (icon) icon.innerHTML = '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/>';
  }
}

function updateResultTypeDisplay() {
  const el = document.getElementById('result-type-display');
  if (!el) return;
  if (state.resultType==='individual')  el.innerHTML='<strong>Individual measurements</strong> — enter one concentration per toxin';
  else if (state.resultType==='aggregated') el.innerHTML='<strong>Aggregated results</strong> — enter mean, SD, min, max per toxin';
  else el.textContent='Not declared';
  document.querySelectorAll('.toxin-individual-fields').forEach(e=>e.style.display=state.resultType!=='aggregated'?'':'none');
  document.querySelectorAll('.toxin-aggregated-fields').forEach(e=>e.style.display=state.resultType==='aggregated'?'':'none');
}

function updateCopyButtons() {
  const has = state.savedSamples.length > 0;
  ['copy-location','copy-commodity','copy-temporal','copy-agronomic','copy-environmental','copy-biological','copy-analysis'].forEach(id=>{
    const b=document.getElementById(id); if(b) b.disabled=!has;
  });
}

function copyBlock(block) {
  const p=state.prevData; if(!p) return;
  const set=(id,val)=>{const el=document.getElementById(id);if(!el||val==null)return;if(el.type==='checkbox')el.checked=!!val;else el.value=val;el.dispatchEvent(new Event('change'));el.dispatchEvent(new Event('input'));};
  if(block==='location'){set('s-country',p.country_id);set('s-region',p.region);set('s-district',p.district);set('s-lat',p.latitude);set('s-lon',p.longitude);set('s-geo-prec',p.geo_precision);}
  else if(block==='commodity'){set('s-commodity',p.commodity_id);set('s-stage',p.food_chain_stage);set('s-commodity-other',p.commodity_detail);set('s-stage-other',p.food_chain_stage_other);}
  else if(block==='temporal'){set('s-col-year',p.collection_year);set('s-col-date',p.collection_date);set('s-season',p.collection_season);}
  else if(block==='agronomic'){set('s-planting-date',p.planting_date);set('s-harvest-date',p.harvest_date);set('s-post-harvest-processing',p.post_harvest_processing);set('s-variety',p.crop_variety);set('s-prod-sys',p.production_system);set('s-storage',p.storage_type);set('s-storage-other',p.storage_type_other);set('s-storage-days',p.storage_duration_days);set('s-irrigation',p.irrigation_used);set('s-composite',p.is_composite);set('s-units',p.n_units_composited);set('s-weight',p.sample_weight_g);}
  else if(block==='environmental'){set('s-moisture',p.moisture_content_pct);set('s-aw',p.water_activity);set('s-temp',p.mean_temp_c);set('s-humidity',p.mean_humidity_pct);}
  else if(block==='biological'){if(p.fungal_species){set('s-fungi',p.fungal_species.join(', '));document.getElementById('s-ncbi-wrap').style.display='block';}if(p.ncbi_accessions)set('s-ncbi',p.ncbi_accessions.join(', '));}
  else if(block==='analysis'){set('s-method-override',p._am||'');set('s-lab-override',p._al||'');set('s-solvent',p._as||'');set('s-recovery',p._ar||'');}
  toast(block.charAt(0).toUpperCase()+block.slice(1)+' copied from sample '+state.savedSamples.length,'success');
}

function prevSample(){if(state.currentSample>1){state.currentSample--;clearSampleForm();updateProgressBar();}}
function nextSample(){if(state.currentSample<state.savedSamples.length){state.currentSample++;clearSampleForm();updateProgressBar();}}
function reviewSample(n){state.currentSample=n;clearSampleForm();updateProgressBar();}

function clearSampleForm() {
  ['s-region','s-district','s-lat','s-lon','s-col-year','s-col-date','s-planting-date','s-harvest-date','s-post-harvest-processing','s-variety','s-storage-days','s-moisture','s-aw','s-temp','s-humidity','s-fungi','s-ncbi','s-lab-override','s-solvent','s-recovery','s-analysis-notes','s-notes','s-commodity-other','s-stage-other','s-storage-other','s-units','s-weight'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  ['s-country','s-commodity','s-stage','s-season','s-prod-sys','s-storage','s-geo-prec','s-method-override'].forEach(id=>{const el=document.getElementById(id);if(el)el.selectedIndex=0;});
  ['s-composite','s-irrigation'].forEach(id=>{const el=document.getElementById(id);if(el)el.checked=false;});
  document.getElementById('s-ncbi-wrap').style.display='none';
  addToxinRow(true);
  clearAllErrors('panel-2');
}

// ─── Toxin rows ────────────────────────────────────────────────────────────
let toxinRowCount = 0;
function addToxinRow(reset=false) {
  const c = document.getElementById('toxin-entries');
  if (reset) { c.innerHTML=''; toxinRowCount=0; }
  const id = ++toxinRowCount, isInd = state.resultType !== 'aggregated';
  const toxOpts = state.refData.toxins.map(t=>'<option value="'+t.id+'">'+escHtml(t.abbreviation)+' — '+escHtml(t.name)+'</option>').join('');
  const div = document.createElement('div');
  div.className='toxin-row'; div.id='toxin-row-'+id;
  div.innerHTML =
    '<div class="toxin-row-header"><div class="toxin-row-title">Toxin '+id+'</div>'+(id>1?'<button class="btn-remove-toxin" onclick="removeToxinRow('+id+')">&#x2715;</button>':'')+'</div>'+
    '<div class="form-row cols-2" style="margin-bottom:8px;">'+
      '<div class="form-group" style="margin-bottom:0"><label>Toxin <span class="req">*</span></label><div class="field-wrap"><select id="tr-toxin-'+id+'"><option value="">-- Select --</option>'+toxOpts+'</select></div></div>'+
      '<div class="form-row cols-2" style="margin:0;align-items:flex-end;">'+
        '<div class="form-group" style="margin-bottom:0"><label>Unit</label><div class="field-wrap"><select id="tr-unit-'+id+'"><option value="ug_per_kg" selected>µg/kg (ppb)</option><option value="mg_per_kg">mg/kg (ppm)</option><option value="ng_per_g">ng/g</option><option value="ng_per_ml">ng/mL</option><option value="ug_per_L">µg/L</option></select></div></div>'+
        '<div class="form-group" style="margin-bottom:0"><label>Below-LOD</label><div class="field-wrap"><select id="tr-below-lod-'+id+'"><option value="zero">Zero</option><option value="LOD/2">LOD/2</option><option value="LOD">LOD</option><option value="not_reported">Not reported</option><option value="excluded">Excluded</option></select></div></div>'+
      '</div>'+
    '</div>'+
    '<div class="form-row cols-4">'+
      '<div class="form-group" style="margin-bottom:0"><label>LOD</label><div class="field-wrap"><input type="number" id="tr-lod-'+id+'" step="0.0001" min="0" placeholder="µg/kg"></div></div>'+
      '<div class="form-group" style="margin-bottom:0"><label>LOQ</label><div class="field-wrap"><input type="number" id="tr-loq-'+id+'" step="0.0001" min="0" placeholder="µg/kg"></div></div>'+
      '<div class="form-group" style="margin-bottom:0"><label>n Tested</label><div class="field-wrap"><input type="number" id="tr-n-tested-'+id+'" min="1" placeholder="n"></div></div>'+
      '<div class="form-group" style="margin-bottom:0"><label>n Positive</label><div class="field-wrap"><input type="number" id="tr-n-positive-'+id+'" min="0" placeholder="n+"></div></div>'+
    '</div>'+
    '<div class="toxin-individual-fields" style="'+(isInd?'':'display:none')+'">'+
      '<div class="form-group" style="margin-top:6px;margin-bottom:0"><label>Concentration <span class="req">*</span></label><div class="field-wrap"><input type="number" id="tr-value-'+id+'" step="0.0001" min="0" placeholder="e.g. 45.3 µg/kg"></div></div>'+
    '</div>'+
    '<div class="toxin-aggregated-fields" style="'+(isInd?'display:none':'')+'">'+
      '<div class="form-row cols-4" style="margin-top:6px;">'+
        '<div class="form-group" style="margin-bottom:0"><label>Mean <span class="req">*</span></label><div class="field-wrap"><input type="number" id="tr-mean-'+id+'" step="0.0001" min="0" placeholder="µg/kg"></div></div>'+
        '<div class="form-group" style="margin-bottom:0"><label>SD</label><div class="field-wrap"><input type="number" id="tr-sd-'+id+'" step="0.0001" min="0" placeholder="µg/kg"></div></div>'+
        '<div class="form-group" style="margin-bottom:0"><label>Min</label><div class="field-wrap"><input type="number" id="tr-min-'+id+'" step="0.0001" min="0" placeholder="µg/kg"></div></div>'+
        '<div class="form-group" style="margin-bottom:0"><label>Max</label><div class="field-wrap"><input type="number" id="tr-max-'+id+'" step="0.0001" min="0" placeholder="µg/kg"></div></div>'+
      '</div>'+
    '</div>';
  c.appendChild(div);
}
function removeToxinRow(id){const el=document.getElementById('toxin-row-'+id);if(el)el.remove();}

// ─── Step 2 validation: inline errors, scroll to top ──────────────────────
function validateStep2Fields() {
  clearAllErrors('panel-2');
  let hasError = false;

  const country_id = document.getElementById('s-country').value;
  const commodity  = document.getElementById('s-commodity').value;
  const stage      = document.getElementById('s-stage').value;

  if (!country_id) { fieldError('s-country','Country is required'); hasError=true; }
  if (!commodity)  { fieldError('s-commodity','Commodity is required'); hasError=true; }
  if (!stage)      { fieldError('s-stage','Food chain stage is required'); hasError=true; }

  if (stage==='other' && !document.getElementById('s-stage-other').value.trim()) {
    fieldError('s-stage-other','Please describe the food chain stage'); hasError=true;
  }
  const commoditySel  = document.getElementById('s-commodity');
  const commodityText = commoditySel.options[commoditySel.selectedIndex]?.text || '';
  if (commodityText.toLowerCase().includes('other') && !document.getElementById('s-commodity-other').value.trim()) {
    fieldError('s-commodity-other','Please describe the commodity'); hasError=true;
  }
  const storageVal = document.getElementById('s-storage').value;
  if (storageVal==='other' && !document.getElementById('s-storage-other').value.trim()) {
    fieldError('s-storage-other','Please describe the storage type'); hasError=true;
  }
  const isComposite = document.getElementById('s-composite').checked;
  if (isComposite && !document.getElementById('s-units').value) {
    fieldError('s-units','Enter the number of units composited'); hasError=true;
  }

  const toxinRows = document.querySelectorAll('.toxin-row');
  if (!toxinRows.length) {
    // No inline error possible — block-level toast
    toast('Add at least one toxin result before saving.','error');
    hasError = true;
  }
  for (const row of toxinRows) {
    const rid = row.id.replace('toxin-row-','');
    if (!document.getElementById('tr-toxin-'+rid).value) {
      fieldError('tr-toxin-'+rid,'Select a toxin'); hasError=true;
    }
    if (state.resultType==='individual' && document.getElementById('tr-value-'+rid).value==='') {
      fieldError('tr-value-'+rid,'Concentration is required'); hasError=true;
    }
    if (state.resultType==='aggregated' && document.getElementById('tr-mean-'+rid).value==='') {
      fieldError('tr-mean-'+rid,'Mean concentration is required'); hasError=true;
    }
  }

  if (hasError) {
    shakeBtn('btn-save-sample');
    // Scroll to the TOP of step 2 so user sees Country/Commodity errors first
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  return !hasError;
}

function saveSampleOrAgg() {
  if (!state.studyId) {
    toast('Save the study draft before adding sample data.','error');
    return;
  }
  if (state.isAggregated) saveAggregatedSummary();
  else saveSample();
}

async function saveAggregatedSummary() {
  if (!validateStep2Fields()) return;

  const btn=document.getElementById('btn-save-sample');
  btn.disabled=true; btn.textContent='Saving…';
  try {
    const g=id=>document.getElementById(id);
    const fv=id=>g(id)&&g(id).value?parseFloat(g(id).value):null;
    const iv=id=>g(id)&&g(id).value?parseInt(g(id).value):null;
    const sv=id=>g(id)?g(id).value.trim()||null:null;
    const country_id=g('s-country').value;
    const commodity=g('s-commodity').value;
    const stage=g('s-stage').value;
    const commoditySel=g('s-commodity');
    const commodityText=commoditySel.options[commoditySel.selectedIndex]?.text||'';
    const toxinRows=document.querySelectorAll('.toxin-row');

    const samplePayload={
      study_id:state.studyId,commodity_id:parseInt(commodity),
      commodity_detail:commodityText.toLowerCase().includes('other')?sv('s-commodity-other'):null,
      country_id:parseInt(country_id),food_chain_stage:stage,
      food_chain_stage_other:stage==='other'?sv('s-stage-other'):null,
      region:sv('s-region'),district:sv('s-district'),
      latitude:fv('s-lat'),longitude:fv('s-lon'),
      geo_precision:g('s-geo-prec').value||null,
      collection_year:iv('s-col-year'),collection_season:g('s-season').value||null,
      planting_date:g('s-planting-date').value||null,harvest_date:g('s-harvest-date').value||null,
      post_harvest_processing:sv('s-post-harvest-processing'),crop_variety:sv('s-variety'),
      production_system:g('s-prod-sys').value||null,storage_type:g('s-storage').value||null,
      moisture_content_pct:fv('s-moisture'),water_activity:fv('s-aw'),
      mean_temp_c:fv('s-temp'),mean_humidity_pct:fv('s-humidity'),
      fungal_species:sv('s-fungi')?sv('s-fungi').split(',').map(x=>x.trim()).filter(Boolean):null,
      ncbi_accessions:sv('s-ncbi')?sv('s-ncbi').split(',').map(x=>x.trim()).filter(Boolean):null,
      is_composite:false,n_units_composited:null,sample_weight_g:null,irrigation_used:null,notes:sv('s-notes'),
    };
    const sample=await API.createSample(samplePayload);
    const overrideMethod=g('s-method-override').value;
    const analysisPayload={
      sample_id:sample.id,method_id:parseInt(overrideMethod||g('def-method').value),
      method_other:overrideMethod?sv('s-method-other'):sv('def-method-other'),
      laboratory_name:sv('s-lab-override')||sv('def-lab'),
      lab_country_id:g('def-lab-country').value?parseInt(g('def-lab-country').value):null,
      analysis_year:iv('def-year'),is_accredited:g('def-accredited').checked,
      accreditation_body:g('def-accredited').checked?sv('def-accred-body'):null,
      crm_used:g('def-crm').checked,crm_name:g('def-crm').checked?sv('def-crm-name'):null,
      recovery_pct:fv('s-recovery')||fv('def-recovery'),extraction_solvent:sv('s-solvent'),notes:sv('s-analysis-notes'),
    };
    const analysis=await API.createAnalysis(analysisPayload);
    for(const row of toxinRows){
      const rid=row.id.replace('toxin-row-','');
      await API.createResult({
        analysis_id:analysis.id,toxin_id:parseInt(g('tr-toxin-'+rid).value),
        unit:g('tr-unit-'+rid).value,below_lod_stored_as:g('tr-below-lod-'+rid).value,
        n_samples_tested:iv('tr-n-tested-'+rid),n_samples_positive:iv('tr-n-positive-'+rid),
        lod:fv('tr-lod-'+rid),loq:fv('tr-loq-'+rid),concentration_mean:fv('tr-mean-'+rid),
        concentration_sd:fv('tr-sd-'+rid),concentration_min:fv('tr-min-'+rid),concentration_max:fv('tr-max-'+rid),
      });
    }
    state.savedSamples.push({sampleId:sample.id,analysisId:analysis.id,label:'Aggregated summary'});
    updateProgressBar();
    toast('Aggregated summary saved. Ready to submit.','success');
  } catch(e){toast('Failed to save summary: '+e.message,'error');}
  finally{btn.disabled=false;btn.textContent='Save Summary';}
}

async function saveSample() {
  if (!validateStep2Fields()) return;

  const g=id=>document.getElementById(id);
  const fv=id=>g(id)&&g(id).value!==''?parseFloat(g(id).value):null;
  const iv=id=>g(id)&&g(id).value!==''?parseInt(g(id).value):null;
  const sv=id=>g(id)?g(id).value.trim()||null:null;

  const country_id=g('s-country').value, stage=g('s-stage').value, commodity=g('s-commodity').value;
  const commoditySel=g('s-commodity');
  const commodityText=commoditySel.options[commoditySel.selectedIndex]?.text||'';
  const commodityOther=g('s-commodity-other').value.trim();
  const storageVal=g('s-storage').value;
  const isComposite=g('s-composite').checked;
  const toxinRows=document.querySelectorAll('.toxin-row');
  const fungiRaw=g('s-fungi').value.trim(), ncbiRaw=g('s-ncbi').value.trim();
  const overrideMethod=g('s-method-override').value;

  const btn=document.getElementById('btn-save-sample');
  btn.disabled=true; btn.textContent='Saving…';
  try{
    const sampleData={
      study_id:state.studyId,commodity_id:parseInt(commodity),commodity_detail:commodityOther||null,
      country_id:parseInt(country_id),food_chain_stage:stage,
      food_chain_stage_other:stage==='other'?sv('s-stage-other'):null,
      region:sv('s-region'),district:sv('s-district'),
      latitude:fv('s-lat'),longitude:fv('s-lon'),geo_precision:g('s-geo-prec').value||null,
      collection_year:iv('s-col-year'),collection_season:g('s-season').value||null,
      planting_date:g('s-planting-date').value||null,harvest_date:g('s-harvest-date').value||null,
      post_harvest_processing:sv('s-post-harvest-processing'),production_system:g('s-prod-sys').value||null,
      storage_type:storageVal||null,storage_type_other:storageVal==='other'?sv('s-storage-other'):null,
      storage_duration_days:iv('s-storage-days'),moisture_content_pct:fv('s-moisture'),
      water_activity:fv('s-aw'),mean_temp_c:fv('s-temp'),mean_humidity_pct:fv('s-humidity'),
      crop_variety:sv('s-variety'),
      fungal_species:fungiRaw?fungiRaw.split(',').map(x=>x.trim()).filter(Boolean):null,
      ncbi_accessions:ncbiRaw?ncbiRaw.split(',').map(x=>x.trim()).filter(Boolean):null,
      is_composite:isComposite,n_units_composited:isComposite?iv('s-units'):null,
      sample_weight_g:fv('s-weight'),irrigation_used:g('s-irrigation').checked||null,notes:sv('s-notes'),
    };
    const analysisData={
      sample_id:'',method_id:parseInt(overrideMethod||g('def-method').value),
      method_other:overrideMethod?sv('s-method-other'):sv('def-method-other'),
      laboratory_name:sv('s-lab-override')||sv('def-lab'),
      lab_country_id:g('def-lab-country').value?parseInt(g('def-lab-country').value):null,
      analysis_year:iv('def-year'),is_accredited:g('def-accredited').checked,
      accreditation_body:g('def-accredited').checked?sv('def-accred-body'):null,
      crm_used:g('def-crm').checked,crm_name:g('def-crm').checked?sv('def-crm-name'):null,
      recovery_pct:fv('s-recovery')||fv('def-recovery'),extraction_solvent:sv('s-solvent'),notes:sv('s-analysis-notes'),
    };
    const resultsData=[];
    for(const row of toxinRows){
      const rid=row.id.replace('toxin-row-','');
      const rp={
        analysis_id:'',toxin_id:parseInt(g('tr-toxin-'+rid).value),
        unit:g('tr-unit-'+rid).value,below_lod_stored_as:g('tr-below-lod-'+rid).value,
        n_samples_tested:iv('tr-n-tested-'+rid),n_samples_positive:iv('tr-n-positive-'+rid),
        lod:fv('tr-lod-'+rid),loq:fv('tr-loq-'+rid),
      };
      if(state.resultType==='individual') rp.concentration_mean=parseFloat(g('tr-value-'+rid).value);
      else{ rp.concentration_mean=fv('tr-mean-'+rid);rp.concentration_sd=fv('tr-sd-'+rid);rp.concentration_min=fv('tr-min-'+rid);rp.concentration_max=fv('tr-max-'+rid); }
      resultsData.push(rp);
    }
    const resp=await API.bulkIngest(state.studyId,{samples:[{sample:sampleData,analysis:analysisData,results:resultsData}]});
    if(resp.errors&&resp.errors.length>0){toast('Save failed: '+resp.errors[0].reason,'error');return;}
    const created=resp.created[0];
    state.prevData={...sampleData,_am:overrideMethod||g('def-method').value,_al:sv('s-lab-override')||sv('def-lab'),_as:sv('s-solvent'),_ar:g('s-recovery').value||g('def-recovery').value};
    const cname=commoditySel.options[commoditySel.selectedIndex]?.text||'Unknown';
    const ctry=g('s-country').options[g('s-country').selectedIndex]?.text||'';
    state.savedSamples.push({sampleId:created.sample_id,analysisId:created.analysis_id,label:ctry+' — '+cname});
    renderSavedSamples();
    if(state.savedSamples.length<state.totalSamples){state.currentSample=state.savedSamples.length+1;clearSampleForm();}
    updateProgressBar(); updateCopyButtons();
    toast('Sample '+state.savedSamples.length+' of '+state.totalSamples+' saved','success');
  }catch(e){toast('Failed to save sample: '+e.message,'error');}
  finally{btn.disabled=false;btn.textContent='Save Sample';}
}

function renderSavedSamples(){
  document.getElementById('saved-samples-list').innerHTML=state.savedSamples.map((s,i)=>
    '<div class="saved-sample-card">'+
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7ec850" stroke-width="2"><polyline points="9,11 12,14 22,4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>'+
    '<div class="saved-sample-info"><div class="saved-sample-title">Sample '+(i+1)+' — '+escHtml(s.label)+'</div>'+
    '<div class="saved-sample-meta">ID: '+s.sampleId.substring(0,8)+'…</div></div>'+
    '<button class="btn-copy-block" onclick="deleteSavedSample('+i+')" style="color:#e05050;border-color:rgba(224,80,80,.3);margin-left:auto;flex-shrink:0;">Remove</button>'+
    '</div>'
  ).join('');
}

async function deleteSavedSample(index){
  const s=state.savedSamples[index];
  if(!confirm('Remove sample '+(index+1)+' ('+s.label+')? This cannot be undone.'))return;
  try{
    if(s.analysisId)await API.deleteAnalysis(s.analysisId);
    await API.deleteSample(s.sampleId);
    state.savedSamples.splice(index,1);
    if(state.currentSample>state.savedSamples.length)state.currentSample=Math.max(1,state.savedSamples.length);
    renderSavedSamples();updateProgressBar();updateCopyButtons();
    toast('Sample '+(index+1)+' removed','success');
  }catch(e){toast('Failed to remove sample: '+e.message,'error');}
}

// ─── CSV / XLSX batch import ────────────────────────────────────────────────
function parseCsvLine(line){const out=[];let cur='',inQ=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(inQ&&line[i+1]==='"'){cur+='"';i++;}else inQ=!inQ;}else if(ch===','&&!inQ){out.push(cur);cur='';}else cur+=ch;}out.push(cur);return out.map(v=>v.trim());}
function parseCsvText(text){const lines=String(text||'').replace(/\r/g,'').split('\n').filter(Boolean);if(lines.length<2)return[];const headers=parseCsvLine(lines[0]).map(h=>h.toLowerCase());return lines.slice(1).map(line=>{const cols=parseCsvLine(line);const row={};headers.forEach((h,i)=>{row[h]=cols[i]||'';});return row;});}
function findCountryIdByName(v){const key=String(v||'').trim().toLowerCase();const m=state.refData.countries.find(c=>[c.name,c.iso2,c.iso3].some(x=>String(x||'').toLowerCase()===key));return m?m.id:null;}
function findCommodityIdByName(v){const key=String(v||'').trim().toLowerCase();const m=state.refData.commodities.find(c=>String(c.name||'').toLowerCase()===key);return m?m.id:null;}
function findToxinIdByName(v){const key=String(v||'').trim().toLowerCase();const m=state.refData.toxins.find(t=>[t.name,t.abbreviation].some(x=>String(x||'').toLowerCase()===key));return m?m.id:null;}
function normalizeCsvValue(v){const s=String(v??'').trim();return s===''?null:s;}
function resolveMethodId(value,fallbackEl){const raw=normalizeCsvValue(value);if(raw&&/^\d+$/.test(raw))return parseInt(raw,10);const sel=fallbackEl?normalizeCsvValue(fallbackEl.value):null;if(sel&&/^\d+$/.test(sel))return parseInt(sel,10);return null;}

window.downloadBatchXlsxTemplate=async function(){try{await API.downloadXlsxTemplate();}catch(e){toast('Could not download Excel template: '+e.message,'error');}};

window.importBatchXlsx=async function(){
  if(!state.studyId){toast('Save the study in Step 1 before importing an Excel workbook','error');return;}
  const fileInput=document.getElementById('batch-xlsx-file');
  const file=fileInput&&fileInput.files?fileInput.files[0]:null;
  if(!file){toast('Choose an Excel workbook first','error');return;}
  const progressBox=document.createElement('div');progressBox.className='note-box';progressBox.style.marginTop='10px';progressBox.textContent='Uploading and validating workbook…';document.getElementById('batch-upload').appendChild(progressBox);
  try{
    const resp=await API.importXlsx(state.studyId,file);progressBox.remove();
    const seen=new Set(state.savedSamples.map(s=>s.sampleId));
    for(const created of(resp.created||[])){if(seen.has(created.sample_id))continue;seen.add(created.sample_id);state.savedSamples.push({sampleId:created.sample_id,analysisId:created.analysis_id,label:'Excel import row '+created.row});}
    state.totalSamples=Math.max(state.totalSamples,state.savedSamples.length);state.currentSample=Math.min(state.currentSample,state.savedSamples.length||1);
    renderSavedSamples();updateProgressBar();updateCopyButtons();
    const errors=resp.errors||[];
    if(errors.length)toast(`${resp.total_created||0} imported, ${errors.length} row(s) need attention. See console.`,'info',7000);
    else toast(`${state.savedSamples.length} sample(s) imported from Excel`,'success');
  }catch(e){progressBox.remove();toast('Excel import failed: '+e.message,'error');}
};

window.downloadBatchCsvTemplate=function(){
  const template=['sample_key,analysis_key,row_kind,country,region,district,latitude,longitude,geo_precision,commodity,commodity_detail,food_chain_stage,food_chain_stage_other,collection_date,collection_year,collection_season,planting_date,harvest_date,post_harvest_processing,crop_variety,production_system,storage_type,storage_type_other,storage_duration_days,sample_weight_g,is_composite,n_units_composited,moisture_content_pct,water_activity,mean_temp_c,mean_humidity_pct,fungal_species,ncbi_accessions,irrigation_used,sample_notes,method_id,method_other,laboratory_name,lab_country,analysis_year,is_accredited,accreditation_body,crm_used,crm_name,recovery_pct,extraction_solvent,analysis_notes,toxin,unit,below_lod_stored_as,n_samples_tested,n_samples_positive,lod,loq,concentration_mean,concentration_median,concentration_min,concentration_max,concentration_sd','S1,A1,result,Nigeria,Kano,Gwale,12.0022,8.5920,exact_gps,Maize,,storage,,2024-01-10,2024,dry,2023-05-01,2024-01-20,"sun dried; ground; sorted",Local maize,smallholder,warehouse,,90,500,no,,13.5,0.67,28.5,72.1,"A. flavus; A. parasiticus","CP012517; SAMN12345678",yes,Stored in bag,12,OTHER-LCMS,,,2024,yes,SADCAS,yes,FAPAS T2748,82.5,methanol/water,First result row,AFB1,ug_per_kg,zero,20,5,0.1,0.05,12.5,,,,','S1,A1,result,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,OTA,ug_per_kg,LOD/2,20,2,0.1,0.05,1.8,,,,','S1,A2,result,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,AFB2,ug_per_kg,zero,20,0,0.1,0.05,0.6,,,,'].join('\n');
  const blob=new Blob([template],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='mycotoxatlas-batch-template.csv';document.body.appendChild(link);link.click();document.body.removeChild(link);URL.revokeObjectURL(url);
};

window.importBatchCsv=async function(){
  if(!state.studyId){toast('Save the study in Step 1 before importing a CSV batch','error');return;}
  const fileInput=document.getElementById('batch-csv-file');const file=fileInput&&fileInput.files?fileInput.files[0]:null;
  if(!file){toast('Choose a CSV file first','error');return;}
  const text=await file.text();const rows=parseCsvText(text);
  if(!rows.length){toast('CSV has no data rows','error');return;}
  const progressBox=document.createElement('div');progressBox.className='note-box';progressBox.style.marginTop='10px';progressBox.textContent='Preparing import…';document.getElementById('batch-upload').appendChild(progressBox);
  const batchRows=[],skipped=[],defaultMethodEl=document.getElementById('def-method'),defaultLab=document.getElementById('def-lab').value.trim()||null;
  const grouped=new Map();const hasGroupedTemplate=rows.some(r=>normalizeCsvValue(r.sample_key)||normalizeCsvValue(r.analysis_key));let activeSampleKey=null,activeAnalysisKey=null;
  for(const[i,row]of rows.entries()){
    const sampleKey=normalizeCsvValue(row.sample_key)||activeSampleKey||`row-${i+1}`;
    const analysisKey=normalizeCsvValue(row.analysis_key)||activeAnalysisKey||`analysis-${i+1}`;
    const firstSampleRow=sampleKey!==activeSampleKey,firstAnalysisRow=firstSampleRow||analysisKey!==activeAnalysisKey;
    if(hasGroupedTemplate&&!normalizeCsvValue(row.sample_key)&&!activeSampleKey){skipped.push({row:i+2,reason:'Missing sample_key for grouped import row'});continue;}
    if(firstSampleRow){
      const countryId=findCountryIdByName(row.country),commodityId=findCommodityIdByName(row.commodity);
      if(!countryId||!commodityId||!normalizeCsvValue(row.food_chain_stage)){skipped.push({row:i+2,reason:`Could not resolve sample metadata for sample_key="${sampleKey}"`});continue;}
      grouped.set(sampleKey,{sample:{study_id:state.studyId,commodity_id:commodityId,commodity_detail:normalizeCsvValue(row.commodity_detail),country_id:countryId,food_chain_stage:row.food_chain_stage,food_chain_stage_other:normalizeCsvValue(row.food_chain_stage_other),region:normalizeCsvValue(row.region),district:normalizeCsvValue(row.district),latitude:row.latitude?parseFloat(row.latitude):null,longitude:row.longitude?parseFloat(row.longitude):null,geo_precision:normalizeCsvValue(row.geo_precision),collection_year:row.collection_year?parseInt(row.collection_year):null,collection_date:normalizeCsvValue(row.collection_date),collection_season:normalizeCsvValue(row.collection_season),planting_date:normalizeCsvValue(row.planting_date),harvest_date:normalizeCsvValue(row.harvest_date),post_harvest_processing:normalizeCsvValue(row.post_harvest_processing),crop_variety:normalizeCsvValue(row.crop_variety),production_system:normalizeCsvValue(row.production_system),storage_type:normalizeCsvValue(row.storage_type),storage_type_other:normalizeCsvValue(row.storage_type_other),storage_duration_days:row.storage_duration_days?parseInt(row.storage_duration_days):null,sample_weight_g:row.sample_weight_g?parseFloat(row.sample_weight_g):null,is_composite:['yes','true','1'].includes(String(row.is_composite||'').toLowerCase()),n_units_composited:row.n_units_composited?parseInt(row.n_units_composited):null,moisture_content_pct:row.moisture_content_pct?parseFloat(row.moisture_content_pct):null,water_activity:row.water_activity?parseFloat(row.water_activity):null,mean_temp_c:row.mean_temp_c?parseFloat(row.mean_temp_c):null,mean_humidity_pct:row.mean_humidity_pct?parseFloat(row.mean_humidity_pct):null,fungal_species:normalizeCsvValue(row.fungal_species)?row.fungal_species.split(';').map(x=>x.trim()).filter(Boolean):null,ncbi_accessions:normalizeCsvValue(row.ncbi_accessions)?row.ncbi_accessions.split(';').map(x=>x.trim()).filter(Boolean):null,irrigation_used:['yes','true','1'].includes(String(row.irrigation_used||'').toLowerCase())||null,notes:normalizeCsvValue(row.sample_notes)},analyses:new Map()});
    }
    activeSampleKey=sampleKey;
    if(firstAnalysisRow&&grouped.has(sampleKey)){
      const methodId=resolveMethodId(row.method_id,defaultMethodEl);
      if(!methodId){skipped.push({row:i+2,reason:'Could not resolve method_id'});continue;}
      grouped.get(sampleKey).analyses.set(analysisKey,{method_id:methodId,method_other:normalizeCsvValue(row.method_other),laboratory_name:normalizeCsvValue(row.laboratory_name)||defaultLab,lab_country_id:row.lab_country?state.refData.countries.find(c=>[c.name,c.iso2,c.iso3].some(v=>String(v||'').toLowerCase()===String(row.lab_country||'').trim().toLowerCase()))?.id||null:null,analysis_year:row.analysis_year?parseInt(row.analysis_year):null,is_accredited:['yes','true','1'].includes(String(row.is_accredited||'').toLowerCase()),accreditation_body:normalizeCsvValue(row.accreditation_body),crm_used:['yes','true','1'].includes(String(row.crm_used||'').toLowerCase()),crm_name:normalizeCsvValue(row.crm_name),recovery_pct:row.recovery_pct?parseFloat(row.recovery_pct):null,extraction_solvent:normalizeCsvValue(row.extraction_solvent),notes:normalizeCsvValue(row.analysis_notes),results:[]});
    }
    activeAnalysisKey=analysisKey;
    if(grouped.has(sampleKey)&&grouped.get(sampleKey).analyses.has(analysisKey)){
      const toxinId=findToxinIdByName(row.toxin);
      if(!toxinId){skipped.push({row:i+2,reason:'Could not resolve toxin: '+row.toxin});continue;}
      grouped.get(sampleKey).analyses.get(analysisKey).results.push({toxin_id:toxinId,unit:normalizeCsvValue(row.unit)||'ug_per_kg',below_lod_stored_as:normalizeCsvValue(row.below_lod_stored_as)||'zero',n_samples_tested:row.n_samples_tested?parseInt(row.n_samples_tested):null,n_samples_positive:row.n_samples_positive?parseInt(row.n_samples_positive):null,lod:row.lod?parseFloat(row.lod):null,loq:row.loq?parseFloat(row.loq):null,concentration_mean:row.concentration_mean?parseFloat(row.concentration_mean):null,concentration_sd:row.concentration_sd?parseFloat(row.concentration_sd):null,concentration_min:row.concentration_min?parseFloat(row.concentration_min):null,concentration_max:row.concentration_max?parseFloat(row.concentration_max):null});
    }
  }
  for(const[,g]of grouped){const analyses=Array.from(g.analyses.values());for(const a of analyses)batchRows.push({sample:g.sample,analysis:{sample_id:'',method_id:a.method_id,method_other:a.method_other,laboratory_name:a.laboratory_name,lab_country_id:a.lab_country_id,analysis_year:a.analysis_year,is_accredited:a.is_accredited,accreditation_body:a.accreditation_body,crm_used:a.crm_used,crm_name:a.crm_name,recovery_pct:a.recovery_pct,extraction_solvent:a.extraction_solvent,notes:a.notes},results:a.results});}
  progressBox.remove();
  if(!batchRows.length){toast('No valid rows to import. Check required fields.','error');if(skipped.length)console.table(skipped);return;}
  const CHUNK=25;let totalCreated=0;const allErrors=[...skipped];
  for(let i=0;i<batchRows.length;i+=CHUNK){
    const chunk=batchRows.slice(i,i+CHUNK);
    try{
      const resp=await API.bulkIngest(state.studyId,{samples:chunk});
      totalCreated+=(resp.created||[]).length;
      const seen=new Set(state.savedSamples.map(s=>s.sampleId));
      for(const created of(resp.created||[])){if(seen.has(created.sample_id))continue;seen.add(created.sample_id);state.savedSamples.push({sampleId:created.sample_id,analysisId:created.analysis_id,label:'CSV import row '+created.row});}
      if(resp.errors)allErrors.push(...resp.errors);
    }catch(e){toast('Batch import failed at chunk '+(i/CHUNK+1)+': '+e.message,'error');break;}
  }
  state.totalSamples=Math.max(state.totalSamples,state.savedSamples.length);state.currentSample=Math.min(state.currentSample,state.savedSamples.length||1);
  renderSavedSamples();updateProgressBar();updateCopyButtons();
  if(allErrors.length)toast(`${totalCreated} imported, ${allErrors.length} row(s) failed — see console`,'info',6000);
  else toast(`${totalCreated} sample(s) imported from CSV`,'success');
  if(allErrors.length)console.table(allErrors);
};

// ─── Edit sample count ─────────────────────────────────────────────────────
function editSampleCount(){
  if(!confirm('Edit the total sample count for this study?'))return;
  const input=prompt('Update total sample count (cannot be less than already saved: '+state.savedSamples.length+'):',state.totalSamples);
  if(input===null)return;
  const n=parseInt(input);
  if(!n||n<state.savedSamples.length){toast('Count must be a number ≥ '+state.savedSamples.length,'error');return;}
  state.totalSamples=n;
  API.updateStudy(state.studyId,{n_samples_declared:n}).catch(e=>toast('Could not update count on server: '+e.message,'error'));
  updateProgressBar();toast('Sample count updated to '+n,'success');
}

// ─── Submit study ──────────────────────────────────────────────────────────
async function submitStudy(){
  if(state.savedSamples.length<state.totalSamples){toast((state.totalSamples-state.savedSamples.length)+' sample(s) still missing','error');return;}
  if(!confirm('Submit this study for review? You can no longer edit it while it is pending review.'))return;
  const btn=document.getElementById('btn-submit-study');
  if(btn){btn.disabled=true;btn.textContent='Submitting…';}
  try{await API.submitStudy(state.studyId);showSubmissionSuccess();}
  catch(e){toast('Submission failed: '+e.message,'error');if(btn){btn.disabled=false;btn.textContent='Submit Study for Review';}}
}

function showSubmissionSuccess(){
  const main=document.getElementById('main');
  if(!main){window.location.href='studies.html';return;}
  main.innerHTML=
    '<div style="max-width:500px;margin:60px auto;padding:0 20px;text-align:center;">'+
    '<div style="width:60px;height:60px;background:var(--lime-glow);border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;">'+
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--lime)" stroke-width="2.5"><polyline points="20,6 9,17 4,12"/></svg></div>'+
    '<h2 style="font-size:1.3rem;font-weight:700;color:var(--text);margin-bottom:10px;">Study submitted for review</h2>'+
    '<p style="color:var(--text-muted);font-size:.9rem;line-height:1.7;margin-bottom:24px;">'+
    'Your study is now in the review queue. Our curators aim to complete review within <strong style="color:var(--text);">3 working days</strong>. '+
    'You can track the status and see any reviewer notes on your Studies page.</p>'+
    '<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px 20px;margin-bottom:24px;text-align:left;">'+
    '<div style="font-size:.75rem;font-weight:700;color:var(--text-dim);text-transform:uppercase;letter-spacing:.07em;margin-bottom:10px;">What happens next</div>'+
    '<div style="display:flex;flex-direction:column;gap:10px;font-size:.84rem;color:var(--text-muted);">'+
    '<div style="display:flex;gap:10px;"><span style="color:var(--lime);font-weight:700;flex-shrink:0;">1.</span><span>A curator reviews your study metadata and all sample data for completeness and scientific validity.</span></div>'+
    '<div style="display:flex;gap:10px;"><span style="color:var(--lime);font-weight:700;flex-shrink:0;">2.</span><span>On approval, MTA accession numbers are assigned to each sample and an MSA study archive number is issued.</span></div>'+
    '<div style="display:flex;gap:10px;"><span style="color:var(--lime);font-weight:700;flex-shrink:0;">3.</span><span>Your data becomes publicly visible in the Explore and Regulations views.</span></div>'+
    '<div style="display:flex;gap:10px;"><span style="color:var(--lime);font-weight:700;flex-shrink:0;">4.</span><span>If revision is needed you will see reviewer notes on your Studies page and can resubmit.</span></div>'+
    '</div></div>'+
    '<div style="display:flex;gap:12px;justify-content:center;">'+
    '<a href="studies.html" class="btn btn-primary">View my studies</a>'+
    '<a href="submit.html" class="btn btn-secondary">Submit another study</a>'+
    '</div></div>';
}

// ─── Conditional toggles ───────────────────────────────────────────────────
function toggleCommodityOther(){const sel=document.getElementById('s-commodity');const t=sel.options[sel.selectedIndex]?.text||'';document.getElementById('s-commodity-other-wrap').classList.toggle('hidden',!t.toLowerCase().includes('other'));}
function toggleStageOther(){document.getElementById('s-stage-other-wrap').classList.toggle('hidden',document.getElementById('s-stage').value!=='other');}
function toggleStorageOther(){document.getElementById('s-storage-other-wrap').classList.toggle('hidden',document.getElementById('s-storage').value!=='other');}
function toggleComposite(){document.getElementById('s-units-wrap').classList.toggle('hidden',!document.getElementById('s-composite').checked);}
function toggleDefMethodOther(){const sel=document.getElementById('def-method');const t=sel.options[sel.selectedIndex]?.text?.toUpperCase()||'';document.getElementById('def-method-other-wrap').classList.toggle('hidden',!t.includes('OTHER'));}
function toggleSampleMethodOther(){const sel=document.getElementById('s-method-override');const t=sel.options[sel.selectedIndex]?.text?.toUpperCase()||'';document.getElementById('s-method-other-wrap').classList.toggle('hidden',!t.includes('OTHER'));}
function toggleDefAccred(){
  const ex=document.getElementById('def-accred-expand');
  if(ex) ex.classList.toggle('visible', document.getElementById('def-accredited').checked);
}
function toggleDefCRM(){
  const ex=document.getElementById('def-crm-expand');
  if(ex) ex.classList.toggle('visible', document.getElementById('def-crm').checked);
}
function escHtml(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}

// ─── Load existing study (edit mode) ──────────────────────────────────────
async function loadExistingStudy(studyId){
  try{
    const s=await API.getStudy(studyId);
    if(!s){toast('Study not found or access denied','error');return;}
    if(['approved','rejected'].includes(s.status)){toast('Approved or rejected studies cannot be edited','error');setTimeout(()=>window.location.href='studies.html',1500);return;}
    state.studyId=s.id;state.isAggregated=s.result_type==='aggregated';state.resultType=s.result_type||'';state.totalSamples=state.isAggregated?1:(s.n_samples_declared||0);
    const g=id=>document.getElementById(id);
    if(g('s1-source-type'))g('s1-source-type').value=s.source_type||'';
    if(g('s1-year'))g('s1-year').value=s.year||'';
    if(g('s1-title'))g('s1-title').value=s.title||'';
    if(g('s1-journal'))g('s1-journal').value=s.journal||'';
    if(g('s1-doi'))g('s1-doi').value=s.doi||'';
    if(g('s1-authors'))g('s1-authors').value=(s.authors||[]).join('\n');
    const embOn = !!s.is_embargoed;
    const embRadio = document.querySelector('input[name="embargo-toggle"][value="on"]');
    const embOff = document.querySelector('input[name="embargo-toggle"][value="off"]');
    if (embRadio && embOff) {
      embRadio.checked = embOn;
      embOff.checked = !embOn;
      toggleEmbargoFields();
    }
    if(g('embargo-until') && s.embargo_until) g('embargo-until').value=String(s.embargo_until).slice(0,10);
    if(g('embargo-reason')) g('embargo-reason').value=s.embargo_reason||'';
    if(s.result_type){
      const radioEl=document.querySelector('input[name="s1-result-type"][value="'+s.result_type+'"]');
      if(radioEl){radioEl.checked=true;updateResultTypeMode();}
    }
    if(s.n_samples_declared){const countId=state.isAggregated?'s1-sample-count-agg':'s1-sample-count';if(g(countId)){g(countId).value=s.n_samples_declared;updateCountPreview();}}
    const subtitle=document.querySelector('.page-subtitle');if(subtitle)subtitle.textContent='Editing existing study — changes will update the saved record';
    const saveBtn=document.getElementById('btn-save-study');if(saveBtn)saveBtn.textContent='Update Study & Continue';
    document.getElementById('study-saved-badge').innerHTML='<span class="badge badge-amber">&#9998; Editing: '+escHtml((s.title||'').substring(0,45))+(s.title&&s.title.length>45?'…':'')+'</span>';
    toast('Study loaded for editing','success');
  }catch(e){toast('Failed to load study: '+e.message,'error');}
}

// ─── Boot ──────────────────────────────────────────────────────────────────
loadRefData();

window.addEventListener('beforeunload', e => {
  const inStep2=document.getElementById('panel-2')&&document.getElementById('panel-2').style.display!=='none';
  if(inStep2&&state.studyId&&state.savedSamples.length<state.totalSamples){e.preventDefault();e.returnValue='';}
});
