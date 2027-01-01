// MycoToxAtlas Service Worker
// Increment version on every deployment
const CACHE_VERSION = '3.0';
const CACHE_SHELL = `mta-shell-${CACHE_VERSION}`;
const OFFLINE_PAGE = '/offline.html';

// Static app shell files
const SHELL_FILES = [
  '/', '/index.html', '/login.html', '/verify.html', '/reset-password.html', '/home.html', '/dashboard.html', '/browse.html', '/explore.html', '/submit.html', '/studies.html', '/map.html', '/admin.html', '/profile.html', '/about.html', '/contact.html', '/terms.html', '/privacy.html', '/data-policy.html',
  OFFLINE_PAGE,
  '/updates.html', '/search.html', '/study-detail.html', '/sample-detail.html', '/api-docs.html', '/api-access.html',
 '/styles.css', '/api.js', '/nav.js', '/manifest.json',

  '/css/base.css', '/css/layout.css', '/css/components.css', '/css/pages.css', '/css/institutional.css',

  '/js/theme-init.js', '/js/main.js', '/js/auth.js', '/js/auth-verify.js', '/js/auth-reset.js', '/js/dashboard.js', '/js/submission.js', '/js/explore.js', '/js/internal-app.js', '/js/pwa.js', '/js/profile.js', '/js/studies.js', '/js/map.js', '/js/admin.js', '/js/tools-dropdown.js',

  '/risk_assessment_standalone.html',
  '/public-nav.js', '/js/public-shell.js', '/js/shell.js', '/js/collaborators.js', '/js/announcement-banner.js', '/js/medium-widget.js', '/js/search.js',

  '/logo.svg', '/icon-192.png', '/icon-512.png'
];


// INSTALL: pre-cache app shell
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_SHELL)
      .then(cache => cache.addAll(
        SHELL_FILES.map(file =>
          new Request(file, { cache: 'reload' })
        )
      ))
      .then(() => self.skipWaiting())
  );
});


// ACTIVATE: remove old caches
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key !== CACHE_SHELL)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});


// FETCH STRATEGY
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);

  // Ignore unsupported protocols
  if (!['http:', 'https:'].includes(url.protocol)) return;

  // Never cache service worker file itself
  if (url.pathname === '/sw.js') {
    event.respondWith(fetch(request));
    return;
  }

  // API routes = network only
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(() =>
        new Response(
          JSON.stringify({ detail: 'Offline — API unavailable' }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      )
    );
    return;
  }

  // Static assets + pages = cache first, then network fallback
  event.respondWith(
    caches.match(request).then(cachedResponse => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request)
        .then(networkResponse => {
          if (
            networkResponse.ok &&
            request.method === 'GET'
          ) {
            const clone = networkResponse.clone();

            event.waitUntil(
              caches.open(CACHE_SHELL)
                .then(cache => cache.put(request, clone))
            );
          }

          return networkResponse;
        })
        .catch(() => {
          // If navigation request fails, serve offline page
          if (request.mode === 'navigate') {
            return caches.match(OFFLINE_PAGE);
          }

          return caches.match(request);
        });
    })
  );
});