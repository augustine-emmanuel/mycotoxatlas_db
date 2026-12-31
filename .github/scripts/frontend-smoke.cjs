const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("http://127.0.0.1:4173/index.html", { waitUntil: "networkidle" });
    await page.locator("#home-title").waitFor();
    assert.match(await page.title(), /MycoToxAtlas/);
    assert.equal(await page.locator(".home-hero").count(), 1);
    assert.equal(await page.locator(".home-pathway").count(), 4);
    assert.equal(await page.locator(".shell-nav").count(), 1);
    assert.equal(await page.locator(".home-hero h1").isVisible(), true);
    const desktop = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      heroColumns: getComputedStyle(document.querySelector(".home-hero")).gridTemplateColumns
    }));
    assert.ok(desktop.documentWidth <= desktop.viewportWidth, "Desktop layout overflows horizontally");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobile = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      heroColumns: getComputedStyle(document.querySelector(".home-hero")).gridTemplateColumns,
      pathwayColumns: getComputedStyle(document.querySelector(".home-pathway-grid")).gridTemplateColumns
    }));
    assert.ok(mobile.documentWidth <= mobile.viewportWidth, "Mobile layout overflows horizontally");
    assert.equal(await page.locator(".home-actions a").first().isVisible(), true);
    assert.equal(await page.locator(".home-pathway").count(), 4);

    const stylesheet = await page.request.get("http://127.0.0.1:4173/css/institutional.css");
    assert.equal(stylesheet.status(), 200);
    assert.deepEqual(errors, [], "Uncaught browser JavaScript errors detected");
    console.log(JSON.stringify({ desktop, mobile, pageErrors: errors }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
