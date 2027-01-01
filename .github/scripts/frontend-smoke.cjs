const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (request.url().includes("/api/v1/")) console.log("Browser API request:", request.method(), request.url()); });
    page.on("console", message => { if (message.type() === "error") console.log("Browser console error:", message.text()); });

    await page.goto("http://127.0.0.1:4173/index.html", { waitUntil: "networkidle" });
    await page.locator("#home-title").waitFor();
    const stylesheetAuditRoutes = [
      "index.html", "404.html", "about.html", "admin.html", "api-access.html", "api-docs.html",
      "auth-callback.html", "contact.html", "dashboard.html", "data-policy.html", "explore.html",
      "login.html", "map.html", "offline.html", "privacy.html", "profile.html", "reset-password.html",
      "sample-detail.html", "search.html", "studies.html", "study-detail.html", "submit.html",
      "terms.html", "updates.html", "verify.html", "browse.html", "home.html", "risk_assessment_standalone.html"
    ];
    for (const route of stylesheetAuditRoutes) {
      const response = await page.request.get("http://127.0.0.1:4173/" + route);
      assert.equal(response.status(), 200, route + " should be available");
      const html = await response.text();
      const hrefs = html.split("<link").slice(1)
        .filter(fragment => fragment.includes('rel="stylesheet"'))
        .map(fragment => fragment.match(/href=["']([^"']+)["']/i)?.[1])
        .filter(Boolean);
      const localHrefs = hrefs.filter(href => new URL(href, "http://127.0.0.1:4173/").origin === "http://127.0.0.1:4173");
      for (const href of localHrefs) {
        const cssResponse = await page.request.get(new URL(href, "http://127.0.0.1:4173/").href);
        assert.equal(cssResponse.status(), 200, route + " references missing stylesheet " + href);
      }
      if (localHrefs.includes("styles.css")) {
        assert.ok(html.includes('<script src="js/theme-init.js"></script>'), route + " should use the shared theme initialiser");
        assert.ok(!html.includes("document.documentElement.className"), route + " should not duplicate theme initialisation inline");
      }
      if (localHrefs.includes("css/base.css")) {
        assert.ok(localHrefs.indexOf("styles.css") < localHrefs.indexOf("css/base.css"), route + " must load the foundation before shell CSS");
      }
      if (localHrefs.includes("css/institutional.css")) {
        assert.ok(localHrefs.indexOf("css/institutional.css") > localHrefs.indexOf("styles.css"), route + " must load institutional styles after the foundation");
      }
    }
    const stylesheetOrder = await page.evaluate(() => [...document.styleSheets].map(sheet => new URL(sheet.href).pathname));
    assert.ok(stylesheetOrder.indexOf("/styles.css") < stylesheetOrder.indexOf("/css/base.css"), "Legacy foundation must load before shell styles");
    assert.equal(stylesheetOrder.at(-1), "/css/institutional.css", "Institutional layer must load last");
    const baseStyles = await page.request.get("http://127.0.0.1:4173/css/base.css");
    assert.equal(baseStyles.status(), 200);
    assert.doesNotMatch(await baseStyles.text(), /@import/i, "Shell stylesheet must not import the legacy foundation");
    assert.match(await page.title(), /MycoToxAtlas/);
    assert.equal(await page.locator(".home-pathway").count(), 4);
    assert.equal(await page.locator(".shell-nav").count(), 1);
    assert.equal(await page.locator(".home-hero h1").isVisible(), true);
    assert.equal(await page.locator(".shell-nav a[href='updates.html']").count(), 1);
    assert.equal(await page.locator(".home-hero-visual").getAttribute("role"), "img");

    // The skip link must be keyboard-focusable and visibly presented when focused.
    await page.locator(".skip-link").focus();
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("skip-link")), true,
      "The skip-to-content link should accept keyboard focus");
    const skipFocus = await page.locator(".skip-link").evaluate(el => ({
      outlineStyle: getComputedStyle(el).outlineStyle,
      outlineWidth: getComputedStyle(el).outlineWidth,
      top: getComputedStyle(el).top
    }));
    assert.notEqual(skipFocus.outlineStyle, "none", "Skip link must have a visible keyboard focus indicator");
    assert.notEqual(skipFocus.outlineWidth, "0px", "Skip link focus indicator must have a visible width");
    assert.equal(skipFocus.top, "0px", "Skip link should move into view when focused");

    // Respect the operating system's reduced-motion preference.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedMotionDuration = await page.locator(".home-pathway").first().evaluate(el =>
      getComputedStyle(el).transitionDuration
    );
    assert.match(reducedMotionDuration, /0\.00001s|1e-05s/i,
      "Decorative transitions should be reduced for users who request reduced motion");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const desktop = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth
    }));
    assert.ok(desktop.documentWidth <= desktop.viewportWidth, "Desktop homepage overflows horizontally");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobile = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      heroColumns: getComputedStyle(document.querySelector(".home-hero")).gridTemplateColumns
    }));
    assert.ok(mobile.documentWidth <= mobile.viewportWidth, "Mobile homepage overflows horizontally");
    assert.equal(await page.locator(".home-actions a").first().isVisible(), true);

    await page.locator("#theme-toggle").click();
    assert.equal(await page.locator("html").getAttribute("class"), "dark", "Theme toggle should remain functional");

    await page.goto("http://127.0.0.1:4173/updates.html", { waitUntil: "networkidle" });
    assert.match(await page.title(), /Research updates/);
    assert.equal(await page.locator("#newsletters-grid").count(), 1);
    assert.equal(await page.locator("#medium_grid").count(), 1);
    await page.setViewportSize({ width: 390, height: 844 });
    const updatesWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(updatesWidth <= 390, "Mobile updates page overflows horizontally");

    await page.addInitScript(() => {
      localStorage.setItem("mta_token", "browser-smoke-token");
      localStorage.setItem("mta_user", JSON.stringify({
        id: "browser-smoke-user",
        full_name: "Browser Smoke",
        email: "browser-smoke@example.test",
        role: "researcher"
      }));
    });

    for (const route of ["explore.html", "submit.html"]) {
      await page.goto("http://127.0.0.1:4173/" + route, { waitUntil: "domcontentloaded" });
      await page.locator(".topbar-nav").waitFor();
      assert.ok(await page.locator(".topbar-nav a[href='explore.html']").count() >= 1);
      assert.equal(await page.locator(".topbar-nav a[href='submit.html']").count(), 1);
      if (route === "explore.html") {
        for (const id of ["f-country", "f-toxin", "f-commodity", "f-stage", "f-exceedance"]) {
          assert.equal(await page.locator("label[for='" + id + "']").count(), 1,
            "Explore filter " + id + " should have a persistent visible label");
        }
        assert.equal(await page.getByRole("navigation", { name: "Search result pages" }).count(), 1,
          "Explore pagination should be exposed as navigation");
      }
      if (route === "submit.html") {
        const resultChoice = page.locator(".rt-radio input[type='radio']").first();
        assert.ok(await resultChoice.count(), "Submission result type should include a radio input");
        await resultChoice.focus();
        assert.equal(await resultChoice.evaluate(el => document.activeElement === el), true,
          "Submission result-type choices must remain keyboard focusable");
        assert.notEqual(await resultChoice.evaluate(el => getComputedStyle(el).display), "none",
          "Submission radio inputs must not be removed from keyboard navigation");
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(100);

      // Dropdowns must remain fully visible and keyboard-operable on desktop and mobile.
      const dataMenu = page.locator(".topbar-drop-wrap").filter({ has: page.locator(".topbar-drop-btn", { hasText: "Data" }) });
      if (await dataMenu.count()) {
        const trigger = dataMenu.locator(".topbar-drop-btn");
        await trigger.click();
        assert.equal(await trigger.getAttribute("aria-expanded"), "true", "Data dropdown should expose its expanded state");
        const menuBounds = await dataMenu.locator(".topbar-dropdown").evaluate(el => {
          const rect = el.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
        });
        assert.ok(menuBounds.left >= -1 && menuBounds.right <= 391,
          "Data dropdown must not be clipped beyond the mobile viewport: " + JSON.stringify(menuBounds));
        await page.keyboard.press("Escape");
        assert.equal(await trigger.getAttribute("aria-expanded"), "false", "Escape should close the dropdown");
        await trigger.focus();
        await page.keyboard.press("ArrowDown");
        assert.equal(await dataMenu.locator("[role='menuitem']").first().evaluate(el => document.activeElement === el), true,
          "ArrowDown should move focus into the dropdown");
        await page.keyboard.press("Escape");
        assert.equal(await trigger.evaluate(el => document.activeElement === el), true,
          "Escape from a dropdown item should restore focus to its trigger");
      }

      const mobileNavButton = page.locator("#mobile-nav-btn");
      if (await mobileNavButton.count()) {
        await mobileNavButton.click();
        assert.equal(await mobileNavButton.getAttribute("aria-expanded"), "true", "Mobile drawer should report its open state");
        assert.equal(await page.locator(".sidebar-drawer.open").count(), 1, "Mobile drawer should open");
        await page.keyboard.press("Escape");
        assert.equal(await mobileNavButton.getAttribute("aria-expanded"), "false", "Escape should close the mobile drawer");
        assert.equal(await page.locator(".sidebar-drawer.open").count(), 0, "Mobile drawer should close on Escape");
      }

      const diagnostics = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        offenders: [...document.querySelectorAll("body *")].filter(el => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && (rect.right > innerWidth + 1 || rect.left < -1);
        }).slice(0, 20).map(el => ({
          tag: el.tagName.toLowerCase(), id: el.id, className: String(el.className || "").slice(0, 100),
          left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right),
          width: Math.round(el.getBoundingClientRect().width)
        }))
      }));
      console.log(route + " mobile layout", JSON.stringify(diagnostics));
      assert.ok(diagnostics.width <= 390, "Mobile " + route + " page overflows horizontally");
    }

    await page.route("**/api/v1/**", async route => {
      const path = new URL(route.request().url()).pathname;
      console.log("Mock API:", route.request().method(), path);
      const corsHeaders = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "authorization, content-type"
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: corsHeaders });
        return;
      }
      const fixtures = {
        "/api/v1/ref/countries": [
          { id: 1, name: "Nigeria", iso2: "NG", iso3: "NGA", is_african: true, au_region: "West" },
          { id: 2, name: "Ghana", iso2: "GH", iso3: "GHA", is_african: true, au_region: "West" }
        ],
        "/api/v1/ref/toxins": [{ id: 1, abbreviation: "AFB1", name: "Aflatoxin B1" }],
        "/api/v1/ref/commodities": [{ id: 5, name: "Maize", category: "cereals" }],
        "/api/v1/regulatory/": [
          { id: 11, country_id: 1, toxin_id: 1, commodity_id: 5, limit_value: 5, unit: "ug_per_kg", limit_type: "maximum_level", population_group: "general", is_codex: false },
          { id: 12, country_id: 1, toxin_id: 1, commodity_id: 5, limit_value: 10, unit: "mg_per_kg", limit_type: "guidance_level", population_group: "general", is_codex: false },
          { id: 13, country_id: 2, toxin_id: 1, commodity_id: 5, limit_value: 8, unit: "ug_per_kg", limit_type: "maximum_level", population_group: "general", is_codex: false },
          { id: 14, country_id: null, toxin_id: 1, commodity_id: 5, limit_value: 4, unit: "ug_per_kg", limit_type: "maximum_level", population_group: "general", is_codex: true }
        ]
      };
      await route.fulfill({
        status: 200, contentType: "application/json", headers: corsHeaders,
        body: JSON.stringify(fixtures[path] || [])
      });
    });
    await page.route("http://127.0.0.1:4173/countries.geojson", route => route.fulfill({
      status: 200, contentType: "application/geo+json",
      body: JSON.stringify({ type: "FeatureCollection", features: [] })
    }));
    await page.goto("http://127.0.0.1:4173/map.html", { waitUntil: "domcontentloaded" });
    await page.locator("#atlas-national-rule-count").waitFor();
    await page.waitForFunction(() => document.querySelector("#atlas-national-rule-count")?.textContent === "3", { timeout: 10000 }).catch(async error => {
      console.log("Map integration state:", await page.locator("main").innerText());
      throw error;
    });
    assert.equal(await page.locator("#atlas-country-count").textContent(), "2");
    assert.equal(await page.locator("#atlas-codex-value").textContent(), "1");
    assert.match(await page.locator("#atlas-detail").innerText(), /NATIONAL RULE RECORDS[\s\S]*2/);
    assert.match(await page.locator("#limits-table").innerText(), /Nigeria/);
    assert.equal(await page.locator("#limits-table tbody tr").count(), 4, "Map table should show national records and the Codex reference");
    assert.doesNotMatch(await page.locator("#atlas-detail").innerText(), /stricter than|Codex benchmark|strictest/i);

    await page.goto("http://127.0.0.1:4173/profile.html", { waitUntil: "domcontentloaded" });
    await page.locator(".profile-layout").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    const profileLayout = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      columns: getComputedStyle(document.querySelector(".profile-layout")).gridTemplateColumns
    }));
    assert.ok(profileLayout.documentWidth <= 390, "Mobile profile page overflows horizontally");
    assert.equal(profileLayout.columns.trim().split(/\s+/).length, 1, "Profile cards should stack on mobile");

    for (const route of ["map.html", "study-detail.html", "sample-detail.html", "api-docs.html"]) {
      await page.goto("http://127.0.0.1:4173/" + route, { waitUntil: "domcontentloaded" });
      await page.locator("main").waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(120);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(width <= 390, "Mobile " + route + " page overflows horizontally");
      if (route === "map.html") {
        assert.equal(await page.locator("#atlas-map").count(), 1);
        assert.equal(await page.locator(".atlas-legend-title").textContent(), "Rule coverage");
      }
      if (route === "api-docs.html") assert.equal(await page.locator(".doc-sidebar").count(), 1);
    }

    await page.evaluate(() => localStorage.removeItem("mta_theme"));
    for (const route of ["404.html", "reset-password.html", "verify.html", "offline.html"]) {
      await page.goto("http://127.0.0.1:4173/" + route, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => [...document.styleSheets].some(sheet => sheet.href && new URL(sheet.href).pathname === "/css/institutional.css"));
      const pageState = await page.evaluate(() => ({
        theme: document.documentElement.className,
        width: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
        institutionalLayer: [...document.styleSheets].some(sheet => sheet.href && new URL(sheet.href).pathname === "/css/institutional.css")
      }));
      assert.equal(pageState.theme, "light", route + " should respect the light theme default");
      assert.ok(pageState.width <= pageState.viewport, route + " should not overflow horizontally");
      assert.equal(pageState.institutionalLayer, true, route + " should load the institutional design layer");
    }

    const serviceWorker = await page.request.get("http://127.0.0.1:4173/sw.js");
    assert.equal(serviceWorker.status(), 200);
    assert.ok((await serviceWorker.text()).includes("'/js/theme-init.js'"), "PWA shell must cache the shared theme initialiser");
    const stylesheet = await page.request.get("http://127.0.0.1:4173/css/institutional.css");
    assert.equal(stylesheet.status(), 200);
    assert.deepEqual(errors, [], "Uncaught browser JavaScript errors detected");
    console.log(JSON.stringify({ desktop, mobile, updatesWidth, pageErrors: errors }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
