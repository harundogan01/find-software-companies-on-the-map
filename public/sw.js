// Ana ekrana eklenebilmesi için basit service worker: her zaman ağdan yükler.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
