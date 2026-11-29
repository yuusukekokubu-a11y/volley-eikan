import { defineConfig } from 'vite';

// GitHub Pages（https://<ユーザー>.github.io/volley-eikan/）でも動くよう、相対パスで出力する
export default defineConfig({
  base: './',
  build: {
    chunkSizeWarningLimit: 1000,
    // ゲーム本体（index.html）、試合だけを試す画面（match.html）、動きの確認用（inspect.html）、共通部品の見本（parts.html）、
    // 育成の画面の古い URL（grow.html。ゲーム本体へ移る）
    rollupOptions: { input: { main: 'index.html', match: 'match.html', inspect: 'inspect.html', parts: 'parts.html', grow: 'grow.html' } },
  },
});
