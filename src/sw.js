// オフラインでも遊べるようにする仕組み（Service Worker）。ビルドの時に vite.config.ts が
// __BUILD__（版の名前）と __PRECACHE__（端末に保存するファイルの一覧）を埋めて dist/sw.js として出す。
//
// ・ページ（HTML）は、通信できる時は毎回新しいものを取りに行く（新しい版を公開したら、次に開いた時に新しい版になる）。
//   通信できない時だけ、保存したものを使う
// ・JS・CSS・フォント・画像は、名前に版の印（ハッシュ）が入っているので、保存したものを使う
// ・新しい版が入ったら、古い版の保存は消す（古い版が残り続けないように）
const BUILD = __BUILD__;
const PRECACHE = __PRECACHE__;
const CACHE = `volley-eikan-${BUILD}`;

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('volley-eikan-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** 通信を待つのはこの時間まで（電波が弱い時は保存したものを使う） */
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // ページ：まず通信、だめなら保存したもの
    ev.respondWith((async () => {
      try {
        const res = await Promise.race([
          fetch(req, { cache: 'no-store' }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), NETWORK_TIMEOUT_MS)),
        ]);
        if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
        return res;
      } catch {
        return (await caches.match(req, { ignoreSearch: true })) ?? (await caches.match('./index.html')) ?? Response.error();
      }
    })());
    return;
  }
  // そのほか：保存したものがあれば使い、なければ取りに行って保存する
  ev.respondWith((async () => {
    // サーバーが「Vary」を付けて返しても、同じファイルとして扱う
    const hit = await caches.match(req, { ignoreVary: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
    return res;
  })());
});
