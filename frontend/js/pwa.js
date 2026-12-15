(function () {
  function setOfflineBanner(visible) {
    const banner = document.getElementById("offline-banner");
    if (banner) {
      banner.style.display = visible ? "flex" : "none";
    }
  }

  function setOfflineUiState(isOffline, options) {
    setOfflineBanner(isOffline);

    if (options.offlineClass) {
      document.body.classList.toggle("is-offline", isOffline);
    }

    if (options.adjustMainPadding) {
      const main = document.querySelector(".main");
      if (main) {
        main.style.paddingBottom = isOffline ? "60px" : "";
      }
    }
  }

  function openQueueDb() {
    return new Promise(function (resolve, reject) {
      const request = indexedDB.open("mta-offline-queue", 1);
      request.onsuccess = function (event) {
        resolve(event.target.result);
      };
      request.onerror = function (event) {
        reject(event.target.error);
      };
      request.onupgradeneeded = function (event) {
        const db = event.target.result;
        if (!db.objectStoreNames.contains("queue")) {
          db.createObjectStore("queue", { keyPath: "id", autoIncrement: true });
        }
      };
    });
  }

  async function updateQueueBadge() {
    try {
      const db = await openQueueDb();
      const count = await new Promise(function (resolve, reject) {
        const tx = db.transaction("queue", "readonly");
        const request = tx.objectStore("queue").count();
        request.onsuccess = function () {
          resolve(request.result);
        };
        request.onerror = function () {
          reject(request.error);
        };
      });

      const badge = document.getElementById("queue-count");
      if (badge) {
        badge.textContent = count > 0 ? count + " pending" : "";
        badge.style.display = count > 0 ? "inline" : "none";
      }

      const message = document.getElementById("offline-msg");
      if (message && count > 0) {
        message.textContent = "You are offline. " + count + " submission" + (count > 1 ? "s" : "") + " queued and will sync automatically.";
      }
    } catch (_) {}
  }

  function showUpdateToast() {
    if (document.getElementById("pwa-update-toast")) return;

    const toast = document.createElement("div");
    toast.id = "pwa-update-toast";
    toast.style.cssText = "position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:#1a3320;border:1px solid #7ec850;border-radius:8px;padding:12px 20px;font-size:.85rem;color:#dff0e2;z-index:9999;display:flex;align-items:center;gap:12px;box-shadow:0 4px 20px rgba(0,0,0,.4)";
    toast.innerHTML = "New version available <button id=\"pwa-update-now\" style=\"background:#7ec850;color:#071009;border:none;border-radius:4px;padding:4px 10px;font-size:.8rem;font-weight:700;cursor:pointer;\">Update now</button>";
    document.body.appendChild(toast);

    const button = document.getElementById("pwa-update-now");
    if (button) {
      button.addEventListener("click", function () {
        if (navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: "SKIP_WAITING" });
        }
        window.location.reload();
      });
    }
  }

  function initPwaPage(opts) {
    const options = Object.assign(
      {
        replayQueueOnOnline: false,
        queueBadge: false,
        updateToast: false,
        adjustMainPadding: false,
        offlineClass: false,
      },
      opts || {}
    );

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(function (registration) {
          registration.update();

          if (options.updateToast) {
            registration.addEventListener("updatefound", function () {
              const installing = registration.installing;
              if (!installing) return;
              installing.addEventListener("statechange", function () {
                if (installing.state === "installed" && navigator.serviceWorker.controller) {
                  showUpdateToast();
                }
              });
            });
          }
        })
        .catch(function () {});

      if (options.replayQueueOnOnline || options.queueBadge) {
        navigator.serviceWorker.addEventListener("message", function (event) {
          const data = event.data || {};
          if (data.type === "QUEUE_SYNCED") {
            if (window.toast) {
              toast("Offline submission synced", "success");
            }
            updateQueueBadge();
          }
          if (data.type === "QUEUE_FAILED") {
            if (window.toast) {
              toast("Offline submission failed: " + (data.detail || "Unknown error"), "error");
            }
            updateQueueBadge();
          }
        });
      }
    }

    window.addEventListener("offline", function () {
      setOfflineUiState(true, options);
      if (options.queueBadge) {
        updateQueueBadge();
      }
    });

    window.addEventListener("online", function () {
      setOfflineUiState(false, options);
      if (options.replayQueueOnOnline && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "REPLAY_QUEUE" });
      }
    });

    if (!navigator.onLine) {
      setOfflineUiState(true, options);
    }

    if (options.queueBadge) {
      updateQueueBadge();
    }
  }

  window.initPwaPage = initPwaPage;
  window.updateQueueBadge = updateQueueBadge;
  window.showUpdateToast = showUpdateToast;
})();
