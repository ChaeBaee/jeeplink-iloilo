"use strict";
const prefix = "jeeplink-iloilo-";
const version = prefix + "__VERSION__";
const planner = "/offline/";
const assets = [
  "/static/manifest.webmanifest",
  "/static/jeep-192.png",
  "/static/jeep-512.png",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await cache.addAll(
        [planner, ...assets].map(
          (path) => new Request(path, { cache: "reload" }),
        ),
      );
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== version) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  ),
);

async function navigate(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.status < 500) return response;
  } catch {
    // Unreachable Django server, slow connection or airplane mode.
  } finally {
    clearTimeout(timer);
  }
  return (
    (await caches.match(planner, { cacheName: version })) || Response.error()
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (assets.includes(url.pathname) || url.pathname === planner) {
    event.respondWith(
      caches
        .match(url.pathname, { cacheName: version })
        .then((hit) => hit || fetch(request)),
    );
  } else if (
    request.mode === "navigate" &&
    ["/", "/fares/", "/bus-fares/"].includes(url.pathname)
  ) {
    event.respondWith(navigate(request));
  }
});
