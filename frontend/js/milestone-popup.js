/**
 * milestone-popup.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Celebration popup triggered when any API response contains
 * `milestones_achieved` — a list of newly unlocked milestones.
 *
 * Load on every internal page, after api.js:
 *   <script src="js/milestone-popup.js"></script>
 *
 * The popup intercepts the existing `api()` function via a wrapper,
 * so no page-specific code is needed.
 * ─────────────────────────────────────────────────────────────────────────────
 */
(function () {
  'use strict';

  /* ── 1. Inject modal HTML + styles once ─────────────────────────────────── */
  function injectShell() {
    if (document.getElementById('mta-milestone-modal')) return;

    var style = document.createElement('style');
    style.textContent = [
      '#mta-milestone-modal{display:none;position:fixed;inset:0;z-index:800;background:rgba(7,16,9,.78);',
        'align-items:center;justify-content:center;padding:16px}',
      '#mta-milestone-modal.open{display:flex}',
      '.mmb{background:var(--surface,#0f2016);border:1px solid rgba(126,200,80,.2);',
        'border-radius:16px;width:100%;max-width:480px;overflow:hidden;box-shadow:0 8px 40px rgba(0,0,0,.5)}',
      '.mmb-top{background:var(--forest,#1a3d22);padding:28px 28px 20px;text-align:center;position:relative}',
      '.mmb-icon{font-size:2.6rem;line-height:1;margin-bottom:8px}',
      '.mmb-badge{display:inline-flex;align-items:center;gap:5px;font-size:.65rem;font-weight:700;',
        'text-transform:uppercase;letter-spacing:.09em;color:var(--lime,#7ec850);',
        'background:rgba(126,200,80,.12);border:1px solid rgba(126,200,80,.22);',
        'border-radius:20px;padding:3px 10px;margin-bottom:10px}',
      '.mmb-headline{font-family:Georgia,serif;font-size:1.35rem;font-weight:700;',
        'color:var(--forest-text,#c8e8cc);margin:0 0 4px;line-height:1.25}',
      '.mmb-sub{font-size:.83rem;color:var(--forest-muted,#7aaa85);margin:0}',
      '.mmb-close{position:absolute;top:12px;right:14px;background:none;border:none;',
        'cursor:pointer;color:rgba(200,232,204,.5);font-size:1.3rem;line-height:1;padding:4px 6px;',
        'border-radius:6px;transition:.15s}',
      '.mmb-close:hover{color:var(--forest-text,#c8e8cc);background:rgba(126,200,80,.1)}',
      '.mmb-body{padding:24px 28px}',
      '.mmb-share-label{font-size:.7rem;font-weight:700;text-transform:uppercase;',
        'letter-spacing:.09em;color:var(--text-muted,#7aaa85);margin-bottom:10px}',
      '.mmb-share-text{font-size:.8rem;color:var(--text-muted,#7aaa85);line-height:1.5;',
        'padding:10px 12px;background:var(--surface2,#152b1c);',
        'border:1px solid rgba(126,200,80,.1);border-radius:6px;',
        'margin-bottom:14px;word-break:break-word}',
      '.mmb-btns{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}',
      '.mmb-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;',
        'border-radius:8px;font-size:.78rem;font-weight:700;text-decoration:none;',
        'border:none;cursor:pointer;transition:.15s;white-space:nowrap}',
      '.mmb-btn-x{background:#000;color:#fff}.mmb-btn-x:hover{background:#222}',
      '.mmb-btn-li{background:#0077b5;color:#fff}.mmb-btn-li:hover{background:#006097}',
      '.mmb-btn-wa{background:#25d366;color:#fff}.mmb-btn-wa:hover{background:#1fb55a}',
      '.mmb-btn-copy{background:var(--surface2,#152b1c);color:var(--lime,#7ec850);',
        'border:1px solid rgba(126,200,80,.22)}.mmb-btn-copy:hover{background:var(--surface3,#1c3d26)}',
      '.mmb-skip{display:block;text-align:center;font-size:.75rem;color:var(--text-dim,#4d7a58);',
        'cursor:pointer;background:none;border:none;width:100%;padding:4px;',
        'transition:.15s}.mmb-skip:hover{color:var(--text-muted,#7aaa85)}',
      /* confetti canvas */
      '#mta-confetti{position:fixed;inset:0;pointer-events:none;z-index:799}',
    ].join('');
    document.head.appendChild(style);

    var modal = document.createElement('div');
    modal.id = 'mta-milestone-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'mmb-headline-id');
    modal.innerHTML = [
      '<div class="mmb">',
        '<div class="mmb-top">',
          '<button class="mmb-close" onclick="MilestonePopup.close()" aria-label="Close">&times;</button>',
          '<div class="mmb-icon" id="mmb-icon"></div>',
          '<div class="mmb-badge" id="mmb-badge"></div>',
          '<h2 class="mmb-headline" id="mmb-headline-id"></h2>',
          '<p class="mmb-sub" id="mmb-sub"></p>',
        '</div>',
        '<div class="mmb-body">',
          '<div class="mmb-share-label">Share this milestone</div>',
          '<div class="mmb-share-text" id="mmb-share-text"></div>',
          '<div class="mmb-btns" id="mmb-btns"></div>',
          '<button class="mmb-skip" onclick="MilestonePopup.next()">See next milestone &rsaquo;</button>',
          '<button class="mmb-skip" onclick="MilestonePopup.close()">Skip for now</button>',
        '</div>',
      '</div>',
    ].join('');
    document.body.appendChild(modal);

    // Close on backdrop click
    modal.addEventListener('click', function(e) {
      if (e.target === modal) MilestonePopup.close();
    });
  }

  /* ── 2. Milestone metadata ────────────────────────────────────────────────── */
  var META = {
    study_submitted:    { icon: '📄', badge: 'Study submitted',    headline: 'Study submitted!',              sub: 'Your data is now in the review queue.' },
    study_approved:     { icon: '✅', badge: 'Study approved',     headline: 'Your study is live!',           sub: 'Publicly available in the Pan-African Atlas.' },
    study_gold:         { icon: '⭐', badge: 'Gold tier',          headline: 'Gold tier achieved!',           sub: 'Top-tier data quality — scored 90+ on review.' },
    study_high_quality: { icon: '🏅', badge: 'High quality',       headline: 'High Quality tier!',           sub: 'Your study scored 80+ on the review checklist.' },
    studies_count:      { icon: '🏆', badge: 'Studies milestone',  headline: '{n} approved studies!',        sub: 'A remarkable contribution to open food safety data.' },
    samples_contributed:{ icon: '🔬', badge: 'Samples milestone',  headline: '{n} samples in the Atlas!',    sub: 'Every data point strengthens African food safety evidence.' },
    reviews_completed:  { icon: '✓',  badge: 'Review milestone',   headline: '{n} reviews completed!',       sub: 'Thank you for keeping the Atlas quality high.' },
    leaderboard_top10:  { icon: '📊', badge: 'Leaderboard',        headline: 'You\'re in the top 10!',       sub: 'One of the highest contributors on MycoToxAtlas.' },
    streak_monthly:     { icon: '🔥', badge: 'Streak',             headline: '{n}-month streak!',            sub: 'Consistent contributions make the Atlas stronger.' },
  };

  /* ── 3. Queue + display logic ───────────────────────────────────────────── */
  var _queue   = [];
  var _current = null;
  var _canvas  = null;
  var _confettiRaf = null;

  function _show(milestone) {
    _current = milestone;
    var meta = META[milestone.milestone_type] || META['study_approved'];
    var n    = milestone.milestone_value;

    document.getElementById('mmb-icon').textContent   = meta.icon;
    document.getElementById('mmb-badge').textContent  = meta.badge;
    document.getElementById('mmb-headline-id').textContent =
      meta.headline.replace('{n}', n.toLocaleString());
    document.getElementById('mmb-sub').textContent    =
      meta.sub.replace('{n}', n.toLocaleString());
    document.getElementById('mmb-share-text').textContent = milestone.share_text || '';

    // Build share buttons
    var shareUrl  = milestone.share_url || 'https://mycotoxatlas.org/explore.html';
    var shareText = milestone.share_text || '';
    var encoded   = encodeURIComponent(shareText);
    var encodedUrl= encodeURIComponent(shareUrl);

    document.getElementById('mmb-btns').innerHTML = [
      '<a class="mmb-btn mmb-btn-x" href="https://x.com/intent/tweet?text=' + encoded + '" target="_blank" rel="noreferrer">',
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.737-8.858L1.254 2.25H8.08l4.253 5.622 5.911-5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
        ' Share on X',
      '</a>',
      '<a class="mmb-btn mmb-btn-li" href="https://www.linkedin.com/sharing/share-offsite/?url=' + encodedUrl + '" target="_blank" rel="noreferrer">',
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-2-2 2 2 0 00-2 2v7h-4v-7a6 6 0 016-6zM2 9h4v12H2z"/><circle cx="4" cy="4" r="2"/></svg>',
        ' LinkedIn',
      '</a>',
      '<a class="mmb-btn mmb-btn-wa" href="https://wa.me/?text=' + encoded + '" target="_blank" rel="noreferrer">',
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.124.553 4.118 1.522 5.852L.057 23.882l6.199-1.626A11.934 11.934 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-1.885 0-3.652-.51-5.17-1.399l-.371-.22-3.681.965.982-3.594-.242-.38A9.944 9.944 0 012 12C2 6.477 6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z"/></svg>',
        ' WhatsApp',
      '</a>',
      '<button class="mmb-btn mmb-btn-copy" onclick="MilestonePopup.copy()" id="mmb-copy-btn">',
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
        ' Copy text',
      '</button>',
    ].join('');

    document.getElementById('mta-milestone-modal').classList.add('open');
    _startConfetti();
    setTimeout(_stopConfetti, 3500);
  }

  /* ── 4. Public API ──────────────────────────────────────────────────────── */
  window.MilestonePopup = {
    trigger: function(milestones) {
      if (!milestones || !milestones.length) return;
      injectShell();
      _queue = _queue.concat(milestones);
      if (!_current) this.next();
    },
    next: function() {
      if (_queue.length) {
        _show(_queue.shift());
      } else {
        this.close();
      }
    },
    close: function() {
      var modal = document.getElementById('mta-milestone-modal');
      if (modal) modal.classList.remove('open');
      _current = null;
      _stopConfetti();
    },
    copy: function() {
      if (!_current) return;
      var text = _current.share_text || '';
      navigator.clipboard.writeText(text).then(function() {
        var btn = document.getElementById('mmb-copy-btn');
        if (btn) { btn.textContent = '✓ Copied!'; setTimeout(function(){ btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg> Copy text'; }, 2000); }
      }).catch(function() {
        // Fallback for older browsers
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); document.body.removeChild(ta);
      });
    },
  };

  /* ── 5. Intercept api() calls to detect milestones_achieved ────────────── */
  document.addEventListener('DOMContentLoaded', function() {
    if (typeof window._originalApi !== 'undefined') return; // already patched
    if (typeof window.api !== 'function') return;           // api.js not loaded yet

    window._originalApi = window.api;
    window.api = async function(method, path, body, opts) {
      var result = await window._originalApi(method, path, body, opts);
      if (result && Array.isArray(result.milestones_achieved) && result.milestones_achieved.length) {
        MilestonePopup.trigger(result.milestones_achieved);
      }
      return result;
    };
  });

  /* ── 6. Lightweight confetti ────────────────────────────────────────────── */
  var _confettiParticles = [];

  function _startConfetti() {
    if (_canvas) { _canvas.remove(); _canvas = null; }
    _canvas = document.createElement('canvas');
    _canvas.id = 'mta-confetti';
    _canvas.width  = window.innerWidth;
    _canvas.height = window.innerHeight;
    document.body.appendChild(_canvas);

    var colors = ['#7ec850','#c8d44a','#4ea8de','#dff0e2','#f0a500'];
    _confettiParticles = Array.from({length: 80}, function() {
      return {
        x:  Math.random() * _canvas.width,
        y: -10 - Math.random() * 40,
        r:   3 + Math.random() * 4,
        dx: (Math.random() - 0.5) * 3,
        dy:  3 + Math.random() * 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        rot:  Math.random() * 360,
        drot: (Math.random() - 0.5) * 6,
      };
    });
    _animateConfetti();
  }

  function _animateConfetti() {
    if (!_canvas) return;
    var ctx = _canvas.getContext('2d');
    ctx.clearRect(0, 0, _canvas.width, _canvas.height);
    var alive = false;
    _confettiParticles.forEach(function(p) {
      p.x   += p.dx;
      p.y   += p.dy;
      p.dy  += 0.08;  // gravity
      p.rot += p.drot;
      if (p.y < _canvas.height + 20) alive = true;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot * Math.PI / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
      ctx.restore();
    });
    if (alive) {
      _confettiRaf = requestAnimationFrame(_animateConfetti);
    } else {
      _stopConfetti();
    }
  }

  function _stopConfetti() {
    if (_confettiRaf) { cancelAnimationFrame(_confettiRaf); _confettiRaf = null; }
    if (_canvas)      { _canvas.remove(); _canvas = null; }
    _confettiParticles = [];
  }

})();
