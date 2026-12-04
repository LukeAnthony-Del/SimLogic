// SimLogic service worker: keeps the app shell available offline.
// Circuits themselves live in localStorage and never pass through here.

const SCOPE = self.registration.scope.replace(/\/$/, "");
const CACHE = "simlogic-v2";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png"].map(
  (path) => SCOPE + path,
);

async function cacheEach(cache, urls) {
  await Promise.all(
    urls.map(async (url) => {
      try {
        const response = await fetch(url, { cache: "no-cache" });
        if (response.ok) await cache.put(url, response);
      } catch {
        // One missing file must not stop the rest from being cached.
      }
    }),
  );
}

function assetsReferencedBy(html) {
  const found = new Set();
  for (const match of html.matchAll(/\/_next\/static\/[^"'\\\s)<>]+/g)) {
    found.add(SCOPE + match[0].replace(new RegExp(`^${SCOPE}`), "").replace(/^\//, "/"));
    // Paths in HTML may already include the basePath.
    const raw = match[0];
    found.add(raw.startsWith("http") ? raw : new URL(raw, self.location.origin).href);
  }
  return [...found];
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cacheEach(cache, SHELL);
      const page = await cache.match(SCOPE + "/") || await cache.match(SCOPE + "/index.html");
      if (page) await cacheEach(cache, assetsReferencedBy(await page.text()));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "cache-urls" || !Array.isArray(data.urls)) return;
  const urls = data.urls.filter((url) => typeof url === "string" && url.startsWith(self.location.origin));
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const missing = [];
      for (const url of urls) if (!(await cache.match(url))) missing.push(url);
      await cacheEach(cache, missing);
    })(),
  );
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached =
      (await cache.match(request)) ||
      (fallbackUrl ? await cache.match(fallbackUrl, { ignoreSearch: true }) : undefined);
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL(SCOPE + "/").pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SCOPE + "/"));
  } else if (url.pathname.includes("/_next/static/")) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});
