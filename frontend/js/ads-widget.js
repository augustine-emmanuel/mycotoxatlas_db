/**
 * MycotoxAtlas — Rotating Sponsored Ads
 */

(function () {

  const ADS_CONTAINER_ID = "rotating-ads";

  const ROTATE_MS = 10000;

  /*
    Ads
  */

  const ADS = [

    {
      title:
        "ACEMFS Postgraduate Admissions",

      subtitle:
        "MSc & PhD Programmes",

      body:
        "Advance your career in Toxicology, Food Safety, Molecular Biology, and related biosciences through internationally relevant postgraduate training.",

      description:
        "Applications are open for qualified candidates across Africa.",

      media:
        "assets/ads/apply.webp",

      link:
        "https://acemfs.futminna.edu.ng/admission"
    },

    {
      title:
        "ACEMFS Laboratory & Analytics Services",

      subtitle:
        "Advanced Research Infrastructure",

      body:
        "Access UHPLC, qPCR, GC-MS, ICP-OES, Next Generation Sequencing platforms, and other advanced laboratory services.",

      description:
        "Supporting high-quality research, diagnostics, and scientific innovation.",

      media:
        "assets/ads/research.webp",

      link:
        "https://acemfs.futminna.edu.ng/research"
    }

  ];

  let currentAd = 0;

  /*
    Render
  */

  function renderAd(ad) {

    const container =
      document.getElementById(ADS_CONTAINER_ID);

    if (!container) {
      console.warn(
        "[AdsWidget] container not found."
      );
      return;
    }

    container.innerHTML = "";

    const card =
      document.createElement("a");

    card.className = "sponsored-ad-card";

    card.href = ad.link;

    card.target = "_blank";

    card.rel = "noopener noreferrer";

    card.innerHTML =

      '<div class="sponsored-ad-media-wrap">' +

        '<img ' +
          'src="' + ad.media + '" ' +
          'alt="' + ad.title + '" ' +
          'class="sponsored-ad-media"' +
        '>' +

      '</div>' +

      '<div class="sponsored-ad-content">' +

        '<span class="sponsored-label">' +
          'Sponsored' +
        '</span>' +

        '<h3 class="sponsored-ad-title">' +
          ad.title +
        '</h3>' +

        '<p class="sponsored-ad-subtitle">' +
          ad.subtitle +
        '</p>' +

        '<p class="sponsored-ad-body">' +
          ad.body +
        '</p>' +

        '<p class="sponsored-ad-description">' +
          ad.description +
        '</p>' +

        '<span class="sponsored-ad-cta">' +
          'Learn More →' +
        '</span>' +

      '</div>';

    container.appendChild(card);
  }

  /*
    Rotate Ads
  */

  function nextAd() {

    currentAd =
      (currentAd + 1) % ADS.length;

    renderAd(ADS[currentAd]);
  }

  /*
    Init
  */

  function init() {

    renderAd(ADS[currentAd]);

    setInterval(nextAd, ROTATE_MS);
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