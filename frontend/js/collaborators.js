/**
 * MycotoxAtlas — Collaborators
 */

(function () {

  const GRID_ID = "collaborator-logos";

  const COLLABORATORS = [

    {
      name: "ACEMFS",

      image:
        "/assets/collaborators/acemfs.webp",

      link:
        "https://acemfs.futminna.edu.ng"
    },

    {
      name: "ACELS",

      image:
        "/assets/collaborators/acels.webp",

      link:
        "https://example.com"
    },

    {
      name: "FUTMINNA",

      image:
        "/assets/collaborators/futminna.webp",

      link:
        "https://futminna.edu.ng"
    }

  ];

  function renderCollaborators() {

    const grid =
      document.getElementById(GRID_ID);

    if (!grid) {
      console.warn(
        "[Collaborators] grid not found."
      );
      return;
    }

    grid.innerHTML = "";

    COLLABORATORS.forEach(function (item) {

      const card =
        document.createElement("a");

      card.className =
        "logo-slot logo-link";

      card.href = item.link;

      card.target = "_blank";

      card.rel = "noopener noreferrer";

      card.innerHTML = `

        <div class="logo-inner">

            <img
            src="${item.image}"
            alt="${item.name}"
            class="logo-image"
            >

            <div class="logo-name">
            ${item.name}
            </div>

        </div>

        `;

      grid.appendChild(card);
    });
  }

  if (document.readyState === "loading") {

    document.addEventListener(
      "DOMContentLoaded",
      renderCollaborators
    );

  } else {

    renderCollaborators();
  }

})();
