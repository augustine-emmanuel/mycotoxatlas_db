// ── Config ─────────────────────────────────────────────────────────
const API_BASE = (window.location.hostname==='localhost'||window.location.hostname==='127.0.0.1')
  ? 'http://localhost:8000/api/v1' : '/api/v1';

// ── Auth ────────────────────────────────────────────────────────────
const Auth = {
  getToken()  { return localStorage.getItem('mta_token'); },
  getUser()   { try{ return JSON.parse(localStorage.getItem('mta_user')||'null'); }catch(e){ return null; } },
  setSession(token, user) { localStorage.setItem('mta_token',token); localStorage.setItem('mta_user',JSON.stringify(user)); },
  clear()     { localStorage.removeItem('mta_token'); localStorage.removeItem('mta_user'); },
  isLoggedIn(){ return !!localStorage.getItem('mta_token'); },
  requireLogin(){
    if(!this.isLoggedIn()){
      sessionStorage.setItem('mta_return_to', window.location.href);
      window.location.href='login.html';
    }
  },
};
window.Auth = Auth;  // expose for scripts that check window.Auth

// ── Fetch wrapper ────────────────────────────────────────────────────
async function api(method, path, body=null, params=null) {
  const headers = {'Content-Type':'application/json'};
  const token = Auth.getToken();
  if(token) headers['Authorization'] = `Bearer ${token}`;
  let url = `${API_BASE}${path}`;
  if(params){
    const q = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([,v])=>v!=null&&v!=='')));
    if(q.toString()) url += '?'+q.toString();
  }
  let res;
  try {
    res = await fetch(url,{method,headers,body:body?JSON.stringify(body):undefined});
  } catch(e) {
    if(!navigator.onLine) throw new Error('You are offline. Please check your connection.');
    throw new Error('Cannot reach the API server. Make sure it is running on port 8000.');
  }
  if(res.status===401){
    Auth.clear();
    // Only hard-redirect on internal app pages — public pages should fail gracefully
    const _p = window.location.pathname.split('/').pop() || 'index.html';
    const _publicPages = ['index.html','about.html','contact.html','data-policy.html','privacy.html','terms.html','404.html','explore.html','map.html','study-detail.html','sample-detail.html','search.html','api-access.html','api-docs.html','browse.html'];
    if(!_publicPages.includes(_p)){
      sessionStorage.setItem('mta_return_to', window.location.href);
      window.location.href='login.html';
    }
    return;
  }
  if(!res.ok){
    const err = await res.json().catch(()=>({detail:res.statusText}));
    const msg = typeof err.detail==='string' ? err.detail
      : Array.isArray(err.detail) ? err.detail.map(e=>`${e.loc?.slice(-1)[0]}: ${e.msg}`).join(', ')
      : res.statusText;
    throw new Error(msg);
  }
  const text = await res.text();
  if(!text) return {};
  try{ return JSON.parse(text); }catch(e){ return {}; }
}

async function apiDownload(path, filename) {
  const headers = {};
  const token = Auth.getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(typeof err.detail === 'string' ? err.detail : res.statusText);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function apiUpload(path, file) {
  const headers = {};
  const token = Auth.getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(typeof err.detail === 'string' ? err.detail : res.statusText);
  }
  return res.json();
}

// ── API surface ──────────────────────────────────────────────────────
const API = {
  login:    (email,password) => api('POST','/auth/login',{email,password}),
  register: (data)           => api('POST','/auth/register',data),
  resendVerification:(email) => api('POST','/auth/resend-verification',{email}),
  verifyEmail:       (token) => api('POST','/auth/verify-email',{token}),
  forgotPassword:    (email) => api('POST','/auth/forgot-password',{email}),
  resetPassword:     (data)  => api('POST','/auth/reset-password',data),

  countries:   () => api('GET','/ref/countries'),
  toxins:      () => api('GET','/ref/toxins'),
  commodities: () => api('GET','/ref/commodities'),
  methods:     () => api('GET','/ref/methods'),

  getStudies:   (p)    => api('GET',   '/studies/',null,p),
  getMyStudies: ()     => api('GET',   '/studies/mine'),
  getStudy:     (id)   => api('GET',   `/studies/${id}`),
  createStudy:  (d)    => api('POST',  '/studies/',d),
  bulkIngest:   (id,d) => api('POST',  `/studies/${id}/ingest`,d),
  downloadXlsxTemplate: () => apiDownload('/studies/import-template.xlsx', 'mycotoxatlas-import-template.xlsx'),
  importXlsx:   (id,file) => apiUpload(`/studies/${id}/import-xlsx`, file),
  updateStudy:  (id,d) => api('PATCH', `/studies/${id}`,d),
  approveStudy: (id,d) => api('POST',  `/studies/${id}/approve`,d),
  rejectStudy:  (id,d) => api('POST',  `/studies/${id}/reject`,d),
  deleteStudy:  (id)   => api('DELETE',`/studies/${id}`),
  submitStudy:  (id)   => api('POST',  `/studies/${id}/submit`),
  getStudyDetail:(id)  => api('GET',   `/studies/${id}/detail`),
  getStudyDetailByMsa:(msa)=> api('GET', `/studies/by-msa/${encodeURIComponent(msa)}/detail`),

  getSamples:    (p)   => api('GET',   '/samples/',null,p),
  getSample:     (id)  => api('GET',   `/samples/${id}`),
  getSampleDetail:(id) => api('GET',   `/samples/${id}/detail`),
  getSampleDetailByAccession:(accession)=> api('GET', `/samples/by-accession/${encodeURIComponent(accession)}/detail`),
  createSample:  (d)   => api('POST',  '/samples/',d),
  deleteSample:  (id)  => api('DELETE',`/samples/${id}`),

  createAnalysis:(d)   => api('POST',  '/analyses/',d),
  deleteAnalysis:(id)  => api('DELETE',`/analyses/${id}`),

  getResults:   (p)    => api('GET',   '/results/',null,p),
  createResult: (d)    => api('POST',  '/results/',d),
  deleteResult: (id)   => api('DELETE',`/results/${id}`),

  getRegulatoryLimits:(p) => api('GET', '/regulatory/',null,p),
  getMapData:         (p) => api('GET', '/regulatory/map-data',null,p),
  createLimit:        (d) => api('POST','/regulatory/',d),
  updateLimit:        (id,d)=> api('PATCH',`/regulatory/${id}`,d),
  deleteLimit:        (id)=> api('DELETE',`/regulatory/${id}`),

  getLeaderboard:     (p)    => api('GET',  '/leaderboard/',null,p),
  toggleLeaderboard:  (show) => api('PATCH',`/leaderboard/opt-in?show=${show}`),

  getUsers:         ()       => api('GET',   '/users/'),
  getMe:            ()       => api('GET',   '/users/me'),
  updateMe:         (d)      => api('PATCH', '/users/me',d),
  updateUserRole:   (id,r)   => api('PATCH', `/users/${id}/role`,{role:r}),
  deactivateUser:   (id)     => api('DELETE',`/users/${id}`),
  deleteUser:       (id)     => api('DELETE',`/users/${id}`),
  reactivateUser:   (id)     => api('POST',  `/users/${id}/reactivate`),

  getPublicNewsletters:(p)   => api('GET',   '/newsletters/public',null,p),
  getPublicNewsletter: (id)  => api('GET',   `/newsletters/public/${id}`),
  getNewsletters:      ()    => api('GET',   '/newsletters/'),
  createNewsletter:    (d)   => api('POST',  '/newsletters/',d),
  updateNewsletter:    (id,d)=> api('PATCH', `/newsletters/${id}`,d),
  deleteNewsletter:    (id)  => api('DELETE',`/newsletters/${id}`),
  sendNewsletterEmail: (id)  => api('POST',  `/newsletters/${id}/send-email`),

  getHomepageContent:   ()    => api('GET',   '/homepage-content/public'),
  getHomepageContentAdmin:()  => api('GET',   '/homepage-content/'),
  updateHomepageContent:(d)   => api('PUT',   '/homepage-content/',d),
  getLimits:           (p)    => api('GET',   '/regulatory/',null,p),
};

// ── Sidebar init ─────────────────────────────────────────────────────
function initSidebar() {
  const user = Auth.getUser();
  const nameEl   = document.getElementById('user-name');
  const avatarEl = document.getElementById('user-avatar');
  if(!user) {
    if(nameEl) nameEl.textContent = 'Login/Register';
    if(avatarEl) avatarEl.textContent = '>';
    return;
  }
  if(nameEl)   nameEl.textContent   = (user.full_name||user.email||'').split(' ')[0];
  if(avatarEl) avatarEl.textContent = (user.full_name||user.email||'?')[0].toUpperCase();
  const page = window.location.pathname.split('/').pop()||'index.html';
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.getAttribute('href')===page));
  if(!['admin','superadmin'].includes(user.role)) {
    document.querySelectorAll('.admin-only').forEach(el => el.style.display='none');
  }
}

function logout(){ Auth.clear(); window.location.href='index.html'; }

// ── Utilities ────────────────────────────────────────────────────────
function escHtml(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function formatDate(d){ if(!d)return'—'; return new Date(d).toLocaleDateString('en-GB',{year:'numeric',month:'short',day:'numeric'}); }
function statusBadge(s){
  const m={approved:{c:'badge-green',l:'Approved'},pending:{c:'badge-amber',l:'Pending'},under_review:{c:'badge-blue',l:'Under Review'},rejected:{c:'badge-red',l:'Rejected'},draft:{c:'badge-grey',l:'Draft'},flagged:{c:'badge-amber',l:'Flagged'}};
  const r=m[s]||{c:'badge-grey',l:s};
  return `<span class="badge ${r.c}">${r.l}</span>`;
}
function boolBadge(v){
  if(v===true)  return '<span class="badge badge-red">Exceeds</span>';
  if(v===false) return '<span class="badge badge-green">Within</span>';
  return '<span style="color:var(--text-dim);font-size:.75rem">—</span>';
}
function showLoading(id){ const el=document.getElementById(id); if(el) el.innerHTML='<div class="loading"><div class="spinner"></div>Loading\u2026</div>'; }

function toast(msg, type='info', duration=3500){
  document.querySelectorAll('.toast').forEach(t=>t.remove());
  const t=document.createElement('div');
  t.className=`toast ${type}`;
  t.innerHTML=`<span>${escHtml(msg)}</span>`;
  document.body.appendChild(t);
  setTimeout(()=>{ t.style.opacity='0'; t.style.transition='opacity .3s'; setTimeout(()=>t.remove(),300); }, duration);
}

// ── PWA Install ───────────────────────────────────────────────────────
let _installPrompt=null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); _installPrompt=e;
  const dismissed=parseInt(localStorage.getItem('mta_pwa_dismissed')||'0');
  if(!dismissed||(Date.now()-dismissed)>7*24*60*60*1000) setTimeout(_showInstallBanner,3000);
});
window.addEventListener('appinstalled',()=>{ _installPrompt=null; const b=document.getElementById('pwa-install-banner'); if(b)b.remove(); });

function _showInstallBanner(){
  if(window.matchMedia('(display-mode: standalone)').matches) return;
  if(document.getElementById('pwa-install-banner')) return;
  if(!_installPrompt) return;
  const b=document.createElement('div');
  b.id='pwa-install-banner';
  b.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:9998;background:var(--surface);border-top:1px solid var(--border);padding:12px 16px;display:flex;align-items:center;gap:12px;box-shadow:0 -4px 20px rgba(0,0,0,.25);';
  b.innerHTML='<img src="logo.svg" width="34" height="34" style="border-radius:8px;flex-shrink:0;"><div style="flex:1"><div style="font-size:.87rem;font-weight:700;color:var(--text)">Install MycoToxAtlas</div><div style="font-size:.76rem;color:var(--text-muted)">Works offline \u00b7 Fast \u00b7 No app store</div></div><button id="pwa-install-btn" style="background:var(--lime);color:#071009;border:none;border-radius:6px;padding:7px 14px;font-size:.82rem;font-weight:700;cursor:pointer;font-family:inherit">Install</button><button id="pwa-dismiss-btn" style="background:transparent;color:var(--text-muted);border:none;padding:5px;cursor:pointer;font-size:1.2rem;">\u2715</button>';
  document.body.appendChild(b);
  document.getElementById('pwa-install-btn').onclick=async()=>{ if(!_installPrompt)return; _installPrompt.prompt(); const{outcome}=await _installPrompt.userChoice; if(outcome==='accepted'){b.remove();_installPrompt=null;} };
  document.getElementById('pwa-dismiss-btn').onclick=()=>{ b.remove(); localStorage.setItem('mta_pwa_dismissed',Date.now()); };
}

window.API = API;