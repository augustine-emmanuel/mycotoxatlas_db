/**
 * Mycotoxin Atlas — Medium Feed Widget
 */

(function () {

  const API_URL = "/api/medium-posts";

  const GRID_ID = "medium_grid";

  const MAX_POSTS = 6;

  const REFRESH_MS = 30 * 60 * 1000;

  /* ───────────────── helpers ───────────────── */

  function stripHtml(html) {

    const tmp = document.createElement("div");

    tmp.innerHTML = html;

    return tmp.textContent || tmp.innerText || "";
  }

  function formatDate(dateStr) {

    const d = new Date(dateStr);

    return d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  }

  function excerpt(html, maxChars = 120) {

    const text = stripHtml(html)
      .trim()
      .replace(/\s+/g, " ");

    return text.length > maxChars
      ? text.slice(0, maxChars).trimEnd() + "…"
      : text;
  }

  /* ───────────────── render ───────────────── */

  function renderCards(posts) {

    const grid = document.getElementById(GRID_ID);

    if (!grid) {
      console.warn("[MediumWidget] #" + GRID_ID + " not found.");
      return;
    }

    grid.innerHTML = "";

    posts.slice(0, MAX_POSTS).forEach(function (post) {

      const card = document.createElement("a");

      card.className = "news-card";

      card.href = post.link;

      card.target = "_blank";

      card.rel = "noopener noreferrer";

      card.style.textDecoration = "none";

      card.style.color = "inherit";

      card.style.display = "block";

      card.innerHTML =
        '<span class="news-date">' +
          formatDate(post.published) +
        '</span>' +

        '<h3>' +
          (post.title || "Untitled") +
        '</h3>' +

        '<p>' +
          excerpt(post.summary || "") +
        '</p>' +

        '<span class="news-link">Read More →</span>';

      grid.appendChild(card);
    });
  }

  /* ───────────────── states ───────────────── */

  function showSkeleton() {

    const grid = document.getElementById(GRID_ID);

    if (!grid) return;

    grid.innerHTML = Array.from({
      length: MAX_POSTS
    }).map(function () {

      return (
        '<article class="news-card skeleton-card">' +
          '<span class="news-date skeleton-text">Loading</span>' +
          '<h3 class="skeleton-text">Loading title</h3>' +
          '<p class="skeleton-text">Loading content</p>' +
        '</article>'
      );

    }).join("");
  }

  function showError(msg) {

    const grid = document.getElementById(GRID_ID);

    if (!grid) return;

    grid.innerHTML =
      '<p class="news-error">' +
        msg +
      '</p>';
  }

  /* ───────────────── fetch ───────────────── */

  function fetchFeed() {

    showSkeleton();

    fetch(API_URL)

      .then(function (res) {

        if (!res.ok) {
          throw new Error("HTTP " + res.status);
        }

        return res.json();
      })

      .then(function (data) {

        if (
          data.status !== "ok" ||
          !Array.isArray(data.posts) ||
          data.posts.length === 0
        ) {
          showError("No posts found.");
          return;
        }

        renderCards(data.posts);
      })

      .catch(function (err) {

        console.error("[MediumWidget]", err);

        showError("Could not load articles.");
      });
  }

  /* ───────────────── init ───────────────── */

  function init() {

    fetchFeed();

    setInterval(fetchFeed, REFRESH_MS);
  }

  if (document.readyState === "loading") {

    document.addEventListener(
      "DOMContentLoaded",
      init
    );

  } else {

    init();
  }

})();