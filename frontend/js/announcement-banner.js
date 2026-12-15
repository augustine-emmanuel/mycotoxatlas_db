/**
 * announcement-banner.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Two responsibilities:
 *   1. Visit counter  — one count per browser session, persisted in localStorage.
 *   2. Announcement banner — rotating strip below the topbar/shell-nav.
 *      · Cycles through MESSAGES every ROTATE_MS (10 min).
 *      · Closing hides it; it reappears with the next message after ROTATE_MS.
 *      · Works on both public pages (.shell-nav) and internal app pages (.topbar).
 * ─────────────────────────────────────────────────────────────────────────────
 */
(function () {
  'use strict';

  /* ── Config ──────────────────────────────────────────────────────────────── */
  var ROTATE_MS  = 10 * 60 * 1000;   // 10 minutes
  var STORAGE_KEY = 'mta_visits';
  var SESSION_KEY = 'mta_visit_counted';
  var BANNER_TS_KEY = 'mta_banner_ts';    // timestamp of last banner display
  var BANNER_IDX_KEY = 'mta_banner_idx';  // which message to show next

  var MESSAGES = [
    {
      eyebrow: 'Join the community',
      headline: 'Become a Reviewer',
      body:  'Help maintain data quality across the Atlas. Reviewers evaluate submitted studies using our structured scoring system.',
      cta:   'Apply now',
      href:  "contact.html?topic=reviewer",
    },
    {
      eyebrow: 'Postgraduate opportunities',
      headline: 'Apply for MSc & PhD',
      body:  'Open enrolments in Toxicology, Food Safety, and Molecular Biology & Bioinformatics — through ACEMFS.',
      cta:   'View programmes',
      href:  'https://acemfs.futminna.edu.ng/admission',
    },
    {
      eyebrow: 'Research infrastructure',
      headline: 'Visit ACEMFS Laboratory',
      body:  'Explore our modern laboratory complex — equipped for mycotoxin analysis, molecular diagnostics, and food safety research.',
      cta:   'Learn more',
      href:  'https://acemfs.futminna.edu.ng/research',
    },
    {
      eyebrow: 'Open data',
      headline: 'Submit Your Data',
      body:  'Contribute mycotoxin surveillance data to the Pan-African Atlas. All submissions are peer-reviewed before publication.',
      cta:   'Submit data',
      href:  'submit.html',
    },
  ];

  /* ── 1. Visit counter ────────────────────────────────────────────────────── */
  function countVisit() {
    if (sessionStorage.getItem(SESSION_KEY)) return;  // already counted this session
    sessionStorage.setItem(SESSION_KEY, '1');
    var current = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10);
    localStorage.setItem(STORAGE_KEY, String(current + 1));
  }

  function getVisitCount() {
    return parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10);
  }

  function formatCount(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000)    return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return n.toLocaleString();
  }

  /* ── 2. Banner state helpers ─────────────────────────────────────────────── */
  function getNextIndex() {
    var idx = parseInt(sessionStorage.getItem(BANNER_IDX_KEY) || '0', 10);
    return idx % MESSAGES.length;
  }

  function advanceIndex() {
    var next = (getNextIndex() + 1) % MESSAGES.length;
    sessionStorage.setItem(BANNER_IDX_KEY, String(next));
  }

  function isOnCooldown() {
    var ts = parseInt(sessionStorage.getItem(BANNER_TS_KEY) || '0', 10);
    return ts > 0 && (Date.now() - ts) < ROTATE_MS;
  }

  function recordDismissed() {
    sessionStorage.setItem(BANNER_TS_KEY, String(Date.now()));
    advanceIndex();
  }

  /* ── 3. Build banner DOM ─────────────────────────────────────────────────── */
  function buildBanner(msg, visitCount) {
    var wrap = document.createElement('div');
    wrap.id = 'mta-announce-banner';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Site announcement');
    wrap.innerHTML =
      '<div class="mab-inner">' +
        '<div class="mab-divider" aria-hidden="true"></div>' +
        '<span class="mab-eyebrow">' + _esc(msg.eyebrow) + '</span>' +
        '<span class="mab-headline">' + _esc(msg.headline) + '</span>' +
        '<span class="mab-body">' + _esc(msg.body) + '</span>' +
        '<a class="mab-cta btn btn-primary btn-sm" href="' + _esc(msg.href) + '">' + _esc(msg.cta) + '</a>' +
        '<button class="mab-close" aria-label="Close announcement" title="Close">' +
          '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
        '</button>' +
      '</div>';

    wrap.querySelector('.mab-close').addEventListener('click', function () {
      dismissBanner(wrap);
    });

    return wrap;
  }

  function dismissBanner(wrap) {
    wrap.style.maxHeight = wrap.scrollHeight + 'px';
    wrap.getBoundingClientRect(); // force reflow
    wrap.classList.add('mab-collapsing');
    wrap.style.maxHeight = '0';
    wrap.addEventListener('transitionend', function () {
      wrap.remove();
      document.documentElement.style.setProperty('--mab-height', '0px');
    }, { once: true });
    recordDismissed();
  }

  /* ── 4. Inject as fixed overlay at top of body ──────────────────────────── */
  function inject(msg, visitCount) {
    if (document.getElementById('mta-announce-banner')) return; // already present

    var banner = buildBanner(msg, visitCount);

    // Fixed element — always goes at the very top of body regardless of page type
    document.body.insertBefore(banner, document.body.firstChild);

    // Measure height and expose as CSS var so topbar and body padding adjust
    requestAnimationFrame(function () {
      var h = banner.offsetHeight;
      document.documentElement.style.setProperty('--mab-height', h + 'px');
    });
  }

  /* ── 5. Schedule next rotation ───────────────────────────────────────────── */
  function scheduleNext() {
    setTimeout(function () {
      // Remove current banner if still there
      var existing = document.getElementById('mta-announce-banner');
      if (existing) existing.remove();
      document.documentElement.style.removeProperty('--mab-height');
      showBanner();
    }, ROTATE_MS);
  }

  /* ── 6. Main show logic ──────────────────────────────────────────────────── */
  function showBanner() {
    if (isOnCooldown()) {
      // Still on cooldown — schedule to show after remaining time
      var ts   = parseInt(sessionStorage.getItem(BANNER_TS_KEY) || '0', 10);
      var remaining = ROTATE_MS - (Date.now() - ts);
      setTimeout(showBanner, Math.max(remaining, 0));
      return;
    }
    var msg = MESSAGES[getNextIndex()];
    inject(msg, getVisitCount());
    scheduleNext();
  }

  /* ── Tiny escape helper ──────────────────────────────────────────────────── */
  function _esc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /* ── Boot ────────────────────────────────────────────────────────────────── */
  function boot() {
    countVisit();
    showBanner();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();
