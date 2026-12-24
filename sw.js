// Service Worker for Amazfit Workout Bridge
// Handles Web Share Target API (sharing images/text directly from WhatsApp/Android)

const CACHE_NAME = 'workout-bridge-v3';
const SHARED_CACHE = 'shared-content-cache';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARED_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Handle incoming Web Share Target POST request from Android
  if (url.pathname === '/share-target' && event.request.method === 'POST') {
    event.respondWith(handleShareTarget(event.request));
    return;
  }

  // Only handle same-origin GET requests; let API POSTs (intervals.icu) and CDNs bypass SW cleanly
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Always network-first for app shell so bug fixes arrive immediately on the phone
  event.respondWith(
    fetch(event.request, { cache: 'no-store' }).catch(() => caches.match(event.request))
  );
});

async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const cache = await caches.open(SHARED_CACHE);

    const imageFile = formData.get('image');
    if (imageFile && imageFile.size > 0) {
      await cache.put('/shared-image', new Response(imageFile, {
        headers: {
          'content-type': imageFile.type || 'image/png',
          'x-filename': encodeURIComponent(imageFile.name || 'shared-image.png')
        }
      }));
    }

    const textData = formData.get('text') || formData.get('title') || formData.get('url');
    if (textData) {
      await cache.put('/shared-text', new Response(textData));
    }

    return Response.redirect('/?shared=1', 303);
  } catch (err) {
    console.error('Error handling share target in Service Worker:', err);
    return Response.redirect('/?error=share_failed', 303);
  }
}
