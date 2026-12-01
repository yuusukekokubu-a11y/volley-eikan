// アプリのアイコン（ホワイトボード風）を作る：node scripts/make-icons.cjs → public/icons/
// アルミの枠のホワイトボードに、マーカーで描いたコートと、赤・青のマグネット
const { chromium } = require('playwright');
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#b9bec6"/>
  <rect x="${pad}" y="${pad}" width="${512 - 2 * pad}" height="${512 - 2 * pad}" rx="${pad ? 18 : 40}" fill="#fbfcfd" stroke="#9aa1ab" stroke-width="10"/>
  <g transform="translate(256 262) scale(${(512 - 2 * pad) / 512}) translate(-256 -262)">
    <rect x="96" y="150" width="320" height="230" fill="none" stroke="#1c2230" stroke-width="12" stroke-linejoin="round"/>
    <line x1="80" y1="150" x2="432" y2="150" stroke="#1c2230" stroke-width="16" stroke-linecap="round"/>
    <line x1="96" y1="235" x2="416" y2="235" stroke="#1c2230" stroke-width="7" stroke-dasharray="16 12"/>
    <path d="M150 120 C 220 60, 300 60, 360 112" fill="none" stroke="#1f4fb8" stroke-width="9" stroke-linecap="round" stroke-dasharray="2 18"/>
    <circle cx="176" cy="300" r="40" fill="#d63a30"/><circle cx="176" cy="292" r="40" fill="#e04a40"/>
    <circle cx="336" cy="300" r="40" fill="#2f6fd6"/><circle cx="336" cy="292" r="40" fill="#3d7ee0"/>
    <circle cx="256" cy="200" r="30" fill="#f4c430"/><circle cx="256" cy="194" r="30" fill="#f7cf4c"/>
  </g>
</svg>`;
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage();
  for (const [name, size, pad] of [['icon-192', 192, 0], ['icon-512', 512, 0], ['maskable-512', 512, 56]]) {
    await pg.setViewportSize({ width: size, height: size });
    await pg.setContent(`<html><body style="margin:0">${svg(pad).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await pg.screenshot({ path: `public/icons/${name}.png` });
  }
  await b.close();
})();
