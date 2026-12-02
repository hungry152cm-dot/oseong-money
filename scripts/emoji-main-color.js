// 사용법: node scripts/emoji-main-color.js emoji  → 그림별 주 색 JSON (app.js CAT_MAIN 에 넣기). Playwright 필요
// emoji/*.svg 를 그려서 '가장 많이 쓰인 선명한 색'을 뽑음
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const dir = process.argv[2]; const files = fs.readdirSync(dir).filter(f => f.endsWith('.svg'));
  const b = await chromium.launch(); const p = await b.newPage();
  const out = {};
  for (const f of files) {
    const svg = fs.readFileSync(path.join(dir, f), 'utf8');
    out[f.replace('.svg','')] = await p.evaluate(async (svg) => {
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 64, 64);
      const d = x.getImageData(0, 0, 64, 64).data; const buckets = {}; let all = [0,0,0,0];
      for (let i = 0; i < d.length; i += 4) {
        const [r,g,bb,a] = [d[i],d[i+1],d[i+2],d[i+3]]; if (a < 200) continue;
        all = [all[0]+r, all[1]+g, all[2]+bb, all[3]+1];
        const mx = Math.max(r,g,bb), mn = Math.min(r,g,bb); const sat = mx ? (mx-mn)/mx : 0;
        if (sat < 0.25 || mx < 60) continue; // 회색·흰색·너무 어두운 색 제외
        const k = [r>>4, g>>4, bb>>4].join(','); (buckets[k] = buckets[k] || { n: 0, r: 0, g: 0, b: 0 }); const B = buckets[k]; B.n++; B.r += r; B.g += g; B.b += bb;
      }
      const best = Object.values(buckets).sort((a, b) => b.n - a.n)[0];
      const [r,g,bl] = best ? [best.r/best.n, best.g/best.n, best.b/best.n] : [all[0]/all[3], all[1]/all[3], all[2]/all[3]];
      return '#' + [r,g,bl].map(v => Math.round(v).toString(16).padStart(2,'0')).join('');
    }, svg);
  }
  console.log(JSON.stringify(out)); await b.close();
})();
