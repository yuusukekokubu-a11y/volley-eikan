// アプリとして遊ぶための仕組み：全画面への切り替えと、オフライン用の仕組み（Service Worker）の登録。

/** ホーム画面から開いた（PWA）など、すでに全画面か */
function isFullscreenApp(): boolean {
  return !!document.fullscreenElement
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.matchMedia('(display-mode: standalone)').matches;
}

/**
 * ブラウザで開いている時に、全画面・横向きに切り替える（ボタンを押した時に呼ぶ。押した時でないとブラウザが許さない）。
 * 切り替えられないブラウザ（iPhone の Safari など）では何もしない
 */
export function enterFullscreen() {
  if (isFullscreenApp()) return;
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : (el.webkitRequestFullscreen?.(), undefined);
    Promise.resolve(p)
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => {});
  } catch {
    // 切り替えられなくても、そのまま遊べる
  }
}

/**
 * オフライン用の仕組みを登録する（公開した版だけ。開発中は登録しない）。
 * 新しい版を公開すると、次に開いた時にページが新しい版になり、古い版の保存は消える（sw.js）
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  });
}
