/* Bounty Ludo Service Worker — offline support & safe user-triggered updates */
"use strict";

var CACHE_VERSION = "bounty-ludo-v2-dev";
var CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./version.js",
  "./config.js",
  "./engine.js",
  "./ai.js",
  "./sound.js",
  "./board.js",
  "./ui.js",
  "./app.js",
  "./manifest.json",
  "./fonts/LilitaOne-Regular.ttf",
  "./fonts/OFL.txt",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon-180.png",
  "./sounds/kill1.mp3",
  "./sounds/kill2.mp3",
  "./sounds/kill3.mp4",
  "./sounds/kill4.mp4"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      // Cache each asset individually so a single missing optional sound never breaks install
      return Promise.all(
        CORE_ASSETS.map(function (asset) {
          return cache.add(asset).catch(function () {
            return null;
          });
        })
      );
    })
  );
  // Intentionally do NOT call skipWaiting() here so an active game never reloads unexpectedly.
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_VERSION) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") {
    return;
  }

  var reqUrl;
  try {
    reqUrl = new URL(req.url);
  } catch (err) {
    return;
  }
  if (reqUrl.origin !== self.location.origin) {
    return;
  }

  // Always check network first for version.js so the latest version number displays
  if (reqUrl.pathname.endsWith("/version.js")) {
    event.respondWith(
      fetch(req, { cache: "no-store" }).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_VERSION).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return res;
      }).catch(function () {
        return caches.match(req);
      })
    );
    return;
  }

  // HTML navigations: network-first with offline cache fallback
  if (req.mode === "navigate" || (req.headers.get("accept") || "").indexOf("text/html") !== -1) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_VERSION).then(function (cache) {
            cache.put("./index.html", copy);
          });
        }
        return res;
      }).catch(function () {
        return caches.match("./index.html").then(function (cached) {
          return cached || caches.match("./");
        });
      })
    );
    return;
  }

  // Static assets (including fonts, icons & sounds): cache-first with background refresh
  event.respondWith(
    caches.match(req).then(function (cached) {
      var networkFetch = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_VERSION).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return res;
      }).catch(function () {
        return cached;
      });
      return cached || networkFetch;
    })
  );
});
