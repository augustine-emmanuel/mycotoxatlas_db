(function () {
  try {
    document.documentElement.className = localStorage.getItem("mta_theme") || "light";
  } catch (error) {
    document.documentElement.className = "light";
  }
})();
