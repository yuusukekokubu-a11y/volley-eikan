/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * オフラインで遊ぶための Service Worker（src/sw.js）を、ビルドの時に dist/sw.js として出す。
 * 版の名前（ビルドした時刻）と、端末に保存するファイルの一覧（ゲーム本体に使うもの）を埋め込む。
 * フォントは woff2 だけ保存する（woff は古いブラウザ用で、使わない）
 */
function serviceWorker(): Plugin {
  return {
    name: 'volley-eikan-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(f => !f.endsWith('.woff') && !f.endsWith('.map') && /\.(js|css|woff2|png|svg|html)$/.test(f));
      const precache = ['./', ...files.filter(f => f !== 'grow.html' && f !== 'look.html').map(f => `./${f}`), './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png'];
      const src = readFileSync('src/sw.js', 'utf8')
        .replace('const BUILD = __BUILD__', 'const BUILD = ' + JSON.stringify(new Date().toISOString()))
        .replace('const PRECACHE = __PRECACHE__', 'const PRECACHE = ' + JSON.stringify([...new Set(precache)]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

// GitHub Pages（https://<ユーザー>.github.io/volley-eikan/）でも動くよう、相対パスで出力する
export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  // テストの時間の上限：育成を何か月分も回すテストがあり、公開の作業（GitHub の動く機械）は手元より遅いので長めにする
  test: { testTimeout: 120_000 },
  build: {
    chunkSizeWarningLimit: 1000,
    // ゲーム本体（index.html）、試合だけを試す画面（match.html）、動きの確認用（inspect.html）、共通部品の見本（parts.html）、
    // 選手の見た目の見本（look.html）、育成の画面の古い URL（grow.html。ゲーム本体へ移る）
    rollupOptions: { input: { main: 'index.html', match: 'match.html', inspect: 'inspect.html', parts: 'parts.html', look: 'look.html', grow: 'grow.html' } },
  },
});
